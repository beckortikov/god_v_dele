'use client'

import * as React from 'react'
import { toast } from 'sonner'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Field, FieldGroup } from '@/components/erp/field'
import { Segmented } from '@/components/erp/segmented'
import { todayISO } from '@/lib/format'
import { findGuestProgram, memberPrograms } from '@/lib/participant-kind'

export type QuickKind = 'guest' | 'member'

/** What the new person looks like to the forms that list participants. */
export interface QuickPerson {
  id: string
  name: string
  phone: string | null
  email?: string | null
  program_id: string
  status: string
  tariff?: number
  program?: { id?: string; name: string; price_per_month: number } | null
}

interface ProgramRow {
  id: string
  name: string
  price_per_month?: number | null
}

const digits = (s?: string | null) => (s ?? '').replace(/\D/g, '')

/**
 * A payer who is not in the base yet: a guest (the «Гостевой» program) or a member of a program,
 * created right from the payment form. `existing` is used to warn about a phone that is already there.
 */
export function QuickPersonDialog({
  open,
  onOpenChange,
  initialName,
  defaultKind = 'guest',
  existing = [],
  onCreated,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  initialName?: string
  defaultKind?: QuickKind
  existing?: { id: string; name: string; phone?: string | null }[]
  onCreated: (p: QuickPerson) => void
}) {
  const [programs, setPrograms] = React.useState<ProgramRow[] | null>(null)
  const [kind, setKind] = React.useState<QuickKind>(defaultKind)
  const [name, setName] = React.useState('')
  const [phone, setPhone] = React.useState('')
  const [programId, setProgramId] = React.useState('')
  const [tariff, setTariff] = React.useState('')
  const [errors, setErrors] = React.useState<Record<string, string>>({})
  const [saving, setSaving] = React.useState(false)

  React.useEffect(() => {
    if (!open) return
    setKind(defaultKind)
    // What was typed in the search: a number goes to the phone, anything else to the name
    const typed = (initialName ?? '').trim()
    const looksLikePhone = /^[+\d][\d\s()-]{5,}$/.test(typed)
    setName(looksLikePhone ? '' : typed)
    setPhone(looksLikePhone ? typed : '')
    setProgramId('')
    setTariff('')
    setErrors({})
    if (programs === null) {
      fetch('/api/programs')
        .then(r => r.json())
        .then(r => setPrograms(Array.isArray(r?.data) ? r.data : []))
        .catch(() => setPrograms([]))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const guestProgram = programs ? findGuestProgram(programs) : undefined
  const groups = programs ? memberPrograms(programs) : []
  const chosen = groups.find(p => p.id === programId)
  const same = digits(phone).length >= 7 ? existing.find(p => digits(p.phone).endsWith(digits(phone).slice(-9))) : undefined

  const submit = async () => {
    const errs: Record<string, string> = {}
    if (!name.trim()) errs.name = 'Укажите имя'
    if (kind === 'member' && !programId) errs.program = 'Выберите программу'
    if (kind === 'guest' && programs && !guestProgram) errs.program = 'Нет программы «Гостевой»: создайте её на странице «Программы»'
    if (tariff && !(Number(tariff) >= 0)) errs.tariff = 'Число'
    setErrors(errs)
    if (Object.keys(errs).length) return
    const program = kind === 'guest' ? guestProgram : chosen
    if (!program) return

    setSaving(true)
    try {
      const res = await fetch('/api/participants', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          phone: phone.trim() || null,
          program_id: program.id,
          start_date: todayISO(),
          status: 'active',
          ...(kind === 'member' && tariff ? { tariff: Number(tariff) } : {}),
        }),
      })
      const result = await res.json().catch(() => ({}))
      if (!res.ok || result.error) throw new Error(result.error || `Ошибка ${res.status}`)
      const made = (Array.isArray(result.data) ? result.data[0] : result.data) as QuickPerson
      toast.success(kind === 'guest' ? 'Гость добавлен в базу' : 'Участник добавлен в базу', { description: `${made.name} · ${program.name}` })
      onCreated({ ...made, program: made.program ?? { id: program.id, name: program.name, price_per_month: Number(program.price_per_month) || 0 } })
      onOpenChange(false)
    } catch (e) {
      toast.error('Не удалось добавить', { description: (e as Error).message })
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={o => !saving && onOpenChange(o)}>
      <DialogContent className="sm:max-w-md">
        <form
          onSubmit={e => {
            e.preventDefault()
            e.stopPropagation()
            submit()
          }}
          // The dialog sits inside another form's sheet: keep its keys and submit to itself
          onKeyDown={e => e.stopPropagation()}
          className="space-y-4"
        >
          <DialogHeader>
            <DialogTitle>Новый плательщик</DialogTitle>
            <DialogDescription>Его нет в базе — добавьте и сразу примите оплату</DialogDescription>
          </DialogHeader>
          <Segmented
            aria-label="Кто"
            value={kind}
            onChange={v => {
              setKind(v)
              setErrors({})
            }}
            options={[
              { value: 'guest', label: 'Гость' },
              { value: 'member', label: 'Участник программы' },
            ]}
          />
          <FieldGroup>
            <Field label="Имя" htmlFor="qp-name" required hint={errors.name && <span className="text-destructive">{errors.name}</span>}>
              <Input id="qp-name" autoFocus value={name} onChange={e => setName(e.target.value)} placeholder="Фамилия и имя" aria-invalid={!!errors.name || undefined} />
            </Field>
            <Field
              label="Телефон"
              htmlFor="qp-phone"
              hint={same && <span className="text-[color-mix(in_oklch,var(--warning)_75%,var(--foreground))]">Такой номер уже есть: {same.name}. Возможно, его стоит выбрать из списка</span>}
            >
              <Input id="qp-phone" type="tel" inputMode="tel" value={phone} onChange={e => setPhone(e.target.value)} placeholder="+992 …" />
            </Field>
            {kind === 'member' ? (
              <>
                <Field label="Программа" required hint={errors.program && <span className="text-destructive">{errors.program}</span>}>
                  <Select
                    value={programId}
                    onValueChange={v => {
                      setProgramId(v)
                      const p = groups.find(x => x.id === v)
                      if (p?.price_per_month && !tariff) setTariff(String(p.price_per_month))
                    }}
                  >
                    <SelectTrigger className="w-full" aria-invalid={!!errors.program || undefined}>
                      <SelectValue placeholder={programs === null ? 'Загрузка…' : 'Выберите программу'} />
                    </SelectTrigger>
                    <SelectContent>
                      {groups.map(p => (
                        <SelectItem key={p.id} value={p.id}>
                          {p.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field label="Тариф в месяц, $" htmlFor="qp-tariff" hint={errors.tariff ? <span className="text-destructive">{errors.tariff}</span> : 'Пусто — как у программы'}>
                  <Input id="qp-tariff" inputMode="decimal" value={tariff} onChange={e => setTariff(e.target.value.replace(',', '.'))} className="num" />
                </Field>
              </>
            ) : (
              errors.program && <p className="text-sm text-destructive">{errors.program}</p>
            )}
          </FieldGroup>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={saving}>
              Отмена
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? 'Добавление…' : 'Добавить'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
