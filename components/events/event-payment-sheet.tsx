'use client'

import * as React from 'react'
import { toast } from 'sonner'
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Field, FieldGroup } from '@/components/erp/field'
import { Combobox, type ComboOption } from '@/components/erp/combobox'
import { MoneyInput, type Currency } from '@/components/finance/money-input'
import { readPref, writePref } from '@/components/finance/types'
import { QuickPersonDialog } from '@/components/finance/quick-person-dialog'
import { formatMoney, todayISO } from '@/lib/format'
import { stageAfterPayment } from '@/lib/event-funnel'
import { addPayment } from '@/lib/event-payment'
import { isGuestProgram } from '@/lib/participant-kind'
import { EVENT_DEFAULT_RATE, LAST_RATE, attendeeName, num, type Attendee, type EventParticipant } from '@/components/events/types'

/** Picked payer: someone already on the event (`a:`) or a person from the base (`p:`). */
const onEvent = (id: string) => `a:${id}`
const fromBase = (id: string) => `p:${id}`

/**
 * «Принять оплату» on the event page: whoever paid — someone on the list, someone from the base
 * who is not on it yet, or a new guest created right here. The amount adds to what they paid before.
 */
export function EventPaymentSheet({
  open,
  onOpenChange,
  eventId,
  attendees,
  participants,
  onSaved,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  eventId: string
  attendees: Attendee[]
  participants: EventParticipant[]
  onSaved: () => void
}) {
  const [payer, setPayer] = React.useState('')
  const [amount, setAmount] = React.useState('')
  const [currency, setCurrency] = React.useState<Currency>('TJS')
  const [rate, setRate] = React.useState(EVENT_DEFAULT_RATE)
  const [notes, setNotes] = React.useState('')
  const [errors, setErrors] = React.useState<Record<string, string>>({})
  const [saving, setSaving] = React.useState(false)
  const [added, setAdded] = React.useState<EventParticipant[]>([])
  const [newPayer, setNewPayer] = React.useState<string | null>(null)

  React.useEffect(() => {
    if (!open) return
    setPayer('')
    setAmount('')
    setCurrency('TJS')
    setRate(readPref(LAST_RATE) || EVENT_DEFAULT_RATE)
    setNotes('')
    setErrors({})
  }, [open])

  const base = React.useMemo(() => [...participants, ...added.filter(a => !participants.some(p => p.id === a.id))], [participants, added])
  const onList = new Set(attendees.map(a => a.participant_id).filter(Boolean) as string[])

  const options: ComboOption[] = React.useMemo(
    () => [
      ...attendees.map(a => ({
        value: onEvent(a.id),
        label: attendeeName(a),
        group: 'На мероприятии',
        hint: num(a.payment_received) > 0 ? `оплачено ${formatMoney(num(a.payment_received))}` : (a.guest_phone || a.participant_phone || undefined),
        keywords: [a.guest_phone, a.participant_phone].filter(Boolean).join(' '),
      })),
      ...base
        .filter(p => !onList.has(p.id) && (p.status ?? 'active') === 'active')
        .map(p => ({ value: fromBase(p.id), label: p.name, group: 'Из базы — добавится на мероприятие', hint: p.program?.name, keywords: p.phone ?? '' })),
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [attendees, base]
  )

  const attendee = payer.startsWith('a:') ? attendees.find(a => a.id === payer.slice(2)) ?? null : null
  const person = payer.startsWith('p:') ? base.find(p => p.id === payer.slice(2)) ?? null : null
  const paidBefore = attendee ? num(attendee.payment_received) : 0

  const submit = async (addAnother: boolean) => {
    const errs: Record<string, string> = {}
    if (!attendee && !person) errs.payer = 'Выберите, кто заплатил'
    const value = Number(amount)
    if (!(value > 0)) errs.amount = 'Укажите сумму'
    const r = currency === 'TJS' ? Number(rate) : 1
    if (!(r > 0)) errs.amount = 'Введите корректный курс обмена'
    setErrors(errs)
    if (Object.keys(errs).length) return

    setSaving(true)
    try {
      const pay = addPayment(attendee ?? {}, value, currency, r)
      const note = notes.trim()
      let res: Response
      if (attendee) {
        const stage = stageAfterPayment(attendee.funnel_stage ?? 'new', pay.payment_received, num(attendee.price))
        res = await fetch(`/api/offline-events/${eventId}/attendees/${attendee.id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...pay,
            payment_date: todayISO(),
            funnel_stage: stage,
            ...(stage === 'paid' ? { next_contact_on: null } : {}),
            ...(note ? { payment_notes: [attendee.payment_notes, note].filter(Boolean).join('; ') } : {}),
          }),
        })
      } else {
        const guest = isGuestProgram(person!.program)
        res = await fetch(`/api/offline-events/${eventId}/attendees`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            participant_id: person!.id,
            // guests of the base keep their name on the event, like the ones brought from Instagram
            ...(guest ? { attendee_type: 'guest', guest_name: person!.name, guest_phone: person!.phone ?? null } : { attendee_type: 'participant' }),
            ...pay,
            attendance_status: 'registered',
            payment_notes: note || null,
          }),
        })
      }
      const result = await res.json().catch(() => ({}))
      if (!res.ok || result.error) throw new Error(result.error || `Ошибка ${res.status}`)
      if (currency === 'TJS') writePref(LAST_RATE, rate)
      const name = attendee ? attendeeName(attendee) : person!.name
      toast.success('Оплата принята', {
        description: `${name} · ${formatMoney(value, currency)}${paidBefore > 0 ? ` · всего ${formatMoney(pay.payment_received)}` : ''}`,
      })
      onSaved()
      if (addAnother) {
        setPayer('')
        setAmount('')
        setNotes('')
      } else {
        onOpenChange(false)
      }
    } catch (e) {
      toast.error('Не удалось сохранить оплату', { description: (e as Error).message })
    } finally {
      setSaving(false)
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent>
        <form
          className="flex h-full flex-col"
          onSubmit={e => {
            e.preventDefault()
            submit(false)
          }}
        >
          <SheetHeader>
            <SheetTitle>Принять оплату</SheetTitle>
            <SheetDescription>Кто заплатил за мероприятие. Если человека нет в базе — добавьте его прямо здесь</SheetDescription>
          </SheetHeader>
          <SheetBody>
            <FieldGroup>
              <Field label="Кто заплатил" required hint={errors.payer && <span className="text-destructive">{errors.payer}</span>}>
                <Combobox
                  value={payer}
                  onChange={v => {
                    setPayer(v)
                    setErrors(e => ({ ...e, payer: '' }))
                  }}
                  options={options}
                  placeholder="Имя или телефон"
                  searchPlaceholder="Имя или телефон…"
                  emptyText="Нет такого в базе"
                  invalid={!!errors.payer}
                  stacked
                  createLabel="Новый гость или участник"
                  onCreate={typed => setNewPayer(typed)}
                />
              </Field>
              {person && <p className="-mt-2 text-xs text-muted-foreground">{person.name} ещё не в списке мероприятия — добавится с этой оплатой</p>}
              <Field
                label="Сумма"
                htmlFor="evpay-amount"
                required
                hint={
                  errors.amount ? (
                    <span className="text-destructive">{errors.amount}</span>
                  ) : paidBefore > 0 ? (
                    `Уже оплачено ${formatMoney(paidBefore)} — эта сумма добавится`
                  ) : undefined
                }
              >
                <MoneyInput
                  id="evpay-amount"
                  amount={amount}
                  onAmountChange={setAmount}
                  currency={currency}
                  onCurrencyChange={setCurrency}
                  rate={rate}
                  onRateChange={setRate}
                  rateDate={todayISO()}
                  invalid={!!errors.amount}
                />
              </Field>
              <Field label="Комментарий" htmlFor="evpay-notes">
                <Input id="evpay-notes" value={notes} onChange={e => setNotes(e.target.value)} placeholder="Например: наличные, перевод на карту" />
              </Field>
            </FieldGroup>
          </SheetBody>
          <SheetFooter>
            <Button type="submit" disabled={saving}>
              {saving ? 'Сохранение…' : 'Принять оплату'}
            </Button>
            <Button type="button" variant="outline" disabled={saving} onClick={() => submit(true)}>
              Сохранить и ещё
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
      <QuickPersonDialog
        open={newPayer !== null}
        onOpenChange={o => !o && setNewPayer(null)}
        initialName={newPayer ?? ''}
        existing={base.map(p => ({ id: p.id, name: p.name, phone: p.phone }))}
        onCreated={p => {
          setAdded(a => [...a, { id: p.id, name: p.name, phone: p.phone ?? undefined, status: p.status, program_id: p.program_id, program: p.program ? { id: p.program.id ?? p.program_id, name: p.program.name } : undefined }])
          setPayer(fromBase(p.id))
          setErrors(e => ({ ...e, payer: '' }))
        }}
      />
    </Sheet>
  )
}
