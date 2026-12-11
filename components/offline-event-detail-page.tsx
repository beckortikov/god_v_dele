'use client'

import * as React from 'react'
import { toast } from 'sonner'
import {
  ArrowLeft,
  Building2,
  HandCoins,
  Plus,
  CalendarDays,
  ChevronDown,
  FileSpreadsheet,
  MapPin,
  MoreHorizontal,
  Pencil,
  Receipt,
  SearchX,
  Trash2,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react'

import { cn } from '@/lib/utils'
import { formatDate, formatMoney, formatNumber, plural, todayISO } from '@/lib/format'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { PageContainer, Panel, PanelToolbar } from '@/components/erp/page-header'
import { StatStrip } from '@/components/erp/stat-strip'
import { Segmented } from '@/components/erp/segmented'
import { SearchInput } from '@/components/erp/search-input'
import { EmptyState } from '@/components/erp/empty-state'
import { TableSkeleton, TotalsBar, dangerIconCls, rowActionsCls } from '@/components/erp/table-parts'
import { useConfirm } from '@/components/erp/confirm'
import { BulkBar, SelectCell, SelectHeadCell, requestOk, useBulkRunner, useRowSelection } from '@/components/erp/bulk'
import { EventSheet } from '@/components/events/event-sheet'
import { AddAttendeesSheet, EditAttendeeSheet } from '@/components/events/attendee-sheets'
import { EventExpenseSheet } from '@/components/events/event-expense-sheet'
import { EventPaymentSheet } from '@/components/events/event-payment-sheet'
import { LoanSheet, RepaymentSheet, SupplierSheet } from '@/components/events/money-sheets'
import { LoansPanel, ObligationsPanel, SuppliersPanel } from '@/components/events/money-panels'
import { sourceLabel } from '@/lib/event-money'
import { exportEventToExcel } from '@/components/events/event-export'
import { FunnelStrip, type StageFilter } from '@/components/events/funnel-strip'
import { CallbackCell, PersonCell, StageCell, TeamPanel } from '@/components/events/funnel-parts'
import { FUNNEL, FUNNEL_STAGES, contactDue, funnelOf, type FunnelStage, type TeamRow } from '@/lib/event-funnel'
import {
  ATTENDANCE,
  EVENT_STATUS,
  attendanceOf,
  attendeeContact,
  attendeeName,
  categoryLabel,
  fmtPct,
  num,
  type AccountLite,
  type Attendee,
  type EventExpense,
  type EventLoan,
  type EventMoney,
  type EventRepayment,
  type EventSupplier,
  type EventParticipant,
  type EventStatus,
  type FinancialSummary,
  type OfflineEvent,
} from '@/components/events/types'

interface EventDetailPageProps {
  eventId: string
  onBack: () => void
}

type Tab = 'attendees' | 'expenses' | 'suppliers' | 'loans' | 'finance'
type TypeFilter = 'all' | 'participant' | 'guest'

export function EventDetailPage({ eventId, onBack }: EventDetailPageProps) {
  const confirm = useConfirm()
  const [event, setEvent] = React.useState<OfflineEvent | null>(null)
  const [attendees, setAttendees] = React.useState<Attendee[]>([])
  const [expenses, setExpenses] = React.useState<EventExpense[]>([])
  const [summary, setSummary] = React.useState<FinancialSummary | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [participantsList, setParticipantsList] = React.useState<EventParticipant[]>([])
  const [team, setTeam] = React.useState<TeamRow[] | undefined>(undefined)
  const [money, setMoney] = React.useState<EventMoney | null>(null)
  const [moneyNote, setMoneyNote] = React.useState<string | null>(null)
  const [accounts, setAccounts] = React.useState<AccountLite[]>([])

  const [tab, setTab] = React.useState<Tab>('attendees')
  const [query, setQuery] = React.useState('')
  const [typeFilter, setTypeFilter] = React.useState<TypeFilter>('all')

  // Sheets
  const [addOpen, setAddOpen] = React.useState(false)
  const [payOpen, setPayOpen] = React.useState(false)
  const [editAttendee, setEditAttendee] = React.useState<Attendee | null>(null)
  const [editAttendeeOpen, setEditAttendeeOpen] = React.useState(false)
  const [expenseOpen, setExpenseOpen] = React.useState(false)
  const [editingExpense, setEditingExpense] = React.useState<EventExpense | null>(null)
  const [eventSheetOpen, setEventSheetOpen] = React.useState(false)
  const [payFor, setPayFor] = React.useState<string | null>(null)
  const [supplierOpen, setSupplierOpen] = React.useState(false)
  const [editingSupplier, setEditingSupplier] = React.useState<EventSupplier | null>(null)
  const [loanOpen, setLoanOpen] = React.useState(false)
  const [editingLoan, setEditingLoan] = React.useState<EventLoan | null>(null)
  const [repayOpen, setRepayOpen] = React.useState(false)
  const [repayLoan, setRepayLoan] = React.useState<EventLoan | null>(null)

  // Fetch Data (the skeleton shows only on the first load; refreshes are silent)
  const fetchData = React.useCallback(async () => {
    try {
      const [eventRes, attendeesRes, expensesRes, summaryRes, participantsRes, moneyRes, accountsRes] = await Promise.all([
        fetch(`/api/offline-events/${eventId}`).then(r => r.json()),
        fetch(`/api/offline-events/${eventId}/attendees`).then(r => r.json()),
        fetch(`/api/offline-events/${eventId}/expenses`).then(r => r.json()),
        fetch(`/api/offline-events/${eventId}/financial-summary`).then(r => r.json()),
        fetch(`/api/participants`).then(r => r.json()),
        fetch(`/api/offline-events/${eventId}/money`).then(r => r.json()).catch(() => ({})),
        fetch(`/api/accounts`).then(r => r.json()).catch(() => []),
      ])

      setMoney(moneyRes.data ?? null)
      setMoneyNote(moneyRes.data ? null : moneyRes.message || moneyRes.error || null)
      if (Array.isArray(accountsRes)) setAccounts(accountsRes.map((a: any) => ({ id: a.id, name: a.name, currency: a.currency, balance: num(a.balance) })))

      if (eventRes.data) setEvent(eventRes.data)
      if (attendeesRes.data) setAttendees(attendeesRes.data)
      setTeam(attendeesRes.team)
      if (expensesRes.data) setExpenses(expensesRes.data)
      if (summaryRes.data) setSummary(summaryRes.data)
      if (participantsRes.data) setParticipantsList(participantsRes.data)
    } catch (error) {
      console.error('Error loading event details:', error)
    } finally {
      setLoading(false)
    }
  }, [eventId])

  React.useEffect(() => {
    setLoading(true)
    fetchData()
  }, [fetchData])

  // ---------- Actions ----------
  const handleDeleteAttendee = async (a: Attendee) => {
    const ok = await confirm({
      title: `Убрать «${attendeeName(a)}» из события?`,
      description: num(a.payment_received) > 0 ? `Оплата ${formatMoney(a.payment_received)} тоже исчезнет из доходов события.` : 'Действие нельзя отменить.',
      confirmText: 'Удалить',
      destructive: true,
    })
    if (!ok) return
    try {
      const res = await fetch(`/api/offline-events/${eventId}/attendees/${a.id}`, { method: 'DELETE' })
      const result = await res.json().catch(() => ({}))
      if (!res.ok || result.error) throw new Error(result.error || `Ошибка ${res.status}`)
      toast.success('Участник удалён')
      fetchData()
    } catch (err: any) {
      toast.error('Не удалось удалить участника', { description: err.message })
    }
  }

  const handleDeleteExpense = async (e: EventExpense) => {
    const ok = await confirm({
      title: 'Удалить расход?',
      description: `«${e.name}» на ${formatMoney(e.amount)}. Действие нельзя отменить.`,
      confirmText: 'Удалить',
      destructive: true,
    })
    if (!ok) return
    try {
      const res = await fetch(`/api/offline-events/${eventId}/expenses/${e.id}`, { method: 'DELETE' })
      const result = await res.json().catch(() => ({}))
      if (!res.ok || result.error) throw new Error(result.error || `Ошибка ${res.status}`)
      toast.success('Расход удалён')
      fetchData()
    } catch (err: any) {
      toast.error('Не удалось удалить расход', { description: err.message })
    }
  }

  const handleStatusChange = async (newStatus: string) => {
    try {
      const res = await fetch(`/api/offline-events/${eventId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: newStatus }),
      })
      const result = await res.json()
      if (result.error) throw new Error(result.error)

      setEvent(prev => (prev ? { ...prev, status: newStatus as EventStatus } : null))
      toast.success(`Статус: ${EVENT_STATUS[newStatus as EventStatus]?.label ?? newStatus}`)
    } catch (error: any) {
      toast.error('Не удалось изменить статус', { description: error.message })
    }
  }

  /** Quick change right from the table (attendance mark, funnel stage), shown at once and rolled back on error. */
  const patchAttendee = async (a: Attendee, patch: Partial<Attendee>, failText: string) => {
    const prev = attendees
    setAttendees(list => list.map(x => (x.id === a.id ? { ...x, ...patch } : x)))
    try {
      const res = await fetch(`/api/offline-events/${eventId}/attendees/${a.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      })
      const result = await res.json()
      if (result.error) throw new Error(result.error)
      fetchData()
    } catch (err: any) {
      setAttendees(prev)
      toast.error(failText, { description: err.message })
    }
  }
  const handleAttendanceChange = (a: Attendee, status: string) => {
    if (status !== a.attendance_status) patchAttendee(a, { attendance_status: status }, 'Не удалось изменить статус')
  }
  const handleStageChange = (a: Attendee, stage: FunnelStage) => {
    if (stage === (a.funnel_stage || 'new')) return
    const done = stage === 'paid' || stage === 'declined'
    patchAttendee(a, { funnel_stage: stage, ...(done && a.next_contact_on ? { next_contact_on: null } : {}) }, 'Не удалось изменить этап')
  }

  const handleDeleteEvent = async () => {
    if (!event) return
    const ok = await confirm({
      title: `Удалить «${event.name}»?`,
      description: 'Событие будет удалено вместе со списком участников. Действие нельзя отменить.',
      confirmText: 'Удалить событие',
      destructive: true,
    })
    if (!ok) return
    try {
      const res = await fetch(`/api/offline-events/${event.id}`, { method: 'DELETE' })
      const result = await res.json().catch(() => ({}))
      if (!res.ok || result.error) throw new Error(result.error || `Ошибка ${res.status}`)
      toast.success('Событие удалено')
      onBack()
    } catch (err: any) {
      toast.error('Не удалось удалить событие', { description: err.message })
    }
  }

  const openExpense = (e: EventExpense | null, supplierId: string | null = null) => {
    setEditingExpense(e)
    setPayFor(supplierId)
    setExpenseOpen(true)
  }
  const openSupplier = (s: EventSupplier | null) => {
    setEditingSupplier(s)
    setSupplierOpen(true)
  }
  const openLoan = (l: EventLoan | null) => {
    setEditingLoan(l)
    setLoanOpen(true)
  }

  const removeThing = async (url: string, title: string, description: string, done: string) => {
    const ok = await confirm({ title, description, confirmText: 'Удалить', destructive: true })
    if (!ok) return
    try {
      const res = await fetch(url, { method: 'DELETE' })
      const result = await res.json().catch(() => ({}))
      if (!res.ok || result.error) throw new Error(result.error || `Ошибка ${res.status}`)
      toast.success(done)
      fetchData()
    } catch (err: any) {
      toast.error('Не удалось удалить', { description: err.message })
    }
  }
  const deleteSupplier = (s: EventSupplier) =>
    removeThing(
      `/api/offline-events/${eventId}/suppliers/${s.id}`,
      `Удалить поставщика «${s.name}»?`,
      s.totals.payments ? 'Его оплаты останутся в расходах мероприятия, только без поставщика.' : 'Действие нельзя отменить.',
      'Поставщик удалён'
    )
  const deleteLoan = (l: EventLoan) =>
    removeThing(
      `/api/offline-events/${eventId}/loans/${l.id}`,
      'Удалить займ?',
      `${l.repayments.length ? 'Возвраты по нему тоже удалятся. ' : ''}${l.totals.spent_usd > 0 ? 'Оплаты из этого займа останутся в расходах, без источника. ' : ''}${l.source === 'account' ? 'Баланс счёта пересчитается.' : ''}`.trim() || 'Действие нельзя отменить.',
      'Займ удалён'
    )
  const deleteRepayment = (l: EventLoan, r: EventRepayment) =>
    removeThing(`/api/offline-events/${eventId}/loans/${l.id}/repayments/${r.id}`, 'Удалить возврат?', `${formatMoney(num(r.original_amount), r.currency)} от ${formatDate(r.repaid_on)}`, 'Возврат удалён')
  const openAttendee = (a: Attendee) => {
    setEditAttendee(a)
    setEditAttendeeOpen(true)
  }

  const runExport = () => {
    if (!event) return
    try {
      exportEventToExcel(event, attendees, expenses, summary)
    } catch (err: any) {
      toast.error('Не удалось сформировать файл', { description: err?.message })
    }
  }

  // ---------- Render ----------
  if (loading) return <DetailSkeleton onBack={onBack} />
  if (!event) {
    return (
      <PageContainer>
        <BackButton onBack={onBack} />
        <Panel>
          <EmptyState
            icon={SearchX}
            title="Событие не найдено"
            description="Возможно, его удалили. Вернитесь к списку событий."
            action={
              <Button size="sm" variant="outline" onClick={onBack}>
                К списку событий
              </Button>
            }
          />
        </Panel>
      </PageContainer>
    )
  }

  const st = EVENT_STATUS[event.status] ?? { label: event.status, variant: 'secondary' as const }
  const totalIncome = num(summary?.total_income ?? event.total_income)
  const totalExpenses = num(summary?.total_expenses ?? event.total_expenses)
  const balance = num(summary?.balance ?? event.balance)
  const roi = num(summary?.roi)
  const attendedCount = attendees.filter(a => a.attendance_status === 'attended').length
  const guestsCount = attendees.filter(a => a.attendee_type === 'guest').length
  const existingParticipantIds = new Set(attendees.map(a => a.participant_id).filter(Boolean) as string[])

  return (
    <PageContainer>
      {/* Header */}
      <BackButton onBack={onBack} />
      <div className="mb-5 flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight sm:text-[22px]">{event.name}</h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
            <span className="flex items-center gap-1.5">
              <CalendarDays className="size-3.5" />
              {formatDate(event.event_date, 'long')}
            </span>
            {event.location && (
              <span className="flex items-center gap-1.5">
                <MapPin className="size-3.5" />
                {event.location}
              </span>
            )}
            {event.description && <span className="max-w-xl truncate">{event.description}</span>}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Select value={event.status} onValueChange={handleStatusChange}>
            <SelectTrigger size="sm" className="min-w-40" aria-label="Статус события">
              <span className="flex items-center gap-2">
                <span
                  className={cn(
                    'size-2 rounded-full',
                    st.variant === 'success' ? 'bg-success' : st.variant === 'info' ? 'bg-info' : 'bg-muted-foreground/60'
                  )}
                />
                {st.label}
              </span>
            </SelectTrigger>
            <SelectContent align="end">
              {(Object.keys(EVENT_STATUS) as EventStatus[]).map(k => (
                <SelectItem key={k} value={k}>
                  {EVENT_STATUS[k].label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="icon-sm" aria-label="Действия с событием">
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => setEventSheetOpen(true)}>
                <Pencil /> Изменить событие
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={runExport}>
                <FileSpreadsheet /> Экспорт в Excel
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={handleDeleteEvent}>
                <Trash2 /> Удалить событие
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" variant="outline">
                <Receipt /> Деньги <ChevronDown />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => openExpense(null)}>
                <Receipt /> Расход или оплата
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => openSupplier(null)} disabled={!money}>
                <Building2 /> Поставщик
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => openLoan(null)} disabled={!money}>
                <HandCoins /> Взяли в долг
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button size="sm" variant="outline" onClick={() => setPayOpen(true)}>
            <Wallet /> Принять оплату
          </Button>
          <Button size="sm" onClick={() => setAddOpen(true)}>
            <UserPlus /> Добавить участников
          </Button>
        </div>
      </div>

      {/* Key numbers */}
      <StatStrip
        stats={[
          {
            label: 'Доход (факт)',
            dot: 'var(--chart-income)',
            value: formatMoney(totalIncome),
            sub: summary?.plan
              ? `оплатили ${formatNumber(summary.plan.paid_count)}${summary.plan.planned > 0 ? ` · план ${formatMoney(summary.plan.planned)}` : ''}`
              : totalIncome > 0
                ? 'получено'
                : 'оплат пока нет',
            onClick: () => setTab('finance'),
          },
          {
            label: 'Расходы',
            dot: 'var(--chart-expense)',
            value: formatMoney(totalExpenses),
            sub: `${formatNumber(expenses.length)} ${plural(expenses.length, ['статья', 'статьи', 'статей'])}`,
            onClick: () => setTab('expenses'),
          },
          {
            label: 'Баланс',
            value: formatMoney(balance, 'USD', { sign: true }),
            tone: balance < 0 ? 'destructive' : balance > 0 ? 'success' : 'default',
            sub: totalExpenses > 0 ? `ROI ${fmtPct(roi)}` : 'расходов нет',
          },
          {
            label: 'Участники',
            value: formatNumber(attendees.length),
            sub: `пришли ${formatNumber(attendedCount)} · гостей ${formatNumber(guestsCount)}`,
            onClick: () => setTab('attendees'),
          },
        ]}
      />

      <div className="mt-6 mb-3 overflow-x-auto scrollbar-none">
        <Segmented
          aria-label="Раздел события"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'attendees', label: 'Участники', count: attendees.length },
            { value: 'expenses', label: 'Расходы', count: expenses.length },
            { value: 'suppliers', label: 'Поставщики', count: money?.suppliers.length ?? 0 },
            { value: 'loans', label: 'Займы', count: money?.loans.length ?? 0 },
            { value: 'finance', label: 'Финансы' },
          ]}
        />
      </div>

      {tab === 'attendees' ? (
        <AttendeesPanel
          eventId={eventId}
          onChanged={fetchData}
          attendees={attendees}
          query={query}
          setQuery={setQuery}
          typeFilter={typeFilter}
          setTypeFilter={setTypeFilter}
          onAdd={() => setAddOpen(true)}
          onEdit={openAttendee}
          onDelete={handleDeleteAttendee}
          onAttendance={handleAttendanceChange}
          onStage={handleStageChange}
          team={team}
        />
      ) : tab === 'expenses' ? (
        <ExpensesPanel
          eventId={eventId}
          onChanged={fetchData}
          expenses={expenses}
          onAdd={() => openExpense(null)}
          onEdit={e => openExpense(e)}
          onDelete={handleDeleteExpense}
          describe={e =>
            [money?.suppliers.find(s => s.id === e.supplier_id)?.name, sourceLabel(e, accounts, money?.loans ?? []), e.description].filter(Boolean).join(' · ')
          }
        />
      ) : tab === 'suppliers' || tab === 'loans' ? (
        !money ? (
          <Panel>
            <EmptyState icon={Wallet} title="Поставщики и займы ещё не подключены" description={moneyNote ?? 'Не удалось загрузить'} />
          </Panel>
        ) : tab === 'suppliers' ? (
          <SuppliersPanel money={money} onAdd={() => openSupplier(null)} onEdit={openSupplier} onPay={s => openExpense(null, s.id)} onDelete={deleteSupplier} />
        ) : (
          <LoansPanel
            money={money}
            accounts={accounts}
            onAdd={() => openLoan(null)}
            onEdit={openLoan}
            onRepay={l => {
              setRepayLoan(l)
              setRepayOpen(true)
            }}
            onDelete={deleteLoan}
            onDeleteRepayment={deleteRepayment}
          />
        )
      ) : (
        <>
          <FinancePanel summary={summary} attendees={attendees} expenses={expenses} income={totalIncome} spent={totalExpenses} balance={balance} roi={roi} />
          <div className="mt-3">
            <ObligationsPanel money={money} />
          </div>
        </>
      )}
      {(tab === 'suppliers' || tab === 'loans') && money && (
        <div className="mt-3">
          <Button size="sm" variant="outline" onClick={() => (tab === 'suppliers' ? openSupplier(null) : openLoan(null))}>
            <Plus /> {tab === 'suppliers' ? 'Поставщик' : 'Займ'}
          </Button>
        </div>
      )}

      <AddAttendeesSheet
        open={addOpen}
        onOpenChange={setAddOpen}
        eventId={eventId}
        participants={participantsList}
        existingIds={existingParticipantIds}
        onSaved={fetchData}
      />
      <EventPaymentSheet open={payOpen} onOpenChange={setPayOpen} eventId={eventId} attendees={attendees} participants={participantsList} onSaved={fetchData} />
      <EditAttendeeSheet open={editAttendeeOpen} onOpenChange={setEditAttendeeOpen} eventId={eventId} attendee={editAttendee} onSaved={fetchData} />
      <EventExpenseSheet
        open={expenseOpen}
        onOpenChange={setExpenseOpen}
        eventId={eventId}
        editing={editingExpense}
        onSaved={fetchData}
        suppliers={money?.suppliers}
        loans={money?.loans}
        accounts={accounts}
        presetSupplierId={payFor}
      />
      <SupplierSheet open={supplierOpen} onOpenChange={setSupplierOpen} eventId={eventId} editing={editingSupplier} onSaved={fetchData} />
      <LoanSheet open={loanOpen} onOpenChange={setLoanOpen} eventId={eventId} editing={editingLoan} accounts={accounts} onSaved={fetchData} />
      <RepaymentSheet open={repayOpen} onOpenChange={setRepayOpen} eventId={eventId} loan={repayLoan} accounts={accounts} onSaved={fetchData} />
      <EventSheet open={eventSheetOpen} onOpenChange={setEventSheetOpen} editing={event} onSaved={() => fetchData()} />
    </PageContainer>
  )
}

