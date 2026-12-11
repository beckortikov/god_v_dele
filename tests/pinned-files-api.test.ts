import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/db', async () => ({ db: (await import('./helpers/fake-db')).fakeAdmin }))
process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'service-key-for-tests'

import { GET as list, POST as add } from '@/app/api/pinned-files/route'
import { POST as prepare } from '@/app/api/pinned-files/prepare/route'
import { DELETE as remove, PATCH as patch } from '@/app/api/pinned-files/[id]/route'
import { GET as profilePinned } from '@/app/api/participant-profile/pinned/route'
import { GET as profile } from '@/app/api/participant-profile/route'
import { authorize } from '@/lib/auth-policy'
import { MAX_PINNED, PINNED_BUCKET, audienceLabel, isPinnedFor, parsePinnedMeta, pinnedProblem } from '@/lib/pinned-files'
import { encodeKey } from '@/lib/report-files'
import { SESSION_COOKIE, createSessionToken, type Role } from '@/lib/session'
import { fake } from './helpers/fake-db'

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const PROGRAM_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const PROGRAM_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const GROUP_A1 = 'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1'
const GROUP_A2 = 'a2a2a2a2-a2a2-4a2a-8a2a-a2a2a2a2a2a2'
const P_A1 = '11111111-1111-4111-8111-111111111111' // program A, group A1
const P_A2 = '22222222-2222-4222-8222-222222222222' // program A, group A2
const P_B = '33333333-3333-4333-8333-333333333333' // program B, no group

const who = (role: string, pid?: string) => `${SESSION_COOKIE}=${createSessionToken({ id: `u-${role}`, role, participant_id: pid ?? null, full_name: role })}`
const req = (url: string, role?: string, opts: { pid?: string; body?: unknown; method?: string; agent?: string } = {}) =>
  new Request(`http://test${url}`, {
    method: opts.method ?? (opts.body === undefined ? 'GET' : 'POST'),
    headers: { 'Content-Type': 'application/json', ...(role ? { cookie: who(role, opts.pid) } : {}), ...(opts.agent ? { 'user-agent': opts.agent } : {}) },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  })
const ctx = (id: string) => ({ params: Promise.resolve({ id }) })
const objects = () => fake.buckets.get(PINNED_BUCKET)!

/** Uploads «a file» the way the page does: prepare, put it into storage, register. */
async function pin(name: string, meta: Record<string, unknown> = {}, role = 'admin') {
  const prep = await prepare(req('/api/pinned-files/prepare', role, { body: { name, size: 1234, type: XLSX } }))
  expect(prep.status).toBe(201)
  const { key } = (await prep.json()).data
  objects().set(`files/${key}`, 1234)
  const res = await add(req('/api/pinned-files', role, { body: { key, name, size: 1234, ...meta } }))
  return { res, key, data: res.status === 201 ? (await res.clone().json()).data : null }
}

