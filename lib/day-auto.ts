/**
 * «Отчёт дня» by itself: the six numbers read from what people mark in «Обзвон» — stages, comments
 * and added people. Each person counts once a day per employee. Pure.
 *
 * Comments are free text, also in Latin letters («oplatil», «ostavila golos»), so this looks for words:
 * JavaScript's \b does not know Cyrillic, hence the explicit «not after a letter».
 */
import { dayOf } from '@/lib/call-days'
import type { ReportHistory } from '@/lib/call-report'
import { splitChange } from '@/lib/event-funnel'
import { METRICS, type Auto, type Numbers } from '@/lib/day-reports'

const START = '(?<![a-zа-яё])'
const re = (...parts: string[]) => new RegExp(parts.join('|'), 'i')

/** Something was written or sent to the person. */
const MESSAGE = re(
  `${START}написал`,
  `${START}(переписыва|переписк)`,
  // «предоставил» is not «оставил»; what was sent must follow
  `${START}(отправ|остав|скинул|выслал)[а-яё]*[^.!?]{0,25}(программ|сообщ|аудио|голос|видео|презентац|информац|прайс|файл|ссылк)`,
  'в[ао]тс[ваф]*п',
  'whats?\\s?app',
  `${START}(napisal|otpravil|perepis|ostavila? (golos|soob))`
)
/** A comment about a message that also speaks of a call. */
const CALL = re('звон', 'трубк', `${START}(по|пере|раз)говор`, 'не ответил', 'zvon', 'trubk')
/** Money came in: past tense only, not «оплатит», «напомнил об оплате» or «не оплатил». */
const PAID = re(`(?<!${START}не )${START}((пред)?о|до|за)пла(тил|чен)`, `${START}вн[её]с(ла|ли)?(?![а-яё])`, `(?<!${START}ne )${START}((pred)?o|do|za)pla(til|chen)`)
/** Only a part of the price. */
const PART = re('предоплат', `${START}аванс`, `${START}(остал|оставш|остат)`, `${START}частичн`, `${START}част[ьи] (сумм|оплат)`, 'predoplat', `${START}ostal`, `${START}avans`)

const isMessage = (text: string) => MESSAGE.test(text)

export interface Money {
  received: number
  price: number
}

const zero = (): Auto => ({ ...(Object.fromEntries(METRICS.map(m => [m.id, 0])) as Numbers), unclear: 0 })

/**
 * `${user id}|${day}` → the numbers. `history`: every stage change and «added» there is (to know who
 * had paid before), and the comments of the days asked for.
 *
 * - calls: people with a mark, except those only written to;
 * - messages: people with a comment about a message;
 * - leads: people added to a list;
 * - new sales: people on «Частичная оплата» or «Оплатил» at the end of the day for the first time;
 * - prepayment or full: by the stage, then the day's comments, then the money on the card; `unclear` ones count as full.
 *   «Частичная оплата» → «Оплатил», or a comment «доплатил», «оплатил» on someone who paid earlier, is one more payment.
 */
export function autoNumbers(history: ReportHistory[], money: Map<string, Money> = new Map()): Record<string, Auto> {
  const out: Record<string, Auto> = {}
  const at = (author: string, day: string) => (out[`${author}|${day}`] ??= zero())
  const byPerson = new Map<string, ReportHistory[]>()
  for (const h of history) byPerson.set(h.attendee_id, [...(byPerson.get(h.attendee_id) ?? []), h])

  for (const [person, rows] of byPerson) {
    rows.sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())
    const days = new Map<string, ReportHistory[]>()
    for (const r of rows) {
      const d = dayOf(r.created_at)
      days.set(d, [...(days.get(d) ?? []), r])
    }
    let everPaid = false
    // The stage at the end of the previous day with marks
    let stage = ''
    for (const [day, list] of days) {
      const authors = new Set(list.map(r => r.author_id).filter((v): v is string => !!v))
      for (const author of authors) {
        const own = list.filter(r => r.author_id === author)
        const notes = own.filter(r => (r.kind ?? 'note') === 'note').map(r => r.body)
        const stages = own.filter(r => r.kind === 'stage').map(r => splitChange(r.body).to)
        const add: Partial<Numbers> = {}
        if (own.some(r => r.kind === 'added')) add.leads = 1
        if (notes.some(isMessage)) add.messages = 1
        // Back to «Не звонили» is a correction, not a call
        if (stages.some(s => s !== 'new') || notes.some(n => !isMessage(n) || CALL.test(n))) add.calls = 1
        for (const [k, v] of Object.entries(add)) at(author, day)[k as keyof Numbers] += v
      }

      const moves = list.filter(r => r.kind === 'stage' || r.kind === 'added')
      const last = moves.at(-1)
      const before = stage
      if (last) stage = splitChange(last.body).to
      const paidNow = !!last && (stage === 'paid' || stage === 'partial')
      const notes = list.filter(r => r.author_id && (r.kind ?? 'note') === 'note')
      const text = notes.map(r => r.body).join('\n')
      const payment = notes.find(r => PAID.test(r.body))
      if (paidNow && !everPaid) {
        everPaid = true
        // People who came with the import have no author: nobody's sale
        if (!last.author_id) continue
        const n = at(last.author_id, day)
        const m = money.get(person)
        n.new_sales++
        if (stage === 'partial' || PART.test(text) || (!payment && m && m.received > 0 && m.received < m.price)) n.prepayments++
        else {
          n.full_payments++
          if (!payment && !(m && m.received > 0)) n.unclear++
        }
      } else if (before === 'partial' && stage === 'paid' && last?.author_id) {
        at(last.author_id, day).full_payments++
      } else if (everPaid && payment) {
        at(payment.author_id!, day)[PART.test(payment.body) && !/доплат|остат|оставш|остальн|doplat/i.test(payment.body) ? 'prepayments' : 'full_payments']++
      }
    }
  }
  return out
}
