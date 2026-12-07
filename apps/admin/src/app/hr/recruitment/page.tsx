'use client';

/**
 * Recruitment: vacancies, and each one's candidates on a board from application to offer. Hiring a candidate makes
 * them an employee with their salary, fills the vacancy, and drafts their contract of employment for Legal Affairs.
 */
import Link from 'next/link';
import { useState } from 'react';
import { COMPANY_DEPARTMENTS } from '@quintara/domain';
import { Drawer } from '@/components/drawer';
import { Icon } from '@/components/shell';
import { Loaded, useAdmin, useLoad, useRun } from '@/lib/admin';
import { DivisionHeader, EMPLOYMENT, fileToBase64, initials, rand, STAGES, toCents, today, usePeopleAccess, usePeopleOptions } from '@/lib/people';

interface Vacancy { id: string; title: string; department: string; openings: number; employmentType: string; location: string; description: string; closingDate: string | null; status: string; jobId: string | null; hiringManagerId: string | null; hiringManager: string | null; created: string; hired: number }
interface Candidate { id: string; vacancyId: string; fullName: string; email: string; phone: string; source: string; stage: string; rating: number | null; notes: string; expectedSalaryMinor: number | null; interviewAt: string | null; hiredEmployeeId: string | null; created: string; documents: number }
const VSTATUS: Record<string, [string, string]> = { draft: ['Draft', ''], open: ['Open', 'ok'], on_hold: ['On hold', 'warn'], filled: ['Filled', 'gold'], closed: ['Closed', ''] };
const SOURCES: Record<string, string> = { referral: 'Referral', linkedin: 'LinkedIn', website: 'Website', agency: 'Agency', member: 'A member', other: 'Other' };

export default function RecruitmentPage() {
  const access = usePeopleAccess();
  const state = useLoad((api) => api.call<{ vacancies: Vacancy[]; candidates: Candidate[] }>('GET', '/hr/recruitment'));
  const [chosen, setChosen] = useState<string | null>(null);
  const [vacancy, setVacancy] = useState<Vacancy | 'new' | null>(null);
  const [candidate, setCandidate] = useState<Candidate | 'new' | null>(null);
  return (
    <>
      <DivisionHeader division="hr" title="Recruitment" lede="Open positions and their candidates, from application to offer. Hiring someone adds them to People and drafts their contract."
        actions={access.hr ? <button className="btn gold sm" onClick={() => setVacancy('new')}><Icon name="plus" />Open a vacancy</button> : null} />
      <Loaded state={state}>{({ vacancies, candidates }) => {
        const current = vacancies.find((v) => v.id === chosen) ?? vacancies[0] ?? null;
        const mine = candidates.filter((c) => c.vacancyId === current?.id);
        return vacancies.length === 0 ? <p className="note">No vacancies yet. Open one from a job description, or here.</p> : (
          <div className="recruit">
            <aside className="card fin-cat" aria-label="Vacancies">
              {vacancies.map((v) => {
                const n = candidates.filter((c) => c.vacancyId === v.id && !['rejected', 'withdrawn', 'hired'].includes(c.stage)).length;
                return (
                  <button key={v.id} type="button" className="vac" aria-pressed={v.id === current?.id} onClick={() => setChosen(v.id)}>
                    <b>{v.title}</b><small>{v.department} · {v.hired}/{v.openings} hired · {n} in progress</small><span className={`tag ${VSTATUS[v.status]?.[1] ?? ''}`}>{VSTATUS[v.status]?.[0]}</span>
                  </button>
                );
              })}
            </aside>
            {current ? (
              <section className="card">
                <div className="card-h">
                  <div style={{ flex: 1 }}><h3>{current.title}</h3><p className="muted small" style={{ margin: 0 }}>{current.department} · {EMPLOYMENT[current.employmentType]}{current.location ? ` · ${current.location}` : ''}{current.closingDate ? ` · closes ${current.closingDate}` : ''}{current.hiringManager ? ` · hiring manager ${current.hiringManager}` : ''}</p></div>
                  {access.hr ? <><button className="btn ghost sm" onClick={() => setVacancy(current)}><Icon name="edit" />Edit</button><button className="btn sm" onClick={() => setCandidate('new')}><Icon name="plus" />Add a candidate</button></> : null}
                </div>
                <div className="board">
                  {STAGES.filter(([k]) => !['rejected', 'withdrawn'].includes(k)).map(([k, label]) => {
                    const col = mine.filter((c) => c.stage === k);
                    return (
                      <div key={k} className="col">
                        <p className="col-h">{label} <span>{col.length}</span></p>
                        {col.map((c) => (
                          <button key={c.id} type="button" className="cand" onClick={() => setCandidate(c)}>
                            <span className="av" aria-hidden="true">{initials(c.fullName)}</span>
                            <span><b>{c.fullName}</b><small>{SOURCES[c.source]}{c.rating ? ` · ${'★'.repeat(c.rating)}` : ''}{c.interviewAt ? ` · ${c.interviewAt.replace('T', ' ')}` : ''}</small></span>
                          </button>
                        ))}
                      </div>
                    );
                  })}
                </div>
                {mine.some((c) => ['rejected', 'withdrawn'].includes(c.stage)) ? <p className="muted small">Not progressed or withdrew: {mine.filter((c) => ['rejected', 'withdrawn'].includes(c.stage)).map((c) => <button key={c.id} type="button" className="link" onClick={() => setCandidate(c)} style={{ marginRight: 8 }}>{c.fullName}</button>)}</p> : null}
                {current.description ? <p className="muted small" style={{ whiteSpace: 'pre-line' }}>{current.description}</p> : null}
              </section>
            ) : null}
            {candidate ? <CandidateDrawer candidate={candidate === 'new' ? null : candidate} vacancy={current!} onClose={() => setCandidate(null)} onDone={() => { setCandidate(null); state.reload(); }} /> : null}
          </div>
        );
      }}</Loaded>
      {vacancy ? <VacancyDrawer vacancy={vacancy === 'new' ? null : vacancy} onClose={() => setVacancy(null)} onDone={(id) => { setVacancy(null); state.reload(); if (id) setChosen(id); }} /> : null}
    </>
  );
}

