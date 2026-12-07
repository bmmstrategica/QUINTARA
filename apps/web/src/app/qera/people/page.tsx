'use client';

/**
 * QÉRA Social, Find My People: meaningful real-world connections between people who have both opted in.
 * Members meet members; visitors and newcomers meet the members who let them, and each other.
 * Contact details stay private until both agree.
 */
import Link from 'next/link';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAction, useResource, useSession } from '@quintara/app-core';
import type { IntroRequest, LifestyleProfile, PeopleResult, PersonMatch, ProfileSettings } from '@quintara/domain';
import { Card, Sh, Status } from '@/components/cos';
import { ActionError, ResourceView } from '@/components/states';

const MEMBER_ASKS = ['A tennis partner for Saturday', 'Founders and angel investors', 'A golf four-ball on Sunday', 'Padel this week', 'Climate-tech founders'];
const VISITOR_ASKS = ['Coworking company this week', 'A trail-running partner', 'Wine and food lovers', 'Founders to meet while I am here', 'Other newcomers'];

export default function PeoplePage() {
  const { session, guest, status } = useSession();
  const router = useRouter();
  const signedIn = Boolean(session || guest);
  const visitor = !session && Boolean(guest);
  const [q, setQ] = useState(''), [asked, setAsked] = useState(''), [who, setWho] = useState<'' | 'newcomers'>('');
  const profile = useResource((api) => (signedIn ? api.qera<LifestyleProfile>('GET', '/profile') : Promise.resolve(null)), [signedIn]);
  const people = useResource((api) => (signedIn ? api.qera<PeopleResult>('GET', `/people?${new URLSearchParams({ ...(asked ? { q: asked } : {}), ...(who ? { who } : {}) })}`) : Promise.resolve(null)), [signedIn, asked, who]);
  const save = useAction(async (api, patch: Partial<ProfileSettings>) => { await api.qera('PUT', '/profile/settings', patch); return true; });
  const intro = useAction(async (api, m: PersonMatch) => { await api.qera('POST', `/people/${m.id}/introduce`, { kind: m.kind }); return true; });
  const answer = useAction(async (api, a: { id: string; accept: boolean }) => { await api.qera('POST', `/intros/${a.id}`, { accept: a.accept }); return true; });
  const set = async (patch: Partial<ProfileSettings>) => { if (await save.run(patch)) { profile.reload(); people.reload(); } };
  const find = (text: string) => { setQ(text); setWho(''); setAsked(text); };

  if (status === 'ready' && !signedIn) return <div className="cos-page"><Sh kick="QÉRA Social · Find My People" title="Meaningful real-world connections." /><p className="cos-sm muted">Sign in, or create a free guest account if you are visiting, to meet people who share your interests.</p><p className="cos-row"><Link className="btn small" href="/sign-in">Sign in</Link><Link className="btn quiet small" href="/join">Visiting? Join as a guest</Link></p></div>;
  const s = profile.data?.settings;
  return (
    <div className="cos-page">
      <Sh kick="QÉRA Social · Find My People" title="Meaningful real-world connections.">
        <span className="cos-sm muted">{visitor ? 'Meet members and other newcomers while you are in Cape Town.' : 'Only people who have opted in, on both sides.'}</span>
      </Sh>
      <div className="cos-grid two top">
        <div className="cos-card">
          <h3>Your visibility</h3>
          <p className="cos-sm muted">{visitor
            ? 'You are suggested only to members who welcome visitors, and to other newcomers who have opted in. Your contact details stay private until you both agree.'
            : 'Only members who have opted in are suggested, and only to others who have opted in. Your contact details stay private until you both agree.'}</p>
          {s ? <>
            <Toggle label={visitor ? 'Suggest me to members and other newcomers' : 'Suggest me for introductions'} on={s.socialOptIn} onChange={(v) => void set({ socialOptIn: v })} />
            <Toggle label={`Show my interests${s.socialInterests.length ? `: ${s.socialInterests.slice(0, 3).join(', ').toLowerCase()}` : ''}`} on={s.socialShowInterests} onChange={(v) => void set({ socialShowInterests: v })} />
            {visitor ? null : <Toggle label="Show my company" on={s.socialShowCompany} onChange={(v) => void set({ socialShowCompany: v })} />}
            {visitor ? null : <Toggle label="Let visitors and digital nomads find me" on={s.socialVisitors} onChange={(v) => void set({ socialVisitors: v })} />}
            <form className="cos-form" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); void set({
              socialInterests: String(f.get('i')).split(',').map((x) => x.trim()).filter((x) => x.length >= 2).slice(0, 12), socialObjective: String(f.get('o') ?? ''),
              ...(visitor ? { socialFrom: String(f.get('from') ?? ''), arrivalDate: String(f.get('arr') ?? '') || null, departureDate: String(f.get('dep') ?? '') || null, stayArea: String(f.get('area') ?? '') } : {}),
            }); }}>
              <label className="cos-field">My interests, separated by commas<input name="i" defaultValue={s.socialInterests.join(', ')} placeholder={visitor ? 'Coworking, trail running, wine' : 'Tennis, climate tech, wine'} /></label>
              <label className="cos-field">What I am looking for<input name="o" defaultValue={s.socialObjective} maxLength={200} placeholder={visitor ? 'Coworking company and a Thursday sundowner' : 'Meet angel investors; a weekend tennis partner'} /></label>
              {visitor ? <>
                <label className="cos-field">Visiting from<input name="from" defaultValue={s.socialFrom} maxLength={80} placeholder="London" /></label>
                <div className="cos-grid two">
                  <label className="cos-field">Arriving<input name="arr" type="date" defaultValue={s.arrivalDate ?? ''} /></label>
                  <label className="cos-field">Leaving<input name="dep" type="date" defaultValue={s.departureDate ?? ''} /></label>
                </div>
                <label className="cos-field">Staying in<input name="area" defaultValue={s.stayArea} maxLength={80} placeholder="Sea Point" /></label>
              </> : null}
              <button className="btn small" disabled={save.pending}>Save</button>
            </form>
          </> : null}
          <ActionError error={save.error} />
        </div>

        <div className="cos-stack">
          <form className="cos-ask inline" onSubmit={(e) => { e.preventDefault(); find(q.trim()); }}>
            <label className="vh" htmlFor="ppl">Who would you like to meet?</label>
            <input id="ppl" value={q} onChange={(e) => setQ(e.target.value)} placeholder={visitor ? 'Find me coworking company near Sea Point' : 'Find me a tennis partner for Saturday'} maxLength={100} />
            <button className="go"><span className="gt">Find</span></button>
          </form>
          <div className="cos-chips" role="group" aria-label="Suggestions">
            {(visitor ? VISITOR_ASKS : MEMBER_ASKS).map((a) => a === 'Other newcomers'
              ? <button key={a} type="button" className="cos-chip" aria-pressed={who === 'newcomers'} onClick={() => { setQ(''); setAsked(''); setWho('newcomers'); }}>{a}</button>
              : <button key={a} type="button" className="cos-chip" aria-pressed={asked === a} onClick={() => find(a)}>{a}</button>)}
          </div>
          <ResourceView resource={people}>{(r) => r ? (
            <>
              {r.incoming.length ? <section className="cos-stack" aria-labelledby="ppl-in">
                <h3 id="ppl-in">Waiting for your answer</h3>
                {r.incoming.map((i) => <IncomingCard key={i.id} i={i} busy={answer.pending} onAnswer={async (accept) => { if (await answer.run({ id: i.id, accept })) people.reload(); }} />)}
                <ActionError error={answer.error} />
              </section> : null}
              {r.optedIn ? <h3>{who === 'newcomers' ? 'New in town this month' : asked ? asked : 'People QÉRA suggests'}</h3> : null}
              {r.matches.map((m) => <PersonCard key={`${m.kind}-${m.id}`} m={m}>
                {m.requested ? <p><Status s="awaiting_partner" label={`Introduction requested · ${m.name.split(' ')[0]} decides`} /></p>
                  : <div className="cos-row"><button type="button" className="btn green small" disabled={intro.pending} onClick={async () => { if (await intro.run(m)) people.reload(); }}>Request an introduction</button></div>}
              </PersonCard>)}
              {r.note ? <p className="cos-note">{r.note}</p> : null}
              <ActionError error={intro.error} />
              {r.connected.length ? <section className="cos-stack" aria-labelledby="ppl-ok">
                <h3 id="ppl-ok">You have both agreed</h3>
                {r.connected.map((m) => <PersonCard key={`c-${m.kind}-${m.id}`} m={m}>
                  <p className="cos-sm"><Status s="confirmed" label="Introduced" /> {m.connected?.email ? <a href={`mailto:${m.connected.email}`}>{m.connected.email}</a> : null}</p>
                </PersonCard>)}
              </section> : null}
            </>
          ) : null}</ResourceView>
        </div>
      </div>

      <ResourceView resource={people}>{(r) => r ? (
        <div className="cos-grid three">
          {r.groups[0] ? <Card card={r.groups[0]}><button type="button" className="btn quiet small" onClick={(e) => { e.preventDefault(); router.push(`/qera/ask?ask=${encodeURIComponent(`Reserve a place at ${r.groups[0]!.title}`)}`); }}>{visitor ? 'Ask QÉRA' : 'Reserve through QÉRA'}</button></Card> : (
            <article className="cos-card"><span className="eyebrow">Group</span><h4>{visitor ? 'Join something this week' : 'Make up a four'}</h4><p className="cos-sm muted">{visitor ? 'Tell QÉRA what you enjoy and it will find a group that welcomes newcomers.' : 'Tell QÉRA the sport and the day; it finds members who have opted in and asks them for you.'}</p><Link className="btn quiet small" href={`/qera/ask?ask=${encodeURIComponent(visitor ? 'Find me a group activity this week that welcomes newcomers' : 'Find me a golf four-ball on Sunday')}`}>Ask QÉRA</Link></article>
          )}
          {r.groups.slice(1, 2).map((g) => <Card key={g.id ?? g.title} card={g}><button type="button" className="btn quiet small" onClick={(e) => { e.preventDefault(); router.push(`/qera/ask?ask=${encodeURIComponent(`Reserve a place at ${g.title}`)}`); }}>{visitor ? 'Ask QÉRA' : 'Reserve through QÉRA'}</button></Card>)}
          <article className="cos-card">
            <span className="eyebrow">New in town</span>
            <h4>{visitor ? 'Other newcomers this month' : 'Digital nomads and visitors who arrived this month'}</h4>
            <p className="cos-sm muted">{r.newcomers.seen ? r.newcomers.detail : 'Turn on “Let visitors and digital nomads find me” to meet them. They see you only if you do.'}</p>
            {r.newcomers.seen ? <button type="button" className="btn quiet small" aria-pressed={who === 'newcomers'} onClick={() => { setQ(''); setAsked(''); setWho('newcomers'); }}>{visitor ? 'Show me' : 'I’m interested'}</button>
              : s ? <button type="button" className="btn quiet small" onClick={() => void set({ socialVisitors: true })}>Let them find me</button> : null}
          </article>
        </div>
      ) : null}</ResourceView>
    </div>
  );
}

