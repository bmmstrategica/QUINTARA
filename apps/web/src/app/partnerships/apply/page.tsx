'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { ApiError, useAction, useResource, useSession } from '@quintara/app-core';
import { guestAccountSchema, PN_BRAND, PN_DOCUMENT_LABEL, PN_REQUIRED_FOR_SUBMIT } from '@quintara/domain';
import type { PnDocumentKind } from '@quintara/domain';
import { ActionError, Loading } from '@/components/states';
import { ACCEPT, fallbackCategories, fileToBase64, mimeOf, rands } from '@/components/partnerships';
import type { Application, Portal } from '@/components/partnerships';

const STEPS = ['Your account', 'Company profile', 'Partnership proposal', 'Documents', 'Review and submit'] as const;
const EMPTY_ORG = { name: '', description: '', industry: '', registrationNo: '', vatNo: '', country: 'South Africa', city: '', markets: '', website: '', instagram: '', linkedin: '', facebook: '', x: '', repName: '', repTitle: '', repEmail: '', repPhone: '' };
const EMPTY_PROPOSAL = { title: '', categories: [] as string[], reasons: '', proposal: '', valueForMembers: '', expectations: '', commercialStructure: '', budget: '', startOn: '', outcomes: '', id: '', number: '' };
type OrgForm = typeof EMPTY_ORG;
type ProposalForm = typeof EMPTY_PROPOSAL;
const LABEL: Record<string, string> = { reasons: 'Why you wish to partner with Quintara', proposal: 'The proposed collaboration', valueForMembers: 'Value for Quintara members', commercialStructure: 'Proposed commercial structure', outcomes: 'Expected outcomes and KPIs' };

/** Becoming a partner: an account (no membership needed), the company, the proposal, documents, then review and submit. */
export default function ApplyPage() {
  const { session, guest } = useSession();
  const signedIn = Boolean(session || guest);
  const portal = useResource((api) => (signedIn ? api.call<Portal>('GET', '/v1/partnerships/portal') : Promise.resolve(null)), [signedIn]);
  const [step, setStep] = useState(0);
  const [org, setOrg] = useState<OrgForm>(EMPTY_ORG);
  const [p, setP] = useState<ProposalForm>(EMPTY_PROPOSAL);
  const [started, setStarted] = useState(false);
  const [done, setDone] = useState<{ number: string } | null>(null);
  const data = portal.status === 'ready' ? portal.data : null;
  const categories = data?.categories ?? fallbackCategories();

  // Fill the forms once: the organisation already registered, and a draft named in the address (?id=) or a category (?category=).
  useEffect(() => {
    if (started || portal.status === 'loading') return;
    const q = new URLSearchParams(window.location.search);
    const o = data?.organisation;
    if (o) setOrg({ ...EMPTY_ORG, ...o, markets: o.markets.join(', '), instagram: o.socials.instagram ?? '', linkedin: o.socials.linkedin ?? '', facebook: o.socials.facebook ?? '', x: o.socials.x ?? '' });
    else if (guest || session) setOrg((f) => ({ ...f, repName: guest?.fullName ?? '', repEmail: guest?.email ?? '' }));
    const draft = data?.applications.find((a) => a.id === q.get('id') && (a.stage === 'draft' || a.infoRequested));
    if (draft) setP(fromApp(draft));
    else if (q.get('category')) setP((x) => ({ ...x, categories: [q.get('category')!] }));
    setStep(!signedIn ? 0 : o ? 2 : 1);
    setStarted(true);
  }, [portal.status, data, signedIn, started, guest, session]);

  if (done) return (
    <section className="pn-done" aria-live="polite">
      <p className="kick">{PN_BRAND.name}</p>
      <h1>Thank you.</h1>
      <p className="lede">Proposal <strong>{done.number}</strong> has been received. Our partnerships team will review it carefully and keep you informed in the Partner Portal and by email.</p>
      <p className="pn-fine">Registration and submission are not an approval: every partnership is decided by Quintara’s management and confirmed in a written agreement.</p>
      <div className="row"><Link className="btn" href="/partnerships/portal">Open the Partner Portal</Link><Link className="btn quiet" href="/partnerships">Back to the Partnership Network</Link></div>
    </section>
  );

  return (
    <div className="pn-apply">
      <header className="pn-apply-head">
        <p className="kick">{PN_BRAND.cta}</p>
        <h1>Propose a partnership with Quintara</h1>
        <p className="muted">No membership is needed. Save your proposal as a draft at any time and return to it from the Partner Portal.</p>
      </header>
      <ol className="pn-steps-bar" aria-label="Steps">
        {STEPS.map((s, i) => (
          <li key={s} className={i < step ? 'done' : i === step ? 'now' : ''} aria-current={i === step ? 'step' : undefined}>
            <button type="button" disabled={!canGo(i)} onClick={() => setStep(i)}><span>{i + 1}</span>{s}</button>
          </li>
        ))}
      </ol>
      {signedIn && portal.status === 'loading' ? <Loading /> : (
        <div className="pn-card">
          {step === 0 ? <AccountStep onDone={() => { portal.reload(); setStarted(false); }} /> : null}
          {step === 1 ? <CompanyStep form={org} setForm={setOrg} registered={Boolean(data?.organisation)} onSaved={() => { portal.refresh(); setStep(2); }} /> : null}
          {step === 2 ? <ProposalStep form={p} setForm={setP} categories={categories} onSaved={(next) => { portal.refresh(); if (next) setStep(3); }} /> : null}
          {step === 3 ? <DocumentsStep portal={data} appId={p.id} onChange={() => portal.refresh()} onNext={() => setStep(4)} /> : null}
          {step === 4 ? <ReviewStep org={org} p={p} portal={data} categories={categories} onEdit={setStep} onSubmitted={(n) => { portal.refresh(); setDone({ number: n }); }} /> : null}
        </div>
      )}
    </div>
  );

  function canGo(i: number) {
    if (i === 0) return !signedIn;
    if (!signedIn) return false;
    if (i === 1) return true;
    if (!data?.organisation) return false;
    return i === 2 || Boolean(p.id);
  }
}

