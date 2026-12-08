'use client';

import Link from 'next/link';
import { useState } from 'react';
import { FilterSelect, useQueryFilter } from '@/components/filter-chips';
import { useAction, useResource, useSession } from '@quintara/app-core';
import { CONCIERGE_SPECIALIST, earliestDate, leadTimeLabel, longDay, packagePriceLabel, SERVICE_REQUEST_STATUS_LABEL } from '@quintara/domain';
import type { DirectoryEntry, LifestyleService, Partner, ServiceRequest } from '@quintara/domain';
import { ActionError, ResourceView } from '@/components/states';
import { isEdited, useSection } from '@/components/section-copy';
import { sceneFor } from '@quintara/design-tokens';
import { ItemImage } from '@/components/scene';

/** Services guests and members can ask to book. A request goes to the concierge desk; nothing is paid here. */
/** The Lifestyle Curator, named under Lifestyle as the relationship manager is under Business. */
export function LifestyleCurator() {
  const curator = useSection('curator');
  const { session } = useSession();
  const [open, setOpen] = useState(false);
  const [subject, setSubject] = useState('');
  const [details, setDetails] = useState('');
  const [sent, setSent] = useState<string | null>(null);
  const write = useAction((api) => api.createConciergeRequest({ category: 'personal', subject, details, neededBy: null }));
  const initials = CONCIERGE_SPECIALIST.shortName.split(/\s+/).map((w) => w[0]).join('').slice(0, 2);
  return (
    <section id="curator" className="panel curator-panel" aria-label="Your Lifestyle Curator">
      <div className="curator-who">
        <span className="face tone-0" aria-hidden="true">{initials}</span>
        <div>
          <p className="kick">Your Lifestyle Curator</p>
          <h3>{CONCIERGE_SPECIALIST.shortName}</h3>
          <p className="small muted">{CONCIERGE_SPECIALIST.role}</p>
        </div>
      </div>
      <div>
        <p>QÉRA handles bookings with our partners. {CONCIERGE_SPECIALIST.shortName.split(' ')[0]} steps in for what needs a person: the impossible table, a surprise, a problem at midnight.{curator.updatedAt && curator.description ? ` ${curator.description}` : ''}</p>
        {sent ? <p className="notice" role="status">Thank you. {CONCIERGE_SPECIALIST.shortName} has your message. <Link href={`/concierge/${sent}`}>Follow her reply</Link>.</p> : null}
        {!session ? <p className="muted small">Members can write to her directly. Guests reach her by asking to book a service.</p> : open ? (
          <form className="stack" aria-label={`Write to ${CONCIERGE_SPECIALIST.shortName}`} onSubmit={async (event) => { event.preventDefault(); const made = await write.run(); if (made) { setSent(made.id); setOpen(false); setSubject(''); setDetails(''); } }}>
            <label>Subject<input value={subject} maxLength={120} onChange={(event) => setSubject(event.target.value)} />{write.error?.fields?.subject ? <span className="field-error" role="alert">{write.error.fields.subject}</span> : null}</label>
            <label>What you would like arranged<textarea value={details} maxLength={2000} onChange={(event) => setDetails(event.target.value)} placeholder="Dates, number of people, preferences" />{write.error?.fields?.details ? <span className="field-error" role="alert">{write.error.fields.details}</span> : null}</label>
            <ActionError error={write.error} />
            <div className="row"><button className="btn small" disabled={write.pending}>{write.pending ? 'Sending' : `Send to ${CONCIERGE_SPECIALIST.shortName}`}</button><button type="button" className="btn quiet small" onClick={() => setOpen(false)}>Cancel</button></div>
          </form>
        ) : <div className="row"><button className="btn small" onClick={() => { setSent(null); setOpen(true); }}>Message {CONCIERGE_SPECIALIST.shortName.split(' ')[0]}</button><span className="small muted">Replies within the hour, 08:00 to 20:00</span></div>}
      </div>
    </section>
  );
}

