'use client';

/** Discover: QÉRA Pulse, the engagement features and QÉRA's divisions, from what Quintara actually has open. */
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { scenePath } from '@quintara/design-tokens';
import type { Scene } from '@quintara/design-tokens';
import { useAction, useResource, useSession } from '@quintara/app-core';
import { formatMoney } from '@quintara/domain';
import type { MomentKey, MomentResult, PulseResult, Split } from '@quintara/domain';
import { Cards, Sh, Status } from '@/components/cos';
import { ActionError, ResourceView } from '@/components/states';

const TILES: [MomentKey | 'split' | 'people', string, string, Scene][] = [
  ['move', 'What’s the Move?', 'What is worth doing tonight', 'lounge'], ['lastmin', 'Last-Minute Access', 'Seats open in the next 48 hours', 'dinner'],
  ['less', 'Luxury for Less', 'Premium within accessible budgets', 'spa'], ['gems', 'Hidden Gems', 'Lesser-known places locals love', 'villa'],
  ['privileges', 'Your privileges today', 'Partner benefits you can use now', 'breakfast'], ['gift', 'Gift Intelligence', 'Gifts for the dates that matter', 'candle'],
  ['dress', 'Dress Me', 'What to wear, from Maison Quintara', 'scarf'], ['split', 'Split the Bill', 'Group plans, each guest’s share', 'dinner2'],
  ['wrapped', 'Lifestyle Wrapped', 'Your year with Quintara', 'cape-town'], ['people', 'Find My People', 'Meet members who share your interests', 'tennis'],
];
const DIVISIONS: [MomentKey, string][] = [['culture', 'Culture'], ['balance', 'Balance'], ['mobility', 'Mobility'], ['residence', 'Residence'], ['sourcing', 'Sourcing'], ['access', 'Access'], ['executive', 'Executive'], ['travel', 'Travel']];

export default function DiscoverPage() {
  const { session } = useSession();
  const pulse = useResource((api) => api.qera<PulseResult>('GET', '/pulse'));
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => { const m = new URLSearchParams(window.location.search).get('m'); if (m) setOpen(m); }, []);
  const choose = (k: string | null) => { setOpen(k); window.history.replaceState(null, '', k ? `/qera/discover?m=${k}` : '/qera/discover'); if (k) window.scrollTo({ top: 0, behavior: 'smooth' }); };
  return (
    <div className="cos-page">
      <Sh kick="QÉRA Pulse" title={`What’s happening in ${pulse.data?.city ?? 'Cape Town'}.`}><p>From Quintara’s partners and experiences{pulse.data ? ` · checked ${new Date(pulse.data.checkedAt).toLocaleTimeString('en-ZA', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Africa/Johannesburg' })}` : ''}</p></Sh>
      <div className="cos-chips" role="group" aria-label="QÉRA divisions">{DIVISIONS.map(([k, label]) => <button key={k} type="button" className="cos-chip" aria-pressed={open === k} onClick={() => choose(k)}>QÉRA {label}</button>)}</div>
      {open ? <Detail k={open} member={Boolean(session)} onClose={() => choose(null)} /> : null}
      <ResourceView resource={pulse}>{(p) => (
        <div className="cos-grid three">
          {TILES.filter(([k]) => session || !['split', 'people', 'wrapped', 'gift'].includes(k)).map(([k, title, lede, scene]) => {
            const count = p.moments.find((m) => m.key === k)?.count;
            const inner = <><img src={scenePath(scene, 800)} alt="" loading="lazy" decoding="async" /><div><h3>{title}</h3><p>{lede}{count ? ` · ${count}` : ''}</p></div></>;
            return k === 'people' ? <Link key={k} href="/qera/people" className="cos-tile">{inner}</Link> : <button key={k} type="button" className="cos-tile" aria-pressed={open === k} onClick={() => choose(k)}>{inner}</button>;
          })}
        </div>
      )}</ResourceView>
    </div>
  );
}

