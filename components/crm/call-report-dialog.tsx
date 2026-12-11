'use client'

import * as React from 'react'
import { toast } from 'sonner'
import { Check, Copy, Send } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { reportPlain } from '@/lib/call-report'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'

interface State {
  configured: boolean
  bot: string | null
  admin: boolean
  linked: boolean
  chat_title: string | null
  topic: boolean
  daily: boolean
  send_at: string
  /** Why the bot cannot write to the group, if so. */
  problem?: string | null
  /** The message as Telegram gets it: text with <b> and <blockquote>. */
  preview?: string
}

async function api<T>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined)
  const json = await res.json().catch(() => ({}))
  if (!res.ok || json.error) throw new Error(json.error || `Ошибка ${res.status}`)
  return json.data as T
}

const URL_ = '/api/crm/call-report'

/** Shows the message the way Telegram does, without putting its HTML into the page. */
function Preview({ html }: { html: string }) {
  return html.split('\n').map((line, i) => {
    const quote = line.startsWith('<blockquote>')
    return (
      <p key={i} className={quote ? 'my-0.5 rounded-r-md border-l-[3px] border-primary bg-primary-soft/50 px-2 py-1 whitespace-pre-wrap' : 'min-h-5 whitespace-pre-wrap'}>
        {line.split(/(<b>.*?<\/b>)/).map((part, j) => (part.startsWith('<b>') ? <b key={j}>{reportPlain(part)}</b> : reportPlain(part)))}
      </p>
    )
  })
}

