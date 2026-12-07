'use client';

/**
 * Templates: the wording each kind of contract starts from, with {{placeholders}} filled in when a contract is
 * drafted, and the company details every contract carries. Changing a template's words makes a new version;
 * contracts already drafted keep the version they came from.
 */
import { Fragment, useState } from 'react';
import { Drawer } from '@/components/drawer';
import { Icon } from '@/components/shell';
import { Loaded, useAdmin, useLoad, useRun } from '@/lib/admin';
import { DivisionHeader, usePeopleAccess } from '@/lib/people';

interface Template { id: string; kind: string; title: string; body: string; version: number; isActive: boolean; updated: string; updatedBy: string | null; contracts: number }
interface Company { id: string; name: string; legalName: string | null; registrationNo: string | null; address: string | null; signatoryName: string | null; signatoryTitle: string | null }
const KINDS: Record<string, string> = { employment_permanent: 'Employment (permanent)', employment_fixed_term: 'Employment (fixed term)', contractor: 'Independent contractor', internship: 'Internship', nda: 'Non-disclosure', partner: 'Lifestyle partner', service_provider: 'Service provider', sponsorship: 'Sponsorship', other: 'Other' };
const PLACEHOLDERS: [string, string][] = [
  ['company.legal_name, company.registration, company.address, company.signatory, company.signatory_title, today', 'Quintara’s details (below)'],
  ['employee.full_name, employee.id_number, employee.address, employee.start_date, employee.end_date, employee.probation_months, employee.hours_per_week, employee.leave_days, employee.work_location', 'The employee'],
  ['job.title, job.department, job.reports_to, job.purpose, job.responsibilities, job.kpis', 'Their job description'],
  ['salary.amount, salary.period', 'Their current salary'],
  ['partner.name, partner.offer, partner.address, partner.contact', 'A lifestyle partner'],
  ['service.name, service.description, service.contact', 'A service provider'],
  ['counterparty.name, contract.start_date, contract.until, contract.value, contract.value_sentence, contract.notes', 'Any contract'],
];

export default function TemplatesPage() {
  const access = usePeopleAccess();
  const state = useLoad((api) => api.call<Template[]>('GET', '/legal/templates'));
  const [editing, setEditing] = useState<Template | 'new' | null>(null);
  return (
    <>
      <DivisionHeader division="legal" title="Templates" lede="The wording each kind of contract starts from, written for South African law. Legal Counsel review each template, and each contract, before it is signed."
        actions={access.legal ? <button className="btn gold sm" onClick={() => setEditing('new')}><Icon name="plus" />New template</button> : null} />
      <CompanyCard />
      <Loaded state={state}>{(list) => (
        <div className="jobs">{list.map((t) => (
          <article key={t.id} className="job">
            <div className="tier-h"><h3>{t.title}</h3><span className={`tag ${t.isActive ? 'ok' : ''}`}>{t.isActive ? 'In use' : 'Retired'}</span></div>
            <p className="muted small">{KINDS[t.kind]} · version {t.version} · updated {t.updated}{t.updatedBy ? ` by ${t.updatedBy}` : ''}</p>
            <p className="tier-d">{t.body.split('\n').find((l) => l.trim())?.slice(0, 220)}…</p>
            <p className="tier-m">{t.contracts} contract{t.contracts === 1 ? '' : 's'} drafted from it</p>
            <button className="btn ghost tier-e" onClick={() => setEditing(t)}><Icon name={access.legal ? 'edit' : 'eye'} />{access.legal ? 'Edit' : 'Read'}</button>
          </article>
        ))}</div>
      )}</Loaded>
      {editing ? <TemplateDrawer template={editing === 'new' ? null : editing} canEdit={access.legal} onClose={() => setEditing(null)} onDone={() => { setEditing(null); state.reload(); }} /> : null}
    </>
  );
}

