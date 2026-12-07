'use client';

/**
 * Job descriptions: each role's purpose, responsibilities, requirements and measures of success, with its salary
 * band (HR managers only). A person's contract of employment carries their job description as its schedule, and a
 * vacancy can be opened from one.
 */
import { useState } from 'react';
import { COMPANY_DEPARTMENTS } from '@quintara/domain';
import { Drawer } from '@/components/drawer';
import { Icon } from '@/components/shell';
import { Loaded, useAdmin, useLoad, useRun } from '@/lib/admin';
import { DivisionHeader, EMPLOYMENT, lines, rand, toCents, usePeopleAccess } from '@/lib/people';

interface JobFull { id: string; title: string; department: string; grade: string; reportsTo: string; purpose: string; responsibilities: string[]; requirements: string[]; kpis: string[]; employmentType: string; salaryMinMinor?: number | null; salaryMaxMinor?: number | null; status: string; updatedAt: string; holders: number; vacancies: number }

export default function JobsPage() {
  const access = usePeopleAccess();
  const state = useLoad((api) => api.call<JobFull[]>('GET', '/hr/jobs'));
  const [editing, setEditing] = useState<JobFull | 'new' | null>(null);
  const [archived, setArchived] = useState(false);
  return (
    <>
      <DivisionHeader division="hr" title="Job descriptions" lede="What each role is for, what it involves, what it needs and how success is measured. Each becomes the schedule to the contract of the person who holds it."
        actions={access.hr ? <button className="btn gold sm" onClick={() => setEditing('new')}><Icon name="plus" />Add a job description</button> : null} />
      <Loaded state={state}>{(jobs) => {
        const shown = jobs.filter((j) => (archived ? j.status === 'archived' : j.status === 'active'));
        return (
          <>
            {jobs.some((j) => j.status === 'archived') ? <div className="seg" role="group" aria-label="Show"><button aria-pressed={!archived} onClick={() => setArchived(false)}>In use</button><button aria-pressed={archived} onClick={() => setArchived(true)}>Archived</button></div> : null}
            {shown.length ? (
              <div className="jobs">{shown.map((j) => (
                <article key={j.id} className="job">
                  <div className="tier-h"><h3>{j.title}</h3><span className="tag plain">{j.department}</span></div>
                  <p className="muted small">{EMPLOYMENT[j.employmentType]}{j.grade ? ` · Grade ${j.grade}` : ''}{j.reportsTo ? ` · Reports to ${j.reportsTo}` : ''}</p>
                  <p className="tier-d">{j.purpose || 'No purpose written yet.'}</p>
                  <ul className="tier-b">{j.responsibilities.slice(0, 4).map((r) => <li key={r}><Icon name="check" />{r}</li>)}</ul>
                  <p className="tier-m">{j.holders} {j.holders === 1 ? 'person holds' : 'people hold'} it{j.vacancies ? ` · ${j.vacancies} open vacanc${j.vacancies === 1 ? 'y' : 'ies'}` : ''}{access.hr && (j.salaryMinMinor || j.salaryMaxMinor) ? ` · ${rand(j.salaryMinMinor ?? null)} to ${rand(j.salaryMaxMinor ?? null)} a month` : ''}</p>
                  <button className="btn ghost tier-e" onClick={() => setEditing(j)}><Icon name={access.hr ? 'edit' : 'eye'} />{access.hr ? 'Edit' : 'Read'}</button>
                </article>
              ))}</div>
            ) : <p className="note">{archived ? 'Nothing archived.' : 'No job descriptions yet.'}</p>}
          </>
        );
      }}</Loaded>
      {editing ? <JobDrawer job={editing === 'new' ? null : editing} canEdit={access.hr} onClose={() => setEditing(null)} onDone={() => { setEditing(null); state.reload(); }} /> : null}
    </>
  );
}

