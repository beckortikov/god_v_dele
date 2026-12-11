import { describe, expect, it } from 'vitest'
import { callDays } from '@/lib/call-days'
import type { ReportHistory } from '@/lib/call-report'

const row = (attendee_id: string, kind: ReportHistory['kind'], body: string, created_at: string, author = 'Шабо'): ReportHistory => ({ attendee_id, kind, body, created_at, author_name: author, author_id: author === 'импорт' ? null : `id-${author}` })
const people = [
  { id: 'a', funnel_stage: 'paid' },
  { id: 'b', funnel_stage: 'declined' },
  { id: 'c', funnel_stage: 'new' },
]
const history = [
  row('a', 'stage', 'new>thinking', '2026-12-09T10:00:00Z'),
  row('a', 'note', 'думает', '2026-12-09T10:01:00Z'),
  // 01:30 on the 11th in Dushanbe, though still the 10th in UTC
  row('a', 'stage', 'thinking>paid', '2026-12-10T20:30:00Z', 'Насиба'),
  row('b', 'note', 'перезвонить', '2026-12-09T12:00:00Z', 'Насиба'),
  row('b', 'stage', 'no_answer>declined', '2026-12-11T09:00:00Z'),
  row('c', 'added', 'new', '2026-12-11T09:00:00Z'),
  row('c', 'note', 'из таблицы', '2026-12-11T09:00:00Z', 'импорт'),
]

describe('callDays', () => {
  it('puts work into Dushanbe days with the stage people were on by the end of that day', () => {
    const { days } = callDays(people, history, null)
    expect(days.map(d => [d.date, d.people])).toEqual([['2026-12-11', 2], ['2026-12-09', 2]])
    expect(days[0].counts).toMatchObject({ paid: 1, declined: 1 })
    expect(days[1].counts).toMatchObject({ thinking: 1, no_answer: 1, paid: 0, declined: 0 })
    expect(days[1].team).toMatchObject([{ name: 'Насиба', people: 1, counts: { no_answer: 1 } }, { name: 'Шабо', people: 1, counts: { thinking: 1 } }])
  })

  it('counts a person once over the period, on the current stage', () => {
    const { period } = callDays(people, history, null)
    expect(period).toMatchObject({ people: 2, counts: { paid: 1, declined: 1 } })
    expect(period.team.map(t => [t.name, t.people])).toEqual([['Насиба', 2], ['Шабо', 2]])
  })

  it('starts from the given day and leaves hidden staff out', () => {
    const { days, period } = callDays(people, history, '2026-12-10', ['id-Насиба'])
    expect(days).toMatchObject([{ date: '2026-12-11', people: 1 }])
    expect(period.team.map(t => t.name)).toEqual(['Шабо'])
  })
})
