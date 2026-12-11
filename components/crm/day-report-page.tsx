'use client'

import * as React from 'react'
import { toast } from 'sonner'
import { Check, ChevronLeft, ChevronRight, ClipboardCheck, MessageSquareText, Pencil, Send } from 'lucide-react'
import { cn } from '@/lib/utils'
import { MONTHS_RU, formatNumber } from '@/lib/format'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { PageContainer, PageHeader, Panel } from '@/components/erp/page-header'
import { EmptyState } from '@/components/erp/empty-state'
import { CallReportDialog } from '@/components/crm/call-report-dialog'
import { COMMENT_MAX, MAX_NUMBER, METRICS, monthDays, nextMonth, personKey, sumNumbers, type CrmDay, type DayReport, type Member, type Metric, type Numbers } from '@/lib/day-reports'

interface Data {
  today: string
  month: string
  me: string | null
  /** May fill in and correct anyone's report. */
  admin: boolean
  /** Sees the whole team. */
  all: boolean
  reports: DayReport[]
  team: Member[]
  expected: string[]
  crm: Record<string, CrmDay>
}

const dayName = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', weekday: 'short', timeZone: 'UTC' })
const monthName = (month: string) => `${MONTHS_RU[Number(month.slice(5)) - 1]} ${month.slice(0, 4)}`

/**
 * CRM → «Отчёт дня»: the sales team's daily numbers, instead of a spreadsheet. Staff fill in their own
 * day; admin and finance see everyone, who has not reported, and the month.
 */
export function DayReportPage() {
  const [month, setMonth] = React.useState<string | null>(null)
  const [data, setData] = React.useState<Data | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [editing, setEditing] = React.useState<{ person: Member; date: string } | null>(null)
  const [sending, setSending] = React.useState(false)
  const asked = React.useRef<string | null>(null)

  const load = React.useCallback(async () => {
    asked.current = month
    try {
      const res = await fetch(`/api/crm/day-reports${month ? `?month=${month}` : ''}`)
      const b = await res.json().catch(() => ({}))
      if (!res.ok || b.error) throw new Error(b.error || `Ошибка ${res.status}`)
      // A slower answer for a month already left must not replace the current one
      if (asked.current !== month) return
      setData(b.data)
      setError(null)
    } catch (e) {
      if (asked.current === month) setError((e as Error).message)
    }
  }, [month])
  React.useEffect(() => {
    load()
  }, [load])

  const me = data && !data.all && data.me ? data.team.find(t => t.id === data.me) : undefined
  const current = data?.today.slice(0, 7)

  return (
    <PageContainer>
      <PageHeader
        title="Отчёт дня"
        description={me ? 'Заполняйте в конце рабочего дня. Если результата нет, ставьте 0' : 'Что отдел продаж сделал за каждый день месяца'}
        actions={
          data && (
            <>
              <div className="flex items-center rounded-lg border bg-card">
                <Button type="button" variant="ghost" size="icon" aria-label="Предыдущий месяц" onClick={() => setMonth(nextMonth(data.month, -1))}>
                  <ChevronLeft />
                </Button>
                <span className="min-w-32 text-center text-sm font-medium">{monthName(data.month)}</span>
                <Button type="button" variant="ghost" size="icon" aria-label="Следующий месяц" disabled={data.month >= current!} onClick={() => setMonth(nextMonth(data.month))}>
                  <ChevronRight />
                </Button>
              </div>
              {data.all && (
                <Button type="button" variant="outline" onClick={() => setSending(true)}>
                  <Send /> В Telegram
                </Button>
              )}
            </>
          )
        }
      />
      {error ? (
        <Panel>
          <EmptyState icon={ClipboardCheck} title="Отчёты не загрузились" description={error} action={<Button size="sm" variant="outline" onClick={load}>Повторить</Button>} />
        </Panel>
      ) : !data ? (
        <div className="space-y-4">
          <Skeleton className="h-56 w-full rounded-xl" />
          <Skeleton className="h-72 w-full rounded-xl" />
        </div>
      ) : (
        <div className="space-y-4">
          {me && data.month === current && (
            <Panel className="p-4 sm:p-5">
              <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold">
                Сегодня, {dayName(data.today)}
                {data.reports.some(r => r.report_date === data.today) && (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-success">
                    <Check className="size-3.5" /> сдан, можно поправить
                  </span>
                )}
              </h2>
              <ReportForm key={data.today} person={me} date={data.today} data={data} own onSaved={load} />
            </Panel>
          )}
          <MonthTable data={data} />
          <DaysTable data={data} onEdit={(person, date) => setEditing({ person, date })} />
        </div>
      )}

      {editing && data && (
        <Dialog open onOpenChange={o => !o && setEditing(null)}>
          <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-xl">
            <DialogHeader>
              <DialogTitle>{dayName(editing.date)}</DialogTitle>
              <DialogDescription>{data.all ? editing.person.name : 'Ваш отчёт за этот день'}</DialogDescription>
            </DialogHeader>
            <ReportForm
              person={editing.person}
              date={editing.date}
              data={data}
              own={!data.all}
              onSaved={() => {
                setEditing(null)
                load()
              }}
            />
          </DialogContent>
        </Dialog>
      )}
      {sending && data && <CallReportDialog sales={data.today} onClose={() => setSending(false)} />}
    </PageContainer>
  )
}

