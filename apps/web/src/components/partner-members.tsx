'use client';

/**
 * The Partner Portal's membership desk: scan or enter a member's card, see only what is needed to serve them, apply an
 * offer and take lifestyle credits in payment; and propose offers for chosen membership categories (approved by
 * Quintara before they go live).
 */
import { useEffect, useRef, useState } from 'react';
import { useAction, useResource } from '@quintara/app-core';
import { formatMoney, MEMBERSHIP_CATEGORIES, MEMBERSHIP_CATEGORY_COPY } from '@quintara/domain';
import type { CredentialCheck, MembershipCategory, PartnerOffer } from '@quintara/domain';
import { Sh } from './cos';
import { ActionError } from './states';

type Detector = { detect: (source: HTMLVideoElement) => Promise<{ rawValue: string }[]> };

function Scanner({ onCode }: { onCode: (code: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [on, setOn] = useState(false), [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!on) return;
    const Ctor = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => Detector }).BarcodeDetector;
    if (!Ctor) { setErr('This browser cannot scan; type or paste the code instead.'); setOn(false); return; }
    let stream: MediaStream | null = null, stop = false;
    const detector = new Ctor({ formats: ['qr_code'] });
    void navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } }).then(async (s) => {
      stream = s; if (video.current) { video.current.srcObject = s; await video.current.play(); }
      while (!stop && video.current) {
        const found = await detector.detect(video.current).catch(() => []);
        if (found[0]?.rawValue) { onCode(found[0].rawValue); break; }
        await new Promise((r) => setTimeout(r, 300));
      }
      setOn(false);
    }, () => { setErr('The camera is not available.'); setOn(false); });
    return () => { stop = true; stream?.getTracks().forEach((t) => t.stop()); };
  }, [on, onCode]);
  return <>{on ? <video ref={video} className="pm-video" muted playsInline /> : <button type="button" className="btn quiet small" onClick={() => { setErr(null); setOn(true); }}>Scan with the camera</button>}{err ? <p className="cos-sm muted">{err}</p> : null}</>;
}

