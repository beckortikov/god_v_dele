import { db } from '@/lib/db'
import { phoneKey, type SiteLead } from '@/lib/site-leads'
import { igRoute, ok } from '../instagram/_lib'

export const dynamic = 'force-dynamic'

/** GET → requests from the site, newest first, each with the client it is linked to or shares a phone with. */
export async function GET(req: Request) {
  return igRoute(req, 'listing site leads', async () => {
    const { data: leads, error } = await db
      .from('site_leads')
      .select('id, name, phone, description, status, note, participant_id, handled_by_name, created_at')
      .order('created_at', { ascending: false })
      .limit(2000)
    if (error) throw error
    const { data: people, error: pErr } = await db.from('participants').select('id, name, phone')
    if (pErr) throw pErr
    const byId = new Map<string, { id: string; name: string }>()
    const byPhone = new Map<string, { id: string; name: string }>()
    for (const p of people as { id: string; name: string; phone: string | null }[]) {
      const who = { id: p.id, name: p.name }
      byId.set(p.id, who)
      const key = phoneKey(p.phone)
      if (key.length >= 7 && !byPhone.has(key)) byPhone.set(key, who)
    }
    const data = (leads as Omit<SiteLead, 'client'>[]).map(l => ({ ...l, client: (l.participant_id && byId.get(l.participant_id)) || byPhone.get(phoneKey(l.phone)) || null }))
    return ok({ data })
  })
}