function ReportForm({ person, date, data, own, onSaved }: { person: Member; date: string; data: Data; own: boolean; onSaved: () => void }) {
  const saved = data.reports.find(r => r.user_id === person.id && r.report_date === date)
  const [values, setValues] = React.useState<Record<Metric, string>>(() => Object.fromEntries(METRICS.map(m => [m.id, saved ? String(saved[m.id]) : ''])) as Record<Metric, string>)
  const [comment, setComment] = React.useState(saved?.comment ?? '')
  const [busy, setBusy] = React.useState(false)
  const crm = data.crm[`${person.id}|${date}`]
  const id = React.useId()

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    try {
      const res = await fetch('/api/crm/day-reports', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: person.id, date, comment, ...Object.fromEntries(METRICS.map(m => [m.id, Number(values[m.id])])) }),
      })
      const b = await res.json().catch(() => ({}))
      if (!res.ok || b.error) throw new Error(b.error || `Ошибка ${res.status}`)
      toast.success('Отчёт сохранён')
      onSaved()
    } catch (err) {
      toast.error('Не удалось сохранить', { description: (err as Error).message })
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={save} className="space-y-3">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {METRICS.map(m => (
          <div key={m.id} className="flex min-w-0 flex-col justify-end">
            <label htmlFor={`${id}-${m.id}`} className="mb-1 text-xs text-muted-foreground">
              {m.label}
            </label>
            <Input id={`${id}-${m.id}`} type="number" inputMode="numeric" min={0} max={MAX_NUMBER} step={1} required className="num" value={values[m.id]} onChange={e => setValues(v => ({ ...v, [m.id]: e.target.value }))} />
          </div>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">Новую продажу считайте один раз, при первой оплате. Доплата по той же сделке — не новая продажа.</p>
      <div>
        <label htmlFor={`${id}-comment`} className="mb-1 block text-xs text-muted-foreground">
          Комментарий
        </label>
        <Textarea id={`${id}-comment`} rows={2} maxLength={COMMENT_MAX} value={comment} onChange={e => setComment(e.target.value)} placeholder="Необязательно" />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 text-sm text-muted-foreground">
          {crm ? (
            <>
              По данным CRM за этот день: людей с отметками <b className="num text-foreground">{crm.people}</b>, из них переведены в «Оплатил» <b className="num text-foreground">{crm.paid}</b>
            </>
          ) : own ? (
            'В «Обзвоне» за этот день нет ваших отметок'
          ) : (
            'В «Обзвоне» за этот день отметок нет'
          )}
        </p>
        <Button type="submit" disabled={busy} className="max-sm:w-full">
          {saved ? 'Сохранить изменения' : 'Сдать отчёт'}
        </Button>
      </div>
    </form>
  )
}

const th = 'px-3 py-2 text-right text-xs font-medium text-muted-foreground align-bottom'
const td = 'num px-3 py-2.5 text-right'
const num = (v: number) => (v ? formatNumber(v) : <span className="text-muted-foreground/60">0</span>)

/** The month by person, laid out as in the team's old spreadsheet: numbers down, people across. */
function MonthTable({ data }: { data: Data }) {
  const of = (id: string) => sumNumbers(data.reports.filter(r => personKey(r) === id))
  const people = data.team.map(t => ({ ...t, sum: of(t.id) }))
  const total = sumNumbers(data.reports)
  return (
    <Panel>
      <h2 className="border-b px-4 py-3 text-sm font-semibold">Итог за месяц</h2>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr>
              <th scope="col" className={cn(th, 'px-4 text-left')}>Показатель</th>
              {data.all && people.map(p => <th key={p.id} scope="col" className={th}>{p.name}</th>)}
              <th scope="col" className={cn(th, 'pr-4')}>Всего</th>
            </tr>
          </thead>
          <tbody>
            {METRICS.map(m => (
              <tr key={m.id} className="border-t">
                <th scope="row" className="px-4 py-2.5 text-left font-medium">{m.label}</th>
                {data.all && people.map(p => <td key={p.id} className={td}>{num(p.sum[m.id])}</td>)}
                <td className={cn(td, 'pr-4 font-semibold')}>{num(total[m.id])}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  )
}

/** Days, newest first. For the whole team a day opens into people; one's own days open the form. */
function DaysTable({ data, onEdit }: { data: Data; onEdit: (person: Member, date: string) => void }) {
  const days = monthDays(data.month, data.today, data.reports)
  const [open, setOpen] = React.useState<Set<string>>(new Set([data.today]))
  const toggle = (d: string) =>
    setOpen(s => {
      const next = new Set(s)
      if (!next.delete(d)) next.add(d)
      return next
    })
  const label = (d: string) => (d === data.today ? 'Сегодня' : dayName(d))

  return (
    <Panel>
      <h2 className="border-b px-4 py-3 text-sm font-semibold">По дням</h2>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[52rem] table-fixed text-sm">
          <colgroup>
            <col className="w-64" />
            {METRICS.map(m => <col key={m.id} />)}
          </colgroup>
          <thead>
            <tr>
              <th scope="col" className={cn(th, 'px-4 text-left')}>День</th>
              {METRICS.map(m => <th key={m.id} scope="col" className={th}>{m.short}</th>)}
            </tr>
          </thead>
          <tbody>
            {days.map(d => {
              const list = data.reports.filter(r => r.report_date === d)
              if (!data.all) {
                const r = list[0]
                return <Row key={d} numbers={r} comment={r?.comment} name={<EditButton label={label(d)} onClick={() => onEdit(data.team[0], d)} />} />
              }
              const on = open.has(d)
              const done = data.expected.filter(id => list.some(r => r.user_id === id)).length
              // Those who should report, then anyone else who did
              const rows = data.team.filter(t => data.expected.includes(t.id) || list.some(r => personKey(r) === t.id))
              return (
                <React.Fragment key={d}>
                  <Row
                    numbers={list.length ? sumNumbers(list) : undefined}
                    strong
                    onClick={() => toggle(d)}
                    name={
                      <button type="button" aria-expanded={on} onClick={e => (e.stopPropagation(), toggle(d))} className="flex items-center gap-1.5 rounded font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring/40">
                        <ChevronRight className={cn('size-4 text-muted-foreground transition-transform', on && 'rotate-90')} />
                        {label(d)}
                        <span className={cn('num ml-1 text-xs font-normal', done < data.expected.length ? 'text-muted-foreground' : 'text-success')} title="Сколько сотрудников сдали отчёт">
                          {done} из {data.expected.length}
                        </span>
                      </button>
                    }
                  />
                  {on &&
                    rows.map(t => {
                      const r = list.find(x => personKey(x) === t.id)
                      return (
                        <Row
                          key={t.id}
                          muted
                          numbers={r}
                          comment={r?.comment}
                          name={<span className="block pl-5.5">{data.admin && !t.id.startsWith('name:') ? <EditButton label={t.name} onClick={() => onEdit(t, d)} /> : t.name}</span>}
                        />
                      )
                    })}
                </React.Fragment>
              )
            })}
          </tbody>
        </table>
      </div>
    </Panel>
  )
}

function EditButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} title="Открыть отчёт" className="group inline-flex max-w-full items-center gap-1.5 rounded text-left outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/40">
      <span className="truncate">{label}</span>
      <Pencil className="size-3.5 shrink-0 text-muted-foreground" />
    </button>
  )
}

function Row({ name, numbers, comment, strong, muted, onClick }: { name: React.ReactNode; numbers?: Numbers; comment?: string | null; strong?: boolean; muted?: boolean; onClick?: () => void }) {
  const bg = cn(muted && 'bg-muted/40')
  return (
    <>
      <tr className={cn('border-t', bg, onClick && 'cursor-pointer hover:bg-muted/50')} onClick={onClick}>
        <th scope="row" className="px-4 py-2.5 text-left font-normal">{name}</th>
        {numbers ? (
          METRICS.map(m => (
            <td key={m.id} className={cn(td, strong && 'font-semibold')}>{num(numbers[m.id])}</td>
          ))
        ) : (
          <td colSpan={METRICS.length} className="px-3 py-2.5 text-right text-muted-foreground">{strong ? 'Отчётов нет' : 'Отчёт не сдан'}</td>
        )}
      </tr>
      {comment && (
        <tr className={bg}>
          <td colSpan={METRICS.length + 1} className={cn('px-4 pb-2.5 text-[13px] text-muted-foreground', muted && 'pl-9.5')}>
            <span className="flex gap-1.5">
              <MessageSquareText className="mt-0.5 size-3.5 shrink-0" />
              <span className="min-w-0 break-words whitespace-pre-wrap">{comment}</span>
            </span>
          </td>
        </tr>
      )}
    </>
  )
}
