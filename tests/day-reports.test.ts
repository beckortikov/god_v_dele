import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/db', async () => ({ db: (await import('./helpers/fake-db')).fakeAdmin }))
process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'service-key-for-tests'

import { GET, PUT } from '@/app/api/crm/day-reports/route'
import { localNow, reportPlain } from '@/lib/call-report'
import { dayReportHtml, monthDays, nextMonth, parseNumbers, type DayReport } from '@/lib/day-reports'
import { autoNumbers } from '@/lib/day-auto'
import { SESSION_COOKIE, createSessionToken } from '@/lib/session'
import { fake } from './helpers/fake-db'

const N = { messages: 10, calls: 59, leads: 8, prepayments: 2, full_payments: 1, new_sales: 4 }
const rep = (user: string, date: string, over: Partial<DayReport> = {}): DayReport => ({ user_id: user, user_name: user, report_date: date, comment: null, edited: [], ...N, ...over })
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

  it('refuses a wrong number, a future day and someone else’s report', async () => {
    const put = async (id: string, role: string, body: object) => (await PUT(as(id, role, 'PUT', body))).status
    expect(await put('шабо', 'employee', { date: today, ...N, calls: -1 })).toBe(400)
    expect(await put('шабо', 'employee', { date: '2999-01-01', ...N })).toBe(400)
    expect(await put('шабо', 'employee', { date: today, ...N, user_id: 'насиба' })).toBe(403)
    expect(fake.rows('sales_day_reports')).toHaveLength(0)
    expect(await put('админ', 'admin', { date: today, ...N, user_id: 'насиба' })).toBe(200)
  })

  it('counts from marks, keeps corrections on top, and shows staff only their own', async () => {
    const mark = (attendee_id: string, author_id: string, kind: string, body: string) => ({ attendee_id, author_id, author_name: author_id, kind, body, created_at: new Date().toISOString() })
    fake.rows('event_attendee_comments').push(mark('a', 'шабо', 'stage', 'new>going'), mark('b', 'насиба', 'note', 'Не берёт трубку'))
    await PUT(as('шабо', 'employee', 'PUT', { date: today, messages: 7, comment: '' }))
    const own = (await (await GET(as('шабо', 'employee'))).json()).data
    expect(own.reports).toEqual([expect.objectContaining({ user_id: 'шабо', calls: 1, messages: 7, edited: ['messages'] })])
    expect(Object.keys(own.auto)).toEqual([`шабо|${today}`])
    const all = (await (await GET(as('админ', 'admin'))).json()).data
    expect(all.reports.map((r: DayReport) => [r.user_name, r.calls]).sort()).toEqual([['Насиба', 1], ['Шабо', 1]])
    expect(all.expected.sort()).toEqual(['насиба', 'шабо'])
  })
})

describe('day report logic', () => {
  it('takes whole numbers from 0, or nothing', () => {
    expect(parseNumbers(N)).toEqual(N)
    expect(parseNumbers({ calls: 5 })).toMatchObject({ calls: 5, messages: null })
    for (const bad of [-1, 1.5, '5', 10000]) expect(parseNumbers({ ...N, calls: bad })).toContain('Сделано звонков')
  })

  it('lists days up to today without empty Sundays', () => {
    expect(nextMonth('2026-12')).toBe('2027-01')
    // 2026-12-06 is a Sunday
    expect(monthDays('2026-12', '2026-12-08', [])).toEqual(['08', '07', '05', '04', '03', '02', '01'].map(d => `2026-12-${d}`))
    expect(monthDays('2026-12', '2026-12-08', [rep('шабо', '2026-12-06')])).toContain('2026-12-06')
  })

  it('the Telegram text has the day, who is missing and the month, but no comments', () => {
    const text = reportPlain(dayReportHtml('2026-12-11', [rep('Шабо', '2026-12-10'), rep('Шабо', '2026-12-11', { comment: 'Клиент Иван' })], [{ id: 'Шабо', name: 'Шабо' }, { id: 'н', name: 'Насиба' }]))
    expect(text).toContain('Отчёт за 11 декабря\n\n💬 Сообщения — 10\n📞 Звонки — 59')
    expect(text).toContain('Нет отметок в CRM: Насиба')
    expect(text).toContain('С начала месяца\n💬 20   📞 118')
    expect(text).not.toContain('Иван')
    expect(reportPlain(dayReportHtml('2026-12-11', [], [{ id: 'н', name: 'Насиба' }]))).toBe('📊 Отдел продаж\nОтчёт за 11 декабря\n\nОтметок в CRM пока нет\n\n⏳ Нет отметок в CRM: Насиба')
  })
})

