import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { getActor, logAudit } from '@/lib/audit'
import { forbidden } from '@/lib/api-auth'
import { MAX_PINNED, PINNED_BUCKET, PINNED_FOLDER, parsePinnedMeta, type PinnedFile } from '@/lib/pinned-files'
import { decodeName, isReportKey } from '@/lib/report-files'
import { PINNED, PinnedBadRequest, assertAudience, checkPinned, ensurePinnedBucket, getPinned, isPinnedStaff, listPinned, pinnedError, publicPinned, requireUuid, servePinned } from './_lib'

export const dynamic = 'force-dynamic'

export interface PinnedAdminData {
  files: PinnedFile[]
  /** For the «кому показывать» pickers and the audience labels. */
  programs: { id: string; name: string }[]
  groups: { id: string; name: string; program_id: string }[]
}

/**
 * GET → { data: PinnedAdminData }: every pinned file with the programs and groups to choose from.
 * GET ?download=<id> → the file itself, for a curator checking what is pinned.
 */
export async function GET(req: Request) {
  try {
    if (!isPinnedStaff(req)) return forbidden()
    const download = new URL(req.url).searchParams.get('download')
    if (download !== null) return await servePinned(req, await getPinned(requireUuid(download, 'download')))

    const rows = await listPinned()
    const { data: programs, error } = await db.from('programs').select('id, name').order('name')
    if (error) throw new Error(error.message)
    // groups come with migration 018: without it files are pinned for everyone or for a program
    const { data: groups, error: gErr } = await db.from('participant_groups').select('id, name, program_id').order('created_at')
    const data: PinnedAdminData = {
      files: rows.map(publicPinned),
      programs: (programs ?? []).map(p => ({ id: p.id, name: p.name })),
      groups: gErr ? [] : (groups ?? []).map(g => ({ id: g.id, name: g.name, program_id: g.program_id })),
    }
    return NextResponse.json({ data })
  } catch (e) {
    return pinnedError(e, 'list')
  }
}

/**
 * POST { key, name, size?, title?, description?, program_id?, group_id? } → { data: PinnedFile }
 * Registers a file that was uploaded through the link from /prepare; it must really be in Storage.
 */
export async function POST(req: Request) {
  try {
    if (!isPinnedStaff(req)) return forbidden()
    const body = await req.json()
    if (!isReportKey(body?.key)) throw new PinnedBadRequest('Неверное имя файла')
    const meta = parsePinnedMeta(body)
    await assertAudience(meta.program_id, meta.group_id)

    const { count, error: cErr } = await db.from(PINNED).select('id', { count: 'exact', head: true })
    checkPinned(cErr)
    if ((count ?? 0) >= MAX_PINNED) throw new PinnedBadRequest(`Закрепить можно до ${MAX_PINNED} файлов. Уберите лишние`)

    await ensurePinnedBucket()
    const { data: found, error: lErr } = await db.storage.from(PINNED_BUCKET).list(PINNED_FOLDER, { limit: 1000 })
    if (lErr) throw new Error(lErr.message)
    const object = (found ?? []).find(f => f.name === body.key)
    if (!object) throw new PinnedBadRequest('Файл не загрузился в хранилище. Загрузите его ещё раз')

    const name = typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 200) : decodeName(body.key)
    const row = {
      title: meta.title ?? name.replace(/\.[^.]+$/, ''),
      description: meta.description ?? null,
      file_key: body.key,
      file_name: name,
      file_size: Number((object.metadata as { size?: number } | null)?.size ?? body.size ?? 0) || null,
      program_id: meta.program_id ?? null,
      group_id: meta.group_id ?? null,
      created_by: getActor(req).name,
    }
    const { data, error } = await db.from(PINNED).insert([row]).select('*').single()
    checkPinned(error)
    await logAudit(req, { table: PINNED, recordId: data.id, action: 'create', summary: `Файл в профиле участников: «${data.title}»` })
    return NextResponse.json({ data: publicPinned(data) }, { status: 201 })
  } catch (e) {
    return pinnedError(e, 'add')
  }
}
