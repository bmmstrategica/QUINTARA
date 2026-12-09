'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useAction, useResource, useSession } from '@quintara/app-core';
import { PN_BRAND, PN_DOCUMENT_LABEL } from '@quintara/domain';
import type { PnDocumentKind } from '@quintara/domain';
import { ActionError, ErrorState, Loading } from '@/components/states';
import { ACCEPT, fileToBase64, mimeOf, openDocument, rands, StageTrack, when, whenTime } from '@/components/partnerships';
import type { Application, Portal } from '@/components/partnerships';

const TABS = [['overview', 'Overview'], ['applications', 'Proposals'], ['messages', 'Messages'], ['meetings', 'Meetings'], ['documents', 'Documents'], ['partnership', 'Partnership'], ['performance', 'Performance'], ['finance', 'Transactions']] as const;
type Tab = (typeof TABS)[number][0];
const LOCKED: Tab[] = ['partnership', 'performance', 'finance'];

/** The Partner Portal: before approval, onboarding and proposals; after approval, the whole partnership. */
export default function PartnerPortalPage() {
  const { session, guest } = useSession();
  const signedIn = Boolean(session || guest);
  const portal = useResource((api) => (signedIn ? api.call<Portal>('GET', '/v1/partnerships/portal') : Promise.resolve(null)), [signedIn]);
  const [tab, setTab] = useState<Tab>('overview');

  if (!signedIn) return (
    <section className="pn-done">
      <p className="kick">{PN_BRAND.name}</p>
      <h1>Partner Portal</h1>
      <p className="lede">Sign in to follow your proposals, talk to our partnerships team and manage your partnership.</p>
      <div className="row"><Link className="btn" href="/sign-in?next=/partnerships/portal">{PN_BRAND.signIn}</Link><Link className="btn quiet" href="/partnerships/apply">{PN_BRAND.cta}</Link></div>
    </section>
  );
  if (portal.status === 'loading') return <Loading />;
  if (portal.status === 'error') return <ErrorState error={portal.error} onRetry={portal.reload} />;
  const data = portal.data!;
  const o = data.organisation;
  if (!o) return (
    <section className="pn-done">
      <p className="kick">{PN_BRAND.name}</p>
      <h1>Welcome</h1>
      <p className="lede">Your account is not yet linked to an organisation. Register your company and propose a partnership: it takes about fifteen minutes.</p>
      <div className="row"><Link className="btn" href="/partnerships/apply">{PN_BRAND.cta}</Link></div>
    </section>
  );
  const unread = data.notifications.filter((n) => !n.read).length;
  const reload = () => portal.refresh();

  return (
    <div className="pn-portal">
      <header className="pn-portal-head">
        <div>
          <p className="kick">Partner Portal</p>
          <h1>{o.name}</h1>
          <p className="muted">{[o.industry, o.city, o.country].filter(Boolean).join(' · ')}</p>
        </div>
        <div className="pn-status-card">
          <span className={`pn-badge ${o.status}`}>{o.status === 'approved' ? 'Active partner' : o.status === 'registered' ? 'Registered' : o.status === 'suspended' ? 'Suspended' : 'Closed'}</span>
          {o.status === 'registered' ? <p className="small muted">Your portal opens fully once a partnership is approved by Quintara’s management.</p> : null}
          {data.approved && o.partnerId ? <Link className="btn small" href={`/qera/partner?id=${o.partnerId}`}>Partner tools: offers, campaigns, bookings</Link> : null}
        </div>
      </header>
      <nav className="chips-row pn-tabs" aria-label="Partner Portal">
        {TABS.map(([k, label]) => {
          const locked = LOCKED.includes(k) && !data.approved;
          return <button key={k} type="button" className={`filter${tab === k ? ' on' : ''}${locked ? ' locked' : ''}`} aria-pressed={tab === k} onClick={() => setTab(k)}>{label}{locked ? <span className="vh"> (after approval)</span> : null}{k === 'overview' && unread ? <span className="pn-dot">{unread}</span> : null}</button>;
        })}
      </nav>
      {tab === 'overview' ? <Overview data={data} go={setTab} /> : null}
      {tab === 'applications' ? <Applications apps={data.applications} reload={reload} /> : null}
      {tab === 'messages' ? <Messages data={data} reload={reload} /> : null}
      {tab === 'meetings' ? <Meetings data={data} reload={reload} /> : null}
      {tab === 'documents' ? <Documents data={data} reload={reload} /> : null}
      {LOCKED.includes(tab) && !data.approved ? <Locked /> : null}
      {tab === 'partnership' && data.partnership ? <Partnership data={data} /> : null}
      {tab === 'performance' && data.partnership ? <Performance data={data} /> : null}
      {tab === 'finance' && data.partnership ? <Finance data={data} /> : null}
    </div>
  );
}