function JobDrawer({ job: j, canEdit, onClose, onDone }: { job: JobFull | null; canEdit: boolean; onClose: () => void; onDone: () => void }) {
  const { api } = useAdmin();
  const { run, pending, error } = useRun();
  const save = (body: unknown) => run(() => (j ? api.call('PATCH', `/hr/jobs/${j.id}`, body) : api.call('POST', '/hr/jobs', body)), onDone);
  if (!canEdit && j) {
    return (
      <Drawer kicker={j.department} title={j.title} onClose={onClose}>
        <p>{j.purpose}</p>
        {[['Responsibilities', j.responsibilities], ['Requirements', j.requirements], ['Measures of success', j.kpis]].map(([h, xs]) => (xs as string[]).length ? <div key={h as string}><p className="fin-cat-h">{h as string}</p><ul className="tier-b">{(xs as string[]).map((x) => <li key={x}><Icon name="check" />{x}</li>)}</ul></div> : null)}
      </Drawer>
    );
  }
  return (
    <Drawer kicker="Job description" title={j ? j.title : 'Add a job description'} wide onClose={onClose} footer={<>
      {j ? <button type="button" className="btn ghost" disabled={pending} onClick={() => void save({ status: j.status === 'active' ? 'archived' : 'active' })}>{j.status === 'active' ? 'Archive' : 'Use again'}</button> : null}
      {j && j.status === 'active' ? <button type="button" className="btn ghost" disabled={pending} onClick={() => void run(() => api.call('POST', '/hr/vacancies', { jobId: j.id, title: j.title, department: j.department, employmentType: j.employmentType, description: j.purpose }), () => { onDone(); window.location.href = '/hr/recruitment'; })}>Open a vacancy</button> : null}
      <span className="sp" />
      <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
      <button className="btn" form="job-form" disabled={pending}>{pending ? 'Saving' : 'Save'}</button>
    </>}>
      <form id="job-form" aria-label="Job description" style={{ display: 'grid', gap: 14 }} onSubmit={(ev) => {
        ev.preventDefault();
        const f = new FormData(ev.currentTarget), t = (k: string) => String(f.get(k) ?? '').trim();
        void save({ title: t('title'), department: t('department'), grade: t('grade'), reportsTo: t('reportsTo'), purpose: t('purpose'), employmentType: t('employmentType'),
          responsibilities: lines(t('responsibilities')), requirements: lines(t('requirements')), kpis: lines(t('kpis')), salaryMinMinor: toCents(t('salaryMin')), salaryMaxMinor: toCents(t('salaryMax')) });
      }}>
        <div className="form">
          <label>Title<input name="title" required minLength={2} maxLength={120} defaultValue={j?.title} /></label>
          <label>Department<select name="department" defaultValue={j?.department ?? COMPANY_DEPARTMENTS[0]}>{COMPANY_DEPARTMENTS.map((d) => <option key={d} value={d}>{d}</option>)}</select></label>
          <label>Grade<input name="grade" maxLength={40} defaultValue={j?.grade} placeholder="P3" /></label>
          <label>Reports to<input name="reportsTo" maxLength={120} defaultValue={j?.reportsTo} placeholder="Chief Executive Officer" /></label>
          <label>Appointment<select name="employmentType" defaultValue={j?.employmentType ?? 'permanent'}>{Object.entries(EMPLOYMENT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label>Salary band, from (R a month)<input name="salaryMin" inputMode="decimal" defaultValue={j?.salaryMinMinor ? String(j.salaryMinMinor / 100) : ''} /></label>
          <label>Salary band, to (R a month)<input name="salaryMax" inputMode="decimal" defaultValue={j?.salaryMaxMinor ? String(j.salaryMaxMinor / 100) : ''} /></label>
        </div>
        <label>Purpose of the role<textarea name="purpose" rows={3} maxLength={1500} defaultValue={j?.purpose} /></label>
        <label>Responsibilities (one per line)<textarea name="responsibilities" rows={6} defaultValue={j?.responsibilities.join('\n')} /></label>
        <label>Requirements: qualifications and experience (one per line)<textarea name="requirements" rows={4} defaultValue={j?.requirements.join('\n')} /></label>
        <label>Measures of success, the role’s KPIs (one per line)<textarea name="kpis" rows={4} defaultValue={j?.kpis.join('\n')} /></label>
        {error ? <p className="error" role="alert">{error}</p> : null}
      </form>
    </Drawer>
  );
}
