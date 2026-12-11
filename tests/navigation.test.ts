import { PARTICIPANT_PAYMENTS_VISIBLE } from '@/lib/feature-flags'
import { describe, expect, it } from 'vitest'
import {
  PAGES,
  ROLE_LABELS,
  findSection,
  getAllowedPages,
  getDefaultPage,
  getSections,
  type PageType,
  type UserRole,
} from '@/lib/navigation'

const ROLES: UserRole[] = ['admin', 'finance', 'employee', 'manager', 'wheels_manager', 'participant']

const EXPECTED_SECTIONS: Record<UserRole, string[]> = {
  admin: ['home', 'people', 'crm', 'finance', 'reports', 'wheels', 'hr', 'admin'],
  finance: ['home', 'people', 'finance', 'reports', 'wheels'],
  wheels_manager: ['wheels', 'people'],
  manager: ['crm', 'people'],
  employee: ['crm'],
  participant: ['cabinet', 'wheels'],
}

const ADMIN_ONLY: PageType[] = ['users', 'audit']
const FINANCE_PAGES: PageType[] = ['dashboard', 'income', 'plan-fact', 'balance', 'offline', 'opiu-reports', 'analytics', 'programs']
const WHEELS: PageType[] = ['life-wheel', 'life-balance', 'business-wheel']

describe('getSections', () => {
  it.each(ROLES)('%s gets the expected sections in order', role => {
    expect(getSections(role).map(s => s.id)).toEqual(EXPECTED_SECTIONS[role])
  })

  it('every section has a label, an icon and at least one page', () => {
    for (const role of ROLES) {
      for (const s of getSections(role)) {
        expect(s.label).toBeTruthy()
        expect(s.icon).toBeTruthy()
        expect(s.pages.length).toBeGreaterThan(0)
      }
    }
  })

  it('people section depends on the role', () => {
    const people = (r: UserRole) => getSections(r).find(s => s.id === 'people')?.pages
    expect(people('admin')).toEqual(['participants', 'programs', 'sprints', 'plans', 'lessons', 'pinned-files'])
    expect(people('finance')).toEqual(['participants', 'programs'])
    expect(people('wheels_manager')).toEqual(['participants', 'sprints', 'plans', 'lessons', 'pinned-files'])
    expect(people('manager')).toEqual(['sprints', 'plans', 'lessons'])
  })

  it('the CRM starts with tasks (no tick needed); its tools come with «Доступ к CRM», always for admin', () => {
    const crm = (r: UserRole, on: boolean) => getSections(r, on).find(s => s.id === 'crm')?.pages
    const tools = ['leads', 'instagram', 'calls', 'clients', 'funnel', 'day-report']
    expect(crm('admin', false)).toEqual(['manager-dashboard', ...tools])
    expect(crm('manager', false)).toEqual(['manager-dashboard', 'employee-dashboard'])
    expect(crm('manager', true)).toEqual(['manager-dashboard', 'employee-dashboard', ...tools])
    expect(crm('employee', false)).toEqual(['employee-dashboard'])
    expect(crm('employee', true)).toEqual(['employee-dashboard', ...tools])
    for (const r of ['finance', 'wheels_manager'] as UserRole[]) {
      expect(crm(r, false)).toBeUndefined()
      expect(crm(r, true)).toEqual(tools)
    }
    expect(crm('participant', true)).toBeUndefined()
  })

  it('cabinet section depends on the role', () => {
    const cabinet = (r: UserRole) => getSections(r).find(s => s.id === 'cabinet')?.pages
    expect(cabinet('manager')).toBeUndefined()
    expect(cabinet('employee')).toBeUndefined()
    expect(cabinet('participant')).toEqual(['my-today', 'my-sprint', 'my-plan', ...(PARTICIPANT_PAYMENTS_VISIBLE ? ['my-payments'] : []), 'my-profile'])
  })
})

