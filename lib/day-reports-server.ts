/** «Отчёт дня» from the database (sales_day_reports, migration 039). Server only. */
import { db } from '@/lib/db'
import { localDayStart, localNow, type ReportHistory } from '@/lib/call-report'
import { METRICS, crmByDay, dayReportHtml, isSunday, nextMonth, personKey, type CrmDay, type DayReport, type Member } from '@/lib/day-reports'
import { loadStaff } from '@/lib/event-funnel-server'

export const TABLE = 'sales_day_reports'
const COLS = ['user_id', 'user_name', 'report_date', 'comment', ...METRICS.map(m => m.id)].join(', ')

/** `until`: the last day to include. */
export async function monthReports(month: string, until?: string): Promise<DayReport[]> {
  const { data, error } = await db.from(TABLE).select(COLS).gte('report_date', `${month}-01`).lt('report_date', `${nextMonth(month)}-01`)
  if (error) throw error
  return (data as unknown as DayReport[]).map(r => ({ ...r, report_date: String(r.report_date).slice(0, 10) })).filter(r => !until || r.report_date <= until)
}

/**
 * `expected`: who should report every day — staff with people to call. `shown` adds everyone
 * else who reported this month. `hidden` are left out of both (call_report_settings.hidden_user_ids).
 */
export async function salesTeam(reports: DayReport[], hidden: string[]): Promise<{ expected: Member[]; shown: Member[] }> {
  const { data, error } = await db.from('event_attendees').select('hunter_id').not('hunter_id', 'is', null)
  if (error) throw error
  const hunters = new Set((data as { hunter_id: string }[]).map(r => r.hunter_id))
  const expected = (await loadStaff()).filter(s => hunters.has(s.id) && !hidden.includes(s.id)).map(s => ({ id: s.id, name: s.name }))
  const others = new Map<string, Member>()
  for (const r of reports) {
    const id = personKey(r)
    if (!hidden.includes(id) && !expected.some(e => e.id === id)) others.set(id, { id, name: r.user_name })
  }
  return { expected, shown: [...expected, ...others.values()] }
}

export async function crmWork(month: string, userIds: string[]): Promise<Record<string, CrmDay>> {
  if (!userIds.length) return {}
  const { data, error } = await db
    .from('event_attendee_comments')
    .select('attendee_id, kind, body, author_id, author_name, created_at')
    .in('author_id', userIds)
    .gte('created_at', localDayStart(`${month}-01`))
    .lt('created_at', localDayStart(`${nextMonth(month)}-01`))
  if (error) throw error
  return crmByDay(data as ReportHistory[])
}

/** The Telegram message for a day. */
export async function dayReportMessage(day: string, hidden: string[]): Promise<string> {
  const reports = (await monthReports(day.slice(0, 7), day)).filter(r => !hidden.includes(r.user_id ?? ''))
  return dayReportHtml(day, reports, (await salesTeam(reports, hidden)).expected)
}

/** For the daily send: null on a Sunday when nobody reported. */
export async function dailyMessage(now: Date, hidden: string[]): Promise<string | null> {
  const day = localNow(now).slice(0, 10)
  if (isSunday(day) && !(await monthReports(day.slice(0, 7), day)).some(r => r.report_date === day)) return null
  return dayReportMessage(day, hidden)
}