function Locked() {
  return <div className="pn-locked"><h2>Available once your partnership is approved</h2><p className="muted">Agreements, campaigns, performance analytics, transactions and settlements appear here when Quintara’s management has approved a partnership. Until then, follow your proposals and talk to our team.</p></div>;
}

function Overview({ data, go }: { data: Portal; go: (t: Tab) => void }) {
  const open = data.applications.filter((a) => !['draft', 'rejected', 'withdrawn', 'closed'].includes(a.stage));
  const drafts = data.applications.filter((a) => a.stage === 'draft');
  const asks = data.applications.filter((a) => a.infoRequested);
  const next = data.meetings.find((m) => new Date(m.startsAt) > new Date());
  return (
    <div className="pn-grid">
      <section className="pn-panel wide">
        <h2>Your proposals</h2>
        {asks.map((a) => <p key={a.id} className="notice" role="status">Quintara has asked for more information on <strong>{a.number}</strong>. <button type="button" className="linkish" onClick={() => go('applications')}>Answer</button></p>)}
        {open.length ? open.map((a) => <div key={a.id} className="pn-app-row"><div><strong>{a.title}</strong> <span className="muted small">{a.number}</span></div><StageTrack stage={a.stage} /></div>) : <p className="muted">No proposals under review.</p>}
        {drafts.length ? <p className="small">You have {drafts.length} draft{drafts.length > 1 ? 's' : ''}. <Link href={`/partnerships/apply?id=${drafts[0]!.id}`}>Continue {drafts[0]!.number}</Link></p> : null}
        <Link className="btn small" href="/partnerships/apply">Propose another partnership</Link>
      </section>
      <section className="pn-panel">
        <h2>Next meeting</h2>
        {next ? <p><strong>{next.title}</strong><br /><span className="muted">{whenTime(next.startsAt)} · {next.location || 'To be confirmed'}</span><br /><span className="small">{next.status === 'proposed' ? 'Awaiting your reply' : 'Confirmed'}</span></p> : <p className="muted">None scheduled.</p>}
      </section>
      <section className="pn-panel">
        <h2>Notifications</h2>
        {data.notifications.length ? <ul className="pn-notes">{data.notifications.slice(0, 6).map((n) => <li key={n.id} className={n.read ? '' : 'unread'}><span>{n.title}</span><time className="muted small">{when(n.at)}</time></li>)}</ul> : <p className="muted">Nothing yet.</p>}
      </section>
      {data.partnership ? (
        <section className="pn-panel wide">
          <h2>Active partnership</h2>
          <div className="pn-kpis">
            <div><span>Agreements</span><strong>{data.partnership.agreements.length}</strong></div>
            <div><span>Bookings</span><strong>{data.partnership.performance.bookings}</strong></div>
            <div><span>Redemptions</span><strong>{data.partnership.performance.redemptions}</strong></div>
            <div><span>Settled to you</span><strong>{rands(data.partnership.totals.settledToYouMinor)}</strong></div>
          </div>
        </section>
      ) : null}
    </div>
  );
}

function Applications({ apps, reload }: { apps: Application[]; reload: () => void }) {
  const [answer, setAnswer] = useState<Record<string, string>>({});
  const send = useAction(async (api, id: string) => { await api.call('POST', `/v1/partnerships/applications/${id}/answer`, { body: answer[id] ?? '' }); setAnswer({ ...answer, [id]: '' }); reload(); });
  const withdraw = useAction(async (api, id: string) => { if (!window.confirm('Withdraw this proposal? Quintara will stop assessing it.')) return; await api.call('POST', `/v1/partnerships/applications/${id}/withdraw`); reload(); });
  const del = useAction(async (api, id: string) => { if (!window.confirm('Delete this draft?')) return; await api.call('DELETE', `/v1/partnerships/applications/${id}`); reload(); });
  if (!apps.length) return <div className="pn-panel"><p className="muted">No proposals yet.</p><Link className="btn" href="/partnerships/apply">{PN_BRAND.cta}</Link></div>;
  return (
    <div className="stack">
      <ActionError error={send.error ?? withdraw.error ?? del.error} />
      {apps.map((a) => (
        <article key={a.id} className="pn-panel">
          <header className="pn-app-head"><div><h2>{a.title || 'Untitled proposal'}</h2><span className="muted small">{a.number}{a.submittedAt ? ` · submitted ${when(a.submittedAt)}` : ''}</span></div><span className="pn-stage">{a.stageLabel}</span></header>
          <StageTrack stage={a.stage} />
          {a.infoRequested ? (
            <form className="pn-answer" onSubmit={(e) => { e.preventDefault(); void send.run(a.id); }}>
              <p><strong>Quintara asks:</strong> {a.infoRequested}</p>
              <textarea rows={3} value={answer[a.id] ?? ''} onChange={(e) => setAnswer({ ...answer, [a.id]: e.target.value })} aria-label="Your answer" />
              <div className="row"><button className="btn small" disabled={!answer[a.id]?.trim() || send.pending}>Send the answer</button><Link className="linkish small" href={`/partnerships/apply?id=${a.id}`}>Update the proposal</Link></div>
            </form>
          ) : null}
          <div className="row">
            {a.stage === 'draft' ? <><Link className="btn small" href={`/partnerships/apply?id=${a.id}`}>Continue</Link><button type="button" className="btn quiet small" onClick={() => void del.run(a.id)}>Delete draft</button></> : null}
            {!['draft', 'active', 'renewal', 'closed', 'rejected', 'withdrawn'].includes(a.stage) ? <button type="button" className="linkish small" onClick={() => void withdraw.run(a.id)}>Withdraw</button> : null}
          </div>
        </article>
      ))}
    </div>
  );
}

