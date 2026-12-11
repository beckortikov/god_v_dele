import { CrmError } from '@/lib/crm-clients-server'
import { seesTeam } from '@/lib/event-funnel-server'
import { getSession } from '@/lib/session'
import { generateCode, getBotUsername, isTelegramConfigured } from '@/lib/telegram'
import { isTime, localNow } from '@/lib/call-report'
import { LINK_TTL_MS, eventReport, groupProblem, readSettings, sendProblem, sendToGroup, writeSettings } from '@/lib/call-report-server'
import { isDay } from '@/lib/day-reports'
import { dayReportMessage } from '@/lib/day-reports-server'
import { igRoute, ok } from '../instagram/_lib'

export const dynamic = 'force-dynamic'

/** Admin and finance send the report; only the admin chooses the group and the daily time. */
const isAdmin = (req: Request) => getSession(req)?.role === 'admin'
const route = (req: Request, label: string, fn: () => Promise<Response>) =>
  igRoute(req, label, async () => {
    if (!seesTeam(req)) throw new CrmError('Отчёт отправляют администратор и финансист', 403)
    return fn()
  })

async function state(req: Request) {
  const s = await readSettings()
  return {
    configured: isTelegramConfigured(),
    bot: getBotUsername(),
    admin: isAdmin(req),
    linked: !!s.chat_id,
    chat_title: s.chat_title,
    topic: !!s.thread_id,
    daily: s.daily,
    send_at: s.send_at,
  }
}

/** The text to send: the sales team's day when `sales` is a date, otherwise the event's calling. */
const reportOf = async (eventId: unknown, sales: unknown) => {
  if (isDay(sales)) return dayReportMessage(sales, (await readSettings()).hidden_user_ids ?? [])
  const html = typeof eventId === 'string' && eventId ? await eventReport(eventId) : null
  if (!html) throw new CrmError('Мероприятие не найдено', 404)
  return html
}

/** GET ?event_id or ?sales=YYYY-MM-DD → where reports go and the text as it would be sent now. */
export async function GET(req: Request) {
  return route(req, 'call report', async () => {
    const current = await readSettings()
    const problem = current.chat_id && isTelegramConfigured() ? await groupProblem(current) : null
    const q = new URL(req.url).searchParams
    const preview = await reportOf(q.get('event_id'), q.get('sales'))
    return ok({ data: { ...(await state(req)), problem, preview } })
  })
}

/**
 * POST { action: 'send', event_id | sales } → sends now;
 * { action: 'link' } → a one-time command for the group; { action: 'unlink' } → stops;
 * { action: 'schedule', daily, send_at } → the daily report.
 */
export async function POST(req: Request) {
  return route(req, 'call report', async () => {
    const body = await req.json().catch(() => ({}))
    if (body.action === 'send') {
      const s = await readSettings()
      if (!s.chat_id) throw new CrmError('Сначала подключите группу', 409)
      const html = await reportOf(body.event_id, body.sales)
      try {
        await sendToGroup(s, html)
      } catch (e) {
        throw new CrmError(sendProblem(e), 502)
      }
      return ok({ data: await state(req) })
    }
    if (!isAdmin(req)) throw new CrmError('Группу и время настраивает администратор', 403)
    if (body.action === 'link') {
      if (!isTelegramConfigured()) throw new CrmError('Telegram-бот не подключён', 409)
      const code = generateCode()
      await writeSettings({ link_code: code, link_code_expires_at: new Date(Date.now() + LINK_TTL_MS).toISOString() })
      return ok({ data: { command: `/report@${getBotUsername()} ${code}` } })
    }
    if (body.action === 'unlink') {
      await writeSettings({ chat_id: null, thread_id: null, chat_title: null, daily: false, link_code: null, link_code_expires_at: null })
      return ok({ data: await state(req) })
    }
    if (body.action === 'schedule') {
      if (typeof body.daily !== 'boolean' || !isTime(body.send_at)) throw new CrmError('Укажите время в формате ЧЧ:ММ')
      const now = localNow(new Date())
      const yesterday = new Date(Date.parse(`${now.slice(0, 10)}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10)
      // A time already past today starts tomorrow; a later one still goes out today
      await writeSettings({ daily: body.daily, send_at: body.send_at, last_sent_on: body.send_at <= now.slice(11, 16) ? now.slice(0, 10) : yesterday })
      return ok({ data: await state(req) })
    }
    throw new CrmError('Неизвестное действие')
  })
}
