import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/db', async () => ({ db: (await import('./helpers/fake-db')).fakeAdmin }))
process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'service-key-for-tests'

import { POST as receive } from '@/app/api/leads/route'
import { GET as list } from '@/app/api/crm/leads/route'
import { PATCH as edit } from '@/app/api/crm/leads/[id]/route'
import { hashToken } from '@/lib/api-token'
import { authorize } from '@/lib/auth-policy'
import { SESSION_COOKIE, createSessionToken } from '@/lib/session'
import { fake } from './helpers/fake-db'

const TOKEN = 'gvd_test'
const send = (body: unknown, headers: Record<string, string> = { authorization: `Bearer ${TOKEN}` }) =>
  receive(new Request('http://test/api/leads', { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) }))
const staff = (method: string, name: string, body?: unknown) =>
  new Request('http://test/x', { method, headers: { cookie: `${SESSION_COOKIE}=${createSessionToken({ id: `u-${name}`, role: 'employee', full_name: name })}` }, body: body ? JSON.stringify(body) : undefined })
const LEAD = { name: ' Алина ', phone: '+992 90 111-22-33', description: 'Хочу на мастермайнд' }

beforeEach(() => {
  fake.reset()
  fake.rows('api_tokens').push({ scope: 'leads', token_hash: hashToken(TOKEN), revoked_at: null })
  fake.rows('app_users').push({ id: 'u-Шабо', crm_access: true }, { id: 'u-Без', crm_access: false })
})

describe('POST /api/leads', () => {
  it('is open without a session, unlike the CRM list', () => {
    expect(authorize(null, 'POST', '/api/leads', new URLSearchParams()).ok).toBe(true)
    expect(authorize(null, 'GET', '/api/crm/leads', new URLSearchParams()).ok).toBe(false)
  })

  it('refuses a missing, wrong, revoked or differently scoped token', async () => {
    expect((await send(LEAD, {})).status).toBe(401)
    expect((await send(LEAD, { authorization: 'Bearer nope' })).status).toBe(401)
    fake.rows('api_tokens')[0].revoked_at = '2026-12-01'
    expect((await send(LEAD)).status).toBe(401)
    Object.assign(fake.rows('api_tokens')[0], { revoked_at: null, scope: 'other' })
    expect((await send(LEAD)).status).toBe(401)
    expect(fake.rows('site_leads')).toHaveLength(0)
  })

  it('saves a new request and ignores fields it does not know', async () => {
    const res = await send({ ...LEAD, status: 'done', id: 'x' })
    expect(res.status).toBe(201)
    expect(fake.rows('site_leads')).toEqual([expect.objectContaining({ name: 'Алина', phone: LEAD.phone, description: LEAD.description, status: 'new' })])
    expect((await res.json()).id).toBe(fake.rows('site_leads')[0].id)
    expect(fake.rows('site_leads')[0].id).not.toBe('x')
  })

  it('does not double a retried request, but keeps a different one from the same phone', async () => {
    await send(LEAD)
    const again = await send(LEAD)
    expect([again.status, (await again.json()).duplicate]).toEqual([200, true])
    expect((await send({ ...LEAD, description: 'Другой вопрос' })).status).toBe(201)
    expect(fake.rows('site_leads')).toHaveLength(2)
  })

  it('names the wrong fields, and answers 400 to something that is not JSON', async () => {
    const bad = await send({ phone: '123' })
    expect(bad.status).toBe(422)
    expect(Object.keys((await bad.json()).fields)).toEqual(['name', 'phone'])
    expect((await send('не json')).status).toBe(400)
  })
})

describe('/api/crm/leads', () => {
  const ctx = (id: string) => ({ params: Promise.resolve({ id }) })

  it('needs «Доступ к CRM»', async () => {
    await send(LEAD)
    expect((await list(staff('GET', 'Без'))).status).toBe(403)
    expect((await edit(staff('PATCH', 'Без', { status: 'work' }), ctx(fake.rows('site_leads')[0].id))).status).toBe(403)
  })

  it('finds the client with the same phone', async () => {
    fake.rows('participants').push({ id: 'p1', name: 'Алина К.', phone: '901112233' })
    await send(LEAD)
    expect((await (await list(staff('GET', 'Шабо'))).json()).data[0].client).toEqual({ id: 'p1', name: 'Алина К.' })
  })

  it('remembers who took the request and frees it when put back', async () => {
    await send(LEAD)
    const id = fake.rows('site_leads')[0].id
    await edit(staff('PATCH', 'Шабо', { status: 'work', note: 'перезвонить' }), ctx(id))
    expect(fake.rows('site_leads')[0]).toMatchObject({ status: 'work', note: 'перезвонить', handled_by: 'u-Шабо', handled_by_name: 'Шабо' })
    await edit(staff('PATCH', 'Шабо', { status: 'new' }), ctx(id))
    expect(fake.rows('site_leads')[0]).toMatchObject({ status: 'new', handled_by: null, handled_by_name: null })
    expect((await edit(staff('PATCH', 'Шабо', { status: 'чужой' }), ctx(id))).status).toBe(400)
  })
})