function fromApp(a: Application): ProposalForm {
  return { id: a.id, number: a.number, title: a.title, categories: a.categories, reasons: a.reasons, proposal: a.proposal, valueForMembers: a.valueForMembers, expectations: a.expectations, commercialStructure: a.commercialStructure, budget: a.budgetMinor === null ? '' : String(a.budgetMinor / 100), startOn: a.startOn ?? '', outcomes: a.outcomes };
}

/* ---------- Step 1: an account, verified by email ---------- */
function AccountStep({ onDone }: { onDone: () => void }) {
  const { createGuestAccount, authMethod, requestCode } = useSession();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const parsed = guestAccountSchema.safeParse({ fullName, email });
    if (!parsed.success) { setError(parsed.error.issues[0]!.message); return; }
    if (!agreed) { setError('Please accept the privacy notice to continue.'); return; }
    setPending(true); setError(null);
    try {
      if (authMethod === 'code' && !codeSent) { await requestCode(email.trim(), 'join'); setCodeSent(true); setPending(false); return; }
      await createGuestAccount({ fullName, email, ...(authMethod === 'code' ? { code } : {}) });
      onDone();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'That did not work. Please try again.');
      setPending(false);
    }
  }
  return (
    <form className="stack" onSubmit={submit} noValidate>
      <h2>Your partner account</h2>
      <p className="muted">The person who represents the organisation. We will send a six-digit code to verify your email address.</p>
      <div className="pn-two">
        <label>Full name<input value={fullName} onChange={(e) => setFullName(e.target.value)} autoComplete="name" /></label>
        <label>Work email<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" /></label>
      </div>
      <label className="check"><input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} /> I agree that Quintara keeps my name, email and what I submit to assess and manage a partnership, under POPIA. I can download or delete my data at any time.</label>
      {codeSent ? <label>Code from your email<input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} autoFocus /></label> : null}
      {error ? <p className="notice error" role="alert">{error}</p> : null}
      <div className="row">
        <button className="btn" disabled={pending || (codeSent && code.length !== 6)}>{pending ? 'One moment' : authMethod === 'code' && !codeSent ? 'Verify my email' : 'Create my partner account'}</button>
        <span className="muted small">Already registered? <Link href="/sign-in?next=/partnerships/apply">{PN_BRAND.signIn}</Link></span>
      </div>
    </form>
  );
}

