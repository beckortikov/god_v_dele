import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/db', async () => ({ db: (await import('./helpers/fake-db')).fakeAdmin }))
process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'service-key-for-tests'

import { POST as createUser } from '@/app/api/admin/users/route'
import { PUT as updateUser } from '@/app/api/admin/users/[id]/route'
import { SESSION_COOKIE, createSessionToken } from '@/lib/session'
import { fake } from './helpers/fake-db'

const cookie = `${SESSION_COOKIE}=${createSessionToken({ id: 'u-admin', role: 'admin', full_name: 'Админ' })}`
const req = (method: string, body: unknown) => new Request('http://test/x', { method, headers: { 'Content-Type': 'application/json', cookie }, body: JSON.stringify(body) })
const ctx = (id: string) => ({ params: Promise.resolve({ id }) })

beforeEach(() => {
  fake.reset()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  fake.rows('employees').push({ id: 'emp-j', first_name: 'Джахонгир', last_name: 'Абдуллоев' }, { id: 'emp-n', first_name: 'Насиба', last_name: 'Наджмудинова' })
  fake.rows('app_users').push(
    { id: 'u-j', username: 'jahongir', role: 'manager', full_name: 'Джахонгир Абдуллоев', employee_id: 'emp-j' },
    { id: 'u-n', username: 'nasiba', role: 'employee', full_name: 'Насиба', employee_id: null },
    { id: 'u-old', username: 'old', role: 'employee', full_name: 'Старый', employee_id: 'emp-j' }
  )
})

describe('one employee card — one sign-in', () => {
  it('refuses linking a sign-in to a card another sign-in has', async () => {
    const res = await updateUser(req('PUT', { employee_id: 'emp-j', full_name: 'Джахонгир Абдуллоев' }), ctx('u-n'))
    expect(res.status).toBe(409)
    expect((await res.json()).error).toContain('«jahongir»')
    expect(fake.rows('app_users')[1]).toMatchObject({ employee_id: null, full_name: 'Насиба' })

    expect((await updateUser(req('PUT', { employee_id: 'emp-n', full_name: 'Насиба Наджмудинова' }), ctx('u-n'))).status).toBe(200)
    expect(fake.rows('app_users')[1]).toMatchObject({ employee_id: 'emp-n' })
  })

  it('refuses a new sign-in on a taken card, and leaves old links editable', async () => {
    expect((await createUser(req('POST', { username: 'x', password: 'Secret2345', role: 'employee', employee_id: 'emp-n' }))).status).toBe(200)
    expect((await createUser(req('POST', { username: 'y', password: 'Secret2345', role: 'employee', employee_id: 'emp-n' }))).status).toBe(409)
    // an existing double link is not blocked when the card does not change
    expect((await updateUser(req('PUT', { employee_id: 'emp-j', full_name: 'Старый Ко' }), ctx('u-old'))).status).toBe(200)
  })
})
