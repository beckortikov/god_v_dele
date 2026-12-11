import { NextResponse } from 'next/server'
import { tokenAllows } from '@/lib/api-token'
import { groupProblem, readSettings, sendDaily, sendProblem } from '@/lib/call-report-server'

export const dynamic = 'force-dynamic'

/** POST with a token of scope `call-report`: the server's timer asks every 10 minutes whether the daily report is due.
 * `?check=1` sends nothing and tells whether the bot can write to the group. */
export async function POST(req: Request) {
  try {
    if (!(await tokenAllows(req, 'call-report'))) return NextResponse.json({ error: 'Неверный или отсутствующий токен' }, { status: 401 })
    if (new URL(req.url).searchParams.has('check')) return NextResponse.json({ problem: await groupProblem(await readSettings()) })
    return NextResponse.json(await sendDaily())
  } catch (e) {
    console.error('[call report] daily:', e)
    return NextResponse.json({ error: sendProblem(e) }, { status: 502 })
  }
}
