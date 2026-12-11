import { NextResponse } from 'next/server'
import { pinnedError, pinnedRowsFor, profilePinned, requireUuid, servePinned, PinnedNotFound } from '@/app/api/pinned-files/_lib'
import { profileError, profileOwner } from '../_lib'

export const dynamic = 'force-dynamic'

/**
 * GET ?participant_id=<uuid> → { data: ProfilePinnedFile[] }: the files pinned for this participant.
 * GET ?participant_id=<uuid>&download=<file id> → the file itself. Only a file this participant
 * sees can be opened: one pinned for another program or group answers 404, whoever asks.
 */
export async function GET(req: Request) {
  let owner
  try {
    owner = await profileOwner(req)
    if (owner instanceof NextResponse) return owner
  } catch (e) {
    return profileError(e, 'pinned owner')
  }
  try {
    const rows = await pinnedRowsFor(owner.id)
    const download = new URL(req.url).searchParams.get('download')
    if (download !== null) {
      const id = requireUuid(download, 'download')
      const row = rows.find(r => r.id === id)
      if (!row) throw new PinnedNotFound('Файл не найден')
      return await servePinned(req, row)
    }
    return NextResponse.json({ data: rows.map(profilePinned) })
  } catch (e) {
    return pinnedError(e, 'profile pinned')
  }
}