export function ContactFacts({ entry }: { entry: Pick<LifestyleService, 'contactName' | 'contactEmail' | 'contactPhone'> }) {
  if (!entry.contactName && !entry.contactEmail && !entry.contactPhone) return null;
  return (
    <div className="facts row" style={{ marginTop: '0.3rem' }}>
      {entry.contactName ? <span>Ask for {entry.contactName}.</span> : null}
      {entry.contactEmail ? <a href={`mailto:${entry.contactEmail}`}>{entry.contactEmail}</a> : null}
      {entry.contactPhone ? <a href={`tel:${entry.contactPhone.replace(/[^0-9+]/g, '')}`}>{entry.contactPhone}</a> : null}
    </div>
  );
}

type Kind = '' | 'partner' | 'service';

/**
 * The partners and services directory: one list of the places, people and services Quintara vouches for, each with
 * the same details. Partners (with their privileges) are for members; visitors see the services.
 */
export function LifestyleDirectory({ isMember }: { isMember: boolean }) {
  const { session } = useSession();
  const services = useResource((api) => api.listLifestyleServices(), [Boolean(session)]);
  // Partners are open to everyone; members also see and redeem their privileges.
  const partners = useResource((api) => api.listPartners().catch(() => [] as Partner[]), [isMember]);
  const intro = useSection('partners');
  const privileges = useSection('privileges');
  // Kept in the address (?show=partner|service, ?category=…), so the menu's shortcuts land here. Partners are for members only.
  const [kind, setKind] = useQueryFilter<Exclude<Kind, ''>>('show', ['partner', 'service']);
  const [category, setCategory] = useQueryFilter('category');
  const [version] = useState(0);
  const entries: DirectoryEntry[] = [
    ...(partners.data ?? []).map((p) => ({ kind: 'partner' as const, ...p })),
    ...(services.data ?? []).map((x) => ({ kind: 'service' as const, ...x })),
  ];
  const shown = entries.filter((e) => (!kind || e.kind === kind) && (!category || e.category === category));
  const own = isEdited(intro, 'partners');
  const ofKind = entries.filter((e) => !kind || e.kind === kind);
  return (
    <section className="lsdir" aria-labelledby="lsdir-title">
      <h2 id="lsdir-title">{own ? intro.title : 'Partners and services'}</h2>
      <p className="muted lsdir-lede">{own ? intro.description : isMember ? 'Members see each partner’s benefit and codes.' : 'Our partners, and the services you can ask Quintara to arrange. Members also enjoy a privilege at each partner.'}{isMember && isEdited(privileges, 'privileges') ? ` ${privileges.description}` : ''}</p>
      <div className="filter-bar" role="group" aria-label="Filter partners and services">
      <FilterSelect label="Partners or services" value={kind} onChange={setKind} options={[['', 'Everything'], ['partner', 'Partners'], ['service', 'Services']]} />
      {entries.length ? <FilterSelect label="Category" value={category} onChange={setCategory} options={[['', 'Every category'], ...[...new Set(ofKind.map((e) => e.category))].sort().map((c) => [c, c, ofKind.filter((e) => e.category === c).length] as const)]} /> : null}
      </div>
      <ResourceView resource={services}>
        {() => !shown.length ? <p className="muted">{entries.length ? 'Nothing in this category yet.' : 'The directory will fill as partners and services join.'}</p> : (
          <div className="lgrid">
            {[...shown].sort((x, y) => (x.kind === y.kind ? 0 : x.kind === 'partner' ? -1 : 1) || x.category.localeCompare(y.category) || x.name.localeCompare(y.name)).map((e) => <DirectoryCard key={e.id} entry={e} />)}
          </div>
        )}
      </ResourceView>
      {session ? <MyRequests key={version} /> : null}
    </section>
  );
}

