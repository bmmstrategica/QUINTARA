'use client';
import { DailyStrip } from './city';

/**
 * Welcome to Cape Town: QÉRA for guests and international visitors. Prices in their currency for reference (at a rate
 * Quintara has set, with its date; payment is in rand), their stay, local intelligence and verified emergency numbers.
 */
import Link from 'next/link';
import { useState } from 'react';
import { useAction, useResource, useSession } from '@quintara/app-core';
import type { LifestyleProfile, MomentResult, ProfileSettings } from '@quintara/domain';
import { AskBar, Cards, LensSheet, openVoice, Sh } from './cos';
import { ActionError } from './states';
import { Scene } from './scene';

const LANGS: [ProfileSettings['language'], string, string][] = [['en', 'English', 'Welcome'], ['fr', 'Français', 'Bienvenue'], ['de', 'Deutsch', 'Willkommen'], ['es', 'Español', 'Bienvenida'], ['pt', 'Português', 'Bem-vindo']];

export function CosWelcome() {
  const { guest, session } = useSession();
  const profile = useResource((api) => api.qera<LifestyleProfile>('GET', '/profile'));
  const pulse = useResource((api) => api.qera<MomentResult>('GET', '/moments/move'));
  const save = useAction(async (api, patch: Partial<ProfileSettings>) => { await api.qera('PUT', '/profile/settings', patch); return true; });
  const [lens, setLens] = useState(false);
  const s = profile.data?.settings, rates = profile.data?.rates ?? [];
  const first = (guest?.fullName ?? session?.fullName ?? '').split(' ')[0];
  const hello = LANGS.find((l) => l[0] === (s?.language ?? 'en'))?.[2] ?? 'Welcome';
  const set = async (patch: Partial<ProfileSettings>) => { if (await save.run(patch)) profile.reload(); };
  const rate = rates.find((r) => r.currency === s?.currency);
  return (
    <div className="cos-page">
      <section className="cos-hero photo" aria-labelledby="cos-welcome">
        <span className="cos-hero-bg" aria-hidden="true"><Scene name="cape-town" sizes="(max-width: 900px) 100vw, 1100px" eager /></span>
        <p className="kick">Welcome to Cape Town</p>
        <div><h1 id="cos-welcome">{hello}{first ? `, ${first}` : ''}.</h1><p className="lede">Your personal concierge, before you even arrive.</p></div>
        <div className="cos-row wrap">
          <div className="cos-seg light" role="group" aria-label="Currency">{['ZAR', ...rates.map((r) => r.currency)].map((c) => <button key={c} type="button" aria-pressed={(s?.currency ?? 'ZAR') === c} onClick={() => void set({ currency: c as ProfileSettings['currency'] })}>{c}</button>)}</div>
          <div className="cos-seg light" role="group" aria-label="Language">{LANGS.map(([k, label]) => <button key={k} type="button" aria-pressed={(s?.language ?? 'en') === k} onClick={() => void set({ language: k })}>{label}</button>)}</div>
        </div>
        <AskBar placeholder="Ask anything about Cape Town…" label="Ask" onVoice={openVoice} onLens={() => setLens(true)} />
        <ActionError error={save.error} />
      </section>
      <DailyStrip />

      <section className="cos-grid two top">
        <div className="cos-card">
          <span className="eyebrow">Your stay</span>
          <h3>{s?.arrivalDate ? `Arriving ${new Date(`${s.arrivalDate}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}` : 'When are you here?'}</h3>
          <form className="cos-form" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); void set({ arrivalDate: String(f.get('a') || '') || null, departureDate: String(f.get('d') || '') || null, stayArea: String(f.get('area') ?? '') }); }}>
            <label className="cos-field">Arriving<input type="date" name="a" defaultValue={s?.arrivalDate ?? ''} /></label>
            <label className="cos-field">Leaving<input type="date" name="d" defaultValue={s?.departureDate ?? ''} /></label>
            <label className="cos-field">Staying in<input name="area" defaultValue={s?.stayArea ?? ''} placeholder="Sea Point, Camps Bay, the Waterfront…" maxLength={80} /></label>
            <button className="btn small" disabled={save.pending}>Save my stay</button>
          </form>
          <p className="cos-sm muted">I use this to organise suggestions around your stay. <Link href={`/qera/ask?ask=${encodeURIComponent('Plan my days in Cape Town around my stay')}`}>Ask me to plan your days</Link>.</p>
        </div>
        <div className="cos-card">
          <span className="eyebrow">Currency</span>
          <h3>Prices in {s?.currency ?? 'ZAR'}</h3>
          <p className="cos-sm muted">{s?.currency && s.currency !== 'ZAR' && rate ? `For reference: R ${rate.zarPerUnit.toFixed(2)} to one ${rate.currency}, as at ${rate.asOf}. You pay in rand at your bank’s rate on the day.` : rates.length ? 'Choose your currency above, and prices are shown in it for reference. You always pay in rand.' : 'Prices are in rand. Reference rates for other currencies appear once Quintara has set them.'}</p>
          <span className="eyebrow" style={{ marginTop: 10 }}>Emergency assistance</span>
          <dl className="cos-kv"><div><dt>Police</dt><dd>10111</dd></div><div><dt>Ambulance</dt><dd>10177</dd></div><div><dt>From any mobile</dt><dd>112</dd></div></dl>
          <p className="cos-sm muted">QÉRA gives practical guidance, never medical advice.</p>
        </div>
      </section>

      <section>
        <Sh title="What’s on" kick="QÉRA Pulse"><p><Link href="/qera/discover">Everything in Discover</Link></p></Sh>
        <Cards cards={pulse.data?.cards ?? []} empty={pulse.status === 'loading' ? 'Loading' : 'Nothing open to guests this week. Ask QÉRA what members are up to.'} />
      </section>

      <section className="cos-grid three">
        <article className="cos-card"><span className="eyebrow">Your days, organised around your stay</span><h4>{s?.arrivalDate && s.departureDate ? `${Math.max(1, Math.round((Date.parse(s.departureDate) - Date.parse(s.arrivalDate)) / 86_400_000))} days in Cape Town` : 'Days that suit you'}</h4><p className="cos-sm muted">A plan for each day from what is open, marked bookable, on request or a suggestion. Nothing is booked until you say so.</p><div className="cos-row wrap"><Link className="btn green small" href="/qera/plan?kind=24h">24 hours in Cape Town</Link><Link className="btn quiet small" href="/qera/plan?kind=weekend">A weekend</Link></div></article>
        <article className="cos-card"><span className="eyebrow">Arrival</span><h4>Airport transfer</h4><p className="cos-sm muted">A chauffeur who meets you at arrivals with your name. QÉRA asks the service, and they confirm before anything is due.</p><Link className="cos-link" href={`/qera/ask?ask=${encodeURIComponent(`Arrange an airport transfer${s?.arrivalDate ? ` on ${s.arrivalDate}` : ''}${s?.stayArea ? ` to ${s.stayArea}` : ''}`)}`}>Ask QÉRA to arrange it</Link></article>
        <article className="cos-card"><span className="eyebrow">Travel companion</span><h4>Plans that follow the weather</h4><p className="cos-sm muted">When the wind closes the mountain or the sea turns, QÉRA suggests a swap and asks before changing anything.</p><Link className="cos-link" href="/qera/plan?kind=day">Plan today</Link></article>
        <article className="cos-card"><span className="eyebrow">Local intelligence</span><h4>Good to know</h4><ul className="cos-ul"><li>Tipping: 10 to 15% in restaurants</li><li>After dark: a chauffeur or ride-hailing, not walking alone</li><li>Neighbourhoods: Sea Point, Gardens, De Waterkant, Constantia</li><li>The wind decides the mountain: check before you go</li></ul></article>
        <article className="cos-card"><span className="eyebrow">Digital nomad assistant</span><h4>Work and community</h4><p className="cos-sm muted">Coworking, the right neighbourhood and a community to land in. Meet members who welcome visitors, and other newcomers, in Find my people.</p><div className="cos-row wrap"><Link className="cos-link" href="/qera/people">Find my people</Link><Link className="cos-link" href={`/qera/ask?ask=${encodeURIComponent('Find me a coworking space near where I am staying')}`}>Ask QÉRA about coworking</Link></div></article>
        <article className="cos-card"><span className="eyebrow">Quintara membership</span><h4>Stay longer, belong</h4><p className="cos-sm muted">Members book experiences, meet one another and have QÉRA arrange for them.</p><Link className="cos-link" href="/apply">Apply for membership</Link></article>
      </section>
      {lens ? <LensSheet onClose={() => setLens(false)} /> : null}
    </div>
  );
}
