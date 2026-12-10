'use client'

import * as React from 'react'
import { toast } from 'sonner'
import { Inbox, Phone, RefreshCw, UserCheck, UserPlus } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { EmptyState } from '@/components/erp/empty-state'
import { CrmSearch, DOT, PILL, clock, shortTime } from '@/components/crm/parts'
import { NewClientDialog } from '@/components/crm/clients-page'
import { LEAD_LIMITS, LEAD_STATUSES, leadStatus, type LeadStatus, type SiteLead } from '@/lib/site-leads'

const REFRESH_MS = 60_000

type Patch = Partial<Pick<SiteLead, 'status' | 'note'>> & { participant_id?: string }

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, headers: { 'Content-Type': 'application/json' } })
  const body = await res.json().catch(() => ({}))
  if (!res.ok || body?.error) throw new Error(body.error || `Ошибка ${res.status}`)
  return body as T
}

/**
 * CRM → «Заявки»: people who left their name and phone on the site (POST /api/leads). One row per
 * request: call, set the status, write a note, add to the client base. Refreshes every minute.
 */
export function LeadsPage() {
  const [items, setItems] = React.useState<SiteLead[] | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [query, setQuery] = React.useState('')
  const [filter, setFilter] = React.useState<LeadStatus | 'all'>('all')
  const [adding, setAdding] = React.useState<SiteLead | null>(null)

  const load = React.useCallback(async () => {
    try {
      const r = await api<{ data: SiteLead[] }>('/api/crm/leads')
      setItems(r.data)
      setError(null)
    } catch (e) {
      setError((e as Error).message)
    }
  }, [])
  React.useEffect(() => {
    load()
    const timer = window.setInterval(() => document.visibilityState === 'visible' && load(), REFRESH_MS)
    return () => window.clearInterval(timer)
  }, [load])

  const patch = async (l: SiteLead, p: Patch) => {
    const { participant_id: _linked, ...shown } = p
    setItems(list => list?.map(x => (x.id === l.id ? { ...x, ...shown } : x)) ?? null)
    try {
      await api(`/api/crm/leads/${l.id}`, { method: 'PATCH', body: JSON.stringify(p) })
    } catch (e) {
      toast.error('Не удалось сохранить', { description: (e as Error).message })
    }
    load()
  }

  const all = items ?? []
  const q = query.trim().toLowerCase()
  const qDigits = q.replace(/\D/g, '')
  const found = all.filter(
    l => !q || [l.name, l.phone, l.description, l.note].some(v => v?.toLowerCase().includes(q)) || (qDigits.length >= 3 && l.phone.replace(/\D/g, '').includes(qDigits))
  )
  const visible = filter === 'all' ? found : found.filter(l => l.status === filter)
  const chips = [{ value: 'all' as const, label: 'Все', dot: 'bg-current' }, ...LEAD_STATUSES.map(s => ({ value: s.value, label: s.many, dot: DOT[s.variant] }))]

  return (
    <div className="flex h-full min-h-0 flex-col bg-card">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b px-3 py-2.5 sm:px-4">
        <h1 className="text-base font-bold">Заявки с сайта</h1>
        <div className="order-last w-full sm:order-none sm:w-72">
          <CrmSearch value={query} onChange={setQuery} placeholder="Имя, телефон или текст" />
        </div>
        <div role="radiogroup" aria-label="Статус" className="order-last flex min-w-0 flex-1 basis-full gap-1.5 overflow-x-auto p-0.5 scrollbar-none lg:order-none lg:basis-0">
          {chips.map(c => {
            const on = filter === c.value
            return (
              <button
                key={c.value}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => setFilter(c.value)}
                className={cn('flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring/40', on ? 'bg-foreground text-background' : 'bg-muted hover:bg-muted/70')}
              >
                <span className={cn('size-1.5 rounded-full', c.dot)} />
                {c.label}
                <span className="num opacity-65">{c.value === 'all' ? found.length : found.filter(l => l.status === c.value).length}</span>
              </button>
            )
          })}
        </div>
        <Button type="button" variant="ghost" size="icon" className="ml-auto" aria-label="Обновить" title="Обновить" onClick={load}>
          <RefreshCw />
        </Button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {items === null && !error ? (
          <div className="space-y-3 p-4">
            {[0, 1, 2, 3].map(i => (
              <Skeleton key={i} className="h-16 w-full rounded-xl" />
            ))}
          </div>
        ) : items === null ? (
          <EmptyState icon={Inbox} title="Заявки не загрузились" description={error} action={<Button size="sm" variant="outline" onClick={load}>Повторить</Button>} />
        ) : visible.length === 0 ? (
          <EmptyState
            icon={Inbox}
            title={all.length ? 'Ничего не найдено' : 'Заявок пока нет'}
            description={all.length ? 'Измените поиск или статус' : 'Когда человек оставит имя и телефон на сайте, он появится здесь'}
          />
        ) : (
          <ul>
            {visible.map(l => (
              <LeadRow key={l.id} lead={l} onPatch={p => patch(l, p)} onAdd={() => setAdding(l)} />
            ))}
          </ul>
        )}
      </div>

      {adding && (
        <NewClientDialog
          open
          initial={{ name: adding.name, phone: adding.phone, source: 'Сайт', note: [adding.description, adding.note].filter(Boolean).join('\n').slice(0, LEAD_LIMITS.note) }}
          onClose={() => setAdding(null)}
          onSaved={id => patch(adding, { participant_id: id, status: 'done' })}
          onExisting={id => patch(adding, { participant_id: id, status: 'done' })}
        />
      )}
    </div>
  )
}