describe('getAllowedPages', () => {
  it.each(ROLES)('%s has no duplicate pages and only known pages', role => {
    const pages = getAllowedPages(role)
    expect(new Set(pages).size).toBe(pages.length)
    for (const p of pages) expect(PAGES[p]).toBeDefined()
  })

  it.each(ROLES)('%s opens the wheels only when they are not staff without wheels of their own', role => {
    const has = WHEELS.every(p => getAllowedPages(role).includes(p))
    expect(has).toBe(!['employee', 'manager'].includes(role))
  })

  it('admin can reach every page except the personal cabinets', () => {
    const adminPages = new Set(getAllowedPages('admin'))
    const cabinetPages: PageType[] = ['employee-dashboard', 'my-payments', 'my-sprint', 'my-plan', 'my-today', 'my-profile']
    for (const id of Object.keys(PAGES) as PageType[]) {
      expect(adminPages.has(id)).toBe(!cabinetPages.includes(id))
    }
  })

  it('every page is reachable by at least one role', () => {
    const all = new Set(ROLES.flatMap(r => getAllowedPages(r)))
    // «Мои оплаты» is parked behind the flag
    for (const id of Object.keys(PAGES)) expect(all.has(id as PageType) || (id === 'my-payments' && !PARTICIPANT_PAYMENTS_VISIBLE)).toBe(true)
  })

  it.each(ROLES.filter(r => r !== 'admin'))('admin-only pages are hidden from %s', role => {
    const pages = getAllowedPages(role)
    for (const p of ADMIN_ONLY) expect(pages).not.toContain(p)
  })

  it.each(ROLES.filter(r => r !== 'admin'))('HR pages are hidden from %s', role => {
    const pages = getAllowedPages(role)
    for (const p of ['hr-dashboard', 'employees', 'schedule', 'timesheet', 'payroll', 'vacations'] as PageType[]) {
      expect(pages).not.toContain(p)
    }
  })

  it('finance sees all finance pages', () => {
    expect(getAllowedPages('finance')).toEqual(expect.arrayContaining(FINANCE_PAGES))
  })

  it.each(['employee', 'manager', 'participant', 'wheels_manager'] as UserRole[])(
    'money pages are hidden from %s',
    role => {
      const pages = getAllowedPages(role)
      for (const p of FINANCE_PAGES) expect(pages).not.toContain(p)
    },
  )

  it('only participants see «Сегодня», «Мой спринт», «Мой план», «Мои оплаты» and «Мой профиль»', () => {
    for (const role of ROLES) {
      for (const page of ['my-today', 'my-sprint', 'my-plan', 'my-payments', 'my-profile'] as PageType[]) {
        expect(getAllowedPages(role).includes(page)).toBe(role === 'participant' && (page !== 'my-payments' || PARTICIPANT_PAYMENTS_VISIBLE))
      }
    }
  })

  it('curators reach «Планы участников»: admin, wheels_manager, manager', () => {
    for (const role of ROLES) {
      expect(getAllowedPages(role).includes('plans')).toBe(['admin', 'wheels_manager', 'manager'].includes(role))
    }
  })

  it('curators reach «Спринты»: admin, wheels_manager, manager', () => {
    for (const role of ROLES) {
      expect(getAllowedPages(role).includes('sprints')).toBe(['admin', 'wheels_manager', 'manager'].includes(role))
    }
  })
})

describe('getDefaultPage', () => {
  it.each(ROLES)('default page for %s is one of its allowed pages', role => {
    expect(getAllowedPages(role)).toContain(getDefaultPage(role))
  })

  it('returns the expected landing pages', () => {
    expect(getDefaultPage('admin')).toBe('dashboard')
    expect(getDefaultPage('finance')).toBe('dashboard')
    expect(getDefaultPage('manager')).toBe('manager-dashboard')
    expect(getDefaultPage('employee')).toBe('employee-dashboard')
    expect(getDefaultPage('participant')).toBe('my-today')
    expect(getDefaultPage('wheels_manager')).toBe('life-wheel')
  })
})

describe('findSection / metadata', () => {
  it('finds the section that holds a page', () => {
    const sections = getSections('admin')
    expect(findSection(sections, 'payroll')?.id).toBe('hr')
    expect(findSection(sections, 'audit')?.id).toBe('admin')
    expect(findSection(getSections('employee'), 'payroll')).toBeUndefined()
  })

  it('every page has consistent metadata', () => {
    for (const [id, page] of Object.entries(PAGES)) {
      expect(page.id).toBe(id)
      expect(page.label).toBeTruthy()
      expect(page.title).toBeTruthy()
      expect(page.icon).toBeTruthy()
    }
  })

  it('every role has a Russian label', () => {
    for (const role of ROLES) expect(ROLE_LABELS[role]).toMatch(/[А-Яа-яЁё]/)
  })

  it('curators reach the lesson calendar: admin, wheels_manager, manager', () => {
    for (const role of ROLES) {
      expect(getAllowedPages(role).includes('lessons')).toBe(['admin', 'wheels_manager', 'manager'].includes(role))
    }
  })
})

describe('payments are hidden from participants for now', () => {
  it('is switched off, and with it off the participant has no payments page', () => {
    // Flip lib/feature-flags.ts to bring «Мои оплаты» back; the other tests follow the flag
    expect(PARTICIPANT_PAYMENTS_VISIBLE).toBe(false)
    expect(getAllowedPages('participant')).not.toContain('my-payments')
  })
})
