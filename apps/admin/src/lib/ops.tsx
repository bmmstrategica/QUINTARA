'use client';

/** Shared pieces of the Operations Team pages: who may open what, the tabs, and small helpers. */
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useMemo } from 'react';
import type { ReactNode } from 'react';
import { staffCan, staffCanAny } from '@quintara/domain';
import type { StaffPermission } from '@quintara/domain';
import { Icon } from '@/components/shell';
import type { IconName } from '@/components/shell';
import { useAdmin } from '@/lib/admin';

export function useOpsAccess() {
  const { session } = useAdmin();
  return useMemo(() => {
    const can = (p: StaffPermission) => staffCan(session.roles, p);
    return {
      team: staffCanAny(session.roles, ['admin.ops.view', 'admin.hr.view']),
      operator: staffCanAny(session.roles, ['admin.ops.manage', 'admin.ops.approve']),
      manage: can('admin.ops.manage'),
      approve: can('admin.ops.approve'),
      commercial: staffCanAny(session.roles, ['admin.commercial.manage', 'admin.ops.approve']),
      dealer: can('admin.commercial.manage'),
      host: staffCanAny(session.roles, ['admin.events.plan', 'admin.ops.approve']),
      planner: can('admin.events.plan'),
      tech: staffCanAny(session.roles, ['admin.tech.manage', 'admin.ops.approve']),
      techManage: can('admin.tech.manage'),
      payroll: staffCanAny(session.roles, ['admin.payroll.prepare', 'admin.payroll.authorise']),
      prepare: can('admin.payroll.prepare'),
      authorise: can('admin.payroll.authorise'),
      hr: can('admin.hr.manage'),
      hrView: staffCanAny(session.roles, ['admin.hr.view', 'admin.hr.manage']),
      revenue: staffCanAny(session.roles, ['admin.finance.post', 'admin.ops.manage']),
    };
  }, [session.roles]);
}

type Tab = [href: string, label: string, icon: IconName, need: keyof ReturnType<typeof useOpsAccess> | null];
const TABS: Tab[] = [
  ['/ops', 'The team', 'users', 'team'], ['/ops/operations', 'The Operator', 'chart', 'operator'], ['/ops/commercial', 'The Dealmaker', 'brief', 'commercial'],
  ['/ops/experiences', 'The Host', 'cal', 'host'], ['/ops/technology', 'The Innovator', 'spark', 'tech'], ['/ops/payroll', 'Payroll', 'card', 'payroll'], ['/ops/workforce', 'Leave and appraisals', 'check', null], ['/me', 'My workspace', 'home', null],
];

export function OpsHeader({ kick = 'Founding Operations Team', title, lede, actions }: { kick?: string; title: string; lede: string; actions?: ReactNode }) {
  const pathname = usePathname();
  const access = useOpsAccess();
  const tabs = TABS.filter(([, , , need]) => need === null || access[need]);
  return (
    <>
      <div className="fin-head">
        <div><p className="kick">{kick}</p><h1>{title}</h1><p className="lede">{lede}</p></div>
        {actions ? <div className="row">{actions}</div> : null}
      </div>
      <nav className="fin-tabs" aria-label="Operations Team">
        {tabs.map(([href, label, icon]) => <Link key={href} href={href} aria-current={pathname === href ? 'page' : undefined}><Icon name={icon} />{label}</Link>)}
      </nav>
    </>
  );
}

export const rands = (minor: number | null | undefined) => (minor == null ? '–' : `R ${(Number(minor) / 100).toLocaleString('en-ZA', { maximumFractionDigits: 0 })}`);
export const rands2 = (minor: number | null | undefined) => (minor == null ? '–' : `R ${(Number(minor) / 100).toLocaleString('en-ZA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
export const cents = (text: FormDataEntryValue | null | undefined) => { const s = String(text ?? '').replace(/[\sR,]/g, ''); const n = Number(s); return s && Number.isFinite(n) ? Math.round(n * 100) : undefined; };
export const label = (s: string) => s.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
export const formObject = (form: HTMLFormElement) => Object.fromEntries([...new FormData(form).entries()].map(([k, v]) => [k, String(v).trim()]));

/** A tone for common statuses. */
export function Status({ value }: { value: string }) {
  const tone = ['approved', 'authorised', 'paid', 'won', 'done', 'filled', 'deployed', 'resolved', 'closed', 'confirmed', 'final', 'acknowledged', 'shipped', 'on_track', 'active', 'sent'].includes(value) ? 'ok'
    : ['submitted', 'awaiting_approval', 'pending', 'shared', 'in_progress', 'investigating', 'negotiation', 'proposal', 'quoted', 'planning', 'recruiting', 'committed', 'invoiced'].includes(value) ? 'gold'
      : ['at_risk', 'high', 'critical', 'declined', 'lost', 'rolled_back', 'blocked', 'open'].includes(value) ? 'bad' : '';
  return <span className={`tag ${tone}`}>{label(value)}</span>;
}

export function Empty({ children }: { children: ReactNode }) { return <p className="empty">{children}</p>; }

/** A link only for those who may open the page it leads to; otherwise the same content without the link. */
export function Go({ href, perms, className, children }: { href: string; perms: StaffPermission[]; className?: string; children: ReactNode }) {
  const { session } = useAdmin();
  return perms.length && !staffCanAny(session.roles, perms) ? <div className={className}>{children}</div> : <Link className={className} href={href}>{children}</Link>;
}