function Messages({ data, reload }: { data: Portal; reload: () => void }) {
  const [text, setText] = useState('');
  const [about, setAbout] = useState('');
  const send = useAction(async (api) => { await api.call('POST', '/v1/partnerships/messages', { body: text, applicationId: about || null }); setText(''); reload(); });
  const num = Object.fromEntries(data.applications.map((a) => [a.id, a.number]));
  return (
    <section className="pn-panel">
      <h2>Messages with Quintara</h2>
      <ol className="pn-thread">{data.messages.length ? data.messages.map((m) => <li key={m.id} className={m.fromPartner ? 'mine' : 'theirs'}><p>{m.body}</p><span className="muted small">{m.author} · {whenTime(m.at)}{m.applicationId ? ` · ${num[m.applicationId] ?? ''}` : ''}{m.kind === 'info_request' ? ' · Request for information' : ''}</span></li>) : <li className="muted">No messages yet. Our partnerships team will write here.</li>}</ol>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); void send.run(); }}>
        <label>About<select value={about} onChange={(e) => setAbout(e.target.value)}><option value="">Our organisation in general</option>{data.applications.filter((a) => a.stage !== 'draft').map((a) => <option key={a.id} value={a.id}>{a.number}: {a.title}</option>)}</select></label>
        <label>Message<textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} /></label>
        <ActionError error={send.error} />
        <div className="row"><button className="btn" disabled={!text.trim() || send.pending}>Send</button></div>
      </form>
    </section>
  );
}

function Meetings({ data, reload }: { data: Portal; reload: () => void }) {
  const respond = useAction(async (api, id: string, accept: boolean) => { await api.call('POST', `/v1/partnerships/meetings/${id}/respond`, { accept }); reload(); });
  return (
    <section className="pn-panel">
      <h2>Meetings</h2>
      <ActionError error={respond.error} />
      {data.meetings.length ? <ul className="pn-list">{data.meetings.map((m) => <li key={m.id}><div><strong>{m.title}</strong><span className="muted small">{whenTime(m.startsAt)} · {m.minutes} min · {m.location || 'Location to be confirmed'}</span></div>{m.status === 'proposed' ? <div className="row"><button type="button" className="btn small" onClick={() => void respond.run(m.id, true)}>Confirm</button><button type="button" className="btn quiet small" onClick={() => void respond.run(m.id, false)}>Unable to attend</button></div> : <span className="pn-stage">{m.status === 'confirmed' ? 'Confirmed' : m.status === 'held' ? 'Held' : m.status}</span>}</li>)}</ul> : <p className="muted">No meetings yet. Quintara proposes a meeting when your proposal reaches discovery.</p>}
    </section>
  );
}

function Documents({ data, reload }: { data: Portal; reload: () => void }) {
  const [kind, setKind] = useState<PnDocumentKind>('other');
  const [file, setFile] = useState<File | null>(null);
  const [key, setKey] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  const upload = useAction(async (api) => { if (!file) return; await api.call('POST', '/v1/partnerships/documents', { kind, title: file.name.replace(/\.[^.]+$/, ''), fileName: file.name, mime: mimeOf(file), data: await fileToBase64(file) }); setFile(null); setKey((k) => k + 1); reload(); });
  return (
    <section className="pn-panel">
      <h2>Documents and agreements</h2>
      <form className="pn-upload" onSubmit={(e) => { e.preventDefault(); void upload.run(); }}>
        <label>Type<select value={kind} onChange={(e) => setKind(e.target.value as PnDocumentKind)}>{(['company_profile', 'proposal', 'pitch_deck', 'registration', 'financials', 'logo', 'other'] as const).map((k) => <option key={k} value={k}>{PN_DOCUMENT_LABEL[k]}</option>)}</select></label>
        <label>File<input key={key} type="file" accept={ACCEPT} onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></label>
        <button className="btn" disabled={!file || upload.pending}>Upload</button>
      </form>
      <ActionError error={upload.error} />
      {err ? <p className="notice error" role="alert">{err}</p> : null}
      {data.documents.length ? <ul className="pn-docs">{data.documents.map((d) => <li key={d.id}><span className="pn-doc-kind">{PN_DOCUMENT_LABEL[d.kind as PnDocumentKind] ?? d.kind}</span><strong>{d.title}</strong><span className="muted small">{when(d.at)}</span><button type="button" className="linkish" onClick={() => openDocument(d.id, d.fileName).catch((e: Error) => setErr(e.message))}>Download</button></li>)}</ul> : <p className="muted">No documents yet.</p>}
    </section>
  );
}