beforeEach(() => {
  fake.reset()
  // The routes remember once they have created a bucket (per process), so tests start with them in place
  fake.buckets.set(PINNED_BUCKET, new Map())
  fake.buckets.set('participant-docs', new Map())
  fake.rows('programs').push({ id: PROGRAM_A, name: 'Поток А' }, { id: PROGRAM_B, name: 'Поток Б' })
  fake.rows('participant_groups').push({ id: GROUP_A1, name: 'Группа 1', program_id: PROGRAM_A }, { id: GROUP_A2, name: 'Группа 2', program_id: PROGRAM_A })
  fake.rows('participants').push(
    { id: P_A1, name: 'Алиев Ахмад', phone: null, email: null, program_id: PROGRAM_A, group_id: GROUP_A1 },
    { id: P_A2, name: 'Бобоева Мадина', phone: null, email: null, program_id: PROGRAM_A, group_id: GROUP_A2 },
    { id: P_B, name: 'Каримов Далер', phone: null, email: null, program_id: PROGRAM_B, group_id: null }
  )
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('the rules in lib/pinned-files', () => {
  it('says who sees a file', () => {
    const a1 = { program_id: PROGRAM_A, group_id: GROUP_A1 }
    expect(isPinnedFor({ program_id: null, group_id: null }, a1)).toBe(true)
    expect(isPinnedFor({ program_id: null, group_id: null }, {})).toBe(true)
    expect(isPinnedFor({ program_id: PROGRAM_A, group_id: null }, a1)).toBe(true)
    expect(isPinnedFor({ program_id: PROGRAM_B, group_id: null }, a1)).toBe(false)
    expect(isPinnedFor({ program_id: PROGRAM_A, group_id: GROUP_A1 }, a1)).toBe(true)
    expect(isPinnedFor({ program_id: PROGRAM_A, group_id: GROUP_A2 }, a1)).toBe(false)
    expect(isPinnedFor({ program_id: PROGRAM_A, group_id: GROUP_A1 }, { program_id: PROGRAM_A })).toBe(false)
  })

  it('names the audience', () => {
    const programs = [{ id: PROGRAM_A, name: 'Поток А' }]
    const groups = [{ id: GROUP_A1, name: 'Группа 1' }]
    expect(audienceLabel({ program_id: null, group_id: null }, programs, groups)).toBe('Все участники')
    expect(audienceLabel({ program_id: PROGRAM_A, group_id: null }, programs, groups)).toBe('Поток А')
    expect(audienceLabel({ program_id: PROGRAM_A, group_id: GROUP_A1 }, programs, groups)).toBe('Поток А · Группа 1')
  })

  it('checks the card and the file', () => {
    expect(parsePinnedMeta({ title: '  План  ', description: '  ', program_id: '', group_id: null })).toEqual({ title: 'План', description: null, program_id: null, group_id: null })
    expect(parsePinnedMeta({ title: 'Только имя' })).toEqual({ title: 'Только имя' })
    expect(() => parsePinnedMeta({ title: '   ' })).toThrow()
    expect(() => parsePinnedMeta({ group_id: GROUP_A1 })).toThrow(/поток/)
    expect(() => parsePinnedMeta({ program_id: 'nope' })).toThrow()
    expect(pinnedProblem({ name: 'a.xlsx', size: 10, type: XLSX }, 0)).toBeNull()
    expect(pinnedProblem({ name: 'a.exe', size: 10, type: 'application/x-msdownload' }, 0)).toMatch(/тип/)
    expect(pinnedProblem({ name: 'a.xlsx', size: 60 * 1024 * 1024, type: XLSX }, 0)).toMatch(/50 МБ/)
    expect(pinnedProblem({ name: 'a.xlsx', size: 10, type: XLSX }, MAX_PINNED)).toMatch(/до 30/)
  })
})

describe('pinning a file', () => {
  it('uploads through a signed link, then registers the card for everyone', async () => {
    const { res, data, key } = await pin('План лидов, продаж, прибыли (шаблон).xlsx', { description: ' Годовой план ' })
    expect(res.status).toBe(201)
    expect(key).toMatch(/^\d+__[A-Za-z0-9_-]+\.xlsx$/)
    // the title comes from the file name; the storage key never leaves the server
    expect(data).toMatchObject({ title: 'План лидов, продаж, прибыли (шаблон)', description: 'Годовой план', file_name: 'План лидов, продаж, прибыли (шаблон).xlsx', file_size: 1234, program_id: null, group_id: null })
    expect(data.file_key).toBeUndefined()
    expect(fake.rows('profile_pinned_files')[0]).toMatchObject({ file_key: key, created_by: 'admin' })

    const all = (await (await list(req('/api/pinned-files', 'wheels_manager'))).json()).data
    expect(all.files).toHaveLength(1)
    expect(all.programs.map((p: { name: string }) => p.name)).toEqual(['Поток А', 'Поток Б'])
    expect(all.groups).toHaveLength(2)
  })

  it('refuses a file that never reached storage, a wrong key and a wrong audience', async () => {
    const key = encodeKey('a.xlsx', XLSX)
    expect((await add(req('/api/pinned-files', 'admin', { body: { key, name: 'a.xlsx' } }))).status).toBe(400)
    expect((await add(req('/api/pinned-files', 'admin', { body: { key: '../../etc/passwd', name: 'a.xlsx' } }))).status).toBe(400)
    objects().set(`files/${key}`, 5)
    expect((await add(req('/api/pinned-files', 'admin', { body: { key, name: 'a.xlsx', program_id: PROGRAM_B, group_id: GROUP_A1 } }))).status).toBe(404)
    expect((await add(req('/api/pinned-files', 'admin', { body: { key, name: 'a.xlsx', group_id: GROUP_A1 } }))).status).toBe(400)
    expect((await add(req('/api/pinned-files', 'admin', { body: { key, name: 'a.xlsx', program_id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc' } }))).status).toBe(404)
    expect(fake.rows('profile_pinned_files')).toHaveLength(0)
  })

  it('refuses a bad file before any upload and stops at the limit', async () => {
    expect((await prepare(req('/api/pinned-files/prepare', 'admin', { body: { name: 'virus.exe', size: 10, type: 'application/x-msdownload' } }))).status).toBe(400)
    for (let i = 0; i < MAX_PINNED; i++) fake.rows('profile_pinned_files').push({ id: crypto.randomUUID(), title: `f${i}`, file_key: `k${i}`, file_name: 'x.xlsx' })
    expect((await prepare(req('/api/pinned-files/prepare', 'admin', { body: { name: 'a.xlsx', size: 10, type: XLSX } }))).status).toBe(400)
  })

  it('is for admin and wheels_manager only', async () => {
    for (const role of ['participant', 'manager', 'finance', 'employee']) {
      expect((await list(req('/api/pinned-files', role))).status).toBe(403)
      expect((await prepare(req('/api/pinned-files/prepare', role, { body: { name: 'a.xlsx', size: 10, type: XLSX } }))).status).toBe(403)
      expect((await add(req('/api/pinned-files', role, { body: {} }))).status).toBe(403)
    }
    expect((await list(req('/api/pinned-files'))).status).toBe(403)
    const allowed = (role: Role, method: string, url: string) => authorize({ uid: 'u', role, eid: null, pid: role === 'participant' ? P_A1 : null }, method, url, new URLSearchParams()).ok
    expect(allowed('wheels_manager', 'POST', '/api/pinned-files/prepare')).toBe(true)
    expect(allowed('admin', 'DELETE', '/api/pinned-files/x')).toBe(true)
    for (const role of ['participant', 'manager', 'finance', 'employee'] as Role[]) {
      expect(allowed(role, 'GET', '/api/pinned-files')).toBe(false)
      expect(allowed(role, 'POST', '/api/pinned-files')).toBe(false)
    }
  })
})

describe('changing and removing', () => {
  it('renames, narrows to a group and widens back to everyone', async () => {
    const { data } = await pin('Шаблон.xlsx')
    const url = `/api/pinned-files/${data.id}`
    let res = await patch(req(url, 'wheels_manager', { method: 'PATCH', body: { title: 'Новый шаблон', program_id: PROGRAM_A, group_id: GROUP_A1 } }), ctx(data.id))
    expect(res.status).toBe(200)
    expect((await res.json()).data).toMatchObject({ title: 'Новый шаблон', program_id: PROGRAM_A, group_id: GROUP_A1, file_name: 'Шаблон.xlsx' })

    // only the description: the audience stays
    res = await patch(req(url, 'admin', { method: 'PATCH', body: { description: 'Для первой группы' } }), ctx(data.id))
    expect((await res.json()).data).toMatchObject({ description: 'Для первой группы', group_id: GROUP_A1 })

    res = await patch(req(url, 'admin', { method: 'PATCH', body: { program_id: null, group_id: null } }), ctx(data.id))
    expect((await res.json()).data).toMatchObject({ program_id: null, group_id: null, title: 'Новый шаблон' })
  })

  it('refuses nonsense', async () => {
    const { data } = await pin('Шаблон.xlsx')
    const url = `/api/pinned-files/${data.id}`
    expect((await patch(req(url, 'admin', { method: 'PATCH', body: {} }), ctx(data.id))).status).toBe(400)
    expect((await patch(req(url, 'admin', { method: 'PATCH', body: { title: '' } }), ctx(data.id))).status).toBe(400)
    expect((await patch(req(url, 'admin', { method: 'PATCH', body: { program_id: PROGRAM_B, group_id: GROUP_A1 } }), ctx(data.id))).status).toBe(404)
    expect((await patch(req(url, 'manager', { method: 'PATCH', body: { title: 'x' } }), ctx(data.id))).status).toBe(403)
    expect((await patch(req('/api/pinned-files/nope', 'admin', { method: 'PATCH', body: { title: 'x' } }), ctx('nope'))).status).toBe(400)
    const ghost = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
    expect((await patch(req(`/api/pinned-files/${ghost}`, 'admin', { method: 'PATCH', body: { title: 'x' } }), ctx(ghost))).status).toBe(404)
    // a key cannot be swapped through the card
    await patch(req(url, 'admin', { method: 'PATCH', body: { title: 'x', file_key: 'other', file_name: 'other.exe' } }), ctx(data.id))
    expect(fake.rows('profile_pinned_files')[0]).toMatchObject({ file_name: 'Шаблон.xlsx' })
    expect(fake.rows('profile_pinned_files')[0].file_key).not.toBe('other')
  })

  it('removes the card together with the file', async () => {
    const { data, key } = await pin('Шаблон.xlsx')
    expect(objects().has(`files/${key}`)).toBe(true)
    expect((await remove(req(`/api/pinned-files/${data.id}`, 'participant', { method: 'DELETE', pid: P_A1 }), ctx(data.id))).status).toBe(403)
    expect((await remove(req(`/api/pinned-files/${data.id}`, 'admin', { method: 'DELETE' }), ctx(data.id))).status).toBe(200)
    expect(fake.rows('profile_pinned_files')).toHaveLength(0)
    expect(objects().has(`files/${key}`)).toBe(false)
    expect((await remove(req(`/api/pinned-files/${data.id}`, 'admin', { method: 'DELETE' }), ctx(data.id))).status).toBe(404)
  })
})

describe('what a participant gets', () => {
  const pinned = async (pid: string, role = 'participant', as = pid) => {
    const res = await profilePinned(req(`/api/participant-profile/pinned?participant_id=${pid}`, role, { pid: role === 'participant' ? as : undefined }))
    return res.status === 200 ? ((await res.json()).data as { title: string }[]).map(f => f.title) : res.status
  }

  it('shows files for everyone, for their program and for their group — and nobody else\'s', async () => {
    await pin('Всем.xlsx')
    await pin('Поток А.xlsx', { program_id: PROGRAM_A })
    await pin('Группа 1.xlsx', { program_id: PROGRAM_A, group_id: GROUP_A1 })
    await pin('Поток Б.xlsx', { program_id: PROGRAM_B })

    expect(await pinned(P_A1)).toEqual(['Всем', 'Поток А', 'Группа 1'])
    expect(await pinned(P_A2)).toEqual(['Всем', 'Поток А'])
    expect(await pinned(P_B)).toEqual(['Всем', 'Поток Б'])
    // staff opening a participant's profile see what that participant sees
    expect(await pinned(P_A2, 'admin')).toEqual(['Всем', 'Поток А'])
    expect(await pinned(P_A1, 'wheels_manager')).toEqual(['Всем', 'Поток А', 'Группа 1'])
    // another participant's list, other roles and no sign-in are refused
    expect(await pinned(P_A1, 'participant', P_B)).toBe(403)
    expect(await pinned(P_A1, 'manager')).toBe(403)
    expect((await profilePinned(req(`/api/participant-profile/pinned?participant_id=${P_A1}`))).status).toBe(403)

    // the same list rides along with the profile, without storage keys
    const data = (await (await profile(req(`/api/participant-profile?participant_id=${P_A1}`, 'participant', { pid: P_A1 }))).json()).data
    expect(data.pinned.map((f: { title: string }) => f.title)).toEqual(['Всем', 'Поток А', 'Группа 1'])
    expect(JSON.stringify(data.pinned)).not.toContain('file_key')
    expect(Object.keys(data.pinned[0]).sort()).toEqual(['description', 'file_name', 'file_size', 'id', 'title'])
  })

  it('downloads only a file pinned for that participant', async () => {
    const everyone = await pin('Всем.xlsx')
    const groupOnly = await pin('Группа 1.xlsx', { program_id: PROGRAM_A, group_id: GROUP_A1 })
    const url = (pid: string, id: string) => `/api/participant-profile/pinned?participant_id=${pid}&download=${id}`

    const ok = await profilePinned(req(url(P_B, everyone.data.id), 'participant', { pid: P_B }))
    expect(ok.status).toBe(302)
    const link = new URL(ok.headers.get('location')!)
    expect(link.pathname).toBe(`/${PINNED_BUCKET}/files/${everyone.key}`)
    expect(link.searchParams.get('download')).toBe('Всем.xlsx')

    expect((await profilePinned(req(url(P_A1, groupOnly.data.id), 'participant', { pid: P_A1 }))).status).toBe(302)
    // not their group: the file does not exist for them, even with its id in hand
    expect((await profilePinned(req(url(P_B, groupOnly.data.id), 'participant', { pid: P_B }))).status).toBe(404)
    expect((await profilePinned(req(url(P_A2, groupOnly.data.id), 'participant', { pid: P_A2 }))).status).toBe(404)
    // and asking through someone else's profile is refused outright
    expect((await profilePinned(req(url(P_A1, groupOnly.data.id), 'participant', { pid: P_B }))).status).toBe(403)
    expect((await profilePinned(req(url(P_A1, 'nope'), 'participant', { pid: P_A1 }))).status).toBe(400)
  })

  it('lets a curator download any pinned file from the page', async () => {
    const { data, key } = await pin('Группа 1.xlsx', { program_id: PROGRAM_A, group_id: GROUP_A1 })
    const res = await list(req(`/api/pinned-files?download=${data.id}`, 'wheels_manager'))
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toContain(`/files/${key}`)
    expect((await list(req(`/api/pinned-files?download=${data.id}`, 'participant', { pid: P_A1 }))).status).toBe(403)
    // the card is there but the object is gone
    objects().clear()
    expect((await list(req(`/api/pinned-files?download=${data.id}`, 'admin'))).status).toBe(404)
  })
})

describe('before migration 036', () => {
  const missing = { code: '42P01', message: 'relation "profile_pinned_files" does not exist' }

  it('the page is told to apply it, and the profile simply has no files', async () => {
    fake.missing.set('profile_pinned_files', missing)
    const res = await list(req('/api/pinned-files', 'admin'))
    expect(res.status).toBe(503)
    expect((await res.json()).error).toBe('pinned_migration_required')
    expect((await prepare(req('/api/pinned-files/prepare', 'admin', { body: { name: 'a.xlsx', size: 10, type: XLSX } }))).status).toBe(503)

    const own = await profile(req(`/api/participant-profile?participant_id=${P_A1}`, 'participant', { pid: P_A1 }))
    expect(own.status).toBe(200)
    expect((await own.json()).data.pinned).toEqual([])
    const only = await profilePinned(req(`/api/participant-profile/pinned?participant_id=${P_A1}`, 'participant', { pid: P_A1 }))
    expect(only.status).toBe(200)
    expect((await only.json()).data).toEqual([])
  })

  it('trouble with pinned files never hides the profile', async () => {
    fake.missing.set('profile_pinned_files', { code: 'XX000', message: 'profile_pinned_files: connection lost' })
    const own = await profile(req(`/api/participant-profile?participant_id=${P_A1}`, 'participant', { pid: P_A1 }))
    expect(own.status).toBe(200)
    expect((await own.json()).data).toMatchObject({ pinned: [], participant: { name: 'Алиев Ахмад' } })
  })
})