export function PartnerMembers({ partnerId }: { partnerId: string }) {
  const data = useResource((api) => api.qera<{ offers: PartnerOffer[]; redemptions: { at: string; title: string; amountMinor: number; reference: string }[]; creditsRedeemedMinor: number }>('GET', `/partner/${partnerId}/offers`), [partnerId]);
  const [token, setToken] = useState(''), [check, setCheck] = useState<CredentialCheck | null>(null);
  const [offer, setOffer] = useState(''), [credits, setCredits] = useState(''), [ref, setRef] = useState(''), [done, setDone] = useState<string | null>(null);
  const verify = useAction(async (api, t: string) => { const r = await api.qera<CredentialCheck>('POST', `/partner/${partnerId}/verify`, { token: t }); setCheck(r); setDone(null); return r; });
  const redeem = useAction(async (api) => { await api.qera('POST', `/partner/${partnerId}/redeem`, { token, offerId: offer || undefined, creditsMinor: credits ? Math.round(Number(credits) * 100) : 0, reference: ref }); setDone('Recorded.'); setCheck(null); setToken(''); setOffer(''); setCredits(''); setRef(''); data.reload(); return true; });
  const [f, setF] = useState({ title: '', detail: '', benefit: 'complimentary', value: '', cats: ['passport'] as MembershipCategory[] });
  const propose = useAction(async (api) => { await api.qera('POST', `/partner/${partnerId}/offers`, { title: f.title, detail: f.detail, benefit: f.benefit, value: f.value ? Number(f.value) : null, categories: f.cats }); setF({ ...f, title: '', detail: '', value: '' }); data.reload(); return true; });
  return (
    <section className="cos-stack" aria-labelledby="pp-members">
      <Sh id="pp-members" title="Members"><p>Verify a member’s card, apply your offers and accept lifestyle credits. You see a first name, the membership and its validity, nothing more.</p></Sh>
      <div className="cos-grid two top">
        <div className="cos-card">
          <h3>Verify a card</h3>
          <Scanner onCode={(c) => { setToken(c); void verify.run(c); }} />
          <form className="cos-form" onSubmit={(e) => { e.preventDefault(); void verify.run(token); }}>
            <label className="cos-field">Or the code under the QR<input value={token} onChange={(e) => setToken(e.target.value.trim())} placeholder="QM1…" /></label>
            <button className="btn small" disabled={!token || verify.pending}>Verify</button>
          </form>
          {check ? check.valid ? (
            <div className="pm-ok">
              <p><span className="cos-st ok">Valid</span> <b>{check.displayName}</b> · {check.categoryName}{check.tierName && check.tierName !== check.categoryName ? ` · ${check.tierName}` : ''}{check.validUntil ? ` · until ${new Date(check.validUntil).toLocaleDateString('en-ZA')}` : ''}</p>
              {check.creditsMinor ? <p className="cos-sm">Lifestyle credits available: {formatMoney(check.creditsMinor, 'ZAR')}</p> : null}
              <form className="cos-form" onSubmit={(e) => { e.preventDefault(); void redeem.run(); }}>
                {check.offers?.length ? <label className="cos-field">Offer<select value={offer} onChange={(e) => setOffer(e.target.value)}><option value="">None</option>{check.offers.map((o) => <option key={o.id} value={o.id}>{o.title}</option>)}</select></label> : <p className="cos-sm muted">None of your offers applies to this membership.</p>}
                <label className="cos-field">Credits taken (R)<input inputMode="decimal" value={credits} onChange={(e) => setCredits(e.target.value)} placeholder="0" /></label>
                <label className="cos-field">Your reference<input value={ref} onChange={(e) => setRef(e.target.value)} placeholder="Table 4, invoice 1032" /></label>
                <button className="btn small" disabled={redeem.pending || (!offer && !credits)}>Record</button>
              </form>
            </div>
          ) : <p className="cos-sm"><span className="cos-st bad">Not valid</span> {check.reason}</p> : null}
          {done ? <p className="cos-sm" role="status">{done}</p> : null}
          <ActionError error={verify.error ?? redeem.error} />
        </div>
        <div className="cos-card">
          <h3>Your member offers</h3>
          {(data.data?.offers ?? []).map((o) => <p key={o.id} className="cos-sm"><span className={`cos-st ${o.status === 'active' ? 'ok' : 'wait'}`}>{o.status === 'pending' ? 'Awaiting Quintara' : o.status}</span> <b>{o.title}</b> · {o.categories.map((c) => MEMBERSHIP_CATEGORY_COPY[c].name.replace('Quintara ', '')).join(', ')} · used {o.redemptions}</p>)}
          <form className="cos-form" onSubmit={(e) => { e.preventDefault(); void propose.run(); }}>
            <label className="cos-field">Offer<input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="A complimentary glass on arrival" /></label>
            <label className="cos-field">Details<input value={f.detail} onChange={(e) => setF({ ...f, detail: e.target.value })} /></label>
            <label className="cos-field">Benefit<select value={f.benefit} onChange={(e) => setF({ ...f, benefit: e.target.value })}><option value="complimentary">Complimentary</option><option value="percent">Percentage off</option><option value="fixed">Amount off</option><option value="preferential_rate">Preferential rate</option></select></label>
            {f.benefit === 'percent' || f.benefit === 'fixed' ? <label className="cos-field">Value<input inputMode="decimal" value={f.value} onChange={(e) => setF({ ...f, value: e.target.value })} /></label> : null}
            <div className="cos-chips">{MEMBERSHIP_CATEGORIES.map((c) => <button key={c} type="button" className="cos-chip" aria-pressed={f.cats.includes(c)} onClick={() => setF({ ...f, cats: f.cats.includes(c) ? f.cats.filter((x) => x !== c) : [...f.cats, c] })}>{MEMBERSHIP_CATEGORY_COPY[c].name.replace('Quintara ', '')}</button>)}</div>
            <button className="btn small" disabled={propose.pending || f.title.length < 3 || !f.cats.length}>Propose to Quintara</button>
          </form>
          <ActionError error={propose.error} />
          <p className="cos-sm muted">Credits accepted through Quintara: {formatMoney(data.data?.creditsRedeemedMinor ?? 0, 'ZAR')}</p>
        </div>
      </div>
    </section>
  );
}