/* ---------- Step 2: the company ---------- */
function CompanyStep({ form, setForm, registered, onSaved }: { form: OrgForm; setForm: (f: OrgForm) => void; registered: boolean; onSaved: () => void }) {
  const [consent, setConsent] = useState(false);
  const save = useAction(async (api) => api.call('PUT', '/v1/partnerships/organisation', {
    name: form.name, description: form.description, industry: form.industry, registrationNo: form.registrationNo, vatNo: form.vatNo, country: form.country, city: form.city,
    markets: form.markets.split(',').map((m) => m.trim()).filter((m) => m.length >= 2), website: form.website.trim() && !/^https?:\/\//i.test(form.website.trim()) ? `https://${form.website.trim()}` : form.website.trim(),
    socials: Object.fromEntries((['instagram', 'linkedin', 'facebook', 'x'] as const).filter((k) => form[k].trim()).map((k) => [k, form[k].trim()])),
    repName: form.repName, repTitle: form.repTitle, repEmail: form.repEmail, repPhone: form.repPhone, privacyConsent: consent,
  }));
  const f = (k: keyof OrgForm, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => <label>{label}<input {...props} value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} /></label>;
  const err = save.error?.fields ?? {};
  return (
    <form className="stack" onSubmit={async (e) => { e.preventDefault(); if (await save.run()) onSaved(); }} noValidate>
      <h2>Company profile</h2>
      <fieldset className="pn-fs"><legend>The organisation</legend>
        <div className="pn-two">{f('name', 'Company name *', { autoComplete: 'organization' })}{f('industry', 'Industry')}</div>
        <label>About the company<textarea rows={4} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="What you do, for whom, and what sets you apart." /></label>
        <div className="pn-two">{f('registrationNo', 'Business registration number')}{f('vatNo', 'VAT number (optional)')}</div>
        <div className="pn-two">{f('country', 'Country')}{f('city', 'City')}</div>
        {f('markets', 'Markets where you operate (separated by commas)', { placeholder: 'Cape Town, Johannesburg, London' })}
        {f('website', 'Website', { type: 'url', placeholder: 'https://' })}
        <div className="pn-two">{f('instagram', 'Instagram')}{f('linkedin', 'LinkedIn')}</div>
        <div className="pn-two">{f('facebook', 'Facebook')}{f('x', 'X')}</div>
      </fieldset>
      <fieldset className="pn-fs"><legend>Authorised representative</legend>
        <div className="pn-two">{f('repName', 'Full name *', { autoComplete: 'name' })}{f('repTitle', 'Title or position')}</div>
        <div className="pn-two">{f('repEmail', 'Email *', { type: 'email', autoComplete: 'email' })}{f('repPhone', 'Phone', { type: 'tel', autoComplete: 'tel' })}</div>
      </fieldset>
      {!registered ? <label className="check"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} /> I am authorised to represent this organisation, and I accept Quintara’s privacy notice: the information is used to assess and manage a partnership, kept securely, and never sold.</label> : null}
      {Object.keys(err).length ? <ul className="notice error" role="alert">{Object.entries(err).map(([k, m]) => <li key={k}>{m}</li>)}</ul> : <ActionError error={save.error} />}
      <div className="row"><button className="btn" disabled={save.pending}>{save.pending ? 'Saving' : registered ? 'Save and continue' : 'Register and continue'}</button></div>
    </form>
  );
}