function LeadRow({ lead: l, onPatch, onAdd }: { lead: SiteLead; onPatch: (p: Patch) => void; onAdd: () => void }) {
  const [note, setNote] = React.useState(l.note ?? '')
  const [full, setFull] = React.useState(false)
  React.useEffect(() => setNote(l.note ?? ''), [l.note])
  const saveNote = () => {
    if (note.trim() !== (l.note ?? '')) onPatch({ note: note.trim(), ...(l.status === 'new' && note.trim() ? { status: 'work' as const } : {}) })
  }
  const st = leadStatus(l.status)
  const long = (l.description?.length ?? 0) > 160 || (l.description?.split('\n').length ?? 0) > 2
  return (
    <li className={cn('grid gap-x-4 gap-y-2 border-b px-3 py-3 sm:px-4 lg:grid-cols-[13rem_minmax(0,1fr)_minmax(0,15rem)_9.5rem_10.5rem] lg:items-start', l.status === 'new' && 'bg-primary-soft/30')}>
      <div className="min-w-0">
        <p className="truncate font-semibold" title={l.name}>
          {l.name}
        </p>
        <a href={`tel:${l.phone.replace(/[^\d+]/g, '')}`} className="num inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-success hover:underline">
          <Phone className="size-3.5" />
          {l.phone}
        </a>
        <p className="num text-xs text-muted-foreground" title={new Date(l.created_at).toLocaleString('ru-RU')}>
          {shortTime(l.created_at)}
          {shortTime(l.created_at) !== clock(l.created_at) && `, ${clock(l.created_at)}`}
        </p>
      </div>
      <div className="min-w-0 text-sm">
        {l.description ? (
          <>
            <p className={cn('break-words whitespace-pre-wrap', !full && 'line-clamp-2')}>{l.description}</p>
            {long && (
              <button type="button" onClick={() => setFull(f => !f)} className="text-xs font-medium text-primary hover:underline">
                {full ? 'Свернуть' : 'Показать полностью'}
              </button>
            )}
          </>
        ) : (
          <span className="text-muted-foreground">Без описания</span>
        )}
      </div>
      <input
        value={note}
        onChange={e => setNote(e.target.value)}
        onBlur={saveNote}
        onKeyDown={e => e.key === 'Enter' && !e.nativeEvent.isComposing && e.currentTarget.blur()}
        maxLength={LEAD_LIMITS.note}
        placeholder="Заметка: что сказал"
        aria-label={`Заметка: ${l.name}`}
        title={note || undefined}
        className="h-8 w-full min-w-0 rounded-lg border bg-card px-2.5 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring/50 focus-visible:ring-[3px] focus-visible:ring-ring/20"
      />
      <div className="flex min-w-0 items-center gap-2 lg:flex-col lg:items-start lg:gap-1">
        <Select value={l.status} onValueChange={v => onPatch({ status: v as LeadStatus })}>
          <SelectTrigger size="sm" aria-label={`Статус: ${l.name}`} className={cn('h-7 w-auto gap-1 rounded-full border-0 px-2.5 text-xs font-medium shadow-none [&_svg]:size-3', PILL[st.variant])}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {LEAD_STATUSES.map(s => (
              <SelectItem key={s.value} value={s.value}>
                {s.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {l.handled_by_name && <span className="max-w-full truncate text-xs text-muted-foreground">{l.handled_by_name}</span>}
      </div>
      <div className="min-w-0">
        {l.participant_id && l.client ? (
          <p className="flex items-center gap-1.5 text-xs text-success">
            <UserCheck className="size-4 shrink-0" />
            <span className="truncate" title={l.client.name}>В базе: {l.client.name}</span>
          </p>
        ) : l.client ? (
          <Button type="button" size="sm" variant="outline" className="max-w-full" title={`Этот номер уже в базе: ${l.client.name}`} onClick={() => onPatch({ participant_id: l.client!.id, status: 'done' })}>
            <UserCheck />
            <span className="truncate">Это {l.client.name}?</span>
          </Button>
        ) : (
          <Button type="button" size="sm" variant="outline" onClick={onAdd}>
            <UserPlus /> Завести в базу
          </Button>
        )}
      </div>
    </li>
  )
}
