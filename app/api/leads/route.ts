import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { tokenAllows } from '@/lib/api-token'
import { parseLead } from '@/lib/site-leads'

export const dynamic = 'force-dynamic'

const MAX_BODY = 64 * 1024
/** The same request again within this time is a retry or a double click, not a new one. */
const REPEAT_MS = 10 * 60 * 1000

async function readBody(req: Request): Promise<unknown> {
  const raw = await req.text()
  if (raw.length > MAX_BODY) return null
  if ((req.headers.get('content-type') ?? '').includes('application/x-www-form-urlencoded')) return Object.fromEntries(new URLSearchParams(raw))
  try {
    return JSON.parse(raw)
  } catch {
    return null
  }
}

/**
 * POST { name, phone, description? } with `Authorization: Bearer <token>` → a request in CRM → «Заявки».
 * For the site's server, not for the browser: no session and no CORS, only the token (docs/site-leads-api.md).
 */
export async function POST(req: Request) {
  try {
    if (!(await tokenAllows(req, 'leads'))) return NextResponse.json({ error: 'Неверный или отсутствующий токен' }, { status: 401 })
    const body = await readBody(req)
    if (!body || typeof body !== 'object' || Array.isArray(body)) return NextResponse.json({ error: 'Ожидается JSON с полями name, phone, description' }, { status: 400 })
    const parsed = parseLead(body)
    if (!parsed.ok) return NextResponse.json({ error: 'Проверьте поля', fields: parsed.fields }, { status: 422 })
    const { lead } = parsed

    const { data: recent, error: rErr } = await db
      .from('site_leads')
      .select('id, name, description')
      .eq('phone', lead.phone)
      .gte('created_at', new Date(Date.now() - REPEAT_MS).toISOString())
    if (rErr) throw rErr
    const same = (recent as { id: string; name: string; description: string | null }[]).find(r => r.name === lead.name && (r.description ?? null) === lead.description)
    if (same) return NextResponse.json({ ok: true, id: same.id, duplicate: true })

    const { data, error } = await db.from('site_leads').insert({ ...lead, status: 'new' }).select('id').single()
    if (error) throw error
    return NextResponse.json({ ok: true, id: (data as { id: string }).id }, { status: 201 })
  } catch (e) {
    console.error('[site leads] receiving:', e)
    return NextResponse.json({ error: 'Не удалось сохранить заявку, повторите позже' }, { status: 500 })
  }
}