/* ---------- Step 3: the proposal ---------- */
function ProposalStep({ form, setForm, categories, onSaved }: { form: ProposalForm; setForm: (f: ProposalForm) => void; categories: { key: string; name: string; description: string }[]; onSaved: (next: boolean) => void }) {
  const [saved, setSaved] = useState<string | null>(null);
  const save = useAction(async (api, next: boolean) => {
    const body = { title: form.title || 'Untitled proposal', categories: form.categories, reasons: form.reasons, proposal: form.proposal, valueForMembers: form.valueForMembers, expectations: form.expectations, commercialStructure: form.commercialStructure, budgetMinor: form.budget ? Math.round(Number(form.budget.replace(/[^\d.]/g, '')) * 100) : null, startOn: form.startOn || null, outcomes: form.outcomes };
    const r = form.id ? await api.call<{ id: string; number: string }>('PATCH', `/v1/partnerships/applications/${form.id}`, body) : await api.call<{ id: string; number: string }>('POST', '/v1/partnerships/applications', body);
    setForm({ ...form, id: r.id, number: r.number });
    setSaved(`Saved as draft ${r.number}.`);
    onSaved(next);
    return r;
  });
  const t = (k: keyof ProposalForm, label: string, hint: string, rows = 4) => <label>{label}<textarea rows={rows} value={form[k] as string} onChange={(e) => setForm({ ...form, [k]: e.target.value })} placeholder={hint} /></label>;
  const toggle = (k: string) => setForm({ ...form, categories: form.categories.includes(k) ? form.categories.filter((c) => c !== k) : [...form.categories, k] });
  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); void save.run(true); }} noValidate>
      <h2>Partnership proposal {form.number ? <small className="muted">{form.number}</small> : null}</h2>
      <label>A short title *<input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="For example: Member privileges and signature dinners" /></label>
      <fieldset className="pn-fs"><legend>Partnership categories *</legend>
        <div className="pn-cat-picks">{categories.map((c) => (
          <label key={c.key} className={`pn-pick${form.categories.includes(c.key) ? ' on' : ''}`}><input type="checkbox" checked={form.categories.includes(c.key)} onChange={() => toggle(c.key)} /><strong>{c.name}</strong><span>{c.description}</span></label>
        ))}</div>
      </fieldset>
      {t('reasons', `${LABEL.reasons} *`, 'What draws you to Quintara and its members?')}
      {t('proposal', `${LABEL.proposal} *`, 'What would you like to build together? Be as specific as you can.', 6)}
      {t('valueForMembers', `${LABEL.valueForMembers} *`, 'Privileges, access, experiences: what would members receive?')}
      {t('expectations', 'What you would expect from Quintara', 'Visibility, introductions, bookings, events…', 3)}
      {t('commercialStructure', `${LABEL.commercialStructure} *`, 'For example: a 10% booking commission, a sponsorship fee, a revenue share…', 3)}
      <div className="pn-two">
        <label>Indicative budget or investment (Rands)<input inputMode="decimal" value={form.budget} onChange={(e) => setForm({ ...form, budget: e.target.value })} placeholder="250 000" /></label>
        <label>Proposed start date<input type="date" value={form.startOn} onChange={(e) => setForm({ ...form, startOn: e.target.value })} /></label>
      </div>
      {t('outcomes', `${LABEL.outcomes} *`, 'How would we both know it is working? Bookings, members reached, revenue, satisfaction…', 3)}
      <ActionError error={save.error} />
      {saved && !save.error ? <p className="muted small" role="status">{saved}</p> : null}
      <div className="row">
        <button className="btn" disabled={save.pending}>{save.pending ? 'Saving' : 'Save and continue'}</button>
        <button type="button" className="btn quiet" disabled={save.pending} onClick={() => void save.run(false)}>Save as draft</button>
      </div>
    </form>
  );
}

/* ---------- Step 4: documents ---------- */
function DocumentsStep({ portal, appId, onChange, onNext }: { portal: Portal | null; appId: string; onChange: () => void; onNext: () => void }) {
  const [kind, setKind] = useState<PnDocumentKind>('company_profile');
  const [title, setTitle] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [inputKey, setInputKey] = useState(0);
  const upload = useAction(async (api) => {
    if (!file) throw new ApiError('validation', 'Choose a file.');
    if (file.size > 10 * 1024 * 1024) throw new ApiError('validation', 'A document can be up to 10 MB.');
    const r = await api.call('POST', '/v1/partnerships/documents', { applicationId: kind === 'logo' || kind === 'company_profile' || kind === 'registration' ? null : appId || null, kind, title: title || PN_DOCUMENT_LABEL[kind], fileName: file.name, mime: mimeOf(file), data: await fileToBase64(file) });
    setFile(null); setTitle(''); setInputKey((k) => k + 1); onChange();
    return r;
  });
  const remove = useAction(async (api, id: string) => { await api.call('DELETE', `/v1/partnerships/documents/${id}`); onChange(); });
  const docs = (portal?.documents ?? []).filter((d) => !d.applicationId || d.applicationId === appId);
  return (
    <div className="stack">
      <h2>Documents</h2>
      <p className="muted">A company profile, your proposal or pitch deck, and your registration documents help us assess your proposal quickly. PDF, images, Word, PowerPoint or Excel, up to 10 MB each. Files are encrypted when stored.</p>
      <form className="pn-upload" onSubmit={(e) => { e.preventDefault(); void upload.run(); }}>
        <label>Type<select value={kind} onChange={(e) => setKind(e.target.value as PnDocumentKind)}>{(['company_profile', 'proposal', 'pitch_deck', 'registration', 'financials', 'logo', 'other'] as const).map((k) => <option key={k} value={k}>{PN_DOCUMENT_LABEL[k]}</option>)}</select></label>
        <label>Title (optional)<input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={PN_DOCUMENT_LABEL[kind]} /></label>
        <label>File<input key={inputKey} type="file" accept={kind === 'logo' ? '.png,.jpg,.jpeg,.webp,.svg' : ACCEPT} onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></label>
        <button className="btn" disabled={!file || upload.pending}>{upload.pending ? 'Uploading' : 'Upload'}</button>
      </form>
      <ActionError error={upload.error ?? remove.error} />
      {docs.length ? <ul className="pn-docs">{docs.map((d) => <li key={d.id}><span className="pn-doc-kind">{PN_DOCUMENT_LABEL[d.kind as PnDocumentKind] ?? d.kind}</span><strong>{d.title}</strong><span className="muted small">{d.fileName} · {Math.max(1, Math.round(d.sizeBytes / 1024))} KB</span><button type="button" className="linkish" onClick={() => void remove.run(d.id)}>Remove</button></li>)}</ul> : <p className="muted">No documents yet. They are optional, but they help.</p>}
      <div className="row"><button type="button" className="btn" onClick={onNext}>Continue to review</button></div>
    </div>
  );
}

