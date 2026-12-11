/**
 * Статистика обзвона по дням: how many people were worked on each day (a note or a stage change),
 * the stage they were on by the end of that day, and the same per employee. Days are Dushanbe days,
 * so today's row is the same as «За сегодня» in the Telegram report. Pure.
 */
import { emptyCounts, type StageCounts } from '@/lib/crm-funnel'
import { localDayStart, localNow, type ReportHistory, type ReportPerson } from '@/lib/call-report'
import { isFunnelStage, splitChange, type FunnelStage } from '@/lib/event-funnel'

export interface Work {
  people: number
  counts: StageCounts
}
export interface WorkWithTeam extends Work {
  team: (Work & { name: string })[]
}
export interface DayWork extends WorkWithTeam {
  /** 'YYYY-MM-DD' */
  date: string
}

export const dayOf = (iso: string) => localNow(new Date(iso)).slice(0, 10)
const nextDay = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)
const time = (iso: string) => new Date(iso).getTime()

/** `from`: the first day to show, or null for all of them. Newest day first; days without work are left out. */
export function callDays(people: ReportPerson[], history: ReportHistory[], from: string | null, hidden: string[] = []): { days: DayWork[]; period: WorkWithTeam } {
  const current = new Map(people.map(p => [p.id, (isFunnelStage(p.funnel_stage) ? p.funnel_stage : 'new') as FunnelStage]))
  const changes = new Map<string, { at: number; from: string | null; to: string }[]>()
  for (const h of history) {
    if (h.kind !== 'stage' && h.kind !== 'added') continue
    const list = changes.get(h.attendee_id) ?? []
    list.push({ at: time(h.created_at), ...splitChange(h.body) })
    changes.set(h.attendee_id, list)
  }
  for (const list of changes.values()) list.sort((a, b) => a.at - b.at)

  /** The stage a person was on just before `end`: the last change by then, else what the next change started from. */
  const stageAt = (id: string, end: number): FunnelStage => {
    const list = changes.get(id) ?? []
    const before = list.filter(c => c.at < end).at(-1)?.to
    const after = list.find(c => c.at >= end)?.from
    const stage = before ?? after ?? current.get(id)
    return isFunnelStage(stage) ? stage : 'new'
  }
  const workOf = (rows: ReportHistory[], end: number): Work => {
    const ids = new Set(rows.map(r => r.attendee_id))
    const counts = emptyCounts()
    for (const id of ids) counts[stageAt(id, end)]++
    return { people: ids.size, counts }
  }
  const withTeam = (rows: ReportHistory[], end: number): WorkWithTeam => {
    const by = new Map<string, ReportHistory[]>()
    for (const r of rows) {
      const name = r.author_name?.trim() || 'Без имени'
      by.set(name, [...(by.get(name) ?? []), r])
    }
    const team = [...by].map(([name, list]) => ({ name, ...workOf(list, end) }))
    return { ...workOf(rows, end), team: team.sort((a, b) => b.people - a.people || a.name.localeCompare(b.name, 'ru')) }
  }

  const work = history.filter(
    h => current.has(h.attendee_id) && h.author_id !== null && !hidden.includes(h.author_id ?? '') && ((h.kind ?? 'note') === 'note' || h.kind === 'stage') && (!from || dayOf(h.created_at) >= from)
  )
  const byDay = new Map<string, ReportHistory[]>()
  for (const h of work) {
    const d = dayOf(h.created_at)
    byDay.set(d, [...(byDay.get(d) ?? []), h])
  }
  const days = [...byDay].sort(([a], [b]) => (a < b ? 1 : -1)).map(([date, rows]) => ({ date, ...withTeam(rows, time(localDayStart(nextDay(date)))) }))
  return { days, period: withTeam(work, Infinity) }
}
