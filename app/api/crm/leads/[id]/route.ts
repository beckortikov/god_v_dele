import { db } from '@/lib/db'
import { getActor } from '@/lib/audit'
import { callerId } from '@/lib/event-funnel-server'
import { CrmError } from '@/lib/crm-clients-server'
import { LEAD_LIMITS, isLeadStatus } from '@/lib/site-leads'
import { igRoute, ok, readText } from '../../instagram/_lib'

export const dynamic = 'force-dynamic'

/** PATCH { status?, note?, participant_id? }: whoever changes the request becomes the one handling it. */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return igRoute(req, 'editing site lead', async () => {
    const { id } = await params
    const body = await req.json().catch(() => ({}))
    const patch: Record<string, unknown> = {}
    if ('status' in body) {
      if (!isLeadStatus(body.status)) throw new CrmError('Неизвестный статус')
      patch.status = body.status
    }
    if ('note' in body) patch.note = readText(body.note, LEAD_LIMITS.note) || null
    if (typeof body.participant_id === 'string' && body.participant_id) patch.participant_id = body.participant_id
    if (!Object.keys(patch).length) throw new CrmError('Нечего сохранять')
    // Put back to «Новая»: nobody is handling it any more
    const free = patch.status === 'new'
    const { data, error } = await db
      .from('site_leads')
      .update({ ...patch, handled_by: free ? null : callerId(req), handled_by_name: free ? null : getActor(req).name, updated_at: new Date().toISOString() })
      .eq('id', id)
      .select('id, status, note, participant_id, handled_by_name')
      .maybeSingle()
    if (error) throw error
    if (!data) throw new CrmError('Заявка не найдена', 404)
    return ok({ data })
  })
}
