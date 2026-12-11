/**
 * «Отчёт дня» отдела продаж: six numbers per person and day. The CRM counts them (lib/day-auto.ts),
 * people may correct them and add a comment. Pure.
 */
import { dayMonth, escapeHtml } from '@/lib/call-report'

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
  /** Numbers corrected by hand. */
  edited: Metric[]
}
/** As stored: null is «as the CRM counted». */
export type SavedReport = Pick<DayReport, 'user_id' | 'user_name' | 'report_date' | 'comment'> & Record<Metric, number | null>
export interface Member {
  id: string
  name: string
}
/** What the CRM counted. `unclear`: payments nobody described, counted as full ones. */
export interface Auto extends Numbers {
  unclear: number
}

export const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && new Date(`${v}T00:00:00Z`).toJSON()?.slice(0, 10) === v
export const isMonth = (v: unknown): v is string => typeof v === 'string' && isDay(`${v}-01`)
export const nextMonth = (month: string, by = 1) => {
  const [y, m] = month.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7)
}
export const isSunday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay() === 0

/** Corrections from a form (null: as the CRM counted), or the Russian text of what is wrong. */
export function parseNumbers(body: Record<string, unknown>): Record<Metric, number | null> | string {
  const out = {} as Record<Metric, number | null>
  for (const m of METRICS) {
    const v = body[m.id] ?? null
    if (v === null) {
      out[m.id] = null
      continue
    }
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

/**
 * The month as shown: what the CRM counted, with corrections on top. Nothing counted and nothing
 * written by hand → no report for that day. `names`: staff whose counted days are wanted.
 */
export function mergeReports(saved: SavedReport[], auto: Record<string, Auto>, names: Map<string, string>, month: string): DayReport[] {
  const out: DayReport[] = []
  const done = new Set<string>()
  const merge = (base: Auto | undefined, r: SavedReport | undefined, who: Pick<DayReport, 'user_id' | 'user_name' | 'report_date'>) => {
    const edited = METRICS.filter(m => r && r[m.id] !== null).map(m => m.id)
    if (!base && !edited.length && !r?.comment) return
    out.push({ ...who, ...(Object.fromEntries(METRICS.map(m => [m.id, r?.[m.id] ?? base?.[m.id] ?? 0])) as Numbers), comment: r?.comment ?? null, edited })
  }
  for (const r of saved) {
    const key = `${r.user_id}|${r.report_date}`
    done.add(key)
    merge(auto[key], r, { user_id: r.user_id, user_name: (r.user_id && names.get(r.user_id)) || r.user_name, report_date: r.report_date })
  }
  for (const [key, base] of Object.entries(auto)) {
    const [user, day] = key.split('|')
    const name = names.get(user)
    if (name && !done.has(key) && day.startsWith(month)) merge(base, undefined, { user_id: user, user_name: name, report_date: day })
  }
  return out
}

/** The message for Telegram (parse_mode HTML). Comments stay in the CRM: they may name clients. `month`: reports from the 1st to `day`. */
export function dayReportHtml(day: string, month: DayReport[], team: Member[]): string {
  const today = month.filter(r => r.report_date === day).sort((a, b) => a.user_name.localeCompare(b.user_name, 'ru'))
  const marks = (n: Numbers) => `<blockquote>${METRICS.map(m => `${m.mark} ${n[m.id]}`).join('   ')}</blockquote>`
  const total = sumNumbers(today)
  const lines = ['📊 <b>Отдел продаж</b>', `Отчёт за ${dayMonth(day)}`, '']
  // No marks at all is not the same as zero calls
  if (today.length) lines.push(...METRICS.map(m => `${m.mark} ${m.short} — <b>${total[m.id]}</b>`))
  else lines.push('Отметок в CRM пока нет')
  for (const r of today) lines.push('', `<b>${escapeHtml(r.user_name)}</b>`, marks(r))
  const missing = team.filter(t => !today.some(r => r.user_id === t.id))
  if (missing.length) lines.push('', `⏳ Нет отметок в CRM: <b>${escapeHtml(missing.map(t => t.name).join(', '))}</b>`)
  if (month.length) lines.push('', '📅 <b>С начала месяца</b>', marks(sumNumbers(month)))
  return lines.join('\n')
}
