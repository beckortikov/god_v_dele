import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/db', async () => ({ db: (await import('./helpers/fake-db')).fakeAdmin }))
process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'service-key-for-tests'

import { GET, PUT } from '@/app/api/crm/day-reports/route'
import { localNow, reportPlain } from '@/lib/call-report'
import { crmByDay, dayReportHtml, monthDays, nextMonth, parseNumbers, type DayReport } from '@/lib/day-reports'
import { SESSION_COOKIE, createSessionToken } from '@/lib/session'
import { fake } from './helpers/fake-db'

const N = { messages: 10, calls: 59, leads: 8, prepayments: 2, full_payments: 1, new_sales: 4 }
const rep = (user: string, date: string, over: Partial<DayReport> = {}): DayReport => ({ user_id: user, user_name: user, report_date: date, comment: null, ...N, ...over })
const today = localNow(new Date()).slice(0, 10)
const as = (id: string, role: string, method = 'GET', body?: unknown) =>
  new Request('http://test/api/crm/day-reports', { method, headers: { cookie: `${SESSION_COOKIE}=${createSessionToken({ id, role: role as any, full_name: id })}` }, body: body ? JSON.stringify(body) : undefined })

beforeEach(() => {
  fake.reset()
  fake.rows('app_users').push(
    { id: 'шабо', full_name: 'Шабо', role: 'employee', crm_access: true },
    { id: 'насиба', full_name: 'Насиба', role: 'employee', crm_access: true },
    { id: 'анна', full_name: 'Анна', role: 'manager', crm_access: true },
    { id: 'админ', full_name: 'Админ', role: 'admin', crm_access: false }
  )
  fake.rows('event_attendees').push({ id: 'a', hunter_id: 'шабо' }, { id: 'b', hunter_id: 'насиба' })
  fake.rows('call_report_settings').push({ id: 1, hidden_user_ids: [] })
})

describe('day report api', () => {
  it('saves one report a day and replaces it on a second save', async () => {
    expect((await PUT(as('шабо', 'employee', 'PUT', { date: today, ...N, comment: ' ок ' }))).status).toBe(200)
    expect((await PUT(as('шабо', 'employee', 'PUT', { date: today, ...N, calls: 60 }))).status).toBe(200)
    expect(fake.rows('sales_day_reports')).toEqual([expect.objectContaining({ user_id: 'шабо', user_name: 'Шабо', calls: 60, comment: null })])
  })

  it('refuses a missing number, a future day and someone else’s report', async () => {
    const put = async (id: string, role: string, body: object) => (await PUT(as(id, role, 'PUT', body))).status
    const { calls: _c, ...noCalls } = N
    expect(await put('шабо', 'employee', { date: today, ...noCalls })).toBe(400)
    expect(await put('шабо', 'employee', { date: '2999-01-01', ...N })).toBe(400)
    expect(await put('шабо', 'employee', { date: today, ...N, user_id: 'насиба' })).toBe(403)
    expect(fake.rows('sales_day_reports')).toHaveLength(0)
    expect(await put('админ', 'admin', { date: today, ...N, user_id: 'насиба' })).toBe(200)
  })

  it('shows staff only their own numbers, and the admin everyone and who should report', async () => {
    fake.rows('sales_day_reports').push(rep('шабо', today), rep('насиба', today))
    const own = (await (await GET(as('шабо', 'employee'))).json()).data
    expect(own.reports.map((r: DayReport) => r.user_id)).toEqual(['шабо'])
    expect(own.team).toEqual([{ id: 'шабо', name: 'шабо' }])
    const all = (await (await GET(as('админ', 'admin'))).json()).data
    expect(all.reports).toHaveLength(2)
    expect(all.expected.sort()).toEqual(['насиба', 'шабо'])
  })
})

describe('day report logic', () => {
  it('needs whole numbers from 0', () => {
    expect(parseNumbers(N)).toEqual(N)
    for (const bad of [-1, 1.5, '5', null, 10000]) expect(parseNumbers({ ...N, calls: bad })).toContain('Сделано звонков')
  })

  it('lists days up to today without empty Sundays', () => {
    expect(nextMonth('2026-12')).toBe('2027-01')
    // 2026-12-06 is a Sunday
    expect(monthDays('2026-12', '2026-12-08', [])).toEqual(['08', '07', '05', '04', '03', '02', '01'].map(d => `2026-12-${d}`))
    expect(monthDays('2026-12', '2026-12-08', [rep('шабо', '2026-12-06')])).toContain('2026-12-06')
  })

  it('counts each person once in the CRM hint', () => {
    const h = (attendee_id: string, kind: 'note' | 'stage' | 'added', body: string) => ({ attendee_id, kind, body, author_id: 'шабо', author_name: 'Шабо', created_at: '2026-12-10T20:30:00Z' })
    expect(crmByDay([h('a', 'note', 'x'), h('a', 'stage', 'going>paid'), h('b', 'note', 'x'), h('c', 'added', 'new')])).toEqual({ 'шабо|2026-12-11': { people: 2, paid: 1 } })
  })

  it('the Telegram text has the day, who is missing and the month, but no comments', () => {
    const text = reportPlain(dayReportHtml('2026-12-11', [rep('Шабо', '2026-12-10'), rep('Шабо', '2026-12-11', { comment: 'Клиент Иван' })], [{ id: 'Шабо', name: 'Шабо' }, { id: 'н', name: 'Насиба' }]))
    expect(text).toContain('Отчёт за 11 декабря\n\n💬 Сообщения — 10\n📞 Звонки — 59')
    expect(text).toContain('Не сдали отчёт: Насиба')
    expect(text).toContain('С начала месяца\n💬 20   📞 118')
    expect(text).not.toContain('Иван')
    expect(reportPlain(dayReportHtml('2026-12-11', [], [{ id: 'н', name: 'Насиба' }]))).toBe('📊 Отдел продаж\nОтчёт за 11 декабря\n\nОтчётов пока нет\n\n⏳ Не сдали отчёт: Насиба')
  })
})