describe('autoNumbers', () => {
  let t = 0
  const on = (day: string, attendee_id: string, kind: 'note' | 'stage' | 'added', body: string, author: string | null = 'ш') => ({ attendee_id, kind, body, author_id: author, author_name: author, created_at: `2026-12-${day}T06:00:${String(t++ % 60).padStart(2, '0')}Z` })
  const count = (...rows: ReturnType<typeof on>[]) => autoNumbers(rows)['ш|2026-12-05']
  const note = (text: string) => count(on('05', 'a', 'note', text))

  it('tells calls from messages by the words staff really use', () => {
    for (const s of ['Отправили программу в Telegram', 'написала на ватсап- жду ответа', 'написала ему в тг', 'ostavila golos', 'переписываемся по вотсапу']) expect([s, note(s)]).toEqual([s, expect.objectContaining({ messages: 1, calls: 0 })])
    for (const s of ['Не берёт трубку', 'попросил цену на двоих с женой, предоставил, взял время подумать', 'если решится поехать то сообщит', 'nomer wiklyuchen']) expect([s, note(s)]).toEqual([s, expect.objectContaining({ messages: 0, calls: 1 })])
    expect(note('не ответил на звонок, оставил аудиосообщение')).toMatchObject({ messages: 1, calls: 1 })
  })

  it('counts a person once a day, and not a stage put back to «Не звонили»', () => {
    expect(count(on('05', 'a', 'stage', 'new>going'), on('05', 'a', 'note', 'звонила'), on('05', 'b', 'stage', 'thinking>new'), on('05', 'b', 'added', 'new'))).toMatchObject({ calls: 1, leads: 1 })
  })

  it('splits payments by the comment, and flags the ones nobody described', () => {
    const paid = (...notes: string[]) => count(on('05', 'a', 'stage', 'going>paid'), ...notes.map(n => on('05', 'a', 'note', n)))
    expect(paid('внес предоплату 500 долларов')).toMatchObject({ new_sales: 1, prepayments: 1, full_payments: 0 })
    expect(paid('оплатил 7440 смн', 'оставшуюся часть 15 декабря')).toMatchObject({ prepayments: 1 })
    expect(paid('oplatil 10 000 somon, ostalnoye posle 15/12')).toMatchObject({ prepayments: 1 })
    expect(paid('оплатил и орг.расходы сразу')).toMatchObject({ full_payments: 1, unclear: 0 })
    expect(paid()).toMatchObject({ full_payments: 1, unclear: 1 })
  })

  it('the stage «Частичная оплата» is a prepayment, and «Оплатил» after it the rest', () => {
    const part = on('04', 'a', 'stage', 'going>partial')
    expect(autoNumbers([part])['ш|2026-12-04']).toMatchObject({ new_sales: 1, prepayments: 1, full_payments: 0, unclear: 0 })
    expect(count(part, on('05', 'a', 'stage', 'partial>paid'), on('05', 'a', 'note', 'доплатил'))).toMatchObject({ new_sales: 0, prepayments: 0, full_payments: 1 })
    // Setting the stage right for someone who paid earlier is not a payment
    expect(count(on('04', 'a', 'stage', 'going>paid'), on('05', 'a', 'stage', 'paid>partial'))).toMatchObject({ new_sales: 0, prepayments: 0, full_payments: 0 })
  })

  it('uses the money on the card when no comment helps', () => {
    const r = autoNumbers([on('05', 'a', 'stage', 'going>paid')], new Map([['a', { received: 500, price: 2000 }]]))
    expect(r['ш|2026-12-05']).toMatchObject({ prepayments: 1, unclear: 0 })
  })

  it('a sale is new once; a later «доплатил» is one more payment, a promise is not', () => {
    const before = on('04', 'a', 'stage', 'going>paid')
    expect(count(before, on('05', 'a', 'note', 'доплатил остаток'))).toMatchObject({ new_sales: 0, full_payments: 1 })
    for (const s of ['завтра оплатит', 'напомнил о необходимости оплаты', 'ещё не оплатил']) expect(count(before, on('05', 'a', 'note', s))).toMatchObject({ full_payments: 0, prepayments: 0 })
    expect(count(before, on('05', 'a', 'stage', 'paid>going'), on('05', 'a', 'stage', 'going>paid'))).toMatchObject({ new_sales: 0 })
    // Marked by mistake and undone the same day
    expect(count(on('05', 'a', 'stage', 'new>paid'), on('05', 'a', 'stage', 'paid>no_answer'))).toMatchObject({ new_sales: 0, calls: 1 })
  })

  it('imported marks belong to nobody', () => {
    expect(autoNumbers([on('05', 'a', 'added', 'paid', null), on('05', 'a', 'note', 'оплатил', null)])).toEqual({})
  })
})