/* ---------- Step 5: review and submit ---------- */
function ReviewStep({ org, p, portal, categories, onEdit, onSubmitted }: { org: OrgForm; p: ProposalForm; portal: Portal | null; categories: { key: string; name: string }[]; onEdit: (step: number) => void; onSubmitted: (number: string) => void }) {
  const [consent, setConsent] = useState(false);
  const submit = useAction(async (api) => { const r = await api.call<{ number: string }>('POST', `/v1/partnerships/applications/${p.id}/submit`, { privacyConsent: consent }); onSubmitted(r.number); return r; });
  const missing = useMemo(() => [...(p.title.trim().length < 3 ? ['A title'] : []), ...(p.categories.length ? [] : ['At least one category']), ...PN_REQUIRED_FOR_SUBMIT.filter((k) => !String((p as Record<string, unknown>)[k] ?? '').trim()).map((k) => LABEL[k] ?? k)], [p]);
  const docs = (portal?.documents ?? []).filter((d) => !d.applicationId || d.applicationId === p.id);
  const names = Object.fromEntries(categories.map((c) => [c.key, c.name]));
  const row = (label: string, value: string) => (value ? <div><dt>{label}</dt><dd>{value}</dd></div> : null);
  return (
    <div className="stack">
      <h2>Review and submit</h2>
      <section className="pn-review">
        <header><h3>{org.name || 'Your company'}</h3><button type="button" className="linkish" onClick={() => onEdit(1)}>Edit</button></header>
        <dl>{row('Industry', org.industry)}{row('Location', [org.city, org.country].filter(Boolean).join(', '))}{row('Markets', org.markets)}{row('Registration', org.registrationNo)}{row('Website', org.website)}{row('Representative', [org.repName, org.repTitle, org.repEmail].filter(Boolean).join(' · '))}</dl>
      </section>
      <section className="pn-review">
        <header><h3>{p.title || 'Your proposal'} {p.number ? <small className="muted">{p.number}</small> : null}</h3><button type="button" className="linkish" onClick={() => onEdit(2)}>Edit</button></header>
        <dl>{row('Categories', p.categories.map((c) => names[c] ?? c).join(', '))}{row(LABEL.reasons!, p.reasons)}{row(LABEL.proposal!, p.proposal)}{row(LABEL.valueForMembers!, p.valueForMembers)}{row('Expectations', p.expectations)}{row(LABEL.commercialStructure!, p.commercialStructure)}{row('Indicative budget', p.budget ? rands(Math.round(Number(p.budget.replace(/[^\d.]/g, '')) * 100)) : '')}{row('Start date', p.startOn)}{row(LABEL.outcomes!, p.outcomes)}</dl>
      </section>
      <section className="pn-review">
        <header><h3>Documents</h3><button type="button" className="linkish" onClick={() => onEdit(3)}>Edit</button></header>
        {docs.length ? <ul>{docs.map((d) => <li key={d.id}>{d.title} <span className="muted small">({PN_DOCUMENT_LABEL[d.kind as PnDocumentKind] ?? d.kind})</span></li>)}</ul> : <p className="muted">None.</p>}
      </section>
      {missing.length ? <div className="notice" role="status"><strong>Still needed before you can submit:</strong><ul>{missing.map((m) => <li key={m}>{m}</li>)}</ul></div> : null}
      <label className="check"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} /> I confirm the information is accurate and that I may share it on behalf of the organisation. I accept Quintara’s privacy notice, and I understand that submitting a proposal is not an approval.</label>
      <ActionError error={submit.error} />
      <div className="row"><button type="button" className="btn" disabled={!p.id || !consent || missing.length > 0 || submit.pending} onClick={() => void submit.run()}>{submit.pending ? 'Submitting' : 'Submit the proposal'}</button><Link className="btn quiet" href="/partnerships/portal">Finish later</Link></div>
    </div>
  );
}