function VacancyDrawer({ vacancy: v, onClose, onDone }: { vacancy: Vacancy | null; onClose: () => void; onDone: (id?: string) => void }) {
  const { api } = useAdmin();
  const { run, pending, error } = useRun();
  const { jobs, people } = usePeopleOptions();
  return (
    <Drawer kicker="Recruitment" title={v ? v.title : 'Open a vacancy'} onClose={onClose} footer={<><span className="sp" /><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button className="btn" form="vacancy-form" disabled={pending}>{pending ? 'Saving' : 'Save'}</button></>}>
      <form id="vacancy-form" aria-label="Vacancy" style={{ display: 'grid', gap: 14 }} onSubmit={(ev) => {
        ev.preventDefault();
        const f = new FormData(ev.currentTarget), t = (k: string) => String(f.get(k) ?? '').trim();
        const body = { jobId: t('jobId') || null, title: t('title'), department: t('department'), openings: Number(t('openings') || 1), employmentType: t('employmentType'), location: t('location'), description: t('description'), closingDate: t('closingDate') || null, hiringManagerId: t('hiringManagerId') || null, status: t('status') };
        void run(async () => { const r = v ? await api.call<{ id: string }>('PATCH', `/hr/vacancies/${v.id}`, body) : await api.call<{ id: string }>('POST', '/hr/vacancies', body); onDone(r.id); });
      }}>
        <label>From a job description<select name="jobId" defaultValue={v?.jobId ?? ''}><option value="">None</option>{jobs.map((j) => <option key={j.id} value={j.id}>{j.title}</option>)}</select></label>
        <div className="form">
          <label>Title<input name="title" required minLength={2} maxLength={120} defaultValue={v?.title} /></label>
          <label>Department<select name="department" defaultValue={v?.department ?? COMPANY_DEPARTMENTS[0]}>{COMPANY_DEPARTMENTS.map((d) => <option key={d} value={d}>{d}</option>)}</select></label>
          <label>Positions<input name="openings" type="number" min={1} max={100} defaultValue={v?.openings ?? 1} /></label>
          <label>Appointment<select name="employmentType" defaultValue={v?.employmentType ?? 'permanent'}>{Object.entries(EMPLOYMENT).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <label>Location<input name="location" maxLength={160} defaultValue={v?.location} placeholder="Cape Town" /></label>
          <label>Closing date<input name="closingDate" type="date" defaultValue={v?.closingDate ?? ''} /></label>
          <label>Hiring manager<select name="hiringManagerId" defaultValue={v?.hiringManagerId ?? ''}><option value="">None</option>{people.map((p) => <option key={p.id} value={p.id}>{p.fullName}</option>)}</select></label>
          <label>Status<select name="status" defaultValue={v?.status ?? 'open'}>{Object.entries(VSTATUS).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select></label>
        </div>
        <label>About the role (for the advert)<textarea name="description" rows={5} maxLength={4000} defaultValue={v?.description} /></label>
        {error ? <p className="error" role="alert">{error}</p> : null}
      </form>
    </Drawer>
  );
}

function CandidateDrawer({ candidate: c, vacancy, onClose, onDone }: { candidate: Candidate | null; vacancy: Vacancy; onClose: () => void; onDone: () => void }) {
  const { api } = useAdmin();
  const access = usePeopleAccess();
  const { run, pending, error } = useRun();
  const { people } = usePeopleOptions();
  const [hiring, setHiring] = useState(false);
  const [hired, setHired] = useState<{ employeeId: string; contractId: string | null } | null>(null);
  const editable = access.hr && c?.stage !== 'hired';
  if (hired) {
    return (
      <Drawer kicker="Hired" title={c?.fullName ?? ''} onClose={onDone}>
        <p className="note">{c?.fullName} is now under People, starting as {vacancy.title}. {hired.contractId ? 'Their contract of employment has been drafted from the template, with their details and salary filled in.' : ''}</p>
        <div className="row"><Link className="btn" href={`/hr/people?open=${hired.employeeId}`}>Open their record</Link>{hired.contractId ? <Link className="btn ghost" href={`/legal?open=${hired.contractId}`}>Review the contract</Link> : null}</div>
      </Drawer>
    );
  }
  return (
    <Drawer kicker={vacancy.title} title={c ? c.fullName : 'Add a candidate'} wide onClose={onClose} footer={editable ? <>
      {c && !hiring ? <button type="button" className="btn green" onClick={() => setHiring(true)}>Hire</button> : null}
      <span className="sp" />
      <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
      {hiring ? <button className="btn gold" form="hire-form" disabled={pending}>{pending ? 'Hiring' : 'Hire and draft the contract'}</button> : <button className="btn" form="cand-form" disabled={pending}>{pending ? 'Saving' : 'Save'}</button>}
    </> : undefined}>
      {hiring && c ? (
        <form id="hire-form" aria-label={`Hire ${c.fullName}`} style={{ display: 'grid', gap: 14 }} onSubmit={(ev) => {
          ev.preventDefault();
          const f = new FormData(ev.currentTarget), t = (k: string) => String(f.get(k) ?? '').trim();
          const salary = toCents(t('salary'));
          if (!salary) return;
          void run(async () => setHired(await api.call('POST', `/hr/candidates/${c.id}/hire`, { startDate: t('startDate'), endDate: t('endDate') || null, title: t('title'), employmentType: t('employmentType'), managerId: t('managerId') || null,
            salary: { amountMinor: salary, period: t('period') }, idNumber: t('idNumber') || undefined, address: t('address'), workLocation: t('workLocation'), probationMonths: Number(t('probation') || 3) })));
        }}>
          <p className="note">Hiring {c.fullName} adds them to People as {vacancy.title} and drafts their contract of employment for review and signature.</p>
          <div className="form">
            <label>Position title<input name="title" defaultValue={vacancy.title} required /></label>
            <label>Appointment<select name="employmentType" defaultValue={vacancy.employmentType}>{Object.entries(EMPLOYMENT).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
            <label>Start date<input name="startDate" type="date" required defaultValue={today()} /></label>
            <label>End date (fixed term or internship)<input name="endDate" type="date" /></label>
            <label>Salary (R)<input name="salary" inputMode="decimal" required defaultValue={c.expectedSalaryMinor ? String(c.expectedSalaryMinor / 100) : ''} /></label>
            <label>Paid<select name="period" defaultValue="month"><option value="month">Monthly</option><option value="year">Annually</option><option value="hour">Hourly</option></select></label>
            <label>Reports to<select name="managerId" defaultValue={vacancy.hiringManagerId ?? ''}><option value="">No one</option>{people.map((p) => <option key={p.id} value={p.id}>{p.fullName}</option>)}</select></label>
            <label>Probation (months)<input name="probation" type="number" min={0} max={12} defaultValue={3} /></label>
            <label>ID or passport number<input name="idNumber" maxLength={30} autoComplete="off" /></label>
            <label>Place of work<input name="workLocation" defaultValue={vacancy.location} /></label>
          </div>
          <label>Home address<input name="address" maxLength={300} /></label>
          {error ? <p className="error" role="alert">{error}</p> : null}
        </form>
      ) : (
        <form id="cand-form" aria-label="Candidate" style={{ display: 'grid', gap: 14 }} onSubmit={(ev) => {
          ev.preventDefault();
          const f = new FormData(ev.currentTarget), t = (k: string) => String(f.get(k) ?? '').trim();
          const body = { vacancyId: vacancy.id, fullName: t('fullName'), email: t('email'), phone: t('phone'), source: t('source'), stage: t('stage'), rating: t('rating') ? Number(t('rating')) : null,
            expectedSalaryMinor: toCents(t('expected')), interviewAt: t('interviewAt') || null, notes: t('notes') };
          void run(() => (c ? api.call('PATCH', `/hr/candidates/${c.id}`, body) : api.call('POST', '/hr/candidates', body)), onDone);
        }}>
          <fieldset disabled={!editable} style={{ border: 0, padding: 0, margin: 0, display: 'grid', gap: 14 }}>
            <div className="form">
              <label>Full name<input name="fullName" required minLength={2} defaultValue={c?.fullName} /></label>
              <label>Email<input name="email" type="email" required defaultValue={c?.email} /></label>
              <label>Phone<input name="phone" defaultValue={c?.phone} /></label>
              <label>Found through<select name="source" defaultValue={c?.source ?? 'website'}>{Object.entries(SOURCES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
              <label>Stage<select name="stage" defaultValue={c?.stage === 'hired' ? 'offer' : c?.stage ?? 'applied'}>{STAGES.filter(([k]) => k !== 'hired').map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
              <label>Rating<select name="rating" defaultValue={c?.rating ?? ''}><option value="">Not rated</option>{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{'★'.repeat(n)}</option>)}</select></label>
              <label>Interview<input name="interviewAt" type="datetime-local" defaultValue={c?.interviewAt ?? ''} /></label>
              {access.hr ? <label>Expected salary (R a month)<input name="expected" inputMode="decimal" defaultValue={c?.expectedSalaryMinor ? String(c.expectedSalaryMinor / 100) : ''} /></label> : null}
            </div>
            <label>Notes from interviews and references<textarea name="notes" rows={5} maxLength={4000} defaultValue={c?.notes} /></label>
          </fieldset>
          {c && access.hr ? (
            <div className="row">
              <span className="muted small">{c.documents} file{c.documents === 1 ? '' : 's'} (CV, certificates), kept encrypted</span>
              <label className="btn ghost sm fin-file"><Icon name="upload" />Add a CV or file<input type="file" accept=".pdf,.docx,.png,.jpg,.jpeg,.txt" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void run(async () => { await api.call('POST', '/data-room/documents', { category: 'hr', title: `${c.fullName}: ${file.name}`, fileName: file.name, mime: file.type || 'application/pdf', data: await fileToBase64(file), candidateId: c.id, confidentiality: 'restricted' }); }, onDone); }} /></label>
            </div>
          ) : null}
          {c?.stage === 'hired' && c.hiredEmployeeId ? <p className="note">Hired. <Link href={`/hr/people?open=${c.hiredEmployeeId}`}>Open their record</Link>.</p> : null}
          {error ? <p className="error" role="alert">{error}</p> : null}
          {c?.expectedSalaryMinor ? <p className="muted small">Expects {rand(c.expectedSalaryMinor)} a month.</p> : null}
        </form>
      )}
    </Drawer>
  );
}
