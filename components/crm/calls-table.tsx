'use client'

import * as React from 'react'
import { toast } from 'sonner'
import { ArrowDown, ArrowUp, MessageSquareText, Phone, SendHorizontal } from 'lucide-react'
import { cn } from '@/lib/utils'
import { formatDate } from '@/lib/format'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { enterSends } from '@/components/crm/parts'
import { commentTime, postComment } from '@/components/events/attendee-comments'
import { attendeeContact, attendeeName, telHref, type Attendee } from '@/components/events/types'
import type { AttendeePatch, StaffMember } from '@/components/calls/call-parts'
import { FUNNEL, contactDue, funnelOf, type FunnelStage, type FunnelVariant, type Mark } from '@/lib/event-funnel'

export type TableSort = 'queue' | 'name' | 'stage' | 'callback' | 'activity'

const NO_HUNTER = '__none'
const stageOf = (a: Attendee) => (a.funnel_stage || 'new') as FunnelStage
const stageIndex = (a: Attendee) => FUNNEL.findIndex(s => s.value === stageOf(a))
const firstName = (n: string | null | undefined) => (n || '').split(' ')[0]

/** Stage pill colours, by the stage's badge variant (same as the queue). */
const PILL: Record<FunnelVariant, string> = {
  secondary: 'bg-muted text-muted-foreground',
  warning: 'bg-warning-soft text-[color-mix(in_oklch,var(--warning)_75%,var(--foreground))]',
  default: 'bg-primary-soft text-primary-soft-foreground',
  info: 'bg-info-soft text-info',
  teal: 'bg-[oklch(0.6_0.1_185)]/15 text-[color-mix(in_oklch,oklch(0.6_0.1_185)_75%,var(--foreground))]',
  success: 'bg-success-soft text-success',
  destructive: 'bg-destructive-soft text-destructive',
}

function sortRows(rows: Attendee[], sort: TableSort, desc: boolean): Attendee[] {
  if (sort === 'queue') return rows
  const val = (a: Attendee): string | number =>
    sort === 'name' ? attendeeName(a).toLocaleLowerCase('ru') : sort === 'stage' ? stageIndex(a) : sort === 'callback' ? a.next_contact_on || '9999' : a.last_comment?.created_at || ''
  const out = [...rows].sort((x, y) => {
    const a = val(x)
    const b = val(y)
    return a < b ? -1 : a > b ? 1 : 0
  })
  return desc ? out.reverse() : out
}

/** A note in a cell: the text, then who and when, small. */
function Note({ m, muted }: { m: Mark; muted?: boolean }) {
  return (
    <p className={cn('text-[13px] leading-snug', muted ? 'line-clamp-1 text-muted-foreground' : 'line-clamp-2 text-foreground')} title={m.body}>
      {m.body}
      <span className="num ml-1.5 text-[11px] whitespace-nowrap text-muted-foreground">
        · {[firstName(m.author_name), muted ? formatDate(m.created_at).slice(0, 5) : commentTime(m.created_at)].filter(Boolean).join(', ')}
      </span>
    </p>
  )
}

function Due({ a, today }: { a: Attendee; today: string }) {
  const d = contactDue(a.next_contact_on, today)
  if (!d || !a.next_contact_on) return <span className="text-muted-foreground/60">—</span>
  return (
    <span
      className={cn(
        'num text-[13px] whitespace-nowrap',
        d === 'overdue' ? 'font-semibold text-destructive' : d === 'today' ? 'font-semibold text-[color-mix(in_oklch,var(--warning)_75%,var(--foreground))]' : 'text-foreground/80'
      )}
    >
      {d === 'today' ? 'сегодня' : formatDate(a.next_contact_on).slice(0, 5)}
    </span>
  )
}