/** «Отчёт»: how the calling goes, or the sales team's day (`sales`, a date), sent to a Telegram group or topic now or every day. */
export function CallReportDialog({ eventId, sales, onClose }: { eventId?: string; sales?: string; onClose: () => void }) {
  const [data, setData] = React.useState<State | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [command, setCommand] = React.useState<string | null>(null)
  const [copied, setCopied] = React.useState(false)
  const [time, setTime] = React.useState('18:00')
  const [busy, setBusy] = React.useState(false)
  const [confirmOff, setConfirmOff] = React.useState(false)

  const load = React.useCallback(async () => {
    try {
      const d = await api<State>(`${URL_}?${sales ? `sales=${sales}` : `event_id=${eventId}`}`)
      setData(d)
      setError(null)
      return d
    } catch (e) {
      setError((e as Error).message)
      return null
    }
  }, [eventId, sales])
  React.useEffect(() => {
    load().then(d => d && setTime(d.send_at))
  }, [load])

  // While the command is on screen, wait for it to arrive from the group
  const waiting = !!command
  React.useEffect(() => {
    if (!waiting) return
    const started = JSON.stringify([data?.chat_title, data?.topic, data?.linked])
    const timer = window.setInterval(async () => {
      const d = await load()
      if (d?.linked && JSON.stringify([d.chat_title, d.topic, d.linked]) !== started) {
        setCommand(null)
        toast.success('Группа подключена', { description: d.chat_title ?? undefined })
      }
    }, 4000)
    return () => window.clearInterval(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waiting, load])

  const run = async (body: Record<string, unknown>, done?: (d: State) => void) => {
    setBusy(true)
    try {
      const d = await api<State>(URL_, body)
      setData(old => ({ ...old, ...d }))
      done?.(d)
    } catch (e) {
      toast.error('Не получилось', { description: (e as Error).message })
    } finally {
      setBusy(false)
    }
  }
  const link = async () => {
    setBusy(true)
    try {
      setCommand((await api<{ command: string }>(URL_, { action: 'link' })).command)
      setCopied(false)
    } catch (e) {
      toast.error('Не получилось', { description: (e as Error).message })
    } finally {
      setBusy(false)
    }
  }
  const schedule = (daily: boolean, send_at: string) => run({ action: 'schedule', daily, send_at }, d => toast.success(d.daily ? `Отчёт будет приходить каждый день в ${d.send_at}` : 'Ежедневный отчёт выключен'))

  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{sales ? 'Отчёт отдела продаж' : 'Отчёт по обзвону'}</DialogTitle>
          <DialogDescription>{sales ? 'Цифры за день по отметкам в «Обзвоне». Комментарии сотрудников в группу не попадают' : 'Цифры по этапам и хантерам в группу Telegram. Имён и телефонов клиентов в отчёте нет'}</DialogDescription>
        </DialogHeader>
        {error && !data ? (
          <p className="text-sm text-destructive">{error}</p>
        ) : !data ? (
          <Skeleton className="h-64 w-full rounded-xl" />
        ) : (
          <div className="grid min-w-0 gap-4">
            <div className="rounded-xl border p-3 text-sm">
              {!data.configured ? (
                <p>Telegram-бот не подключён к сайту.</p>
              ) : command ? (
                <ol className="list-decimal space-y-2 pl-5">
                  <li>
                    Добавьте бота <b>@{data.bot}</b> в нужную группу.
                  </li>
                  <li>
                    Отправьте эту команду в тот топик, куда должны приходить отчёты:
                    <div className="mt-1.5 flex items-center gap-2">
                      <code className="min-w-0 flex-1 rounded-lg bg-muted px-2.5 py-2 text-xs break-all">{command}</code>
                      <Button
                        type="button"
                        size="icon"
                        variant="outline"
                        aria-label="Скопировать команду"
                        onClick={() => navigator.clipboard.writeText(command).then(() => setCopied(true), () => toast.error('Скопируйте команду вручную'))}
                      >
                        {copied ? <Check /> : <Copy />}
                      </Button>
                    </div>
                  </li>
                  <li>Бот ответит «Готово», и группа появится здесь. Команда действует один час.</li>
                </ol>
              ) : data.linked ? (
                <div className="flex flex-wrap items-center gap-2">
                  <p className="min-w-0 flex-1">
                    Группа: <b className="break-words">{data.chat_title || 'без названия'}</b>
                    <span className="text-muted-foreground"> · {data.topic ? 'выбранный топик' : 'общий топик'}</span>
                  </p>
                  {data.admin &&
                    (confirmOff ? (
                      <Button type="button" size="sm" variant="destructive" disabled={busy} onClick={() => run({ action: 'unlink' }, () => setConfirmOff(false))}>
                        Точно отключить
                      </Button>
                    ) : (
                      <>
                        <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={link}>
                          Сменить
                        </Button>
                        <Button type="button" size="sm" variant="ghost" onClick={() => setConfirmOff(true)}>
                          Отключить
                        </Button>
                      </>
                    ))}
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <p className="min-w-0 flex-1">Группа ещё не подключена.{!data.admin && ' Это делает администратор.'}</p>
                  {data.admin && (
                    <Button type="button" size="sm" disabled={busy} onClick={link}>
                      Подключить группу
                    </Button>
                  )}
                </div>
              )}
              {data.linked && data.problem && !command && (
                <p role="alert" className="mt-2 rounded-lg bg-warning-soft px-2.5 py-2">
                  {data.problem}. Бот: <b>@{data.bot}</b>
                </p>
              )}
              {data.linked && data.admin && !command && (
                <div className="mt-3 flex items-center gap-3 border-t pt-3">
                  <Switch id="report-daily" checked={data.daily} disabled={busy} onCheckedChange={v => schedule(v, time)} />
                  <label htmlFor="report-daily" className="flex-1">
                    Каждый день, время Душанбе
                  </label>
                  <Input
                    type="time"
                    aria-label="Время отчёта"
                    className="num w-28"
                    value={time}
                    onChange={e => setTime(e.target.value)}
                    onBlur={() => (time ? data.daily && time !== data.send_at && schedule(true, time) : setTime(data.send_at))}
                  />
                </div>
              )}
            </div>
            <div>
              <p className="mb-1.5 text-xs font-semibold text-muted-foreground">Так отчёт выглядит сейчас</p>
              <div className="max-h-[45dvh] overflow-y-auto rounded-xl bg-muted/60 p-3 text-sm break-words "><Preview html={data.preview ?? ''} /></div>
            </div>
          </div>
        )}
        <DialogFooter>
          <Button type="button" disabled={busy || !data?.linked || !!command} onClick={() => run({ action: 'send', event_id: eventId, sales }, () => toast.success('Отчёт отправлен в группу'))}>
            <Send /> Отправить сейчас
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
