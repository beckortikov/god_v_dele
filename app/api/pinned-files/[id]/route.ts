import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { logAudit } from '@/lib/audit'
import { forbidden } from '@/lib/api-auth'
import { PINNED_BUCKET, PinnedInputError, parsePinnedMeta } from '@/lib/pinned-files'
import { isReportKey } from '@/lib/report-files'
import { PINNED, assertAudience, checkPinned, getPinned, isPinnedStaff, objectPath, pinnedError, publicPinned, requireUuid } from '../_lib'

export const dynamic = 'force-dynamic'

/** PATCH { title?, description?, program_id?, group_id? } → the card with the new title, description or audience. */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    if (!isPinnedStaff(req)) return forbidden()
    const id = requireUuid((await params).id, 'id')
    const before = await getPinned(id)
    const meta = parsePinnedMeta(await req.json())
    if (!Object.keys(meta).length) throw new PinnedInputError('Нечего сохранять')
    if ('program_id' in meta) await assertAudience(meta.program_id, meta.group_id)
    const { data, error } = await db.from(PINNED).update({ ...meta, updated_at: new Date().toISOString() }).eq('id', id).select('*').single()
    checkPinned(error)
    await logAudit(req, { table: PINNED, recordId: id, action: 'update', summary: `Файл в профиле участников: «${data.title}»`, before: publicPinned(before), after: publicPinned(data) })
    return NextResponse.json({ data: publicPinned(data) })
  } catch (e) {
    return pinnedError(e, 'update')
  }
}

/** DELETE — the card, and its file from Storage. */
export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    if (!isPinnedStaff(req)) return forbidden()
    const id = requireUuid((await params).id, 'id')
    const row = await getPinned(id)
    if (isReportKey(row.file_key)) {
      // an orphaned file is harmless, so storage trouble never keeps the card
      try {
        const { error: sErr } = await db.storage.from(PINNED_BUCKET).remove([objectPath(row.file_key)])
        if (sErr) console.error('[pinned-files] file not removed:', sErr.message)
      } catch (e) {
        console.error('[pinned-files] file not removed:', (e as Error).message)
      }
    }
    const { error } = await db.from(PINNED).delete().eq('id', id)
    checkPinned(error)
    await logAudit(req, { table: PINNED, recordId: id, action: 'delete', summary: `Файл в профиле участников: «${row.title}»`, before: publicPinned(row) })
    return NextResponse.json({ data: { id } })
  } catch (e) {
    return pinnedError(e, 'delete')
  }
}
