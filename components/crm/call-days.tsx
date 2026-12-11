'use client'

import * as React from 'react'
import { CalendarDays, ChevronRight, SearchX } from 'lucide-react'
import { cn } from '@/lib/utils'
import { formatDate, formatNumber } from '@/lib/format'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Panel } from '@/components/erp/page-header'
import { Segmented } from '@/components/erp/segmented'
import { EmptyState } from '@/components/erp/empty-state'
import { DOT } from '@/components/crm/parts'
import { funnelOf, type FunnelStage } from '@/lib/event-funnel'
import type { DayWork, Work, WorkWithTeam } from '@/lib/call-days'

interface Data {
  options: { id: string; name: string; event_date: string }[]
  event: string
  today: string
  days: DayWork[]
  period: WorkWithTeam
}

type Period = '7' | '30' | 'all'

/** Same order as in the Telegram report: good news first. */
const COLS: { stage: FunnelStage; label: string }[] = [
  { stage: 'paid', label: 'Оплатили' },
  { stage: 'partial', label: 'Частично' },
  { stage: 'going', label: 'Поедут' },
  { stage: 'thinking', label: 'Думают' },
  { stage: 'no_answer', label: 'Не дозвонились' },
  { stage: 'declined', label: 'Отказались' },
  { stage: 'new', label: 'Не звонили' },
]

const dayName = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', weekday: 'short', timeZone: 'UTC' })

