'use client';

/** QÉRA Plan: Plan my day, the weekend generator, 24 hours in Cape Town, date night and Surprise me. */
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useAction, useSession } from '@quintara/app-core';
import { formatMoney, QERA_BRAND } from '@quintara/domain';
import type { PlanKind, PlanResult } from '@quintara/domain';
import { Card, Legend, Sh, Status } from '@/components/cos';
import { QeraMark } from '@/components/qera-lodestar';
import { ActionError } from '@/components/states';

const TABS: [PlanKind, string, string][] = [
  ['day', 'Plan my day', 'Your calendar, what Quintara has booked, and what would fill the gaps well.'],
  ['weekend', 'Weekend generator', 'A weekend drawn from what is open, not what is imagined.'],
  ['24h', '24 hours in Cape Town', 'The city at its best in a day, for visitors and residents alike.'],
  ['date', 'Date night', 'A complete evening, in one confirmation.'],
  ['surprise', 'Surprise me', 'Let QÉRA surprise you.'],
];

export default function PlanPage() {
  const { session, guest, status } = useSession();
  const [kind, setKind] = useState<PlanKind>('day');
  useEffect(() => { const k = new URLSearchParams(window.location.search).get('kind'); if (k && TABS.some((t) => t[0] === k)) setKind(k as PlanKind); }, []);
  if (status === 'ready' && !session && !guest) return <div className="cos-page"><Sh kick="QÉRA Plan" title="Plans that follow your stay." /><p>Sign in, or <Link href="/join">join as a guest</Link> if you are visiting, and QÉRA will plan your days in Cape Town.</p></div>;
  const tab = TABS.find((t) => t[0] === kind)!;
  return (
    <div className="cos-page">
      <Sh kick="QÉRA Plan" title="Plans that can be booked in one confirmation." />
      <div className="cos-seg" role="group" aria-label="Kind of plan">{TABS.map(([k, label]) => <button key={k} type="button" aria-pressed={kind === k} onClick={() => { setKind(k); window.history.replaceState(null, '', `/qera/plan?kind=${k}`); }}>{label}</button>)}</div>
      <p className="muted">{tab[2]}</p>
      {kind === 'surprise' ? <Surprise /> : <Generator key={kind} kind={kind} />}
    </div>
  );
}

function Generator({ kind }: { kind: PlanKind }) {
  const [focus, setFocus] = useState('');
  const [date, setDate] = useState('');
  const make = useAction((api) => api.qera<PlanResult>('POST', '/plans', { kind, focus, ...(date ? { date } : {}), partySize: 2 }));
  const [p, setP] = useState<PlanResult | null>(null);
  return (
    <div className="cos-grid two top">
      <div className="cos-stack">
        <form className="cos-card" onSubmit={async (e) => { e.preventDefault(); const out = await make.run(); if (out) setP(out); }}>
          <label className="cos-field">What would you like? (optional)<input value={focus} onChange={(e) => setFocus(e.target.value)} maxLength={200} placeholder={kind === 'date' ? 'Seafood, a view, something new' : 'Wine, the sea, wellness, culture'} /></label>
          {kind !== 'day' ? <label className="cos-field">{kind === 'weekend' ? 'Starting (a Saturday by default)' : 'On (today by default)'}<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label> : null}
          <button className="btn green" disabled={make.pending}>{make.pending ? 'Preparing' : p ? 'Prepare another' : 'Prepare my plan'}</button>
          <ActionError error={make.error} />
        </form>
        {p ? (
          <article className="cos-card approve">
            <span className="eyebrow">One confirmation</span>
            <h3>{p.bookableLines ? `${p.bookableNow ? `${p.bookableNow} to book now` : ''}${p.bookableNow && p.bookableLines - p.bookableNow ? ', ' : ''}${p.bookableLines - (p.bookableNow ?? 0) ? `${p.bookableLines - (p.bookableNow ?? 0)} to request` : ''}, in one confirmation` : 'Nothing here can be booked directly'}</h3>
            <p className="cos-sm muted">Seats confirm at once where they are open; partners and services reply to a request. Your calendar is untouched, and nothing is paid until you choose to.</p>
            <div className="cos-row wrap">
              {p.documentId ? <Link className="btn green small" href={`/qera/documents/${p.documentId}`}>{p.bookableLines ? `${QERA_BRAND.proceed} Review and book` : 'Open the document'}</Link>
                : <Link className="btn green small" href={`/qera/ask?ask=${encodeURIComponent(`Please arrange my plan: ${p.title}, ${p.subtitle}`)}`}>Ask QÉRA to arrange it</Link>}
            </div>
            <p className="cos-note">QÉRA keeps what is confirmed apart from what is requested or suggested. “{QERA_BRAND.signature}” appears only once a partner or Quintara has confirmed.</p>
          </article>
        ) : null}
      </div>
      <div className="cos-card">
        {p ? (
          <>
            <div className="cos-row spread"><h3>{p.title}</h3><span className="cos-sm muted">{p.subtitle}</span></div>
            {p.days.map((d) => (
              <div key={d.label} className="cos-stack">
                {p.days.length > 1 ? <span className="eyebrow">{d.label}</span> : null}
                <div className="cos-tl">{d.items.map((i, n) => <div className="ev" key={n}><span className="when">{i.time || '·'}</span><b>{i.title}</b>{i.detail ? <span className="cos-sm muted">{i.detail}</span> : null}<div><Status s={i.status} /></div></div>)}</div>
              </div>
            ))}
            {p.notes.length ? <ul className="cos-ul">{p.notes.map((n) => <li key={n}>{n}</li>)}</ul> : null}
            <Legend />
          </>
        ) : <div className="cos-empty"><QeraMark size={72} /><h3>Your plan appears here.</h3><p className="cos-sm muted">Built from Quintara’s experiences, partners and services, around what you have asked me to remember.</p></div>}
      </div>
    </div>
  );
}