/** Quick note under the selected row; Enter saves. */
function RowComposer({ base, name, onSaved }: { base: string; name: string; onSaved: () => void }) {
  const [text, setText] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const ref = React.useRef<HTMLInputElement>(null)
  React.useEffect(() => ref.current?.focus({ preventScroll: true }), [])
  const save = async () => {
    const t = (ref.current?.value ?? text).trim()
    if (!t || busy) return
    setBusy(true)
    try {
      await postComment(base, t)
      setText('')
      onSaved()
    } catch (e) {
      toast.error('Не удалось сохранить комментарий', { description: (e as Error).message })
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="mt-1.5 flex items-center gap-1.5" onClick={e => e.stopPropagation()}>
      <input
        ref={ref}
        value={text}
        onChange={e => setText(e.target.value)}
        onKeyDown={e => {
          if (enterSends(e)) {
            e.preventDefault()
            save()
          }
          if (e.key === 'Escape') ref.current?.blur()
        }}
        placeholder="Что сказал… Enter — сохранить"
        aria-label={`Комментарий: ${name}`}
        maxLength={2000}
        className="h-8 min-w-0 flex-1 rounded-full border bg-background px-3 text-[13px] outline-none focus-visible:ring-[3px] focus-visible:ring-ring/30"
      />
      <button
        type="button"
        onClick={save}
        disabled={!text.trim() || busy}
        aria-label="Сохранить комментарий"
        className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground outline-none disabled:opacity-40 focus-visible:ring-[3px] focus-visible:ring-ring/30"
      >
        <SendHorizontal className="size-3.5" />
      </button>
    </div>
  )
}

/**
 * «Таблица» in «Обзвон»: one row per person, like a spreadsheet, to run through everybody's latest notes.
 * Stage and hunter change right in their cells; the selected row gets a field for a new note.
 */
export function CallTable({
  rows,
  eventId,
  staff,
  me,
  today,
  selectedId,
  sort,
  desc,
  onSort,
  onSelect,
  onPatch,
  onStagePatch,
  onNoted,
  onOpen,
  urlOf,
}: {
  rows: Attendee[]
  eventId: string
  staff: StaffMember[]
  me: string | null
  today: string
  selectedId: string | null
  sort: TableSort
  desc: boolean
  onSort: (s: TableSort) => void
  onSelect: (id: string | null) => void
  onPatch: (a: Attendee, p: AttendeePatch) => void
  onStagePatch: (a: Attendee, s: FunnelStage) => AttendeePatch
  onNoted: () => void
  onOpen: (a: Attendee) => void
  urlOf: (eventId: string, attendeeId: string) => string
}) {
  const sorted = sortRows(rows, sort, desc)
  const head = (key: TableSort, label: string, className?: string) => (
    <th scope="col" className={cn('sticky top-0 z-10 border-b bg-muted px-2.5 py-2 text-left text-xs font-semibold text-muted-foreground', className)} aria-sort={sort === key ? (desc ? 'descending' : 'ascending') : undefined}>
      <button type="button" onClick={() => onSort(key)} className={cn('inline-flex items-center gap-1 rounded outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40', sort === key && 'text-foreground')}>
        {label}
        {sort === key && (desc ? <ArrowDown className="size-3" /> : <ArrowUp className="size-3" />)}
      </button>
    </th>
  )

  return (
    <div className="min-h-0 flex-1 overflow-auto bg-card">
      <table className="w-full min-w-[60rem] table-fixed border-separate border-spacing-0 text-sm">
        <colgroup>
          <col className="w-10" />
          <col className="w-52" />
          <col className="w-44" />
          <col className="w-32" />
          <col className="w-24" />
          <col />
        </colgroup>
        <thead>
          <tr>
            <th scope="col" className="sticky top-0 z-10 border-b bg-muted px-2.5 py-2 text-right text-xs font-semibold text-muted-foreground">
              <button type="button" onClick={() => onSort('queue')} className={cn('rounded outline-none hover:text-foreground', sort === 'queue' && 'text-foreground')} title="Как в очереди">
                #
              </button>
            </th>
            {head('name', 'Человек', 'max-sm:left-0 max-sm:z-20 max-sm:shadow-[inset_-1px_0_0_var(--border)]')}
            {head('stage', 'Этап')}
            <th scope="col" className="sticky top-0 z-10 border-b bg-muted px-2.5 py-2 text-left text-xs font-semibold text-muted-foreground">Хантер</th>
            {head('callback', 'Перезвон')}
            {head('activity', 'Последние комментарии')}
          </tr>
        </thead>
        <tbody>
          {sorted.map((a, i) => {
            const on = a.id === selectedId
            const name = attendeeName(a)
            const contact = attendeeContact(a)
            const tel = telHref(contact)
            const stage = funnelOf(stageOf(a))
            const more = (a.comments_count ?? 0) - (a.prev_comment ? 2 : a.last_comment ? 1 : 0)
            const cell = cn('border-b px-2.5 py-2 align-top', on ? 'bg-primary-soft/40' : 'group-hover:bg-muted/50')
            return (
              <tr key={a.id} className="group cursor-pointer" onClick={() => onSelect(on ? null : a.id)} aria-selected={on}>
                <td className={cn(cell, 'num pt-2.5 text-right text-xs text-muted-foreground', on && 'shadow-[inset_3px_0_0_var(--primary)]')}>{i + 1}</td>
                {/* on a phone the name stays put while the row scrolls to the comments */}
                <td
                  className={cn(
                    cell,
                    'max-sm:sticky max-sm:left-0 max-sm:z-[1] max-sm:shadow-[inset_-1px_0_0_var(--border)]',
                    on ? 'max-sm:bg-[color-mix(in_oklch,var(--primary-soft)_40%,var(--card))]' : 'max-sm:bg-card'
                  )}
                >
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span className="truncate font-medium" title={name}>{name}</span>
                    {a.attendee_type === 'guest' && <span className="shrink-0 rounded px-1 text-[10px] font-medium text-info ring-1 ring-info/40">гость</span>}
                  </div>
                  {contact &&
                    (tel ? (
                      <a href={tel} onClick={e => e.stopPropagation()} className="num inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-success hover:underline">
                        <Phone className="size-3" />
                        {contact}
                      </a>
                    ) : (
                      <span className="num block truncate text-xs text-muted-foreground">{contact}</span>
                    ))}
                </td>
                <td className={cell} onClick={e => e.stopPropagation()}>
                  <Select value={stageOf(a)} onValueChange={v => onPatch(a, onStagePatch(a, v as FunnelStage))}>
                    <SelectTrigger
                      size="sm"
                      aria-label={`Этап: ${name}`}
                      className={cn('h-6 w-auto max-w-full gap-1 rounded-full border-0 px-2 text-xs font-medium shadow-none [&_svg]:size-3 [&>span]:truncate', PILL[stage.variant])}
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {FUNNEL.map(s => (
                        <SelectItem key={s.value} value={s.value}>
                          {s.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </td>
                <td className={cell} onClick={e => e.stopPropagation()}>
                  <Select value={a.hunter_id ?? NO_HUNTER} onValueChange={v => onPatch(a, { hunter_id: v === NO_HUNTER ? null : v })}>
                    <SelectTrigger
                      size="sm"
                      aria-label={`Хантер: ${name}`}
                      className={cn('h-6 w-full gap-1 border-0 bg-transparent px-1.5 text-[13px] shadow-none hover:bg-muted [&_svg]:size-3 [&>span]:truncate', !a.hunter_id && 'text-muted-foreground')}
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NO_HUNTER}>Без хантера</SelectItem>
                      {staff.map(s => (
                        <SelectItem key={s.id} value={s.id}>
                          {s.id === me ? `${firstName(s.name)} (я)` : firstName(s.name)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </td>
                <td className={cn(cell, 'pt-2.5')}>
                  <Due a={a} today={today} />
                </td>
                <td className={cell}>
                  {a.last_comment ? (
                    <div className="space-y-0.5">
                      <Note m={a.last_comment} />
                      {a.prev_comment && <Note m={a.prev_comment} muted />}
                      {more > 0 && (
                        <button
                          type="button"
                          onClick={e => {
                            e.stopPropagation()
                            onOpen(a)
                          }}
                          className="text-[11px] font-medium text-primary hover:underline"
                        >
                          ещё {more}
                        </button>
                      )}
                    </div>
                  ) : (
                    <span className="text-[13px] text-muted-foreground/70">Комментариев нет</span>
                  )}
                  {on && (
                    <>
                      <RowComposer key={a.id} base={urlOf(eventId, a.id)} name={name} onSaved={onNoted} />
                      <button
                        type="button"
                        onClick={e => {
                          e.stopPropagation()
                          onOpen(a)
                        }}
                        className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground hover:text-foreground"
                      >
                        <MessageSquareText className="size-3" /> Вся история{a.comments_count ? ` · ${a.comments_count}` : ''}
                      </button>
                    </>
                  )}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {!sorted.length && <p className="px-4 py-10 text-center text-sm text-muted-foreground">Никого не нашлось</p>}
    </div>
  )
}