/** «По дням»: who worked on how many people each day, and how it ended. A day opens into employees. */
export function CallDays() {
  const [event, setEvent] = React.useState<string | null>(null)
  const [period, setPeriod] = React.useState<Period>('7')
  const [data, setData] = React.useState<Data | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [open, setOpen] = React.useState<Set<string>>(new Set())

  React.useEffect(() => {
    let live = true
    setLoading(true)
    const q = new URLSearchParams({ days: period, ...(event ? { event } : {}) })
    fetch(`/api/crm/call-days?${q}`)
      .then(async r => {
        const b = await r.json().catch(() => ({}))
        if (!r.ok || b.error) throw new Error(b.error || `Ошибка ${r.status}`)
        return b as Data
      })
      .then(b => {
        if (!live) return
        setData(b)
        setError(null)
        // The newest day is what people come for
        setOpen(new Set(b.days[0] ? [b.days[0].date] : []))
      })
      .catch(e => live && setError(e.message))
      .finally(() => live && setLoading(false))
    return () => {
      live = false
    }
  }, [event, period])

  if (error) {
    return (
      <Panel>
        <EmptyState icon={SearchX} title="Не удалось загрузить" description={error} />
      </Panel>
    )
  }

  const toggle = (date: string) =>
    setOpen(s => {
      const next = new Set(s)
      if (!next.delete(date)) next.add(date)
      return next
    })
  const max = Math.max(1, ...(data?.days.map(d => d.people) ?? []))

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Select value={event ?? data?.event ?? ''} onValueChange={setEvent} disabled={!data}>
          <SelectTrigger className="max-w-full min-w-64" aria-label="Мероприятие">
            <SelectValue placeholder="Мероприятие" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Все мероприятия</SelectItem>
            {data?.options.map(o => (
              <SelectItem key={o.id} value={o.id}>
                <span className="truncate">{o.name}</span>
                <span className="num ml-1 text-xs text-muted-foreground">{formatDate(o.event_date)}</span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Segmented
          aria-label="Период"
          value={period}
          onChange={setPeriod}
          options={[
            { value: '7', label: '7 дней' },
            { value: '30', label: '30 дней' },
            { value: 'all', label: 'Всё время' },
          ]}
        />
      </div>

      {!data ? (
        <Panel className="space-y-2 p-4">
          {[0, 1, 2, 3, 4].map(i => (
            <Skeleton key={i} className="h-9 w-full" />
          ))}
        </Panel>
      ) : data.days.length === 0 ? (
        <Panel>
          <EmptyState icon={CalendarDays} title="За этот период обзвона не было" description="Выберите другой период или мероприятие" />
        </Panel>
      ) : (
        <div className={cn('space-y-4 transition-opacity', loading && 'opacity-50')}>
          <StatTable title="По дням" hint="Человек считается за день, если ему оставили комментарий или сменили этап. Этап — на конец дня" first="День">
            {data.days.map(d => {
              const on = open.has(d.date)
              return (
                <React.Fragment key={d.date}>
                  <Row
                    work={d}
                    className="cursor-pointer hover:bg-muted/50"
                    onClick={() => toggle(d.date)}
                    max={max}
                    name={
                      <button type="button" aria-expanded={on} onClick={e => (e.stopPropagation(), toggle(d.date))} className="flex items-center gap-1.5 rounded font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring/40">
                        <ChevronRight className={cn('size-4 text-muted-foreground transition-transform', on && 'rotate-90')} />
                        {d.date === data.today ? 'Сегодня' : dayName(d.date)}
                      </button>
                    }
                  />
                  {on && d.team.map(t => <Row key={t.name} work={t} className="bg-muted/40" name={<span className="block truncate pl-5.5 text-muted-foreground">{t.name}</span>} />)}
                </React.Fragment>
              )
            })}
          </StatTable>

          <StatTable title="Хантеры за период" hint="Каждый человек считается один раз, этап — нынешний. Одного человека могли вести двое, поэтому «Всего» бывает меньше суммы" first="Хантер">
            {data.period.team.map(t => (
              <Row key={t.name} work={t} max={Math.max(1, ...data.period.team.map(x => x.people))} name={<span className="block truncate font-medium">{t.name}</span>} />
            ))}
            <Row work={data.period} className="bg-muted/40 font-semibold" name="Всего" />
          </StatTable>
        </div>
      )}
    </div>
  )
}

function StatTable({ title, hint, first, children }: { title: string; hint: string; first: string; children: React.ReactNode }) {
  return (
    <Panel className="overflow-hidden">
      <div className="border-b px-4 py-3">
        <h2 className="text-sm font-semibold">{title}</h2>
        <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[52rem] table-fixed text-sm">
          <colgroup>
            <col className="w-52" />
            <col className="w-32" />
            {COLS.map(c => (
              <col key={c.stage} />
            ))}
          </colgroup>
          <thead>
            <tr className="text-xs text-muted-foreground">
              <th scope="col" className="px-4 py-2 text-left font-medium">{first}</th>
              <th scope="col" className="px-2 py-2 text-left font-medium">Отработали</th>
              {COLS.map(c => (
                <th key={c.stage} scope="col" className="px-2 py-2 text-right align-bottom font-medium">
                  <span className={cn('mr-1.5 inline-block size-1.5 rounded-full align-middle', DOT[funnelOf(c.stage).variant])} />
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>{children}</tbody>
        </table>
      </div>
    </Panel>
  )
}

/** `max` draws the bar under the number of people. */
function Row({ work, name, max, className, onClick }: { work: Work; name: React.ReactNode; max?: number; className?: string; onClick?: () => void }) {
  return (
    <tr className={cn('border-t', className)} onClick={onClick}>
      <th scope="row" className="px-4 py-2.5 text-left font-[inherit]">{name}</th>
      <td className="num px-2 py-2.5">
        <span className={cn(max && 'font-semibold')}>{formatNumber(work.people)}</span>
        {max && (
          <span className="mt-1 block h-1.5 w-24 overflow-hidden rounded-full bg-muted">
            <span className="block h-full rounded-full bg-primary" style={{ width: `${(work.people / max) * 100}%` }} />
          </span>
        )}
      </td>
      {COLS.map(c => (
        <td key={c.stage} className={cn('num px-2 py-2.5 text-right', !work.counts[c.stage] && 'text-muted-foreground/50')}>
          {work.counts[c.stage] || '–'}
        </td>
      ))}
    </tr>
  )
}
