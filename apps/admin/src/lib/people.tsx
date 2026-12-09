'use client';

/** Shared pieces of Admin & HR and Legal Affairs: who may do what, the division's tabs, labels and small helpers. */
import { shown, symbolOf } from './currency';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useMemo } from 'react';
import type { ReactNode } from 'react';
import { staffCan } from '@quintara/domain';
import { Icon } from '@/components/shell';
import type { IconName } from '@/components/shell';
import { useAdmin, useLoad } from '@/lib/admin';

export function usePeopleAccess() {
  const { session } = useAdmin();
  return useMemo(() => ({
    hrView: staffCan(session.roles, 'admin.hr.view') || staffCan(session.roles, 'admin.hr.manage'), hr: staffCan(session.roles, 'admin.hr.manage'),
    legalView: staffCan(session.roles, 'admin.legal.view') || staffCan(session.roles, 'admin.legal.manage'), legal: staffCan(session.roles, 'admin.legal.manage'),
    room: staffCan(session.roles, 'admin.dataroom.view') || staffCan(session.roles, 'admin.dataroom.manage'), roomManage: staffCan(session.roles, 'admin.dataroom.manage'),
  }), [session.roles]);
}

export const EMPLOYMENT: Record<string, string> = { permanent: 'Permanent', fixed_term: 'Fixed term', part_time: 'Part time', contractor: 'Contractor', intern: 'Intern' };
export const EMP_STATUS: Record<string, [string, string]> = { onboarding: ['Onboarding', 'gold'], active: ['Active', 'ok'], on_leave: ['On leave', 'warn'], notice: ['Serving notice', 'warn'], terminated: ['Left', ''] };
export const STAGES: [string, string][] = [['applied', 'Applied'], ['screening', 'Screening'], ['interview', 'Interview'], ['offer', 'Offer'], ['hired', 'Hired'], ['rejected', 'Not progressed'], ['withdrawn', 'Withdrew']];
export const TASK_STATUS: Record<string, [string, string]> = { todo: ['To do', ''], in_progress: ['In progress', 'gold'], blocked: ['Blocked', 'bad'], done: ['Done', 'ok'] };
export const PRIORITY: Record<string, [string, string]> = { low: ['Low', ''], normal: ['Normal', ''], high: ['High', 'warn'], urgent: ['Urgent', 'bad'] };
export const CONTRACT_STATUS: Record<string, [string, string]> = { draft: ['Draft', ''], in_review: ['In review', 'gold'], sent: ['Sent for signature', 'warn'], signed: ['Signed', 'ok'], active: ['In force', 'ok'], expired: ['Expired', ''], terminated: ['Terminated', 'bad'] };

export function Pill({ map, value }: { map: Record<string, [string, string]>; value: string }) {
  const [label, tone] = map[value] ?? [value, ''];
  return <span className={`tag ${tone}`}>{label}</span>;
}

export const rand = (minor: number | null | undefined) => { if (minor == null) return '–'; const d = shown(minor); return `${d.approx ? '≈ ' : ''}${symbolOf(d.currency)} ${(d.minor / 100).toLocaleString('en-ZA', { maximumFractionDigits: 0 })}`; };
export const toCents = (text: string) => { const n = Number(text.replace(/[\sR,]/g, '')); return Number.isFinite(n) && text.trim() !== '' ? Math.round(n * 100) : null; };
export const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('');
export const lines = (text: string) => text.split('\n').map((l) => l.trim()).filter(Boolean);
export const fileToBase64 = (file: File) => new Promise<string>((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(String(r.result).split(',')[1] ?? ''); r.onerror = () => reject(new Error('The file could not be read.')); r.readAsDataURL(file); });
export const today = () => new Date().toISOString().slice(0, 10);

type Tab = [href: string, label: string, icon: IconName, need: 'hrView' | 'legalView' | 'room'];
const HR_TABS: Tab[] = [['/hr', 'Dashboard', 'chart', 'hrView'], ['/hr/people', 'People', 'users', 'hrView'], ['/hr/jobs', 'Job descriptions', 'doc', 'hrView'], ['/hr/recruitment', 'Recruitment', 'inbox', 'hrView'], ['/hr/performance', 'Tasks and KPIs', 'check', 'hrView']];
const LEGAL_TABS: Tab[] = [['/legal', 'Contracts', 'doc', 'legalView'], ['/legal/templates', 'Templates', 'edit', 'legalView'], ['/data-room', 'Data room', 'lock', 'room']];

export function DivisionHeader({ division, title, lede, actions }: { division: 'hr' | 'legal'; title: string; lede: string; actions?: ReactNode }) {
  const pathname = usePathname();
  const access = usePeopleAccess();
  const tabs = (division === 'hr' ? HR_TABS : LEGAL_TABS).filter(([, , , need]) => access[need]);
  return (
    <>
      <div className="fin-head">
        <div><p className="kick">{division === 'hr' ? 'Admin & Human Resources' : 'Legal Affairs'}</p><h1>{title}</h1><p className="lede">{lede}</p></div>
        {actions ? <div className="row">{actions}</div> : null}
      </div>
      {tabs.length > 1 ? (
        <nav className="fin-tabs" aria-label={division === 'hr' ? 'Admin & Human Resources' : 'Legal Affairs'}>
          {tabs.map(([href, label, icon]) => <Link key={href} href={href} aria-current={pathname === href ? 'page' : undefined}><Icon name={icon} />{label}</Link>)}
        </nav>
      ) : null}
    </>
  );
}

export interface Employee {
  id: string; employeeNumber: string; fullName: string; email: string; phone: string; address: string; title: string; department: string; employmentType: string; startDate: string; endDate: string | null;
  probationMonths: number; hoursPerWeek: number; leaveDays: number; workLocation: string; status: string; jobId: string | null; managerId: string | null; manager: string | null; userId: string | null;
  idNumber: string; salary: { amountMinor: number; period: string; currency: string; effectiveFrom: string } | null; openTasks: number; terminatedOn: string | null; terminationReason: string | null;
}
export interface Job { id: string; title: string; department: string; employmentType: string; reportsTo: string; status: string }

export function usePeopleOptions() {
  const { hrView } = usePeopleAccess();
  const jobs = useLoad((api) => (hrView ? api.call<Job[]>('GET', '/hr/jobs') : Promise.resolve([] as Job[])), [hrView]);
  const people = useLoad((api) => (hrView ? api.call<Employee[]>('GET', '/hr/employees?status=current') : Promise.resolve([] as Employee[])), [hrView]);
  return { jobs: (jobs.data ?? []).filter((j) => j.status === 'active'), people: people.data ?? [] };
}
