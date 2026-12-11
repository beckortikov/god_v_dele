import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { forbidden } from '@/lib/api-auth'
import { PINNED_BUCKET, pinnedProblem } from '@/lib/pinned-files'
import { encodeKey } from '@/lib/report-files'
import { PINNED, PinnedBadRequest, checkPinned, ensurePinnedBucket, isPinnedStaff, objectPath, pinnedError } from '../_lib'

export const dynamic = 'force-dynamic'

/**
 * POST { name, size, type } → { data: { key, signedUrl } }
 * Checks the file and hands out a one-time upload link, so a big file goes straight to Storage
 * (a serverless function would refuse it). After the upload the client registers the file with
 * POST /api/pinned-files { key, name, … }.
 */
export async function POST(req: Request) {
  try {
    if (!isPinnedStaff(req)) return forbidden()
    const body = await req.json()
    const { count, error } = await db.from(PINNED).select('id', { count: 'exact', head: true })
    checkPinned(error)
    const problem = pinnedProblem(body ?? {}, count ?? 0)
    if (problem) throw new PinnedBadRequest(problem)
    await ensurePinnedBucket()
    const key = encodeKey(body.name, body.type)
    const { data, error: uErr } = await db.storage.from(PINNED_BUCKET).createSignedUploadUrl(objectPath(key))
    if (uErr || !data) throw new Error(uErr?.message || 'Не удалось подготовить загрузку')
    return NextResponse.json({ data: { key, signedUrl: data.signedUrl } }, { status: 201 })
  } catch (e) {
    return pinnedError(e, 'prepare upload')
  }
}
