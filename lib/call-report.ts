/** Отчёт по обзвону для группы Telegram: numbers by stage and hunter, and what was done today. Pure, no clients' names. */
import { FUNNEL_STAGES, type AttendeeComment, type FunnelStage, type HistoryKind } from '@/lib/event-funnel'

type Counts = Record<FunnelStage, number>

export interface CallReport {
  event: { name: string; event_date: string | null }
  total: number
  /** Everyone past «Не звонили». */
  called: number
  counts: Counts
  /** Biggest list first, «Без хантера» last. */
  hunters: { name: string | null; total: number; called: number; counts: Counts }[]
  /** Who noted or marked people today, and the stage those people are on now. Busiest first. */
  today: { name: string; people: number; counts: Counts }[]
  todayPeople: number
  todayCounts: Counts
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

export function buildReport(event: CallReport['event'], people: ReportPerson[], hunterName: Map<string, string>, todayHistory: ReportHistory[], hidden: string[] = []): CallReport {
  const groups = new Map<string | null, ReportPerson[]>()
  for (const p of people) {
    const key = p.hunter_id ?? null
    groups.set(key, [...(groups.get(key) ?? []), p])
  }
  const counts = countStages(people)
  // Hidden staff get no line of their own; their people stay in the totals
  const hunters = [...groups].filter(([id]) => !id || !hidden.includes(id)).map(([id, list]) => {
    const c = countStages(list)
    return { name: id ? hunterName.get(id) ?? 'Без имени' : null, total: list.length, called: list.length - c.new, counts: c }
  })
  hunters.sort((a, b) => Number(a.name === null) - Number(b.name === null) || b.total - a.total || (a.name ?? '').localeCompare(b.name ?? '', 'ru'))
  const work = todayHistory.filter(h => h.author_id !== null && !hidden.includes(h.author_id ?? '') && (h.kind ?? 'note') !== 'payment' && h.kind !== 'hunter' && h.kind !== 'added')
  const touched = (rows: ReportHistory[]) => {
    const ids = new Set(rows.map(h => h.attendee_id))
    return people.filter(p => ids.has(p.id))
  }
  const authors = [...new Set(work.map(h => h.author_name?.trim() || 'Без имени'))]
  const today = authors
    .map(name => {
      const list = touched(work.filter(h => (h.author_name?.trim() || 'Без имени') === name))
      return { name, people: list.length, counts: countStages(list) }
    })
    .sort((a, b) => b.people - a.people || a.name.localeCompare(b.name, 'ru'))
  const todayList = touched(work)
  return { event, total: people.length, called: people.length - counts.new, counts, hunters, today, todayPeople: todayList.length, todayCounts: countStages(todayList) }
}

export const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const ruDate = (iso: string) => iso.slice(0, 10).split('-').reverse().join('.')
const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря']
export const dayMonth = (iso: string) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]}`

/** Good news first. The emoji stand for the stage in the hunters' lines, so the list at the top is also the legend. */
const LINES: { stage: FunnelStage; mark: string; label: string }[] = [
  { stage: 'paid', mark: '✅', label: 'Оплатили' },
  { stage: 'partial', mark: '💵', label: 'Частичная оплата' },
  { stage: 'going', mark: '✈️', label: 'Поедут' },
  { stage: 'thinking', mark: '🤔', label: 'Думают' },
  { stage: 'no_answer', mark: '📵', label: 'Не дозвонились' },
  { stage: 'declined', mark: '❌', label: 'Отказались' },
  { stage: 'new', mark: '⚪️', label: 'Не звонили' },
]
const BAR = 12

/** The message for Telegram (parse_mode HTML; every tag opens and closes on one line). `at` is local time as 'YYYY-MM-DDTHH:MM'. */
export function reportHtml(r: CallReport, at: string): string {
  const share = r.total ? Math.round((r.called / r.total) * 100) : 0
  // A full bar only when everyone is called
  const filled = r.total ? Math.floor((r.called / r.total) * BAR) : 0
  const lines = [
    `📞 <b>${escapeHtml(r.event.name)}</b>`,
    `Обзвон на ${dayMonth(at)}, ${at.slice(11, 16)}`,
    ...(r.event.event_date ? [`Мероприятие ${ruDate(r.event.event_date)}`] : []),
    '',
    `<b>Обзвонили ${r.called} из ${r.total}</b> · ${share}%`,
    '▰'.repeat(filled) + '▱'.repeat(BAR - filled),
    '',
    ...LINES.map(l => `${l.mark} ${l.label} — <b>${r.counts[l.stage]}</b>`),
  ]
  const marks = (c: Counts) => `<blockquote>${LINES.filter(l => c[l.stage]).map(l => `${l.mark} ${c[l.stage]}`).join('   ')}</blockquote>`
  if (r.hunters.length) {
    lines.push('', '👥 <b>ХАНТЕРЫ</b>')
    for (const h of r.hunters) {
      lines.push('', `<b>${escapeHtml(h.name ?? 'Без хантера')}</b> · ${h.called} из ${h.total}`)
      lines.push(marks(h.counts))
    }
  }
  lines.push('', `📅 <b>ЗА СЕГОДНЯ</b>${r.today.length ? ` · ${r.todayPeople} чел.` : ''}`)
  if (!r.today.length) lines.push('Отметок и комментариев не было')
  else lines.push(...LINES.filter(l => r.todayCounts[l.stage]).map(l => `${l.mark} ${l.label} — <b>${r.todayCounts[l.stage]}</b>`))
  for (const t of r.today) lines.push('', `<b>${escapeHtml(t.name)}</b> · ${t.people} чел.`, marks(t.counts))
  // Telegram takes at most 4096 characters; a whole line is dropped so no tag is cut in half
  if (lines.join('\n').length <= 4000) return lines.join('\n')
  while (lines.join('\n').length > 3990) lines.pop()
  return `${lines.join('\n')}\n…`
}

/** The same message without tags. */
export const reportPlain = (html: string) => html.replace(/<\/?(b|blockquote)>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')

/** Dushanbe has no daylight saving: always UTC+5. */
export const localNow = (now: Date) => new Date(now.getTime() + 5 * 3_600_000).toISOString().slice(0, 16)
/** Midnight of the local day as a UTC instant. */
export const localDayStart = (local: string) => new Date(`${local.slice(0, 10)}T00:00:00+05:00`).toISOString()
export const isTime = (v: unknown): v is string => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v)