function CompanyCard() {
  const { api } = useAdmin();
  const access = usePeopleAccess();
  const state = useLoad((a) => a.call<Company | null>('GET', '/legal/company'));
  const { run, pending, error } = useRun();
  const [saved, setSaved] = useState(false);
  return (
    <section className="card">
      <div className="card-h"><span className="mark"><Icon name="building" /></span><h3>On every contract</h3><span className="tag plain">Quintara’s party details</span></div>
      <Loaded state={state}>{(c) => c ? (
        <form aria-label="Company details" style={{ display: 'grid', gap: 12 }} onSubmit={(ev) => { ev.preventDefault(); const f = new FormData(ev.currentTarget), t = (k: string) => String(f.get(k) ?? '').trim(); setSaved(false); void run(() => api.call('PUT', '/legal/company', { legalName: t('legalName'), registrationNo: t('registrationNo'), address: t('address'), signatoryName: t('signatoryName'), signatoryTitle: t('signatoryTitle') }), () => { setSaved(true); state.reload(); }); }}>
          <fieldset disabled={!access.legal} style={{ border: 0, padding: 0, margin: 0 }}>
            <div className="form">
              <label>Registered name<input name="legalName" defaultValue={c.legalName ?? ''} placeholder="Quintara Lifestyle (Pty) Ltd" /></label>
              <label>CIPC registration number<input name="registrationNo" defaultValue={c.registrationNo ?? ''} placeholder="2024/123456/07" /></label>
              <label>Registered address<input name="address" defaultValue={c.address ?? ''} /></label>
              <label>Signs for Quintara<input name="signatoryName" defaultValue={c.signatoryName ?? ''} /></label>
              <label>Their title<input name="signatoryTitle" defaultValue={c.signatoryTitle ?? ''} placeholder="Director" /></label>
            </div>
          </fieldset>
          {access.legal ? <div className="row"><button className="btn sm" disabled={pending}>{pending ? 'Saving' : 'Save'}</button>{saved ? <span className="muted small" role="status">Saved. New drafts use these details.</span> : null}</div> : null}
          {error ? <p className="error" role="alert">{error}</p> : null}
        </form>
      ) : <p className="muted">No company is set up.</p>}</Loaded>
    </section>
  );
}

function TemplateDrawer({ template: t, canEdit, onClose, onDone }: { template: Template | null; canEdit: boolean; onClose: () => void; onDone: () => void }) {
  const { api } = useAdmin();
  const { run, pending, error } = useRun();
  return (
    <Drawer kicker={t ? `${KINDS[t.kind]} · version ${t.version}` : 'Legal Affairs'} title={t ? t.title : 'New template'} wide onClose={onClose} footer={canEdit ? <>
      {t ? <button type="button" className="btn ghost" disabled={pending} onClick={() => void run(() => api.call('PATCH', `/legal/templates/${t.id}`, { isActive: !t.isActive }), onDone)}>{t.isActive ? 'Retire' : 'Use again'}</button> : null}
      <span className="sp" /><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button className="btn" form="template-form" disabled={pending}>{pending ? 'Saving' : 'Save'}</button>
    </> : undefined}>
      <form id="template-form" aria-label="Template" style={{ display: 'grid', gap: 14 }} onSubmit={(ev) => {
        ev.preventDefault();
        const f = new FormData(ev.currentTarget), x = (k: string) => String(f.get(k) ?? '');
        const body = { kind: x('kind'), title: x('title').trim(), body: x('body') };
        void run(() => (t ? api.call('PATCH', `/legal/templates/${t.id}`, body) : api.call('POST', '/legal/templates', body)), onDone);
      }}>
        <fieldset disabled={!canEdit} style={{ border: 0, padding: 0, margin: 0, display: 'grid', gap: 14 }}>
          <div className="form">
            <label>Title<input name="title" required minLength={3} maxLength={160} defaultValue={t?.title} /></label>
            <label>Kind of contract<select name="kind" defaultValue={t?.kind ?? 'other'}>{Object.entries(KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          </div>
          <label>Wording<textarea name="body" rows={26} required minLength={20} defaultValue={t?.body} className="mono" /></label>
        </fieldset>
        <details>
          <summary className="link">Placeholders and layout</summary>
          <p className="muted small">A line starting with a number (“4. Leave”) is a heading; a line starting with “- ” is a list item. Write a placeholder as {'{{employee.full_name}}'}. Anything not known when a contract is drafted is marked “to be completed”.</p>
          <dl className="fin-dl">{PLACEHOLDERS.map(([k, l]) => <Fragment key={l}><dt>{l}</dt><dd><code>{k}</code></dd></Fragment>)}</dl>
        </details>
        {error ? <p className="error" role="alert">{error}</p> : null}
      </form>
    </Drawer>
  );
}