/** A partner or service as a card, as the mockup: the photograph, what it is, where, and the member benefit. Opens its own page (packages, privileges, booking). */
function DirectoryCard({ entry: e }: { entry: DirectoryEntry }) {
  const href = e.kind === 'partner' ? `/lifestyle/${e.id}` : `/lifestyle/services/${e.id}`;
  const benefit = e.kind === 'partner' ? (e.privileges.find((v) => v.available)?.title ?? e.offer) : e.offer;
  return (
    <article className="lcard2" aria-label={e.name}>
      <Link className="ph" href={href} tabIndex={-1} aria-hidden="true">
        <ItemImage photos={e.photos} scene={sceneFor(`${e.category} ${e.name}`, e.id)} sizes="(max-width: 760px) 90vw, (max-width: 1200px) 45vw, 320px" />
        <span className="tl"><span className="tag glass">{e.kind === 'partner' ? 'Partner' : 'Service'}</span></span>
      </Link>
      <h3><Link href={href}>{e.name}</Link></h3>
      <p>{e.summary}</p>
      <div className="facts row"><span>{e.category}</span>{e.area ? <><span className="sep" aria-hidden="true" /><span>{e.area}</span></> : null}</div>
      {benefit ? <div className="why"><span className="orb" aria-hidden="true" />{benefit}</div> : null}
    </article>
  );
}