function PersonCard({ m, children }: { m: PersonMatch | IntroRequest; children: React.ReactNode }) {
  const reasons = 'reasons' in m ? m.reasons : [];
  return (
    <article className="cos-card">
      <div className="cos-row top">
        <div className={`cos-avatar${m.kind === 'visitor' ? ' visitor' : ''}`} aria-hidden="true">{m.initials}</div>
        <div className="cos-stack tight">
          <h4>{m.name} <span className={`cos-kind ${m.kind}`}>{m.kind === 'visitor' ? 'Visitor' : 'Member'}</span></h4>
          {m.role ? <span className="cos-sm muted">{m.role}</span> : null}
          {m.interests.length ? <span className="cos-sm">{m.interests.join(', ')}</span> : null}
          {reasons.map((x) => <span key={x} className="cos-sm cos-why-line">{x}</span>)}
        </div>
      </div>
      {children}
    </article>
  );
}

function IncomingCard({ i, busy, onAnswer }: { i: IntroRequest; busy: boolean; onAnswer: (accept: boolean) => void }) {
  return (
    <PersonCard m={i}>
      {i.note ? <p className="cos-sm">“{i.note}”</p> : null}
      <p className="cos-sm muted">If you agree, you can both see how to reach each other. If not, they are not told why.</p>
      <div className="cos-row">
        <button type="button" className="btn green small" disabled={busy} onClick={() => onAnswer(true)}>Accept the introduction</button>
        <button type="button" className="btn quiet small" disabled={busy} onClick={() => onAnswer(false)}>Not now</button>
      </div>
    </PersonCard>
  );
}

function Toggle({ label, on, onChange }: { label: string; on: boolean; onChange: (v: boolean) => void }) {
  return <div className="cos-row spread"><span>{label}</span><button type="button" className="cos-switch" role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)} /></div>;
}
