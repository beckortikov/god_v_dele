import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/db', async () => ({ db: (await import('./helpers/fake-db')).fakeAdmin }))
process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'service-key-for-tests'
process.env.TELEGRAM_BOT_TOKEN = '1:test'
process.env.TELEGRAM_BOT_USERNAME = 'test_bot'

import { GET as getReport, POST as act } from '@/app/api/crm/call-report/route'
import { POST as tick } from '@/app/api/call-report/tick/route'
import { hashToken } from '@/lib/api-token'
import { buildReport, localDayStart, localNow, reportHtml, reportPlain } from '@/lib/call-report'
import { handleGroupUpdate, sendDaily } from '@/lib/call-report-server'
import { SESSION_COOKIE, createSessionToken } from '@/lib/session'
import { fake } from './helpers/fake-db'

const EVENT = { id: 'ev', name: 'Мастермайнд <2027>', event_date: '2027-02-18', status: 'planned' }
const calls: { method: string; body: any }[] = []
let reply: () => unknown = () => ({ ok: true, result: {} })

const settings = () => fake.rows('call_report_settings')[0]
const req = (role: string, body?: unknown) =>
  new Request('http://test/api/crm/call-report?event_id=ev', { method: body ? 'POST' : 'GET', headers: { cookie: `${SESSION_COOKIE}=${createSessionToken({ id: `u-${role}`, role, full_name: role })}` }, body: body ? JSON.stringify(body) : undefined })
const group = (text: string, extra: Record<string, unknown> = {}) => ({ update_id: 1, message: { message_id: 1, from: { id: 5 }, chat: { id: -1001, type: 'supergroup' as const, title: 'Штаб' }, text, ...extra } })

beforeEach(() => {
  fake.reset()
  calls.length = 0
  reply = () => ({ ok: true, result: {} })
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    calls.push({ method: String(url).split('/').pop()!, body: JSON.parse(String(init.body)) })
    return Response.json(reply())
  })
  fake.rows('call_report_settings').push({ id: 1, chat_id: null, thread_id: null, chat_title: null, daily: false, send_at: '20:00', last_sent_on: '2000-01-01', link_code: null, link_code_expires_at: null })
  fake.rows('offline_events').push({ ...EVENT })
  fake.rows('app_users').push({ id: 'h1', full_name: 'Шабо' }, { id: 'u-employee', crm_access: true }, { id: 'u-finance', crm_access: true })
  fake.rows('event_attendees').push({ id: 'a1', event_id: 'ev', funnel_stage: 'going', hunter_id: 'h1' }, { id: 'a2', event_id: 'ev', funnel_stage: 'new', hunter_id: 'h1' }, { id: 'a3', event_id: 'ev', funnel_stage: 'declined', hunter_id: null })
})

describe('the report', () => {
  it('counts stages, hunters and today’s work, and escapes names', () => {
    const r = buildReport(EVENT, fake.rows('event_attendees') as any, new Map([['h1', 'Шабо']]), [
      { attendee_id: 'a1', kind: 'stage', body: 'new>going', author_id: 'h1', author_name: 'Шабо', created_at: '2026-12-11T10:00:00Z' },
      { attendee_id: 'a1', kind: 'note', body: 'едет', author_id: 'h1', author_name: 'Шабо', created_at: '2026-12-11T10:01:00Z' },
      { attendee_id: 'a2', kind: 'added', body: 'new', author_id: 'h1', author_name: 'Шабо', created_at: '2026-12-11T10:02:00Z' },
      { attendee_id: 'a3', kind: 'note', body: 'импорт', author_id: null, author_name: 'Таблица', created_at: '2026-12-11T10:03:00Z' },
    ])
    expect(r).toMatchObject({ total: 3, called: 2, counts: { going: 1, new: 1, declined: 1 }, todayPeople: 1 })
    expect(r.hunters.map(h => [h.name, h.called, h.total])).toEqual([['Шабо', 1, 2], [null, 1, 1]])
    const html = reportHtml(r, '2026-12-11T20:00')
    expect(html).toContain('Мастермайнд &lt;2027&gt;')
    const text = reportPlain(html)
    expect(text).toContain('Обзвонили 2 из 3 · 67%')
    expect(text).toContain('Без хантера · 1 из 1\n❌ 1')
    expect(text).toContain('ЗА СЕГОДНЯ · 1 чел.\n✈️ Поедут — 1\n\nШабо · 1 чел.\n✈️ 1')
  })

  it('today covers every person worked on, also those only commented', () => {
    const note = (attendee_id: string) => ({ attendee_id, kind: 'note' as const, body: 'x', author_id: 'h1', author_name: 'Шабо', created_at: '2026-12-11T10:00:00Z' })
    const r = buildReport(EVENT, fake.rows('event_attendees') as any, new Map(), [note('a1'), note('a1'), note('a2'), note('a3')])
    expect(r.today).toMatchObject([{ name: 'Шабо', people: 3, counts: { going: 1, new: 1, declined: 1 } }])
    expect(r.todayPeople).toBe(3)
  })

  it('keeps hidden staff out of the hunters and today, but in the totals', () => {
    const r = buildReport(EVENT, fake.rows('event_attendees') as any, new Map([['h1', 'Шабо']]), [{ attendee_id: 'a1', kind: 'note', body: 'едет', author_id: 'h1', author_name: 'Шабо', created_at: '2026-12-11T10:01:00Z' }], ['h1'])
    expect(r).toMatchObject({ total: 3, called: 2, today: [], todayPeople: 0 })
    expect(r.hunters.map(h => h.name)).toEqual([null])
  })

  it('uses the Dushanbe day', () => {
    expect(localNow(new Date('2026-12-11T20:30:00Z'))).toBe('2026-12-12T01:30')
    expect(localDayStart('2026-12-12T01:30')).toBe('2026-12-11T19:00:00.000Z')
  })
})