function Partnership({ data }: { data: Portal }) {
  const p = data.partnership!;
  return (
    <div className="pn-grid">
      <section className="pn-panel wide">
        <h2>Agreements</h2>
        {p.agreements.length ? <ul className="pn-list">{p.agreements.map((g) => <li key={g.id}><div><strong>{g.title}</strong><span className="muted small">{g.startsOn ? when(g.startsOn) : '—'} to {g.endsOn ? when(g.endsOn) : 'open-ended'}{g.autoRenew ? ' · renews automatically' : ''}</span></div><span className="pn-stage">{g.status}</span></li>)}</ul> : <p className="muted">Your agreement is being prepared.</p>}
      </section>
      <section className="pn-panel">
        <h2>Commercial terms</h2>
        {p.terms.length ? <ul className="pn-list">{p.terms.map((t, i) => <li key={i}><div><strong>{t.label}</strong><span className="muted small">{t.ratePct !== null ? `${t.ratePct}%` : rands(t.amountMinor)} · {t.frequency.replace('_', ' ')} · by {t.settlement.replace('_', ' ')}</span></div></li>)}</ul> : <p className="muted">None recorded yet.</p>}
      </section>
      <section className="pn-panel">
        <h2>Campaigns</h2>
        {p.campaigns.length ? <ul className="pn-list">{p.campaigns.map((c) => <li key={c.id}><div><strong>{c.title}</strong><span className="muted small">{when(c.at)}</span></div><span className="pn-stage">{c.status}</span></li>)}</ul> : <p className="muted">No campaigns yet.</p>}
        {p.partnerId ? <Link className="btn small" href={`/qera/partner?id=${p.partnerId}`}>Create a campaign with QÉRA</Link> : null}
      </section>
    </div>
  );
}

function Performance({ data }: { data: Portal }) {
  const k = data.partnership!.performance;
  const rate = k.bookings ? Math.round((k.confirmedBookings / k.bookings) * 100) : null;
  return (
    <section className="pn-panel">
      <h2>Performance</h2>
      <div className="pn-kpis">
        <div><span>Member bookings</span><strong>{k.bookings}</strong></div>
        <div><span>Confirmed</span><strong>{k.confirmedBookings}{rate !== null ? <small> ({rate}%)</small> : null}</strong></div>
        <div><span>Active member offers</span><strong>{k.activeOffers}</strong></div>
        <div><span>Offer redemptions</span><strong>{k.redemptions}</strong></div>
        <div><span>Campaigns</span><strong>{k.campaigns}</strong></div>
      </div>
      <p className="muted small">Bookings and redemptions come from Quintara members through the app, QÉRA and the concierge.</p>
    </section>
  );
}

function Finance({ data }: { data: Portal }) {
  const p = data.partnership!;
  return (
    <section className="pn-panel">
      <h2>Transactions and settlements</h2>
      <div className="pn-kpis">
        <div><span>Invoiced, outstanding</span><strong>{rands(p.totals.invoicedMinor)}</strong></div>
        <div><span>Paid to Quintara</span><strong>{rands(p.totals.paidToQuintaraMinor)}</strong></div>
        <div><span>Settled to you</span><strong>{rands(p.totals.settledToYouMinor)}</strong></div>
      </div>
      {p.transactions.length ? (
        <div className="pn-table" role="region" aria-label="Transactions" tabIndex={0}>
          <table><thead><tr><th>Date</th><th>Description</th><th>Status</th><th className="num">Amount</th></tr></thead>
            <tbody>{p.transactions.map((t) => <tr key={t.id}><td>{when(t.onDate)}</td><td>{t.description}{t.reference ? <span className="muted small"> · {t.reference}</span> : null}</td><td>{t.direction === 'out' ? 'Settled to you' : t.status === 'invoiced' ? 'Invoiced' : 'Paid'}</td><td className="num">{t.direction === 'out' ? '−' : ''}{rands(t.amountMinor)}</td></tr>)}</tbody></table>
        </div>
      ) : <p className="muted">No transactions yet.</p>}
    </section>
  );
}
