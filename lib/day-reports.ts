/**
 * «Отчёт дня» отдела продаж: six numbers a person enters once a day, the month's totals and
 * the Telegram message. Pure.
 */
import { splitChange } from '@/lib/event-funnel'
import { dayOf } from '@/lib/call-days'
import { dayMonth, escapeHtml, type ReportHistory } from '@/lib/call-report'

export const METRICS = [
  { id: 'messages', label: 'Отправлено сообщений', short: 'Сообщения', mark: '💬' },
  { id: 'calls', label: 'Сделано звонков', short: 'Звонки', mark: '📞' },
  { id: 'leads', label: 'Получено заявок', short: 'Заявки', mark: '📥' },
  { id: 'prepayments', label: 'Предоплаты, шт.', short: 'Предоплаты', mark: '💵' },
  { id: 'full_payments', label: 'Полные оплаты / доплаты, шт.', short: 'Оплаты / доплаты', mark: '✅' },
  { id: 'new_sales', label: 'Новые продажи, шт.', short: 'Новые продажи', mark: '🆕' },
] as const
export type Metric = (typeof METRICS)[number]['id']
export type Numbers = Record<Metric, number>

export const MAX_NUMBER = 9999
export const COMMENT_MAX = 1000

export interface DayReport extends Numbers {
  user_id: string | null
  user_name: string
  /** 'YYYY-MM-DD' */
  report_date: string
  comment: string | null
}
export interface Member {
  id: string
  name: string
}
/** What the CRM itself saw that person do that day. */
export interface CrmDay {
  people: number
  paid: number
}

export const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && new Date(`${v}T00:00:00Z`).toJSON()?.slice(0, 10) === v
export const isMonth = (v: unknown): v is string => typeof v === 'string' && isDay(`${v}-01`)
export const nextMonth = (month: string, by = 1) => {
  const [y, m] = month.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7)
}
export const isSunday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay() === 0

/** The six numbers from a form, or the Russian text of what is wrong. Every one is required: no result is 0. */
export function parseNumbers(body: Record<string, unknown>): Numbers | string {
  const out = {} as Numbers
  for (const m of METRICS) {
    const v = body[m.id]
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > MAX_NUMBER) return `«${m.label}»: введите целое число от 0 до ${MAX_NUMBER}`
    out[m.id] = v
  }
  return out
}

export const sumNumbers = (rows: Numbers[]): Numbers => Object.fromEntries(METRICS.map(m => [m.id, rows.reduce((n, r) => n + r[m.id], 0)])) as Numbers

/** The same person across days; by name once their account is gone. */
export const personKey = (r: Pick<DayReport, 'user_id' | 'user_name'>) => r.user_id ?? `name:${r.user_name}`

/** Days of the month to show, newest first: up to today, Sundays only when someone reported or it is today. */
export function monthDays(month: string, today: string, reports: DayReport[]): string[] {
  const reported = new Set(reports.map(r => r.report_date))
  const last = new Date(Date.parse(`${nextMonth(month)}-01T00:00:00Z`) - 86_400_000).getUTCDate()
  return Array.from({ length: last }, (_, i) => `${month}-${String(last - i).padStart(2, '0')}`).filter(d => reported.has(d) || (d <= today && (!isSunday(d) || d === today)))
}

/** `${user id}|${day}` → people worked on (a note or a stage change) and how many of them became «Оплатил». */
export function crmByDay(history: ReportHistory[]): Record<string, CrmDay> {
  const sets = new Map<string, { people: Set<string>; paid: Set<string> }>()
  for (const h of history) {
    const kind = h.kind ?? 'note'
    if (!h.author_id || (kind !== 'note' && kind !== 'stage')) continue
    const key = `${h.author_id}|${dayOf(h.created_at)}`
    const s = sets.get(key) ?? { people: new Set(), paid: new Set() }
    s.people.add(h.attendee_id)
    if (kind === 'stage' && splitChange(h.body).to === 'paid') s.paid.add(h.attendee_id)
    sets.set(key, s)
  }
  return Object.fromEntries([...sets].map(([k, s]) => [k, { people: s.people.size, paid: s.paid.size }]))
}

/** The message for Telegram (parse_mode HTML). Comments stay in the CRM: they may name clients. `month`: reports from the 1st to `day`. */
export function dayReportHtml(day: string, month: DayReport[], team: Member[]): string {
  const today = month.filter(r => r.report_date === day).sort((a, b) => a.user_name.localeCompare(b.user_name, 'ru'))
  const marks = (n: Numbers) => `<blockquote>${METRICS.map(m => `${m.mark} ${n[m.id]}`).join('   ')}</blockquote>`
  const total = sumNumbers(today)
  const lines = ['📊 <b>Отдел продаж</b>', `Отчёт за ${dayMonth(day)}`, '']
  // Nobody reported yet is not the same as zero calls
  if (today.length) lines.push(...METRICS.map(m => `${m.mark} ${m.short} — <b>${total[m.id]}</b>`))
  else lines.push('Отчётов пока нет')
  for (const r of today) lines.push('', `<b>${escapeHtml(r.user_name)}</b>`, marks(r))
  const missing = team.filter(t => !today.some(r => r.user_id === t.id))
  if (missing.length) lines.push('', `⏳ Не сдали отчёт: <b>${escapeHtml(missing.map(t => t.name).join(', '))}</b>`)
  if (month.length) lines.push('', '📅 <b>С начала месяца</b>', marks(sumNumbers(month)))
  return lines.join('\n')
}
