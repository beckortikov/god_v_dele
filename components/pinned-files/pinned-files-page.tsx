'use client'

import * as React from 'react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { Database, Download, FileSpreadsheet, FileText, Image as ImageIcon, Loader2, Paperclip, Pencil, Pin, Plus, Presentation, Trash2, Users } from 'lucide-react'
import { DESCRIPTION_LIMIT, MAX_PINNED, PINNED_ACCEPT_ATTR, TITLE_LIMIT, audienceLabel, pinnedProblem, type PinnedFile } from '@/lib/pinned-files'
import { formatSize } from '@/lib/report-files'
import type { PinnedAdminData } from '@/app/api/pinned-files/route'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { PageContainer, PageHeader, Panel } from '@/components/erp/page-header'
import { Field, FieldGroup } from '@/components/erp/field'
import { EmptyState } from '@/components/erp/empty-state'
import { useConfirm } from '@/components/erp/confirm'

class MigrationRequired extends Error {}

async function call<T = any>(url: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const { json, ...rest } = init ?? {}
  const res = await fetch(url, {
    ...rest,
    headers: json !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: json !== undefined ? JSON.stringify(json) : rest.body,
  })
  const body = await res.json().catch(() => ({}))
  if (res.status === 503 && body?.error === 'pinned_migration_required') throw new MigrationRequired(body.message)
  if (!res.ok || body?.error) throw new Error(body?.error || `Сервер ответил ${res.status}`)
  return body as T
}

/** The icon tells a table from a document, a deck or a photo at a glance. */
export function PinnedFileIcon({ name, className }: { name: string; className?: string }) {
  const ext = name.slice(name.lastIndexOf('.') + 1).toLowerCase()
  if (['xlsx', 'xls', 'csv'].includes(ext)) return <FileSpreadsheet className={className ?? 'size-5 shrink-0 text-success'} />
  if (['pptx', 'ppt'].includes(ext)) return <Presentation className={className ?? 'size-5 shrink-0 text-warning'} />
  if (['jpg', 'jpeg', 'png', 'webp', 'heic'].includes(ext)) return <ImageIcon className={className ?? 'size-5 shrink-0 text-muted-foreground'} />
  return <FileText className={className ?? 'size-5 shrink-0 text-primary'} />
}

type State = { status: 'loading' } | { status: 'ready'; data: PinnedAdminData } | { status: 'migration' } | { status: 'error'; message: string }

