/**
 * Sending the «Обзвон» report to a Telegram group or topic (call_report_settings, migration 037):
 * linking the group with a one-time code, building the report from the event, the daily send.
 *
 * Server only.
 */
import { db } from '@/lib/db'
import { buildReport, localDayStart, localNow, reportHtml, type ReportHistory, type ReportPerson } from '@/lib/call-report'
import { dailyMessage } from '@/lib/day-reports-server'
import { TelegramApiError, getBotUsername, isValidCode, parseCommand, sendMessage, tg, type TgUpdate } from '@/lib/telegram'

const TABLE = 'call_report_settings'
export const LINK_TTL_MS = 60 * 60 * 1000

export interface ReportSettings {
  chat_id: number | null
  thread_id: number | null
  chat_title: string | null
  daily: boolean
  send_at: string
  last_sent_on: string
  hidden_user_ids?: string[] | null
  link_code: string | null
  link_code_expires_at: string | null
}

export async function readSettings(): Promise<ReportSettings> {
  const { data, error } = await db.from(TABLE).select('*').eq('id', 1).maybeSingle()
  if (error) throw error
  if (!data) throw new Error('Примените миграцию migrations/037_call_report.sql')
  return data as ReportSettings
}

export async function writeSettings(patch: Partial<ReportSettings>) {
  const { error } = await db.from(TABLE).update({ ...patch, updated_at: new Date().toISOString() }).eq('id', 1)
  if (error) throw error
}

/** The report of one event, or null when there is no such event. */
export async function eventReport(eventId: string, now = new Date()): Promise<string | null> {
  const { data: event, error } = await db.from('offline_events').select('id, name, event_date').eq('id', eventId).maybeSingle()
  if (error) throw error
  if (!event) return null
  const at = localNow(now)
  const { data: people, error: pErr } = await db.from('event_attendees').select('id, funnel_stage, hunter_id').eq('event_id', eventId)
  if (pErr) throw pErr
  const list = people as ReportPerson[]
  const hunterIds = [...new Set(list.map(p => p.hunter_id).filter((v): v is string => !!v))]
  const names = new Map<string, string>()
  if (hunterIds.length) {
    const { data: users, error: uErr } = await db.from('app_users').select('id, full_name, username').in('id', hunterIds)
    if (uErr) throw uErr
    for (const u of users as { id: string; full_name: string | null; username: string | null }[]) names.set(u.id, u.full_name || u.username || 'Без имени')
  }
  let history: ReportHistory[] = []
  if (list.length) {
    const { data, error: hErr } = await db
      .from('event_attendee_comments')
      .select('attendee_id, kind, body, author_id, author_name, created_at')
      .in('attendee_id', list.map(p => p.id))
      .gte('created_at', localDayStart(at))
    if (hErr) throw hErr
    history = data as ReportHistory[]
  }
  return reportHtml(buildReport(event as { name: string; event_date: string | null }, list, names, history, (await readSettings()).hidden_user_ids ?? []), at)
}

/** The General topic is number 1 in links, but Telegram refuses that number: without one the message goes there. */
const toTopic = (threadId: number | null) => (Number(threadId) > 1 ? { message_thread_id: Number(threadId) } : {})

export async function sendToGroup(s: ReportSettings, html: string) {
  await sendMessage(Number(s.chat_id), html, { parse_mode: 'HTML', link_preview_options: { is_disabled: true }, ...toTopic(s.thread_id) })
}

/** Can the bot write to the linked group? null when it can, otherwise what to fix. Sends nothing. */
export async function groupProblem(s: ReportSettings): Promise<string | null> {
  if (!s.chat_id) return 'Группа не подключена'
  try {
    const [chat, me] = await Promise.all([tg<{ title?: string }>('getChat', { chat_id: Number(s.chat_id) }), tg<{ id: number }>('getMe')])
    const member = await tg<{ status: string; can_send_messages?: boolean }>('getChatMember', { chat_id: Number(s.chat_id), user_id: me.id })
    if (member.status === 'left' || member.status === 'kicked') return 'Бота нет в группе. Добавьте его'
    if (member.status === 'restricted' && member.can_send_messages === false) return 'Боту запрещено писать в группу. Разрешите ему отправлять сообщения'
    if (chat.title && chat.title !== s.chat_title) await writeSettings({ chat_title: chat.title.slice(0, 200) })
    return null
  } catch (e) {
    return sendProblem(e)
  }
}

