import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { crmGuard } from '@/lib/crm-access'
import { callDays } from '@/lib/call-days'
import { localNow, type ReportHistory, type ReportPerson } from '@/lib/call-report'
import { readSettings } from '@/lib/call-report-server'
import { guarded, seesTeam } from '@/lib/event-funnel-server'

export const dynamic = 'force-dynamic'

const PERIODS = [7, 30]

/**
 * GET ?event=<id>|all&days=7|30|all → calling by day and by employee. Without `event`: the nearest
 * upcoming event with people. Admin and finance only, like «Кто вёл обзвон».
 */
export async function GET(req: Request) {
  const denied = await crmGuard(req)
  if (denied) return denied
  if (!seesTeam(req)) return NextResponse.json({ error: 'Статистику по дням видят администратор и финансист' }, { status: 403 })
  return guarded('loading call days', async () => {
    const q = new URL(req.url).searchParams
    const today = localNow(new Date()).slice(0, 10)
    const { data: events, error } = await db.from('offline_events').select('id, name, event_date, status').neq('status', 'cancelled').order('event_date', { ascending: false })
    if (error) throw error
    const { data: rows, error: pErr } = await db.from('event_attendees').select('id, event_id, funnel_stage')
    if (pErr) throw pErr
    const people = rows as (ReportPerson & { event_id: string })[]
    const withPeople = new Set(people.map(p => p.event_id))
    const options = (events as { id: string; name: string; event_date: string }[]).filter(e => withPeople.has(e.id)).map(e => ({ id: e.id, name: e.name, event_date: e.event_date }))

    const asked = q.get('event')
    // The list is newest first, so the last upcoming one is the nearest
    const event = asked === 'all' || options.some(o => o.id === asked) ? asked! : options.filter(o => String(o.event_date).slice(0, 10) >= today).at(-1)?.id ?? options[0]?.id ?? 'all'
    const shown = new Set(options.map(o => o.id))
    const chosen = people.filter(p => (event === 'all' ? shown.has(p.event_id) : p.event_id === event))

    let history: ReportHistory[] = []
    if (chosen.length) {
      const res = await db.from('event_attendee_comments').select('attendee_id, kind, body, author_id, author_name, created_at').in('attendee_id', chosen.map(p => p.id))
      if (res.error) throw res.error
      history = res.data as ReportHistory[]
    }
    const n = Number(q.get('days'))
    const from = PERIODS.includes(n) ? new Date(Date.parse(`${today}T00:00:00Z`) - (n - 1) * 86_400_000).toISOString().slice(0, 10) : null
    return NextResponse.json({ options, event, today, ...callDays(chosen, history, from, (await readSettings()).hidden_user_ids ?? []) })
  })
}
