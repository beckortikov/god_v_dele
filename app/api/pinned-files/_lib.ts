/** Server-only helpers for the pinned-files routes (and the profile, which shows the files). */
import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { sessionOf } from '@/lib/api-auth'
import { MAX_PINNED_BYTES, PINNED_BUCKET, PINNED_FOLDER, PINNED_TYPES, PinnedInputError, isPinnedFor, type PinnedFile, type ProfilePinnedFile } from '@/lib/pinned-files'
import { isReportKey } from '@/lib/report-files'
import { isUuid } from '@/app/api/sprints/_lib/store'
import { contentTypeOf, inlineDisposition, isIosDevice } from '@/app/api/lessons/_lib'

export const PINNED = 'profile_pinned_files'

type PgError = { code?: string; message?: string } | null

export class PinnedMigrationError extends Error {}
export class PinnedBadRequest extends Error {}
export class PinnedNotFound extends Error {}

/** True when migration 036 is not applied (the table is missing). */
export function isMissingPinned(error: PgError) {
  if (!error) return false
  const msg = (error.message || '').toLowerCase()
  if (!msg.includes(PINNED)) return false
  return error.code === '42P01' || error.code === 'PGRST205' || msg.includes('does not exist') || msg.includes('could not find the table')
}

export function checkPinned(error: PgError) {
  if (!error) return
  if (isMissingPinned(error)) throw new PinnedMigrationError()
  throw new Error(error.message || 'Database error')
}

export function pinnedError(e: unknown, context: string) {
  if (e instanceof PinnedMigrationError) {
    return NextResponse.json(
      { error: 'pinned_migration_required', message: 'Закреплённые файлы ещё не подключены. Примените миграцию migrations/036_profile_pinned_files.sql.' },
      { status: 503 }
    )
  }
  if (e instanceof PinnedInputError || e instanceof PinnedBadRequest) return NextResponse.json({ error: e.message }, { status: 400 })
  if (e instanceof PinnedNotFound) return NextResponse.json({ error: e.message }, { status: 404 })
  console.error(`[pinned-files] ${context}:`, e)
  return NextResponse.json({ error: (e as Error)?.message || 'Internal Server Error' }, { status: 500 })
}

/** Who pins files: the people who run participants' profiles. */
export const PINNED_STAFF = ['admin', 'wheels_manager'] as const
export const isPinnedStaff = (req: Request) => (PINNED_STAFF as readonly string[]).includes(sessionOf(req)?.role ?? '')

export const requireUuid = (v: unknown, field: string): string => {
  if (!isUuid(v)) throw new PinnedBadRequest(`${field}: нужен UUID`)
  return v
}

export const objectPath = (key: string) => `${PINNED_FOLDER}/${key}`

/** A card as the curators' page gets it: no storage key. */
export function publicPinned(row: Record<string, any>): PinnedFile {
  return {
    id: row.id,
    title: row.title,
    description: row.description ?? null,
    file_name: row.file_name,
    file_size: row.file_size == null ? null : Number(row.file_size),
    program_id: row.program_id ?? null,
    group_id: row.group_id ?? null,
    created_at: row.created_at,
  }
}

/** Oldest first: the order they were pinned in. */
export async function listPinned(): Promise<Record<string, any>[]> {
  const { data, error } = await db.from(PINNED).select('*').order('created_at')
  checkPinned(error)
  return data ?? []
}

export async function getPinned(id: string): Promise<Record<string, any>> {
  const { data, error } = await db.from(PINNED).select('*').eq('id', id).maybeSingle()
  checkPinned(error)
  if (!data) throw new PinnedNotFound('Файл не найден')
  return data
}

/** The program must exist, and the group must belong to it. */
export async function assertAudience(programId: string | null | undefined, groupId: string | null | undefined) {
  if (!programId) return
  const { data: program, error } = await db.from('programs').select('id').eq('id', programId).maybeSingle()
  if (error) throw new Error(error.message)
  if (!program) throw new PinnedNotFound('Поток не найден')
  if (!groupId) return
  const { data: group, error: gErr } = await db.from('participant_groups').select('id, program_id').eq('id', groupId).maybeSingle()
  if (gErr) throw new PinnedBadRequest('Группы ещё не подключены')
  if (!group || group.program_id !== programId) throw new PinnedNotFound('Группа не найдена в этом потоке')
}

let bucketReady = false

/** The bucket is private; it is created on first use so no setup step is needed. */
export async function ensurePinnedBucket() {
  if (bucketReady) return
  const { data } = await db.storage.getBucket(PINNED_BUCKET)
  if (!data) {
    const { error } = await db.storage.createBucket(PINNED_BUCKET, {
      public: false,
      fileSizeLimit: MAX_PINNED_BYTES,
      allowedMimeTypes: Object.keys(PINNED_TYPES),
    })
    if (error && !/already exists|duplicate/i.test(error.message)) throw new Error(`Хранилище файлов недоступно: ${error.message}`)
  }
  bucketReady = true
}

/**
 * The files this participant sees in the profile: pinned for everyone, for their program or for
 * their group. Before migration 036 there are none — the profile just has no such block.
 */
export async function pinnedRowsFor(participantId: string): Promise<Record<string, any>[]> {
  const { data: rows, error } = await db.from(PINNED).select('*').order('created_at')
  if (isMissingPinned(error)) return []
  checkPinned(error)
  if (!rows?.length) return []
  // select('*'): group_id comes with migration 018, and the query must not fail without it
  const { data: participant, error: pErr } = await db.from('participants').select('*').eq('id', participantId).maybeSingle()
  if (pErr) throw new Error(pErr.message)
  if (!participant) return []
  return rows.filter(r => isPinnedFor(r as { program_id: string | null; group_id: string | null }, participant))
}

export const profilePinned = (row: Record<string, any>): ProfilePinnedFile => {
  const { id, title, description, file_name, file_size } = publicPinned(row)
  return { id, title, description, file_name, file_size }
}

/**
 * Answers with the file itself: a redirect to a signed link that works for a minute, so the
 * sign-in and the audience are checked on every opening. On an iPhone the file is passed through
 * inline, because an attachment opens there as a blank page (the same as lesson materials).
 */
export async function servePinned(req: Request, row: Record<string, any>): Promise<Response> {
  if (!isReportKey(row.file_key)) throw new PinnedNotFound('Файл не найден')
  await ensurePinnedBucket()
  const { data, error } = await db.storage.from(PINNED_BUCKET).createSignedUrl(objectPath(row.file_key), 60, { download: row.file_name })
  if (error || !data) throw new PinnedNotFound('Файл не найден в хранилище')
  if (isIosDevice(req)) {
    try {
      const file = await fetch(data.signedUrl)
      if (file.ok && file.body) {
        const headers: Record<string, string> = { 'Content-Type': contentTypeOf(row.file_key), 'Content-Disposition': inlineDisposition(row.file_name), 'Cache-Control': 'private, no-store' }
        const length = file.headers.get('content-length')
        if (length) headers['Content-Length'] = length
        return new Response(file.body, { headers })
      }
    } catch {
      // fall back to the plain link below
    }
  }
  return NextResponse.redirect(data.signedUrl, 302)
}