function Detail({ k, member, onClose }: { k: string; member: boolean; onClose: () => void }) {
  const [budget, setBudget] = useState('');
  const [occasion, setOccasion] = useState('');
  const [asked, setAsked] = useState({ budget: '', occasion: '' });
  const m = useResource((api) => (k === 'split' ? Promise.resolve(null) : api.qera<MomentResult>('GET', `/moments/${k}?${new URLSearchParams({ ...(asked.budget ? { budget: String(Math.round(Number(asked.budget) * 100)) } : {}), ...(asked.occasion ? { occasion: asked.occasion } : {}) })}`)), [k, asked.budget, asked.occasion]);
  return (
    <section className="cos-card" aria-label="Detail">
      {k === 'split' ? <SplitBill onClose={onClose} /> : (
        <ResourceView resource={m}>{(r) => r ? (
          <>
            <div className="cos-row spread"><div><h3>{r.title}</h3><p className="cos-sm muted">{r.lede}</p></div><button type="button" className="cos-link" onClick={onClose}>Close</button></div>
            {k === 'gift' || k === 'less' ? <form className="cos-row wrap" onSubmit={(e) => { e.preventDefault(); setAsked({ ...asked, budget }); }}><label className="cos-field inline">{k === 'gift' ? 'Budget, in rand' : 'Per person, in rand'}<input inputMode="numeric" value={budget} onChange={(e) => setBudget(e.target.value.replace(/[^\d]/g, ''))} placeholder={k === 'gift' ? '2500' : '800'} /></label><button className="btn quiet small">Update</button></form> : null}
            {k === 'dress' ? <form className="cos-row wrap" onSubmit={(e) => { e.preventDefault(); setAsked({ ...asked, occasion }); }}><label className="cos-field inline">The occasion<input value={occasion} onChange={(e) => setOccasion(e.target.value)} placeholder="Black tie gala, Saturday" maxLength={100} /></label><button className="btn quiet small">Dress me</button></form> : null}
            {r.wrapped ? (
              <div className="cos-wrapped">
                <div><p className="kick">Your {r.wrapped.year}, wrapped</p><h2>A year well lived.</h2></div>
                <div className="cos-wstats">{r.wrapped.stats.map(([n, t]) => <div key={t}><div className="big">{n}</div><p>{t}</p></div>)}</div>
                <p>{r.wrapped.favourite ? `Your favourite: ${r.wrapped.favourite}. ` : ''}{r.wrapped.highlight ? `Your highlight: ${r.wrapped.highlight}.` : ''}</p>
              </div>
            ) : null}
            {r.lines.length ? <div className="cos-list">{r.lines.map((l) => <div className="cos-li" key={l.id}><div className="t"><b>{l.title}</b><span>{l.detail}</span></div>{l.href ? <Link className="cos-link" href={l.href}>Use it</Link> : <Status s={l.status} />}</div>)}</div> : null}
            <Cards cards={r.cards} empty={r.lines.length || r.wrapped ? undefined : 'Nothing to show right now.'} />
            {r.note ? <p className="cos-note">{r.note}</p> : null}
            {!member && k !== 'move' ? <p className="cos-sm muted">Members see more, and QÉRA books for them. <Link href="/apply">Apply</Link></p> : null}
          </>
        ) : null}</ResourceView>
      )}
    </section>
  );
}

function SplitBill({ onClose }: { onClose: () => void }) {
  const splits = useResource((api) => api.qera<Split[]>('GET', '/splits'));
  const create = useAction((api, body: unknown) => api.qera<Split>('POST', '/splits', body));
  const mark = useAction((api, id: string, guest: number, paid: boolean) => api.qera<Split>('PATCH', `/splits/${id}`, { guest, paid }));
  const remove = useAction(async (api, id: string) => { await api.qera('DELETE', `/splits/${id}`); return true; });
  return (
    <>
      <div className="cos-row spread"><div><h3>Split the Bill</h3><p className="cos-sm muted">Each guest’s share, worked out to the cent. Payment links come with Quintara’s payment provider; until then, mark who has paid.</p></div><button type="button" className="cos-link" onClick={onClose}>Close</button></div>
      <form className="cos-form" onSubmit={async (e) => { e.preventDefault(); const f = new FormData(e.currentTarget); const form = e.currentTarget; if (await create.run({ title: String(f.get('title')), totalMinor: Math.round(Number(f.get('total')) * 100), guests: String(f.get('guests')).split(/[\n,]/).map((x) => x.trim()).filter(Boolean) })) { form.reset(); splits.reload(); } }}>
        <label className="cos-field">What for<input name="title" required minLength={2} maxLength={120} placeholder="Birthday dinner for ten" /></label>
        <label className="cos-field">Total, in rand<input name="total" required inputMode="decimal" placeholder="6400" /></label>
        <label className="cos-field">Guests, separated by commas<input name="guests" required placeholder="Thandi, Lerato, Amara" /></label>
        <button className="btn green small" disabled={create.pending}>Split it</button>
      </form>
      <ActionError error={create.error ?? mark.error ?? remove.error} />
      {(splits.data ?? []).map((s) => {
        const paid = s.guests.filter((g) => g.paid).length;
        return (
          <div key={s.id} className="cos-card inner">
            <div className="cos-row spread"><b>{s.title}</b><span className="cos-sm muted">{formatMoney(s.totalMinor, s.currency)} · {paid} of {s.guests.length} paid</span></div>
            <div className="cos-meter"><i style={{ width: `${Math.round((paid / s.guests.length) * 100)}%` }} /></div>
            <div className="cos-list">{s.guests.map((g, i) => <label key={i} className="cos-li"><input type="checkbox" checked={g.paid} onChange={async (e) => { if (await mark.run(s.id, i, e.target.checked)) splits.reload(); }} /><div className="t"><b>{g.name}</b><span>{formatMoney(g.shareMinor, s.currency)}</span></div></label>)}</div>
            <button type="button" className="cos-link" onClick={async () => { if (window.confirm(`Delete “${s.title}”?`) && (await remove.run(s.id))) splits.reload(); }}>Delete</button>
          </div>
        );
      })}
    </>
  );
}
