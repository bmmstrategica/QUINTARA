'use client';

/**
 * The Reporting and Download Centre. Choose a report, a period, a company (or the group) and a comparison; preview it
 * here, then download it as a branded PDF, an Excel workbook or CSV. A whole category downloads as one ZIP, and every
 * report together as the Financial Data Room. Saving a version keeps its figures as they are; a second person
 * approves it, and the auditor signs it off. Investors see the investor reports once approved, and nothing else.
 */
import { useEffect, useMemo, useState } from 'react';
import { Icon } from '@/components/shell';
import { Loaded, useAdmin, useLoad, useRun } from '@/lib/admin';
import { Download, FinanceHeader, PeriodPicker, ReportTables, Status, useFinanceAccess, usePeriod } from '@/lib/finance';
import type { Report, Settings } from '@/lib/finance';

interface Catalogue {
  access: { view: boolean; post: boolean; approve: boolean; audit: boolean; investor: boolean };
  categories: { key: string; label: string }[];
  reports: { kind: string; title: string; category: string; summary: string }[];
  saved: { id: string; kind: string; status: string; version: number; from: string; to: string; entity: string | null; generatedBy: string | null; generatedAt: string; approvedBy: string | null; auditedBy: string | null; sha256: string; note: string | null }[];
}

export default function ReportsPage() {
  const state = useLoad((api) => api.finance<Catalogue>('GET', '/reports'));
  return <Loaded state={state}>{(c) => <Centre c={c} reload={state.reload} />}</Loaded>;
}

