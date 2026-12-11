import { db } from '@/lib/db'
import { getActor, logAudit } from '@/lib/audit'
import { CrmError } from '@/lib/crm-clients-server'
import { callerId, loadStaff, seesTeam } from '@/lib/event-funnel-server'
import { getSession } from '@/lib/session'
import { localNow } from '@/lib/call-report'
import { readSettings } from '@/lib/call-report-server'
import { COMMENT_MAX, isDay, isMonth, parseNumbers } from '@/lib/day-reports'
import { TABLE, crmWork, monthReports, salesTeam } from '@/lib/day-reports-server'
import { igRoute, ok } from '../instagram/_lib'

export const dynamic = 'force-dynamic'

/** GET ?month=YYYY-MM → the month's reports. Admin and finance see the whole team, everyone else only their own. */
export async function GET(req: Request) {
  return igRoute(req, 'day reports', async () => {
    const today = localNow(new Date()).slice(0, 10)
    const asked = new URL(req.url).searchParams.get('month')
    const month = isMonth(asked) ? asked : today.slice(0, 7)
    const me = callerId(req)
    const all = await monthReports(month)
    const base = { today, month, me, admin: getSession(req)?.role === 'admin' }
    if (seesTeam(req)) {
      const hidden = (await readSettings()).hidden_user_ids ?? []
      const reports = all.filter(r => !hidden.includes(r.user_id ?? ''))
      const { expected, shown } = await salesTeam(reports, hidden)
      return ok({ data: { ...base, all: true, reports, team: shown, expected: expected.map(e => e.id), crm: await crmWork(month, shown.map(t => t.id).filter(id => !id.startsWith('name:'))) } })
    }
    const name = getActor(req).name || 'Без имени'
    return ok({ data: { ...base, all: false, reports: all.filter(r => r.user_id === me), team: me ? [{ id: me, name }] : [], expected: me ? [me] : [], crm: await crmWork(month, me ? [me] : []) } })
  })
}

/** PUT { date, six numbers, comment, user_id? } → saves the day, replacing what was there. Only the admin may name someone else. */
export async function PUT(req: Request) {
  return igRoute(req, 'saving day report', async () => {
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
    if (!body) throw new CrmError('Неверный запрос')
    const me = callerId(req)
    const userId = typeof body.user_id === 'string' && body.user_id ? body.user_id : me
    if (!userId) throw new CrmError('Войдите заново', 401)
    if (userId !== me && getSession(req)?.role !== 'admin') throw new CrmError('Чужой отчёт меняет только администратор', 403)
    if (!isDay(body.date)) throw new CrmError('Укажите дату')
    if (body.date > localNow(new Date()).slice(0, 10)) throw new CrmError('Этот день ещё не наступил')
    const numbers = parseNumbers(body)
    if (typeof numbers === 'string') throw new CrmError(numbers)
    const person = (await loadStaff()).find(s => s.id === userId)
    if (!person) throw new CrmError('Сотрудник не найден или у него нет доступа к CRM', 404)
    const comment = typeof body.comment === 'string' ? body.comment.trim().slice(0, COMMENT_MAX) || null : null

    const { data: before, error: bErr } = await db.from(TABLE).select('*').eq('user_id', userId).eq('report_date', body.date).maybeSingle()
    if (bErr) throw bErr
    const { data, error } = await db
      .from(TABLE)
      .upsert({ user_id: userId, user_name: person.name, report_date: body.date, ...numbers, comment, updated_by_name: getActor(req).name, updated_at: new Date().toISOString() }, { onConflict: 'user_id,report_date' })
      .select()
      .single()
    if (error) throw error
    await logAudit(req, { table: TABLE, recordId: (data as { id: string }).id, action: before ? 'update' : 'create', summary: `Отчёт дня: ${person.name}, ${body.date.split('-').reverse().join('.')}`, before: before ?? undefined, after: data })
    return ok({ data })
  })
}
