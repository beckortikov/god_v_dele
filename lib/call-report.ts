/** Отчёт по обзвону для группы Telegram: numbers by stage and hunter, and what was done today. Pure, no clients' names. */
import { FUNNEL, FUNNEL_STAGES, teamSummary, type AttendeeComment, type FunnelStage, type HistoryKind, type TeamRow } from '@/lib/event-funnel'

type Counts = Record<FunnelStage, number>

export interface CallReport {
  event: { name: string; event_date: string | null }
  total: number
  /** Everyone past «Не звонили». */
  called: number
  counts: Counts
  /** Biggest list first, «Без хантера» last. */
  hunters: { name: string | null; total: number; called: number; counts: Counts }[]
  /** Who worked today and on how many people. */
  today: TeamRow[]
  todayPeople: number
}

export interface ReportPerson {
  id: string
  funnel_stage?: string | null
  hunter_id?: string | null
}
export type ReportHistory = Pick<AttendeeComment, 'attendee_id' | 'body' | 'author_name' | 'created_at'> & { kind?: HistoryKind | null; author_id?: string | null }

const stageOf = (p: ReportPerson) => ((FUNNEL_STAGES as readonly string[]).includes(p.funnel_stage ?? '') ? p.funnel_stage : 'new') as FunnelStage
const countStages = (people: ReportPerson[]) => {
  const c = Object.fromEntries(FUNNEL_STAGES.map(s => [s, 0])) as Counts
  for (const p of people) c[stageOf(p)]++
  return c
}

export function buildReport(event: CallReport['event'], people: ReportPerson[], hunterName: Map<string, string>, todayHistory: ReportHistory[]): CallReport {
  const groups = new Map<string | null, ReportPerson[]>()
  for (const p of people) {
    const key = p.hunter_id ?? null
    groups.set(key, [...(groups.get(key) ?? []), p])
  }
  const counts = countStages(people)
  const hunters = [...groups].map(([id, list]) => {
    const c = countStages(list)
    return { name: id ? hunterName.get(id) ?? 'Без имени' : null, total: list.length, called: list.length - c.new, counts: c }
  })
  hunters.sort((a, b) => Number(a.name === null) - Number(b.name === null) || b.total - a.total || (a.name ?? '').localeCompare(b.name ?? '', 'ru'))
  const work = todayHistory.filter(h => h.author_id !== null && (h.kind ?? 'note') !== 'payment' && h.kind !== 'hunter' && h.kind !== 'added')
  return { event, total: people.length, called: people.length - counts.new, counts, hunters, today: teamSummary(work), todayPeople: new Set(work.map(h => h.attendee_id)).size }
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const ruDate = (iso: string) => iso.slice(0, 10).split('-').reverse().join('.')
const MARK: Record<FunnelStage, string> = { new: '⚪️', no_answer: '🟠', thinking: '🔵', going: '✈️', paid: '✅', declined: '❌' }
const SHORT: Record<FunnelStage, string> = { new: 'не звонили', no_answer: 'не дозвонились', thinking: 'думают', going: 'поедут', paid: 'оплатили', declined: 'отказались' }
/** Outcomes first: that is what the group looks for in a hunter's line. */
const ORDER: FunnelStage[] = ['going', 'paid', 'thinking', 'declined', 'no_answer', 'new']

/** The message for Telegram (parse_mode HTML). `at` is local time as 'YYYY-MM-DDTHH:MM'. */
export function reportHtml(r: CallReport, at: string): string {
  const share = r.total ? Math.round((r.called / r.total) * 100) : 0
  const lines = [
    `📞 <b>Обзвон: ${esc(r.event.name)}</b>`,
    `Отчёт на ${ruDate(at)}, ${at.slice(11, 16)}${r.event.event_date ? ` · мероприятие ${ruDate(r.event.event_date)}` : ''}`,
    '',
    `Всего в списке: <b>${r.total}</b>`,
    `Обзвонили: <b>${r.called}</b> (${share}%)`,
    '',
    ...FUNNEL.map(s => `${MARK[s.value]} ${s.label}: <b>${r.counts[s.value]}</b>`),
  ]
  if (r.hunters.length) {
    lines.push('', '<b>По хантерам</b>')
    for (const h of r.hunters) {
      lines.push(`👤 <b>${esc(h.name ?? 'Без хантера')}</b>: обзвонили ${h.called} из ${h.total}`)
      lines.push(`     ${ORDER.filter(s => h.counts[s]).map(s => `${SHORT[s]} ${h.counts[s]}`).join(' · ')}`)
    }
  }
  lines.push('', '<b>За сегодня</b>')
  if (!r.today.length) lines.push('Отметок и комментариев не было')
  else {
    lines.push(`Отработали людей: <b>${r.todayPeople}</b>`)
    for (const t of r.today) {
      const got = [t.going && `поедут ${t.going}`, t.paid && `оплатили ${t.paid}`, t.declined && `отказались ${t.declined}`].filter(Boolean)
      lines.push(`• ${esc(t.name)}: ${t.people} чел.${got.length ? ` (${got.join(', ')})` : ''}`)
    }
  }
  const text = lines.join('\n')
  // Telegram takes at most 4096 characters; a whole line is dropped so no tag is cut in half
  if (text.length <= 4000) return text
  while (lines.join('\n').length > 3990) lines.pop()
  return `${lines.join('\n')}\n…`
}

/** The same message without tags, for the preview on the page. */
export const reportPlain = (html: string) => html.replace(/<\/?b>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')

/** Dushanbe has no daylight saving: always UTC+5. */
export const localNow = (now: Date) => new Date(now.getTime() + 5 * 3_600_000).toISOString().slice(0, 16)
/** Midnight of the local day as a UTC instant. */
export const localDayStart = (local: string) => new Date(`${local.slice(0, 10)}T00:00:00+05:00`).toISOString()
export const isTime = (v: unknown): v is string => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v)