/** A service in the directory, or on its own page (`detail`): its details, packages and a request to book. */
export function ServiceItem({ service, isMember, onRequested, detail = false }: { service: LifestyleService; isMember: boolean; onRequested: () => void; detail?: boolean }) {
  const [open, setOpen] = useState(false);
  const [sent, setSent] = useState(false);
  const { guest } = useSession();
  // A signed-in guest's name and email are filled in from their account.
  const [form, setForm] = useState({ fullName: guest?.fullName ?? '', email: guest?.email ?? '', preferredDate: '', notes: '', packageId: service.packages[0]?.id ?? '' });
  const chosen = service.packages.find((p) => p.id === form.packageId) ?? null;
  // The earliest date the chosen package allows, in Cape Town's calendar (the server checks it again).
  const first = earliestDate(chosen?.leadTimeHours ?? 0, new Date(Date.now() + 2 * 3_600_000).toISOString().slice(0, 10));
  const request = useAction((api) => api.requestLifestyleService(service.id, { preferredDate: form.preferredDate || null, notes: form.notes, packageId: form.packageId || null, guest: isMember ? undefined : { fullName: form.fullName, email: form.email } }));
  const set = (key: keyof typeof form) => (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm({ ...form, [key]: event.target.value });
  return (
    <article className={`item-row plain${detail ? '' : ' lcard'}`} aria-label={service.name}>
      {detail ? null : <Link className="ph" href={`/lifestyle/services/${service.id}`} tabIndex={-1} aria-hidden="true"><ItemImage photos={service.photos} scene={sceneFor(`${service.category} ${service.name}`, service.id)} sizes="(max-width: 760px) 90vw, 220px" /></Link>}
      <div>
        {detail ? null : <h3><Link href={`/lifestyle/services/${service.id}`}>{service.name}</Link></h3>}
        {detail ? null : <p>{service.summary || service.description}</p>}
        {!detail && service.offer ? <p className="muted">{service.offer}</p> : null}
        {detail ? null : <div className="facts row"><span className="tag">Service</span>{service.address || service.area ? <span>{service.address || service.area}.</span> : null}<span>Arranged by Quintara.</span></div>}
        {detail ? null : <ContactFacts entry={service} />}
        {service.packages.length ? (
          <ul className="packages" aria-label={`${service.name} packages`}>
            {service.packages.map((p) => (
              <li key={p.id}>
                <span><strong>{p.name}</strong>{p.duration ? <small> · {p.duration}</small> : null}{p.description ? <small className="pkg-about">{p.description}</small> : null}</span>
                <span className="pkg-meta"><span>{packagePriceLabel(p)}</span><small>{leadTimeLabel(p.leadTimeHours)}</small></span>
              </li>
            ))}
          </ul>
        ) : null}
        {service.packages.length ? <p className="muted" style={{ fontSize: '0.8rem', margin: 0 }}>Prices are indicative. The provider confirms the final price before anything is booked.</p> : null}
        {sent ? <p className="notice" role="status">Thank you. Your request for {service.name} is with the concierge desk{isMember ? '. You can follow it under Your requests' : ', who will reply by email'}.</p> : null}
        {open ? (
          <form className="stack" style={{ marginTop: '1rem' }} aria-label={`Book ${service.name}`} onSubmit={async (event) => { event.preventDefault(); if (await request.run()) { setOpen(false); setSent(true); setForm({ ...form, preferredDate: '', notes: '' }); onRequested(); } }}>
            {isMember ? null : (
              <div className="field-row">
                <label>Your name<input value={form.fullName} maxLength={120} autoComplete="name" onChange={set('fullName')} />{request.error?.fields?.fullName ? <span className="field-error" role="alert">{request.error.fields.fullName}</span> : null}</label>
                <label>Email address<input type="email" value={form.email} maxLength={200} autoComplete="email" onChange={set('email')} />{request.error?.fields?.email ? <span className="field-error" role="alert">{request.error.fields.email}</span> : null}</label>
              </div>
            )}
            {service.packages.length ? (
              <label>Package
                <select value={form.packageId} onChange={(event) => setForm({ ...form, packageId: event.target.value })}>
                  {service.packages.map((p) => <option key={p.id} value={p.id}>{p.name}, {packagePriceLabel(p)}, {leadTimeLabel(p.leadTimeHours).toLowerCase()}</option>)}
                </select>
              </label>
            ) : null}
            <label>Preferred date (optional){chosen && chosen.leadTimeHours > 0 ? <small className="muted"> The earliest is {longDay(first)}.</small> : null}<input type="date" min={first} value={form.preferredDate} onChange={set('preferredDate')} />{request.error?.fields?.preferredDate ? <span className="field-error" role="alert">{request.error.fields.preferredDate}</span> : null}</label>
            <label>What you have in mind<textarea value={form.notes} maxLength={1000} onChange={set('notes')} placeholder="Occasion, number of people, anything the provider should know." /></label>
            {isMember ? null : <p className="muted" style={{ fontSize: '0.9rem' }}>Your name and email are used only to arrange this booking.</p>}
            <ActionError error={request.error} />
            <div className="row"><button className="btn small" disabled={request.pending}>{request.pending ? 'Sending' : 'Send request'}</button><button type="button" className="btn quiet small" onClick={() => setOpen(false)}>Cancel</button></div>
          </form>
        ) : null}
      </div>
      <div className="actions">
        {open ? null : <button className="btn small" onClick={() => { setSent(false); setOpen(true); }}>Ask to book</button>}
        {detail ? null : <Link className="btn quiet small" href={`/lifestyle/services/${service.id}`}>View</Link>}
      </div>
    </article>
  );
}

function MyRequests() {
  const requests = useResource((api) => api.listMyServiceRequests());
  const cancel = useAction(async (api, id: string) => { await api.cancelMyServiceRequest(id); return true; });
  return (
    <ResourceView resource={requests}>
      {(list: ServiceRequest[]) => list.length ? (
        <section className="panel" style={{ marginTop: '2rem' }}>
          <h3>Your requests</h3>
          {list.map((r) => (
            <div className="panel-item" key={r.id}>
              <div><strong style={{ fontWeight: 500 }}>{r.serviceName}{r.packageName ? `, ${r.packageName}` : ''}</strong><small>{r.priceLabel ? `${r.priceLabel} (indicative). ` : ''}{r.preferredDate ? `For ${new Date(r.preferredDate).toLocaleDateString('en-ZA', { day: 'numeric', month: 'long', year: 'numeric' })}. ` : ''}{r.notes}</small></div>
              <div className="row">
                <span className={`tag ${r.status === 'confirmed' || r.status === 'completed' ? 'positive' : r.status === 'cancelled' ? '' : 'accent'}`}>{SERVICE_REQUEST_STATUS_LABEL[r.status]}</span>
                {['requested', 'in_progress', 'confirmed'].includes(r.status) ? <button className="btn quiet small" disabled={cancel.pending} onClick={async () => { if (window.confirm(`Cancel your request for ${r.serviceName}?`) && (await cancel.run(r.id))) requests.reload(); }}>Cancel</button> : null}
              </div>
            </div>
          ))}
          <ActionError error={cancel.error} />
        </section>
      ) : null}
    </ResourceView>
  );
}