function Centre({ c, reload }: { c: Catalogue; reload: () => void }) {
  const { api } = useAdmin();
  const access = useFinanceAccess();
  const [kind, setKind] = useState(c.reports[0]?.kind ?? 'income_statement');
  useEffect(() => { const k = new URLSearchParams(window.location.search).get('kind'); if (k && c.reports.some((r) => r.kind === k)) setKind(k); }, [c.reports]);
  const def = c.reports.find((r) => r.kind === kind);
  const period = usePeriod(def?.category === 'statements' || def?.category === 'investor' ? 'ytd' : 'ttm');
  const [entity, setEntity] = useState('group');
  const [compare, setCompare] = useState<'none' | 'prior_period' | 'prior_year'>('prior_year');
  const [scenario, setScenario] = useState('');
  const [account, setAccount] = useState('');
  const [withDocs, setWithDocs] = useState(false);
  const settings = useLoad((a) => (access.view ? a.finance<Settings>('GET', '/settings') : Promise.resolve(null)), [access.view]);
  const scenarios = useLoad((a) => (access.view ? a.finance<{ scenarios: { id: string; name: string }[] }>('GET', '/scenarios') : Promise.resolve({ scenarios: [] })), [access.view]);

  const query = useMemo(() => {
    const q = new URLSearchParams({ from: period.range.from, to: period.range.to, compare });
    if (entity !== 'group') q.set('entity', entity);
    if (scenario && def?.category === 'planning') q.set('scenario', scenario);
    if (account && kind === 'general_ledger') q.set('account', account);
    return q.toString();
  }, [period.range.from, period.range.to, compare, entity, scenario, account, def?.category, kind]);
  const preview = useLoad((a) => (access.view ? a.finance<Report>('GET', `/reports/${kind}?${query}`) : Promise.resolve(null)), [kind, query, access.view]);
  const saveRun = useRun();
  const sign = useRun();
  const savedHere = c.saved.filter((s) => s.kind === kind);
  const [openSaved, setOpenSaved] = useState<string | null>(null);
  const snapshot = useLoad((a) => (openSaved ? a.finance<Report>('GET', `/snapshots/${openSaved}`) : Promise.resolve(null)), [openSaved]);

  if (!access.view) {
    // Investors: approved investor reports, to read and download.
    return (
      <>
        <FinanceHeader title="Investor reports" lede="Quarterly and annual investor reports, the cap table and capital deployment, as approved by the board." />
        {c.saved.length ? (
          <div className="tblw" tabIndex={0}><table>
            <thead><tr><th scope="col">Report</th><th scope="col">Period</th><th scope="col">Status</th><th scope="col">Approved by</th><th scope="col">Download</th></tr></thead>
            <tbody>{c.saved.map((s) => (
              <tr key={s.id}><td>{c.reports.find((r) => r.kind === s.kind)?.title ?? s.kind} <small>Version {s.version}</small></td><td>{s.from} to {s.to}</td><td><Status value={s.status} /></td><td>{s.approvedBy ?? ''}{s.auditedBy ? <small>Audited by {s.auditedBy}</small> : null}</td>
                <td><div className="row"><Download href={api.financeUrl(`/snapshots/${s.id}?format=pdf`)}>PDF</Download><Download href={api.financeUrl(`/snapshots/${s.id}?format=xlsx`)}>Excel</Download></div></td></tr>
            ))}</tbody>
          </table></div>
        ) : <p className="note">No investor report has been approved yet.</p>}
      </>
    );
  }

  const fileUrl = (format: string) => api.financeUrl(`/reports/${kind}?${query}&format=${format}`);
  const packQuery = new URLSearchParams({ from: period.range.from, to: period.range.to, ...(entity !== 'group' ? { entity } : {}) });
  return (
    <>
      <FinanceHeader title="Reports" lede="Every statement and report, generated from the ledger for the period you choose. Preview, compare, save a version for approval, and download." />
      <div className="fin-reports">
        <aside className="card fin-cat" aria-label="Reports">
          {c.categories.map((cat) => (
            <div key={cat.key}>
              <p className="fin-cat-h">{cat.label}</p>
              {c.reports.filter((r) => r.category === cat.key).map((r) => (
                <button key={r.kind} type="button" aria-pressed={r.kind === kind} onClick={() => { setKind(r.kind); setOpenSaved(null); }}>{r.title}</button>
              ))}
            </div>
          ))}
        </aside>
        <div className="fin-preview">
          <section className="card">
            <div className="card-h"><div><p className="kick">{c.categories.find((x) => x.key === def?.category)?.label}</p><h3>{def?.title}</h3><p className="muted small" style={{ margin: 0 }}>{def?.summary}</p></div></div>
            <div className="fin-filters">
              <PeriodPicker period={period} />
              {settings.data && settings.data.entities.length > 1 ? (
                <label>Company<select value={entity} onChange={(e) => setEntity(e.target.value)}><option value="group">Group (consolidated)</option>{settings.data.entities.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
              ) : null}
              <label>Compare with<select value={compare} onChange={(e) => setCompare(e.target.value as typeof compare)}><option value="none">Nothing</option><option value="prior_period">The period before</option><option value="prior_year">The same period last year</option></select></label>
              {def?.category === 'planning' && scenarios.data?.scenarios.length ? (
                <label>Scenario<select value={scenario} onChange={(e) => setScenario(e.target.value)}><option value="">Base case</option>{scenarios.data.scenarios.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
              ) : null}
              {kind === 'general_ledger' && settings.data ? (
                <label>Account<select value={account} onChange={(e) => setAccount(e.target.value)}><option value="">Every account</option>{settings.data.accounts.map((a) => <option key={a.code} value={a.code}>{a.code} {a.name}</option>)}</select></label>
              ) : null}
            </div>
            <div className="row fin-actions">
              <Download href={fileUrl('pdf')}>PDF</Download>
              <Download href={fileUrl('xlsx')}>Excel</Download>
              <Download href={fileUrl('csv')}>CSV</Download>
              {access.post ? <button className="btn sm" disabled={saveRun.pending} onClick={() => void saveRun.run(() => api.finance('POST', `/reports/${kind}/snapshots`, { from: period.range.from, to: period.range.to, compare, ...(entity !== 'group' ? { entity } : {}), ...(scenario ? { scenario } : {}) }), reload)}>
                <Icon name="lock" />{saveRun.pending ? 'Saving' : 'Save this version'}</button> : null}
            </div>
            {saveRun.error ? <p className="error" role="alert">{saveRun.error}</p> : null}
          </section>

          {savedHere.length ? (
            <section className="card">
              <div className="card-h"><h3>Saved versions</h3><span className="tag plain">Figures fixed when saved</span></div>
              <div className="tblw" tabIndex={0}><table>
                <thead><tr><th scope="col">Version</th><th scope="col">Period</th><th scope="col">Status</th><th scope="col">Saved</th><th scope="col">Sign-off</th><th scope="col">Actions</th></tr></thead>
                <tbody>{savedHere.map((s) => (
                  <tr key={s.id}>
                    <td>v{s.version}<small title={s.sha256}>SHA-256 {s.sha256.slice(0, 12)}…</small></td><td>{s.from} to {s.to}</td><td><Status value={s.status} /></td>
                    <td>{s.generatedAt}<small>{s.generatedBy ?? ''}</small></td>
                    <td>{s.approvedBy ? <small>Approved by {s.approvedBy}</small> : null}{s.auditedBy ? <small>Audited by {s.auditedBy}</small> : null}</td>
                    <td><div className="row">
                      <button className="btn ghost sm" onClick={() => setOpenSaved(openSaved === s.id ? null : s.id)} aria-expanded={openSaved === s.id}>{openSaved === s.id ? 'Hide' : 'View'}</button>
                      <Download href={api.financeUrl(`/snapshots/${s.id}?format=pdf`)}>PDF</Download>
                      <Download href={api.financeUrl(`/snapshots/${s.id}?format=xlsx`)}>Excel</Download>
                      {access.approve && ['provisional', 'reconciled'].includes(s.status) ? <button className="btn sm" disabled={sign.pending} onClick={() => window.confirm(`Approve version ${s.version}? Its figures are then final and it may be shared${c.reports.find((r) => r.kind === s.kind)?.category === 'investor' ? ' with investors' : ''}.`) && void sign.run(() => api.finance('POST', `/snapshots/${s.id}/approve`, {}), reload)}>Approve</button> : null}
                      {access.audit && s.status === 'approved' ? <button className="btn sm" disabled={sign.pending} onClick={() => window.confirm(`Sign version ${s.version} off as audited?`) && void sign.run(() => api.finance('POST', `/snapshots/${s.id}/audit`, {}), reload)}>Mark audited</button> : null}
                    </div></td>
                  </tr>
                ))}</tbody>
              </table></div>
              {sign.error ? <p className="error" role="alert">{sign.error}</p> : null}
            </section>
          ) : null}

          <section className="card fin-doc" aria-live="polite">
            {openSaved ? (
              <Loaded state={snapshot}>{(r) => r ? <><div className="fin-doc-h"><div><p className="kick">Saved version {r.version}</p><h2>{r.title}</h2><p className="muted">{r.entity} · {r.periodLabel}</p></div><Status value={r.basis} /></div><ReportTables report={r} /></> : null}</Loaded>
            ) : (
              <Loaded state={preview}>{(r) => r ? (
                <>
                  <div className="fin-doc-h"><div><p className="kick">Quintara</p><h2>{r.title}</h2><p className="muted">{r.entity} · {r.periodLabel} · Amounts in rand</p></div><Status value={r.basis} /></div>
                  <ReportTables report={r} />
                </>
              ) : null}</Loaded>
            )}
          </section>

          <section className="card">
            <div className="card-h"><h3>Packs</h3><span className="tag plain">{period.range.from} to {period.range.to}</span></div>
            <p className="muted small">Each pack has every report in it as a branded PDF and as CSV, with one Excel workbook of them all. The data room holds every category, the approved and audited versions for the period{access.approve || access.audit ? ', and if you choose, the supporting documents' : ''}.</p>
            <div className="row">
              {c.categories.map((cat) => <Download key={cat.key} href={api.financeUrl(`/pack?${packQuery}&category=${cat.key}`)}>{cat.label}</Download>)}
            </div>
            <div className="row" style={{ marginTop: 12 }}>
              <Download className="btn gold sm" href={api.financeUrl(`/data-room?${packQuery}${withDocs ? '&documents=1' : ''}`)}>Financial data room (ZIP)</Download>
              {access.approve || access.audit ? <label className="check"><input type="checkbox" checked={withDocs} onChange={(e) => setWithDocs(e.target.checked)} />Include supporting documents</label> : null}
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
