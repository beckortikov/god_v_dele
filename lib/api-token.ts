/**
 * Tokens of outside systems (api_tokens, migration 035). Only the sha256 of a token is stored,
 * so it can be revoked but not read back.
 *
 * Server only.
 */
import { createHash } from 'node:crypto'
import { db } from '@/lib/db'

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex')

/** `Authorization: Bearer <token>` or `X-Api-Key: <token>`. */
function givenToken(req: Request) {
  const bearer = /^Bearer\s+(\S+)\s*$/i.exec(req.headers.get('authorization') ?? '')?.[1]
  return bearer ?? req.headers.get('x-api-key')?.trim() ?? ''
}

export async function tokenAllows(req: Request, scope: string): Promise<boolean> {
  const token = givenToken(req)
  if (!token) return false
  const { data, error } = await db.from('api_tokens').select('scope, revoked_at').eq('token_hash', hashToken(token)).maybeSingle()
  if (error) throw error
  const row = data as { scope: string; revoked_at: string | null } | null
  return !!row && !row.revoked_at && row.scope === scope
}
