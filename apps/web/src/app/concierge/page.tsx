'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Suspense, useState } from 'react';
import { useAction, useResource } from '@quintara/app-core';
import { CONCIERGE_SPECIALIST, CONCIERGE_CATEGORIES, CONCIERGE_CATEGORY_LABEL, CONCIERGE_STATUS_LABEL, conciergeRequestSchema } from '@quintara/domain';
import type { ConciergeCategory, ConciergeRequestInput, ConciergeStatus } from '@quintara/domain';
import { ActionError, ResourceView } from '@/components/states';
import { isEdited, useSection } from '@/components/section-copy';
import { FilterChips, useQueryFilter } from '@/components/filter-chips';

const DONE: ConciergeStatus[] = ['completed', 'cancelled'];
const REQUEST_FILTERS = ['open', 'done'] as const;


export default function ConciergePage() {
  return <Suspense><Concierge /></Suspense>;
}

function Concierge() {
  const desk = useSection('concierge');
  const router = useRouter();
  const requests = useResource((api) => api.listConciergeRequests());
  const [show, setShow] = useQueryFilter('show', REQUEST_FILTERS);
  const create = useAction((api, input: ConciergeRequestInput) => api.createConciergeRequest(input));
  const [form, setForm] = useState({ category: 'hospitality' as ConciergeCategory, subject: '', details: '', neededBy: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const parsed = conciergeRequestSchema.safeParse({ ...form, neededBy: form.neededBy || null });
    if (!parsed.success) {
      const found: Record<string, string> = {};
      for (const issue of parsed.error.issues) found[String(issue.path[0])] ??= issue.message;
      setErrors(found);
      return;
    }
    setErrors({});
    const created = await create.run(parsed.data);
    if (created) router.push(`/concierge/${created.id}`);
  }

  const [toDesk, setToDesk] = useState(false);
  const toQera = () => { const text = form.details.trim() || form.subject.trim(); if (text) router.push(`/qera?ask=${encodeURIComponent(text.slice(0, 300))}#qera-chat`); };

  return (
    <div className="conc">
      <p className="kick">Concierge</p>
      <h1>What can we arrange?</h1>
      {isEdited(desk, 'concierge') ? <p className="lede">{desk.description}</p> : null}
      <form className="stack conc-form" onSubmit={toDesk ? submit : (event) => { event.preventDefault(); toQera(); }} noValidate>
        <label className={toDesk ? undefined : 'vh-label'}><span className={toDesk ? undefined : 'vh'}>The details</span>
          <textarea value={form.details} onChange={(event) => setForm({ ...form, details: event.target.value })} placeholder="A table for four at Saffron House on Saturday, a driver home afterwards" aria-invalid={errors.details ? true : undefined} />
          {errors.details ? <span className="field-error" role="alert">{errors.details}</span> : null}
        </label>
        {toDesk ? (
          <>
            <label>In a few words
              <input value={form.subject} onChange={(event) => setForm({ ...form, subject: event.target.value })} placeholder="A table for six on Saturday" aria-invalid={errors.subject ? true : undefined} />
              {errors.subject ? <span className="field-error" role="alert">{errors.subject}</span> : null}
            </label>
            <div className="field-row">
              <label>Area
                <select value={form.category} onChange={(event) => setForm({ ...form, category: event.target.value as ConciergeCategory })}>
                  {CONCIERGE_CATEGORIES.map((c) => <option key={c} value={c}>{CONCIERGE_CATEGORY_LABEL[c]}</option>)}
                </select>
              </label>
              <label>Needed by (optional)<input type="date" value={form.neededBy} onChange={(event) => setForm({ ...form, neededBy: event.target.value })} /></label>
            </div>
            <ActionError error={create.error} />
            <div className="row"><button className="btn" disabled={create.pending}>{create.pending ? 'Sending' : 'Send to the desk'}</button><button type="button" className="btn quiet" onClick={() => setToDesk(false)}>Ask QÉRA instead</button></div>
            <p className="small muted">{CONCIERGE_SPECIALIST.shortName} and the desk reply here, with options, and book what you choose.</p>
          </>
        ) : (
          <div className="row"><button className="btn">Send to QÉRA</button><button type="button" className="btn quiet" onClick={() => setToDesk(true)}>Ask {CONCIERGE_SPECIALIST.shortName.split(' ')[0]} instead</button></div>
        )}
      </form>
      <section className="conc-requests" aria-labelledby="conc-requests-title">
        <h2 id="conc-requests-title">Your requests</h2>
        <ResourceView resource={requests} isEmpty={(list) => list.length === 0} empty={<p className="muted">Nothing yet. Your requests and the desk&rsquo;s replies appear here.</p>}>
          {(list) => <>
            {list.length > 2 ? <FilterChips label="Which requests" value={show} onChange={setShow} options={[['', 'All', list.length], ['open', 'In hand', list.filter((r) => !DONE.includes(r.status)).length], ['done', 'Finished', list.filter((r) => DONE.includes(r.status)).length]]} /> : null}
            {list.filter((r) => !show || (show === 'done') === DONE.includes(r.status)).map((r) => {
              const at = STEP[r.status];
              return (
                <article className="req-row" key={r.id} aria-label={r.subject}>
                  <div className="req-top">
                    <strong>{r.subject}</strong>
                    <span className="row"><small className="muted">{CONCIERGE_CATEGORY_LABEL[r.category]} · {r.messages.length} message{r.messages.length === 1 ? '' : 's'}</small>{r.status === 'cancelled' ? <span className="tag">{CONCIERGE_STATUS_LABEL[r.status]}</span> : null}<Link className="btn quiet small" href={`/concierge/${r.id}`}>Open</Link></span>
                  </div>
                  {r.status === 'cancelled' ? null : (
                    <ol className="steps" aria-label={`Progress: ${CONCIERGE_STATUS_LABEL[r.status]}`}>
                      {STEPS.map((label, i) => <li key={label} className={i <= at ? 'done' : undefined} aria-current={i === at ? 'step' : undefined}>{label}</li>)}
                    </ol>
                  )}
                </article>
              );
            })}</>}
        </ResourceView>
      </section>
    </div>
  );
}

const STEPS = ['Received', 'Being arranged', 'Confirmed', 'Done'];
const STEP: Record<ConciergeStatus, number> = { requested: 0, reviewing: 1, options_provided: 1, confirmed: 2, completed: 3, cancelled: -1 };