/** What went wrong, in words the administrator can act on. */
export function sendProblem(e: unknown): string {
  if (!(e instanceof TelegramApiError)) return 'Не удалось связаться с Telegram, попробуйте ещё раз'
  const d = e.description.toLowerCase()
  if (d.includes('thread not found')) return 'Топик удалён. Подключите другой топик заново'
  if (d.includes('topic_closed')) return 'Топик закрыт. Откройте его или сделайте бота администратором'
  if (d.includes('not enough rights') || d.includes('chat_write_forbidden')) return 'Боту запрещено писать в группу. Разрешите ему отправлять сообщения'
  if (e.errorCode === 403 || d.includes('chat not found')) return 'Бота нет в группе. Добавьте его'
  return `Telegram ответил ошибкой: ${e.description}`
}

/**
 * Daily send, called every few minutes by a timer. Sends once a day after `send_at`:
 * the sales team's day first, then one message per upcoming event with people in the list.
 */
export async function sendDaily(now = new Date()): Promise<{ sent: number; skipped?: string }> {
  const s = await readSettings()
  if (!s.daily || !s.chat_id) return { sent: 0, skipped: 'off' }
  const at = localNow(now)
  const today = at.slice(0, 10)
  if (at.slice(11, 16) < s.send_at) return { sent: 0, skipped: 'early' }
  // Claim the day first, so two timers at once cannot send twice
  const { data: claimed, error } = await db.from(TABLE).update({ last_sent_on: today }).eq('id', 1).lt('last_sent_on', today).select('id')
  if (error) throw error
  if (!(claimed as unknown[] | null)?.length) return { sent: 0, skipped: 'done' }

  let sent = 0
  try {
    const sales = await dailyMessage(now, s.hidden_user_ids ?? [])
    if (sales) {
      await sendToGroup(s, sales)
      sent++
    }
    const { data: events, error: eErr } = await db.from('offline_events').select('id, status').gte('event_date', today).neq('status', 'cancelled').order('event_date', { ascending: true })
    if (eErr) throw eErr
    for (const e of events as { id: string }[]) {
      const { data: any1, error: aErr } = await db.from('event_attendees').select('id').eq('event_id', e.id).limit(1)
      if (aErr) throw aErr
      if (!(any1 as unknown[]).length) continue
      const html = await eventReport(e.id, now)
      if (!html) continue
      await sendToGroup(s, html)
      sent++
    }
  } catch (e) {
    // Nothing went out: give the day back, the next run tries again
    if (!sent) await writeSettings({ last_sent_on: s.last_sent_on })
    throw e
  }
  return { sent }
}

/**
 * Messages from groups: `/report@bot <code>` links this group (and topic) to the report.
 * Everything else in groups is ignored. Returns true when the update came from a group.
 */
export async function handleGroupUpdate(update: TgUpdate, now = new Date()): Promise<boolean> {
  const msg = update.message
  if (!msg || (msg.chat.type !== 'group' && msg.chat.type !== 'supergroup')) return false

  // A plain group turned into a supergroup (for example, topics were switched on) gets a new id
  if (msg.migrate_to_chat_id) {
    const { error } = await db.from(TABLE).update({ chat_id: msg.migrate_to_chat_id, thread_id: null }).eq('id', 1).eq('chat_id', msg.chat.id)
    if (error) throw error
    return true
  }

  const cmd = parseCommand(msg.text)
  const bot = getBotUsername()
  const addressed = /^\/\w+@(\w+)/.exec(msg.text?.trim() ?? '')?.[1]
  if (cmd?.command !== 'report' || (addressed && bot && addressed.toLowerCase() !== bot.toLowerCase())) return true
  const thread = msg.is_topic_message && msg.message_thread_id ? msg.message_thread_id : null
  const answer = (text: string) => sendMessage(msg.chat.id, text, toTopic(thread))

  const code = cmd.arg.split(/\s+/)[0]
  // The code is checked and used up in one step
  const { data, error } = isValidCode(code)
    ? await db
        .from(TABLE)
        .update({ chat_id: msg.chat.id, thread_id: thread, chat_title: msg.chat.title?.slice(0, 200) ?? null, link_code: null, link_code_expires_at: null, updated_at: now.toISOString() })
        .eq('id', 1)
        .eq('link_code', code)
        .gt('link_code_expires_at', now.toISOString())
        .select('id')
    : { data: [], error: null }
  if (error) throw error
  if ((data as unknown[] | null)?.length) await answer(`Готово! Отчёты по обзвону «Год в деле» будут приходить сюда${thread ? ', в этот топик' : ''}.`)
  else await answer('Код не подошёл или устарел. Откройте CRM → «Обзвон» → «Отчёт» и скопируйте новую команду.')
  return true
}