describe('linking a group', () => {
  it('takes the code once, from the topic where the command was sent', async () => {
    expect((await act(req('finance', { action: 'link' }))).status).toBe(403)
    const { command } = (await (await act(req('admin', { action: 'link' }))).json()).data
    expect(command).toMatch(/^\/report@test_bot /)
    expect(await handleGroupUpdate(group(command, { is_topic_message: true, message_thread_id: 7 }))).toBe(true)
    expect(settings()).toMatchObject({ chat_id: -1001, thread_id: 7, chat_title: 'Штаб', link_code: null })
    expect(calls[0].body).toMatchObject({ chat_id: -1001, message_thread_id: 7 })
    await handleGroupUpdate({ ...group(command), message: { ...group(command).message, chat: { id: -2, type: 'group' } } })
    expect(settings().chat_id).toBe(-1001)
  })

  it('refuses a wrong or old code and stays silent on other messages', async () => {
    await handleGroupUpdate(group('/report@test_bot wrong_code_1'))
    Object.assign(settings(), { link_code: 'old_code_123', link_code_expires_at: '2020-01-01T00:00:00Z' })
    await handleGroupUpdate(group('/report@test_bot old_code_123'))
    expect(settings().chat_id).toBeNull()
    calls.length = 0
    await handleGroupUpdate(group('всем привет'))
    await handleGroupUpdate(group('/report@other_bot old_code_123'))
    expect(calls).toHaveLength(0)
  })

  it('leaves private chats to the usual handler and follows a group that got a new id', async () => {
    expect(await handleGroupUpdate({ update_id: 1, message: { message_id: 1, chat: { id: 5, type: 'private' }, text: '/report x' } })).toBe(false)
    settings().chat_id = -1001
    await handleGroupUpdate(group('', { migrate_to_chat_id: -2002 }))
    expect(settings().chat_id).toBe(-2002)
  })
})

describe('sending', () => {
  it('is for admin and finance, and needs a group', async () => {
    expect((await getReport(req('employee'))).status).toBe(403)
    expect((await act(req('finance', { action: 'send', event_id: 'ev' }))).status).toBe(409)
    settings().chat_id = -1001
    expect((await act(req('finance', { action: 'send', event_id: 'ev' }))).status).toBe(200)
    expect(calls).toHaveLength(1)
    reply = () => ({ ok: false, error_code: 403, description: 'Forbidden: bot was kicked from the supergroup chat' })
    const res = await act(req('admin', { action: 'send', event_id: 'ev' }))
    expect([res.status, (await res.json()).error]).toEqual([502, 'Бота нет в группе. Добавьте его'])
  })

  it('writes to the General topic without its number, which Telegram refuses', async () => {
    Object.assign(settings(), { chat_id: -1001, thread_id: 1 })
    await act(req('admin', { action: 'send', event_id: 'ev' }))
    expect(calls[0].body).not.toHaveProperty('message_thread_id')
  })

  it('goes out once a day after the chosen time, the sales day first, then upcoming events with people', async () => {
    fake.rows('offline_events').push({ id: 'empty', name: 'Пусто', event_date: '2027-01-01', status: 'planned' }, { id: 'past', name: 'Было', event_date: '2026-01-01', status: 'planned' })
    const at = (t: string) => new Date(`2026-12-11T${t}:00+05:00`)
    expect(await sendDaily(at('21:00'))).toMatchObject({ sent: 0 })
    Object.assign(settings(), { chat_id: -1001, daily: true })
    expect(await sendDaily(at('19:50'))).toMatchObject({ skipped: 'early' })
    expect(await sendDaily(at('20:00'))).toEqual({ sent: 2 })
    expect(await sendDaily(at('20:10'))).toMatchObject({ skipped: 'done' })
    expect(calls.map(c => String(c.body.text).split('\n')[0])).toEqual(['📊 <b>Отдел продаж</b>', expect.stringContaining('📞')])
  })

  it('a Sunday without reports brings no sales message', async () => {
    Object.assign(settings(), { chat_id: -1001, daily: true })
    expect(await sendDaily(new Date('2026-12-13T20:00:00+05:00'))).toEqual({ sent: 1 })
    expect(calls[0].body.text).toContain('📞')
  })

  it('tries again when nothing could be sent', async () => {
    Object.assign(settings(), { chat_id: -1001, daily: true, last_sent_on: '2026-12-10' })
    reply = () => ({ ok: false, error_code: 500, description: 'oops' })
    await expect(sendDaily(new Date('2026-12-11T20:00:00+05:00'))).rejects.toThrow()
    expect(settings().last_sent_on).toBe('2026-12-10')
  })

  it('the timer needs its own token', async () => {
    fake.rows('api_tokens').push({ scope: 'leads', token_hash: hashToken('site'), revoked_at: null }, { scope: 'call-report', token_hash: hashToken('timer'), revoked_at: null })
    const t = (token: string) => tick(new Request('http://test/', { method: 'POST', headers: { authorization: `Bearer ${token}` } }))
    expect((await t('site')).status).toBe(401)
    expect((await t('timer')).status).toBe(200)
  })
})
