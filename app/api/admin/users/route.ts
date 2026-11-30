import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { logAudit } from '@/lib/audit';
import { enumLabel, stripSecrets } from '@/lib/audit-labels';
import { hashPassword } from '@/lib/password';
import { employeeTaken } from './_lib';

export async function GET(request: Request) {
    try {
        const { data, error } = await db
            .from('app_users')
            .select(`
                *,
                employee:employees (
                    id,
                    first_name,
                    last_name,
                    position
                ),
                participant:participants (
                    id,
                    name
                )
            `)
            .order('created_at', { ascending: false });

        if (error) {
            console.error('Error fetching users:', error);
            return NextResponse.json({ error: error.message }, { status: 500 });
        }

        // The password column must never leave the server, whatever columns the table has
        return NextResponse.json((data ?? []).map(stripSecrets));
    } catch (error: any) {
        console.error('Unexpected error:', error);
        return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
}

export async function POST(request: Request) {
    try {
        const body = await request.json();
        const { username, password, role, full_name, employee_id, participant_id } = body;

        // Basic validation
        if (!username || !password || !role) {
            return NextResponse.json({ error: 'Missing required fields' }, { status: 400 });
        }

        if (employee_id) {
            const taken = await employeeTaken(String(employee_id), null);
            if (taken) return NextResponse.json({ error: taken }, { status: 409 });
        }

        const insertData: any = { username, password: await hashPassword(String(password)), role, full_name };
        if (employee_id) insertData.employee_id = employee_id;
        if (participant_id) insertData.participant_id = participant_id;

        const { data, error } = await db
            .from('app_users')
            .insert([insertData])
            .select()
            .single();

        if (error) {
            console.error('Error creating user:', error);
            return NextResponse.json({ error: error.message }, { status: 500 });
        }

        if (data) {
            await logAudit(request, {
                table: 'app_users',
                recordId: data.id,
                action: 'create',
                summary: `Пользователь «${data.username}» (${enumLabel('app_users', 'role', data.role) ?? data.role})`,
                after: stripSecrets(data), // never store passwords in the журнал
            });
        }

        return NextResponse.json(stripSecrets(data));
    } catch (error: any) {
        console.error('Unexpected error:', error);
        return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
}
