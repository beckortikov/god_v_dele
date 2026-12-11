/**
 * Files the school pins in participants' profiles (templates, checklists, materials).
 * A file is for everyone, for one program, or for one group of a program. Curators manage
 * them on the «Файлы участникам» page; a participant sees theirs in «Мой профиль».
 * The files live in a private Storage bucket under `files/<key>`; the table keeps the card.
 */
import { ALLOWED_TYPES } from '@/lib/report-files'

export const PINNED_BUCKET = 'profile-pinned'
export const PINNED_FOLDER = 'files'
export const MAX_PINNED = 30
export const MAX_PINNED_BYTES = 50 * 1024 * 1024
export const PINNED_TYPES = ALLOWED_TYPES
export const PINNED_ACCEPT_ATTR = [...Object.keys(ALLOWED_TYPES), '.heic', '.xlsx', '.xls', '.docx', '.doc', '.pptx', '.ppt'].join(',')

export const TITLE_LIMIT = 150
export const DESCRIPTION_LIMIT = 300

/** A pinned file as the curators' page gets it: with its audience, without the storage key. */
export interface PinnedFile {
  id: string
  title: string
  description: string | null
  file_name: string
  file_size: number | null
  /** null: every participant. */
  program_id: string | null
  /** null: the whole program (or everyone, when program_id is null too). */
  group_id: string | null
  created_at: string
}

/** What the profile shows: no audience, the participant sees only their own files anyway. */
export type ProfilePinnedFile = Pick<PinnedFile, 'id' | 'title' | 'description' | 'file_name' | 'file_size'>

export interface PinnedAudience {
  program_id: string | null
  group_id: string | null
}

export class PinnedInputError extends Error {}

/** Returns the reason an upload is refused, or null. */
export function pinnedProblem(file: { name?: unknown; size?: unknown; type?: unknown }, existing: number): string | null {
  if (typeof file.name !== 'string' || !file.name.trim()) return 'У файла нет имени'
  if (typeof file.type !== 'string' || !(file.type in PINNED_TYPES)) return 'Такой тип файла не принимаем. Подойдут таблицы Excel, документы Word, презентации, PDF, фото и текст'
  if (typeof file.size !== 'number' || !Number.isFinite(file.size) || file.size <= 0) return 'Файл пустой'
  if (file.size > MAX_PINNED_BYTES) return `Файл больше ${MAX_PINNED_BYTES / 1024 / 1024} МБ`
  if (existing >= MAX_PINNED) return `Закрепить можно до ${MAX_PINNED} файлов. Уберите лишние`
  return null
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const optionalId = (v: unknown, field: string): string | null => {
  if (v === null || v === undefined || v === '') return null
  if (typeof v !== 'string' || !UUID_RE.test(v)) throw new PinnedInputError(`${field}: нужен UUID`)
  return v
}

export interface PinnedMeta {
  title?: string
  description?: string | null
  program_id?: string | null
  group_id?: string | null
}

/**
 * The editable part of a card: the title, the description and who sees the file.
 * Only the fields present in the body are returned, so a PATCH changes what was sent;
 * the audience always travels whole (a group makes no sense without its program).
 */
export function parsePinnedMeta(body: unknown): PinnedMeta {
  if (!body || typeof body !== 'object') throw new PinnedInputError('Нечего сохранять')
  const b = body as Record<string, unknown>
  const out: PinnedMeta = {}
  if ('title' in b) {
    if (typeof b.title !== 'string' || !b.title.trim()) throw new PinnedInputError('Напишите название файла')
    out.title = b.title.trim().slice(0, TITLE_LIMIT)
  }
  if ('description' in b) {
    if (b.description !== null && typeof b.description !== 'string') throw new PinnedInputError('Описание: нужен текст')
    out.description = (b.description ?? '').trim().slice(0, DESCRIPTION_LIMIT) || null
  }
  if ('program_id' in b || 'group_id' in b) {
    out.program_id = optionalId(b.program_id, 'program_id')
    out.group_id = optionalId(b.group_id, 'group_id')
    if (out.group_id && !out.program_id) throw new PinnedInputError('Чтобы выбрать группу, выберите её поток')
  }
  return out
}

/** Does a participant of this program and group see the file? */
export function isPinnedFor(file: PinnedAudience, participant: { program_id?: string | null; group_id?: string | null }): boolean {
  if (!file.program_id) return true
  if (file.program_id !== (participant.program_id ?? null)) return false
  return !file.group_id || file.group_id === (participant.group_id ?? null)
}

/** «Все участники», «Поток 5» or «Поток 5 · Группа А». */
export function audienceLabel(file: PinnedAudience, programs: { id: string; name: string }[], groups: { id: string; name: string }[]): string {
  if (!file.program_id) return 'Все участники'
  const program = programs.find(p => p.id === file.program_id)?.name ?? 'Поток'
  if (!file.group_id) return program
  return `${program} · ${groups.find(g => g.id === file.group_id)?.name ?? 'группа'}`
}