/** Curators' page: the files pinned in participants' profiles and who sees each of them. */
export function PinnedFilesPage() {
  const confirm = useConfirm()
  const [state, setState] = React.useState<State>({ status: 'loading' })
  const [sheetOpen, setSheetOpen] = React.useState(false)
  const [editing, setEditing] = React.useState<PinnedFile | null>(null)
  const [removing, setRemoving] = React.useState<string | null>(null)

  const load = React.useCallback(async () => {
    try {
      const r = await call<{ data: PinnedAdminData }>('/api/pinned-files')
      setState({ status: 'ready', data: r.data })
    } catch (e) {
      setState(e instanceof MigrationRequired ? { status: 'migration' } : { status: 'error', message: (e as Error).message })
    }
  }, [])

  React.useEffect(() => {
    load()
  }, [load])

  const data = state.status === 'ready' ? state.data : null
  const full = !!data && data.files.length >= MAX_PINNED

  const openNew = () => {
    setEditing(null)
    setSheetOpen(true)
  }
  const openEdit = (f: PinnedFile) => {
    setEditing(f)
    setSheetOpen(true)
  }

  const remove = async (f: PinnedFile) => {
    const ok = await confirm({ title: `Убрать «${f.title}»?`, description: 'Файл будет удалён и пропадёт из профиля участников.', confirmText: 'Убрать', destructive: true })
    if (!ok) return
    setRemoving(f.id)
    try {
      await call(`/api/pinned-files/${f.id}`, { method: 'DELETE' })
      toast.success('Файл убран')
      await load()
    } catch (e) {
      toast.error('Не удалось убрать файл', { description: (e as Error).message })
    } finally {
      setRemoving(null)
    }
  }

  const header = (
    <PageHeader
      title="Файлы участникам"
      description="Шаблоны и материалы, закреплённые в профиле участника: для всех, для потока или для одной группы"
      actions={
        <Button size="sm" disabled={!data || full} onClick={openNew}>
          <Plus /> Закрепить файл
        </Button>
      }
    />
  )

  return (
    <PageContainer className="max-w-4xl">
      {header}

      {state.status === 'loading' && <Skeleton className="h-56 w-full rounded-xl" />}

      {state.status === 'migration' && (
        <Panel>
          <EmptyState
            icon={Database}
            title="Закреплённые файлы ещё не подключены"
            description={
              <>
                Один раз примените к базе файл <code className="rounded bg-muted px-1 py-0.5 text-[12px]">migrations/036_profile_pinned_files.sql</code> и обновите страницу.
              </>
            }
          />
        </Panel>
      )}

      {state.status === 'error' && (
        <Panel>
          <EmptyState
            title="Не удалось загрузить файлы"
            description={state.message}
            action={
              <Button size="sm" variant="outline" onClick={load}>
                Повторить
              </Button>
            }
          />
        </Panel>
      )}

      {data && data.files.length === 0 && (
        <Panel>
          <EmptyState
            icon={Pin}
            title="Пока ничего не закреплено"
            description="Загрузите шаблон или материал — он появится в профиле участников, в блоке «Файлы от школы»."
            action={
              <Button size="sm" onClick={openNew}>
                <Plus /> Закрепить файл
              </Button>
            }
          />
        </Panel>
      )}

      {data && data.files.length > 0 && (
        <>
          <Panel>
            <ul className="divide-y">
              {data.files.map(f => (
                <li key={f.id} className="flex items-start gap-3 px-3 py-3 sm:items-center sm:px-4">
                  <PinnedFileIcon name={f.file_name} className="mt-0.5 size-5 shrink-0 text-muted-foreground sm:mt-0" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">{f.title}</p>
                    {f.description && <p className="mt-0.5 text-xs text-muted-foreground">{f.description}</p>}
                    <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                      <Badge variant={f.program_id ? 'outline' : 'secondary'} className="gap-1">
                        <Users className="size-3" />
                        {audienceLabel(f, data.programs, data.groups)}
                      </Badge>
                      <span className="min-w-0 truncate">{f.file_name}</span>
                      {f.file_size ? <span className="num shrink-0">{formatSize(f.file_size)}</span> : null}
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-0.5">
                    <Button asChild variant="ghost" size="icon-sm" className="text-muted-foreground">
                      <a href={`/api/pinned-files?download=${f.id}`} target="_blank" rel="noreferrer noopener" aria-label={`Скачать ${f.title}`}>
                        <Download />
                      </a>
                    </Button>
                    <Button type="button" variant="ghost" size="icon-sm" aria-label={`Изменить ${f.title}`} className="text-muted-foreground" onClick={() => openEdit(f)}>
                      <Pencil />
                    </Button>
                    <Button type="button" variant="ghost" size="icon-sm" aria-label={`Убрать ${f.title}`} className="text-muted-foreground hover:text-destructive" disabled={removing === f.id} onClick={() => remove(f)}>
                      {removing === f.id ? <Loader2 className="animate-spin" /> : <Trash2 />}
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          </Panel>
          <p className="mt-3 text-xs text-muted-foreground">
            Участник видит файлы в разделе «Мой профиль», а вы — в карточке участника, «Профиль и документы».{' '}
            {full ? `Закреплено ${MAX_PINNED} файлов — это предел: чтобы добавить новый, уберите лишний.` : `Закрепить можно до ${MAX_PINNED} файлов, каждый до 50 МБ.`}
          </p>
        </>
      )}

      {data && <PinnedFileSheet open={sheetOpen} onOpenChange={setSheetOpen} file={editing} data={data} onSaved={load} />}
    </PageContainer>
  )
}

// ---------------------------------------------------------------------------

const EVERYONE = 'everyone'
const WHOLE = 'whole'

interface FormState {
  title: string
  description: string
  program_id: string
  group_id: string
}

const formOf = (f: PinnedFile | null): FormState => ({ title: f?.title ?? '', description: f?.description ?? '', program_id: f?.program_id ?? EVERYONE, group_id: f?.group_id ?? WHOLE })

/** Pin a new file (choose it, name it, say who sees it) or change the card of a pinned one. */
function PinnedFileSheet({ open, onOpenChange, file, data, onSaved }: { open: boolean; onOpenChange: (o: boolean) => void; file: PinnedFile | null; data: PinnedAdminData; onSaved: () => void | Promise<void> }) {
  const input = React.useRef<HTMLInputElement>(null)
  const [form, setForm] = React.useState<FormState>(formOf(file))
  const [picked, setPicked] = React.useState<File | null>(null)
  const [errors, setErrors] = React.useState<{ file?: string; title?: string }>({})
  const [saving, setSaving] = React.useState(false)

  React.useEffect(() => {
    if (!open) return
    setForm(formOf(file))
    setPicked(null)
    setErrors({})
  }, [open, file])

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setForm(f => ({ ...f, [k]: v }))
  const groups = data.groups.filter(g => g.program_id === form.program_id)

  const pick = (list: FileList | null) => {
    const f = list?.[0]
    if (input.current) input.current.value = ''
    if (!f) return
    const problem = pinnedProblem({ name: f.name, size: f.size, type: f.type }, data.files.length)
    if (problem) {
      setErrors(e => ({ ...e, file: problem }))
      return
    }
    setPicked(f)
    setErrors(e => ({ ...e, file: undefined }))
    // the file name is a good first title: «План продаж (шаблон).xlsx» → «План продаж (шаблон)»
    setForm(cur => (cur.title.trim() ? cur : { ...cur, title: f.name.replace(/\.[^.]+$/, '').slice(0, TITLE_LIMIT) }))
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const problems = { file: !file && !picked ? 'Выберите файл' : undefined, title: form.title.trim() ? undefined : 'Напишите название' }
    setErrors(problems)
    if (problems.file || problems.title) return

    const meta = {
      title: form.title,
      description: form.description,
      program_id: form.program_id === EVERYONE ? null : form.program_id,
      group_id: form.program_id === EVERYONE || form.group_id === WHOLE ? null : form.group_id,
    }
    setSaving(true)
    try {
      if (file) {
        await call(`/api/pinned-files/${file.id}`, { method: 'PATCH', json: meta })
        toast.success('Сохранено')
      } else if (picked) {
        const prep = await call<{ data: { key: string; signedUrl: string } }>('/api/pinned-files/prepare', { method: 'POST', json: { name: picked.name, size: picked.size, type: picked.type } })
        const body = new FormData()
        body.append('cacheControl', '3600')
        body.append('', picked)
        const put = await fetch(prep.data.signedUrl, { method: 'PUT', headers: { 'x-upsert': 'false' }, body })
        if (!put.ok) throw new Error('Файл не загрузился. Проверьте интернет и попробуйте ещё раз')
        await call('/api/pinned-files', { method: 'POST', json: { key: prep.data.key, name: picked.name, size: picked.size, ...meta } })
        toast.success('Файл закреплён', { description: 'Участники увидят его в своём профиле' })
      }
      await onSaved()
      onOpenChange(false)
    } catch (err) {
      toast.error(file ? 'Не удалось сохранить' : 'Не удалось закрепить файл', { description: (err as Error).message })
    } finally {
      setSaving(false)
    }
  }

  return (
    <Sheet open={open} onOpenChange={o => !saving && onOpenChange(o)}>
      <SheetContent>
        <form className="flex h-full flex-col" onSubmit={submit} noValidate>
          <SheetHeader>
            <SheetTitle>{file ? 'Закреплённый файл' : 'Закрепить файл'}</SheetTitle>
            <SheetDescription>{file ? 'Название, описание и кому он показан' : 'Появится в профиле участников'}</SheetDescription>
          </SheetHeader>
          <SheetBody>
            <FieldGroup>
              <Field label="Файл" required={!file} hint={errors.file ? <span className="text-destructive">{errors.file}</span> : !file ? 'Excel, Word, PowerPoint, PDF или фото до 50 МБ' : 'Чтобы заменить файл, уберите этот и закрепите новый'}>
                {file ? (
                  <div className="flex min-h-11 items-center gap-2.5 rounded-lg bg-muted px-3 text-sm">
                    <PinnedFileIcon name={file.file_name} className="size-4 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1 truncate">{file.file_name}</span>
                    {file.file_size ? <span className="num shrink-0 text-xs text-muted-foreground">{formatSize(file.file_size)}</span> : null}
                  </div>
                ) : (
                  <>
                    <input ref={input} type="file" accept={PINNED_ACCEPT_ATTR} className="sr-only" tabIndex={-1} aria-hidden onChange={e => pick(e.target.files)} />
                    {picked ? (
                      <div className="flex min-h-11 items-center gap-2.5 rounded-lg bg-muted py-1 pr-1 pl-3 text-sm">
                        <PinnedFileIcon name={picked.name} className="size-4 shrink-0 text-muted-foreground" />
                        <span className="min-w-0 flex-1 truncate">{picked.name}</span>
                        <span className="num shrink-0 text-xs text-muted-foreground">{formatSize(picked.size)}</span>
                        <Button type="button" variant="ghost" size="sm" disabled={saving} onClick={() => input.current?.click()}>
                          Другой
                        </Button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => input.current?.click()}
                        className={cn(
                          'flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-dashed text-[15px] font-medium text-primary outline-none transition-colors hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/30',
                          errors.file && 'border-destructive'
                        )}
                      >
                        <Paperclip className="size-4" /> Выбрать файл
                      </button>
                    )}
                  </>
                )}
              </Field>

              <Field label="Название" htmlFor="pin-title" required hint={errors.title ? <span className="text-destructive">{errors.title}</span> : 'Так файл называется в профиле участника'}>
                <Input id="pin-title" value={form.title} onChange={e => set('title', e.target.value)} placeholder="Например: План лидов, продаж, прибыли" maxLength={TITLE_LIMIT} aria-invalid={!!errors.title || undefined} />
              </Field>

              <Field label="Описание" htmlFor="pin-description" hint="Необязательно: одна строка о том, что внутри и зачем">
                <Textarea id="pin-description" value={form.description} onChange={e => set('description', e.target.value)} placeholder="Например: годовой план по месяцам — план, факт и отклонение" maxLength={DESCRIPTION_LIMIT} rows={2} />
              </Field>

              {/* Who sees it: everyone, one program, or one group of that program */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label="Кому показывать">
                  <Select
                    value={form.program_id}
                    onValueChange={v => setForm(f => ({ ...f, program_id: v, group_id: WHOLE }))} // a group belongs to one program
                  >
                    <SelectTrigger className="w-full" aria-label="Кому показывать">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={EVERYONE}>Всем участникам</SelectItem>
                      {data.programs.map(p => (
                        <SelectItem key={p.id} value={p.id}>
                          {p.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                {form.program_id !== EVERYONE && (
                  <Field label="Группа" hint={groups.length ? undefined : 'В этом потоке нет групп'}>
                    <Select value={form.group_id} onValueChange={v => set('group_id', v)} disabled={!groups.length}>
                      <SelectTrigger className="w-full" aria-label="Группа">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={WHOLE}>Весь поток</SelectItem>
                        {groups.map(g => (
                          <SelectItem key={g.id} value={g.id}>
                            {g.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                )}
              </div>
            </FieldGroup>
          </SheetBody>
          <SheetFooter>
            <Button type="submit" disabled={saving}>
              {saving && <Loader2 className="animate-spin" />}
              {saving ? (file ? 'Сохраняем…' : 'Загружаем…') : file ? 'Сохранить' : 'Закрепить'}
            </Button>
            <Button type="button" variant="ghost" disabled={saving} onClick={() => onOpenChange(false)}>
              Отмена
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  )
}