// ---------------------------------------------------------------------------

function BackButton({ onBack }: { onBack: () => void }) {
  return (
    <Button variant="ghost" size="sm" className="mb-2 -ml-2.5 text-muted-foreground" onClick={onBack}>
      <ArrowLeft /> Все события
    </Button>
  )
}

function DetailSkeleton({ onBack }: { onBack: () => void }) {
  return (
    <PageContainer>
      <BackButton onBack={onBack} />
      <div className="mb-5">
        <Skeleton className="h-7 w-72 max-w-full" />
        <Skeleton className="mt-2 h-4 w-48" />
      </div>
      <StatStrip loading stats={[{ label: 'Доход', value: '' }, { label: 'Расходы', value: '' }, { label: 'Баланс', value: '' }, { label: 'Участники', value: '' }]} />
      <div className="mt-6">
        <TableSkeleton rows={6} />
      </div>
    </PageContainer>
  )
}

function Money({ usd, currency, original, className }: { usd: number; currency?: string; original?: number; className?: string }) {
  return (
    <>
      <div className={cn('num', className)}>{formatMoney(usd)}</div>
      {currency === 'TJS' && num(original) > 0 && <div className="num text-xs font-normal text-muted-foreground">{formatMoney(num(original), 'TJS')}</div>}
    </>
  )
}