function Surprise() {
  const [budget, setBudget] = useState(270000);
  const [who, setWho] = useState<'Solo' | 'Couple' | 'Friends'>('Couple');
  const [mood, setMood] = useState<'Sophisticated' | 'Adventurous' | 'Romantic' | 'Relaxed'>('Romantic');
  const reveal = useAction((api) => api.qera<PlanResult>('POST', '/plans', { kind: 'surprise', budgetMinor: budget, who, mood }));
  const [out, setOut] = useState<PlanResult | null>(null);
  const s = out?.surprise;
  return (
    <div className="cos-grid two top">
      <div className="cos-card">
        <p className="kick">QÉRA Surprise Me</p><h3>Let QÉRA surprise you.</h3>
        <label className="cos-field">Your budget <b className="cos-big">{formatMoney(budget, 'ZAR')}</b><input type="range" min={50000} max={1000000} step={10000} value={budget} onChange={(e) => setBudget(Number(e.target.value))} aria-label="Budget" /></label>
        <div className="cos-field">Who is joining you?<div className="cos-seg">{(['Solo', 'Couple', 'Friends'] as const).map((w) => <button key={w} type="button" aria-pressed={who === w} onClick={() => setWho(w)}>{w}</button>)}</div></div>
        <div className="cos-field">Your mood<div className="cos-seg">{(['Sophisticated', 'Adventurous', 'Romantic', 'Relaxed'] as const).map((m) => <button key={m} type="button" aria-pressed={mood === m} onClick={() => setMood(m)}>{m}</button>)}</div></div>
        <button type="button" className="btn green" disabled={reveal.pending} onClick={async () => { const r = await reveal.run(); if (r) setOut(r); }}>{out ? 'Another' : 'Reveal my experience'}</button>
        <ActionError error={reveal.error} />
      </div>
      <div>
        {s ? <Card card={s} tall><Link className="btn green small" href={s.href ?? '/qera/ask'}>Hold it for me</Link></Card>
          : <div className="cos-tile plain"><div className="cos-stack" style={{ justifyItems: 'center', textAlign: 'center' }}><QeraMark size={84} /><h3>{out ? 'Nothing fits that just now.' : 'Your surprise awaits.'}</h3><p>{out ? out.notes[0] : 'Chosen only from what has space, and within your budget.'}</p></div></div>}
      </div>
    </div>
  );
}
