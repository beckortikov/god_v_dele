/** Заявки с сайта: what the external site sends and the statuses a request goes through. Pure, shared by server and page. */

export type LeadStatus = 'new' | 'work' | 'done' | 'declined'

export const LEAD_STATUSES: { value: LeadStatus; label: string; many: string; variant: 'destructive' | 'warning' | 'success' | 'secondary' }[] = [
  { value: 'new', label: 'Новая', many: 'Новые', variant: 'destructive' },
  { value: 'work', label: 'В работе', many: 'В работе', variant: 'warning' },
  { value: 'done', label: 'Обработана', many: 'Обработанные', variant: 'success' },
  { value: 'declined', label: 'Отказ', many: 'Отказы', variant: 'secondary' },
]

export const isLeadStatus = (v: unknown): v is LeadStatus => LEAD_STATUSES.some(s => s.value === v)
export const leadStatus = (v: LeadStatus) => LEAD_STATUSES.find(s => s.value === v) ?? LEAD_STATUSES[0]

export interface SiteLead {
  id: string
  name: string
  phone: string
  description: string | null
  status: LeadStatus
  note: string | null
  participant_id: string | null
  handled_by_name: string | null
  created_at: string
  /** Someone in the client base: linked to this request, or with the same phone. */
  client: { id: string; name: string } | null
}

export interface LeadInput {
  name: string
  phone: string
  description: string | null
}

export const LEAD_LIMITS = { name: 200, phone: 40, description: 4000, note: 2000 } as const

const text = (v: unknown, max: number) => (typeof v === 'string' || typeof v === 'number' ? String(v).replace(/\u0000/g, '').trim().slice(0, max) : '')

export const phoneKey = (phone: string | null | undefined) => (phone ?? '').replace(/\D/g, '').slice(-9)

/** Checks a request from the site. Errors are by field, so the site can show them. */
export function parseLead(body: unknown): { ok: true; lead: LeadInput } | { ok: false; fields: Record<string, string> } {
  const src = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>
  const lead = { name: text(src.name, LEAD_LIMITS.name), phone: text(src.phone, LEAD_LIMITS.phone), description: text(src.description, LEAD_LIMITS.description) || null }
  const fields: Record<string, string> = {}
  if (!lead.name) fields.name = 'Укажите имя'
  if (!lead.phone) fields.phone = 'Укажите телефон'
  else if (lead.phone.replace(/\D/g, '').length < 7) fields.phone = 'В телефоне должно быть не меньше 7 цифр'
  return Object.keys(fields).length ? { ok: false, fields } : { ok: true, lead }
}
