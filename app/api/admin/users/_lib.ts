import { db } from '@/lib/db'

/**
 * One employee card — one sign-in. Two accounts on the same card mix up who works: the second
 * person sees the first one's tasks, and their time goes into the first one's timesheet
 * (it happened on 29.11.2026 with «nasiba» linked to «Джахонгир Абдуллоев»).
 * Returns an error text when the card already belongs to another account.
 */
export async function employeeTaken(employeeId: string, exceptUserId: string | null): Promise<string | null> {
    const { data, error } = await db.from('app_users').select('id, username, full_name').eq('employee_id', employeeId)
    if (error) throw error
    const other = (data as { id: string; username: string; full_name: string | null }[]).find(u => u.id !== exceptUserId)
    if (!other) return null
    const { data: emp } = await db.from('employees').select('first_name, last_name').eq('id', employeeId).maybeSingle()
    const name = emp ? `${emp.first_name} ${emp.last_name}`.trim() : 'этого сотрудника'
    return `Карточка «${name}» уже привязана ко входу «${other.username}». Выберите другого сотрудника или сначала отвяжите тот вход`
}
