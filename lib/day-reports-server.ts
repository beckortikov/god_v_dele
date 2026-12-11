/** «Отчёт дня» from the database: counted from «Обзвон», corrected by sales_day_reports (migrations 039, 040). Server only. */
import { db } from '@/lib/db'
import { localDayStart, localNow, type ReportHistory } from '@/lib/call-report'
import { autoNumbers, type Money } from '@/lib/day-auto'
import { METRICS, dayReportHtml, isSunday, mergeReports, nextMonth, personKey, type Auto, type DayReport, type Member, type SavedReport } from '@/lib/day-reports'
import { loadStaff } from '@/lib/event-funnel-server'

export const TABLE = 'sales_day_reports'
const COLS = ['user_id', 'user_name', 'report_date', 'comment', ...METRICS.map(m => m.id)].join(', ')
const HISTORY_COLS = 'attendee_id, kind, body, author_id, author_name, created_at'

/** What the CRM counted from the month's marks. */
async function countMonth(month: string): Promise<Record<string, Auto>> {
  const end = localDayStart(`${nextMonth(month)}-01`)
  // Stages from the very start: a sale is new only the first time a person pays
  const moves = await db.from('event_attendee_comments').select(HISTORY_COLS).in('kind', ['stage', 'added']).lt('created_at', end)
  if (moves.error) throw moves.error
  const notes = await db.from('event_attendee_comments').select(HISTORY_COLS).eq('kind', 'note').gte('created_at', localDayStart(`${month}-01`)).lt('created_at', end)
  if (notes.error) throw notes.error
  const cards = await db.from('event_attendees').select('id, payment_received, price')
  if (cards.error) throw cards.error
  const money = new Map<string, Money>((cards.data as { id: string; payment_received: unknown; price: unknown }[]).map(c => [c.id, { received: Number(c.payment_received) || 0, price: Number(c.price) || 0 }]))
  const all = autoNumbers([...(moves.data as ReportHistory[]), ...(notes.data as ReportHistory[])], money)
  return Object.fromEntries(Object.entries(all).filter(([key]) => key.split('|')[1].startsWith(month)))
}

export interface Month {
  reports: DayReport[]
  auto: Record<string, Auto>
  /** Who works on people every day: staff with people to call. */
  expected: Member[]
  /** `expected` and everyone else with numbers this month. */
  shown: Member[]
}

/** The whole team's month. `until`: the last day to include; `hidden`: staff left out (call_report_settings.hidden_user_ids). */
export async function readMonth(month: string, hidden: string[], until = '9999'): Promise<Month> {
  const { data, error } = await db.from(TABLE).select(COLS).gte('report_date', `${month}-01`).lt('report_date', `${nextMonth(month)}-01`)
  if (error) throw error
  const saved = (data as unknown as SavedReport[]).map(r => ({ ...r, report_date: String(r.report_date).slice(0, 10) }))
  const hunterRows = await db.from('event_attendees').select('hunter_id').not('hunter_id', 'is', null)
  if (hunterRows.error) throw hunterRows.error
  const hunters = new Set((hunterRows.data as { hunter_id: string }[]).map(r => r.hunter_id))
  const auto = await countMonth(month)
  const worked = new Set(Object.entries(auto).filter(([, a]) => a.calls + a.messages > 0).map(([key]) => key.split('|')[0]))
  const staff = (await loadStaff()).filter(s => !hidden.includes(s.id))
  const expected = staff.filter(s => hunters.has(s.id)).map(s => ({ id: s.id, name: s.name }))
  const names = new Map(staff.filter(s => hunters.has(s.id) || worked.has(s.id)).map(s => [s.id, s.name]))
  const reports = mergeReports(saved, auto, names, month).filter(r => !hidden.includes(r.user_id ?? '') && r.report_date <= until)
  const others = new Map(reports.filter(r => !expected.some(e => e.id === r.user_id)).map(r => [personKey(r), { id: personKey(r), name: r.user_name }]))
  return { reports, auto, expected, shown: [...expected, ...others.values()] }
}

/** The Telegram message for a day. */
export async function dayReportMessage(day: string, hidden: string[]): Promise<string> {
  const { reports, expected } = await readMonth(day.slice(0, 7), hidden, day)
  return dayReportHtml(day, reports, expected)
}

/** For the daily send: null on a Sunday when nobody worked. */
export async function dailyMessage(now: Date, hidden: string[]): Promise<string | null> {
  const day = localNow(now).slice(0, 10)
  const { reports, expected } = await readMonth(day.slice(0, 7), hidden, day)
  if (isSunday(day) && !reports.some(r => r.report_date === day)) return null
  return dayReportHtml(day, reports, expected)
}