// ---------- Attendees ----------

function AttendeesPanel({
  eventId,
  onChanged,
  attendees,
  query,
  setQuery,
  typeFilter,
  setTypeFilter,
  onAdd,
  onEdit,
  onDelete,
  onAttendance,
  onStage,
  team,
}: {
  attendees: Attendee[]
  query: string
  setQuery: (v: string) => void
  typeFilter: TypeFilter
  setTypeFilter: (v: TypeFilter) => void
  onAdd: () => void
  onEdit: (a: Attendee) => void
  onDelete: (a: Attendee) => void
  onAttendance: (a: Attendee, status: string) => void
  onStage: (a: Attendee, stage: FunnelStage) => void
  team: TeamRow[] | undefined
  eventId: string
  onChanged: () => void
}) {
  const confirm = useConfirm()
  const [stageFilter, setStageFilter] = React.useState<StageFilter>('all')
  const today = todayISO()
  const isDue = (a: Attendee) => {
    const d = contactDue(a.next_contact_on, today)
    return d === 'overdue' || d === 'today'
  }
  const q = query.trim().toLowerCase()
  const qDigits = q.replace(/\D/g, '')
  const ofType = attendees.filter(a => typeFilter === 'all' || a.attendee_type === typeFilter)
  const stageCounts = Object.fromEntries(FUNNEL_STAGES.map(st => [st, ofType.filter(a => (a.funnel_stage || 'new') === st).length])) as Record<FunnelStage, number>
  const dueCount = ofType.filter(isDue).length
  const visible = ofType
    .filter(a => {
      if (stageFilter === 'due' ? !isDue(a) : stageFilter !== 'all' && (a.funnel_stage || 'new') !== stageFilter) return false
      if (!q) return true
      const contact = attendeeContact(a)
      if (qDigits.length >= 3 && contact.replace(/\D/g, '').includes(qDigits)) return true
      return [attendeeName(a), contact, a.payment_notes, a.last_comment?.body].some(v => v?.toLowerCase().includes(q))
    })
    // «Перезвонить» shows the longest-waiting first
    .sort((x, y) => (stageFilter === 'due' ? (x.next_contact_on || '').localeCompare(y.next_contact_on || '') : 0))
  const paid = visible.reduce((s, a) => s + num(a.payment_received), 0)
  const planned = visible.filter(a => a.funnel_stage !== 'declined').reduce((s, a) => s + num(a.price), 0)
  const participantsCount = attendees.filter(a => a.attendee_type === 'participant').length

  // ----- Selection and bulk attendance -----
  const visibleIds = visible.map(a => a.id)
  const selection = useRowSelection(visibleIds, `${typeFilter}|${stageFilter}|${query}`)
  const bulk = useBulkRunner()

  const bulkAttendance = async (status: string) => {
    const chosen = visible.filter(a => selection.isSelected(a.id))
    const targets = chosen.filter(a => a.attendance_status !== status)
    const label = attendanceOf(status).label
    if (!targets.length) {
      toast.info(`У всех выбранных уже отмечено «${label}»`)
      return
    }
    const n = targets.length
    const ok = await confirm({
      title: `Отметить «${label}»?`,
      description:
        `Присутствие изменится у ${formatNumber(n)} ${plural(n, ['человека', 'человек', 'человек'])}` +
        (chosen.length > n ? ` (ещё ${formatNumber(chosen.length - n)} уже с этой отметкой)` : '') +
        '. Оплаты не изменятся.',
      confirmText: 'Отметить',
    })
    if (!ok) return
    await bulk.run(
      targets,
      a =>
        requestOk(`/api/offline-events/${eventId}/attendees/${a.id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ attendance_status: status }),
        }),
      { done: `Отмечено «${label}»`, noun: ['человек', 'человека', 'человек'], label: attendeeName }
    )
    selection.clear()
    onChanged()
  }

  const bulkStage = async (stage: FunnelStage) => {
    const chosen = visible.filter(a => selection.isSelected(a.id))
    const targets = chosen.filter(a => (a.funnel_stage || 'new') !== stage)
    const label = funnelOf(stage).label
    if (!targets.length) {
      toast.info(`У всех выбранных уже этап «${label}»`)
      return
    }
    const n = targets.length
    const ok = await confirm({
      title: `Перевести на этап «${label}»?`,
      description:
        `Этап изменится у ${formatNumber(n)} ${plural(n, ['человека', 'человек', 'человек'])}` +
        (chosen.length > n ? ` (ещё ${formatNumber(chosen.length - n)} уже на этом этапе)` : '') +
        '. Оплаты не изменятся.',
      confirmText: 'Перевести',
    })
    if (!ok) return
    const done = stage === 'paid' || stage === 'declined'
    await bulk.run(
      targets,
      a =>
        requestOk(`/api/offline-events/${eventId}/attendees/${a.id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ funnel_stage: stage, ...(done ? { next_contact_on: null } : {}) }),
        }),
      { done: `Этап «${label}»`, noun: ['человек', 'человека', 'человек'], label: attendeeName }
    )
    selection.clear()
    onChanged()
  }

  return (
    <>
      {attendees.length > 0 && (
        <FunnelStrip counts={stageCounts} due={dueCount} total={ofType.length} value={stageFilter} onChange={setStageFilter} />
      )}
      <Panel>
        {attendees.length > 0 && (
          <PanelToolbar>
            <SearchInput value={query} onChange={setQuery} placeholder="Имя, телефон или комментарий" className="sm:w-72" />
            <Segmented
              size="sm"
              aria-label="Тип"
              value={typeFilter}
              onChange={setTypeFilter}
              options={[
                { value: 'all', label: 'Все', count: attendees.length },
                { value: 'participant', label: 'Участники', count: participantsCount },
                { value: 'guest', label: 'Гости', count: attendees.length - participantsCount },
              ]}
            />
          </PanelToolbar>
        )}
        {visible.length === 0 ? (
          <EmptyState
            icon={Users}
            title={attendees.length ? 'Никого не найдено' : 'Список пока пуст'}
            description={attendees.length ? 'Измените поиск или фильтр' : 'Добавьте участников программ или гостей, чтобы вести приглашение, оплаты и присутствие'}
            action={
              !attendees.length ? (
                <Button size="sm" onClick={onAdd}>
                  <UserPlus /> Добавить участников
                </Button>
              ) : stageFilter !== 'all' ? (
                <Button size="sm" variant="outline" onClick={() => setStageFilter('all')}>
                  Показать все этапы
                </Button>
              ) : undefined
            }
          />
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <SelectHeadCell selection={selection} label="Выбрать всех" />
                  <TableHead>Имя</TableHead>
                  <TableHead>Этап</TableHead>
                  <TableHead className="max-md:hidden">Перезвонить</TableHead>
                  <TableHead className="max-lg:hidden">Присутствие</TableHead>
                  <TableHead className="text-right">Оплачено</TableHead>
                  <TableHead className="w-20" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {visible.map(a => {
                  const name = attendeeName(a)
                  const att = attendanceOf(a.attendance_status)
                  const amount = num(a.payment_received)
                  return (
                    <TableRow
                      key={a.id}
                      className="group cursor-pointer"
                      data-state={selection.isSelected(a.id) ? 'selected' : undefined}
                      onClick={() => onEdit(a)}
                    >
                      <SelectCell selection={selection} id={a.id} label={`Выбрать: ${name}`} />
                      <TableCell className="max-w-96 whitespace-normal">
                        <PersonCell a={a} />
                      </TableCell>
                      <TableCell onClick={e => e.stopPropagation()}>
                        <StageCell a={a} onStage={onStage} />
                      </TableCell>
                      <TableCell className="max-md:hidden">
                        <CallbackCell a={a} today={today} />
                      </TableCell>
                      <TableCell className="max-lg:hidden" onClick={e => e.stopPropagation()}>
                        <Select value={a.attendance_status} onValueChange={v => onAttendance(a, v)}>
                          <SelectTrigger
                            size="sm"
                            aria-label={`Присутствие: ${name}`}
                            className="-ml-2 h-7 gap-1 border-transparent bg-transparent px-2 shadow-none hover:border-input dark:bg-transparent [&>svg]:opacity-0 group-hover:[&>svg]:opacity-60"
                          >
                            <Badge variant={att.variant}>{att.label}</Badge>
                          </SelectTrigger>
                          <SelectContent>
                            {ATTENDANCE.map(o => (
                              <SelectItem key={o.value} value={o.value}>
                                {o.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </TableCell>
                      <TableCell className="text-right">
                        {amount > 0 ? (
                          <>
                            <Money usd={amount} currency={a.currency} original={a.original_amount} className="font-medium text-success" />
                            {num(a.price) > amount + 0.005 && <div className="num text-xs text-muted-foreground">из {formatMoney(num(a.price))}</div>}
                          </>
                        ) : num(a.price) > 0 ? (
                          <span className="num text-xs text-muted-foreground" title="Цена участия (план), денег ещё нет">
                            план {formatMoney(num(a.price))}
                          </span>
                        ) : (
                          <span className="text-muted-foreground/70">—</span>
                        )}
                      </TableCell>
                      <TableCell className="text-right" onClick={e => e.stopPropagation()}>
                        <div className={rowActionsCls}>
                          <Button variant="ghost" size="icon-sm" aria-label="Изменить" className="text-muted-foreground" onClick={() => onEdit(a)}>
                            <Pencil />
                          </Button>
                          <Button variant="ghost" size="icon-sm" aria-label="Удалить" className={dangerIconCls} onClick={() => onDelete(a)}>
                            <Trash2 />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
            <TotalsBar
              label={`${formatNumber(visible.length)} ${plural(visible.length, ['человек', 'человека', 'человек'])}${planned > 0 ? ` · план ${formatMoney(planned)}` : ''}`}
              value={`оплачено ${formatMoney(paid)}`}
              tone={paid > 0 ? 'success' : undefined}
            />
          </>
        )}
      </Panel>
      <TeamPanel team={team} />
      <BulkBar count={selection.count} onClear={selection.clear} progress={bulk.progress}>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="sm" variant="outline">
              Этап <ChevronDown />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="center" side="top">
            <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Этап приглашения</DropdownMenuLabel>
            {FUNNEL.map(o => (
              <DropdownMenuItem key={o.value} onSelect={() => bulkStage(o.value)}>
                <Badge variant={o.variant}>{o.label}</Badge>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="sm" variant="outline">
              Присутствие <ChevronDown />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="center" side="top">
            <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Присутствие</DropdownMenuLabel>
            {ATTENDANCE.map(o => (
              <DropdownMenuItem key={o.value} onSelect={() => bulkAttendance(o.value)}>
                <Badge variant={o.variant}>{o.label}</Badge>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </BulkBar>
    </>
  )
}

// ---------- Expenses ----------

function ExpensesPanel({
  eventId,
  onChanged,
  expenses,
  onAdd,
  onEdit,
  onDelete,
  describe,
}: {
  describe: (e: EventExpense) => string
  eventId: string
  onChanged: () => void
  expenses: EventExpense[]
  onAdd: () => void
  onEdit: (e: EventExpense) => void
  onDelete: (e: EventExpense) => void
}) {
  const confirm = useConfirm()
  const total = expenses.reduce((s, e) => s + num(e.amount), 0)

  // ----- Selection and bulk delete -----
  const ids = React.useMemo(() => expenses.map(e => e.id), [expenses])
  const selection = useRowSelection(ids)
  const bulk = useBulkRunner()
  const chosen = expenses.filter(e => selection.isSelected(e.id))
  const chosenSum = chosen.reduce((s, e) => s + num(e.amount), 0)

  const bulkDelete = async () => {
    if (!chosen.length) return
    const n = chosen.length
    const ok = await confirm({
      title: `Удалить ${formatNumber(n)} ${plural(n, ['расход', 'расхода', 'расходов'])}?`,
      description: (
        <>
          На сумму <span className="num font-medium text-foreground">{formatMoney(chosenSum)}</span>. Расходы события уменьшатся, баланс пересчитается.
          Действие нельзя отменить.
        </>
      ),
      confirmText: 'Удалить',
      destructive: true,
    })
    if (!ok) return
    await bulk.run(chosen, e => requestOk(`/api/offline-events/${eventId}/expenses/${e.id}`, { method: 'DELETE' }), {
      done: 'Расходы удалены',
      noun: ['расход', 'расхода', 'расходов'],
      label: e => e.name,
    })
    selection.clear()
    onChanged()
  }

  return (
    <>
      <Panel>
        {expenses.length === 0 ? (
          <EmptyState
            icon={Wallet}
            title="Расходов пока нет"
            description="Аренда зала, еда, транспорт: всё, что потрачено на событие"
            action={
              <Button size="sm" onClick={onAdd}>
                <Receipt /> Новый расход
              </Button>
            }
          />
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <SelectHeadCell selection={selection} label="Выбрать все расходы" />
                  <TableHead className="w-28">Дата</TableHead>
                  <TableHead>Расход</TableHead>
                  <TableHead className="max-sm:hidden">Категория</TableHead>
                  <TableHead className="text-right">Сумма</TableHead>
                  <TableHead className="w-20" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {expenses.map(e => (
                  <TableRow
                    key={e.id}
                    className="group cursor-pointer"
                    data-state={selection.isSelected(e.id) ? 'selected' : undefined}
                    onClick={() => onEdit(e)}
                  >
                    <SelectCell selection={selection} id={e.id} label={`Выбрать: ${e.name}`} />
                    <TableCell className="num text-muted-foreground">{formatDate(e.expense_date)}</TableCell>
                    <TableCell className="max-w-80 whitespace-normal">
                      <div className="truncate font-medium">{e.name}</div>
                      {describe(e) && <div className="truncate text-xs text-muted-foreground">{describe(e)}</div>}
                    </TableCell>
                    <TableCell className="max-sm:hidden">
                      <Badge variant="secondary">{categoryLabel(e.category)}</Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <Money usd={-num(e.amount)} currency={e.currency} original={e.original_amount} className="font-medium" />
                    </TableCell>
                    <TableCell className="text-right" onClick={ev => ev.stopPropagation()}>
                      <div className={rowActionsCls}>
                        <Button variant="ghost" size="icon-sm" aria-label="Изменить" className="text-muted-foreground" onClick={() => onEdit(e)}>
                          <Pencil />
                        </Button>
                        <Button variant="ghost" size="icon-sm" aria-label="Удалить" className={dangerIconCls} onClick={() => onDelete(e)}>
                          <Trash2 />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <TotalsBar label={`${formatNumber(expenses.length)} ${plural(expenses.length, ['расход', 'расхода', 'расходов'])}`} value={formatMoney(-total)} />
          </>
        )}
      </Panel>
      <BulkBar count={selection.count} onClear={selection.clear} progress={bulk.progress} summary={`· ${formatMoney(-chosenSum)}`}>
        <Button size="sm" variant="outline" className={dangerIconCls} onClick={bulkDelete}>
          <Trash2 /> Удалить
        </Button>
      </BulkBar>
    </>
  )
}

// ---------- Finance ----------

function FinancePanel({
  summary,
  attendees,
  expenses,
  income,
  spent,
  balance,
  roi,
}: {
  summary: FinancialSummary | null
  attendees: Attendee[]
  expenses: EventExpense[]
  income: number
  spent: number
  balance: number
  roi: number
}) {
  const guest = num(summary?.income_breakdown?.guest_payments)
  const other = num(summary?.income_breakdown?.other_income)
  const breakdown = summary?.expense_breakdown
    ? Object.entries(summary.expense_breakdown).map(([k, v]) => ({ key: k, value: num(v) }))
    : Object.entries(
        expenses.reduce<Record<string, number>>((acc, e) => ((acc[e.category] = (acc[e.category] || 0) + num(e.amount)), acc), {})
      ).map(([key, value]) => ({ key, value }))
  breakdown.sort((a, b) => b.value - a.value)
  // Totals are kept by the database; show any part not covered by expense rows
  const unexplained = spent - breakdown.reduce((t, b) => t + b.value, 0)

  const share = (v: number, of: number) => (of > 0 ? Math.round((v / of) * 100) : 0)

  const line = (label: React.ReactNode, value: number, opts?: { muted?: boolean; pctOf?: number; strong?: boolean; signed?: boolean }) => (
    <div className={cn('flex items-center gap-3 border-b py-2 text-sm last:border-0', opts?.strong && 'font-semibold')}>
      <span className={cn('min-w-0 flex-1 truncate', opts?.muted && 'pl-3 text-muted-foreground')}>{label}</span>
      {opts?.pctOf != null && <span className="num w-12 text-right text-xs text-muted-foreground">{share(value, opts.pctOf)}%</span>}
      <span className={cn('num w-28 text-right', opts?.signed && value < 0 && 'text-destructive', opts?.signed && value > 0 && 'text-success')}>
        {formatMoney(value, 'USD', { sign: opts?.signed })}
      </span>
    </div>
  )

  const counts = ATTENDANCE.map(a => ({ ...a, n: attendees.filter(x => x.attendance_status === a.value).length })).filter(a => a.n > 0)

  return (
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <Panel className="px-4 py-3.5">
        <h3 className="mb-1 text-sm font-semibold">Итоги события</h3>
        {line('Доход (факт): оплатили', income, { strong: true })}
        {line('от участников программ', other, { muted: true, pctOf: income })}
        {line('от гостей', guest, { muted: true, pctOf: income })}
        {summary?.plan && summary.plan.planned > 0 && (
          <>
            {line(`План: цена участия у ${formatNumber(summary.plan.priced)} ${plural(summary.plan.priced, ['человека', 'человек', 'человек'])}`, summary.plan.planned, { muted: true })}
            {line('ещё ожидаем по плану', summary.plan.expected_left, { muted: true })}
          </>
        )}
        {!!summary?.plan?.paid_without_amount && (
          <p className="border-b py-2 pl-3 text-xs text-[color-mix(in_oklch,var(--warning)_75%,var(--foreground))]">
            {formatNumber(summary.plan.paid_without_amount)} {plural(summary.plan.paid_without_amount, ['человек отмечен', 'человека отмечены', 'человек отмечены'])} оплатившими, но сумма оплаты не внесена
          </p>
        )}
        {line('Расходы', spent, { strong: true })}
        {breakdown.length === 0 && unexplained <= 0.005 ? (
          <p className="border-b py-2 pl-3 text-sm text-muted-foreground">Расходов нет</p>
        ) : (
          breakdown.map(b => <React.Fragment key={b.key}>{line(categoryLabel(b.key), b.value, { muted: true, pctOf: spent })}</React.Fragment>)
        )}
        {unexplained > 0.005 && line('без детализации по статьям', unexplained, { muted: true, pctOf: spent })}
        <div className="-mx-4 mt-1 -mb-3.5 flex items-center justify-between bg-muted/50 px-4 py-3">
          <span className="font-semibold">Баланс</span>
          <span className="flex items-baseline gap-3">
            <span className="num text-xs text-muted-foreground">{spent > 0 ? `ROI ${fmtPct(roi)}` : ''}</span>
            <span className={cn('num text-base font-semibold', balance < 0 && 'text-destructive', balance > 0 && 'text-success')}>
              {formatMoney(balance, 'USD', { sign: true })}
            </span>
          </span>
        </div>
      </Panel>

      <Panel className="px-4 py-3.5">
        <h3 className="mb-3 text-sm font-semibold">Присутствие</h3>
        {attendees.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">Участников пока нет</p>
        ) : (
          <>
            <div className="flex h-2 gap-0.5 overflow-hidden rounded-full">
              {counts.map(c => (
                <div
                  key={c.value}
                  style={{ flex: c.n }}
                  className={cn(
                    c.variant === 'success' && 'bg-success',
                    c.variant === 'info' && 'bg-info',
                    c.variant === 'warning' && 'bg-warning',
                    c.variant === 'destructive' && 'bg-destructive',
                    c.variant === 'secondary' && 'bg-muted-foreground/40'
                  )}
                />
              ))}
            </div>
            <div className="mt-3 divide-y">
              {counts.map(c => (
                <div key={c.value} className="flex items-center justify-between py-2 text-sm">
                  <Badge variant={c.variant}>{c.label}</Badge>
                  <span className="num">
                    {formatNumber(c.n)} <span className="text-xs text-muted-foreground">· {share(c.n, attendees.length)}%</span>
                  </span>
                </div>
              ))}
            </div>
          </>
        )}
      </Panel>
    </div>
  )
}
