'use client';

/** QÉRA Social, Find My People: meaningful real-world connections between members who have both opted in. */
import Link from 'next/link';
import { useState } from 'react';
import { useAction, useResource, useSession } from '@quintara/app-core';
import type { LifestyleProfile, PeopleResult, ProfileSettings } from '@quintara/domain';
import { Card, Sh, Status } from '@/components/cos';
import { ActionError, ResourceView } from '@/components/states';

export default function PeoplePage() {
  const { session, status } = useSession();
  const [q, setQ] = useState(''), [asked, setAsked] = useState('');
  const profile = useResource((api) => (session ? api.qera<LifestyleProfile>('GET', '/profile') : Promise.resolve(null)), [Boolean(session)]);
  const people = useResource((api) => (session ? api.qera<PeopleResult>('GET', `/people${asked ? `?q=${encodeURIComponent(asked)}` : ''}`) : Promise.resolve(null)), [Boolean(session), asked]);
  const save = useAction(async (api, patch: Partial<ProfileSettings>) => { await api.qera('PUT', '/profile/settings', patch); return true; });
  const intro = useAction(async (api, id: string) => { await api.qera('POST', `/people/${id}/introduce`); return true; });
  const set = async (patch: Partial<ProfileSettings>) => { if (await save.run(patch)) { profile.reload(); people.reload(); } };
  if (status === 'ready' && !session) return <div className="cos-page"><Sh kick="Find My People" title="Introductions are for members." /><p><Link href="/apply">Apply for membership</Link></p></div>;
  const s = profile.data?.settings;
  return (
    <div className="cos-page">
      <Sh kick="QÉRA Social · Find My People" title="Meaningful real-world connections." />
      <div className="cos-grid two top">
        <div className="cos-card">
          <h3>Your visibility</h3>
          <p className="cos-sm muted">Only members who have opted in are suggested, and only to others who have opted in. Your contact details stay private until you both agree.</p>
          {s ? <>
            <Toggle label="Suggest me for introductions" on={s.socialOptIn} onChange={(v) => void set({ socialOptIn: v })} />
            <Toggle label="Show my company" on={s.socialShowCompany} onChange={(v) => void set({ socialShowCompany: v })} />
            <form className="cos-form" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); void set({ socialInterests: String(f.get('i')).split(',').map((x) => x.trim()).filter((x) => x.length >= 2).slice(0, 12), socialObjective: String(f.get('o') ?? '') }); }}>
              <label className="cos-field">My interests, separated by commas<input name="i" defaultValue={s.socialInterests.join(', ')} placeholder="Tennis, climate tech, wine" /></label>
              <label className="cos-field">What I am looking for<input name="o" defaultValue={s.socialObjective} maxLength={200} placeholder="Meet angel investors; a weekend tennis partner" /></label>
              <button className="btn small" disabled={save.pending}>Save</button>
            </form>
          </> : null}
          <ActionError error={save.error} />
        </div>
        <div className="cos-stack">
          <form className="cos-ask inline" onSubmit={(e) => { e.preventDefault(); setAsked(q.trim()); }}>
            <label className="vh" htmlFor="ppl">Who would you like to meet?</label>
            <input id="ppl" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find me a tennis partner for Saturday" maxLength={100} />
            <button className="go"><span className="gt">Find</span></button>
          </form>
          <ResourceView resource={people}>{(r) => r ? (
            <>
              {r.matches.map((m) => (
                <article key={m.memberId} className="cos-card">
                  <div className="cos-row top"><div className="cos-avatar" aria-hidden="true">{m.initials}</div><div className="cos-stack tight"><h4>{m.name}</h4>{m.role ? <span className="cos-sm muted">{m.role}</span> : null}{m.reasons.map((x) => <span key={x} className="cos-sm">{x}</span>)}</div></div>
                  {m.requested ? <p><Status s="awaiting_partner" label={`Introduction requested · ${m.name.split(' ')[0]} decides`} /></p> : <div className="cos-row"><button type="button" className="btn green small" disabled={intro.pending} onClick={async () => { if (await intro.run(m.memberId)) people.reload(); }}>Request an introduction</button></div>}
                </article>
              ))}
              {r.note ? <p className="cos-note">{r.note}</p> : null}
              <ActionError error={intro.error} />
              {r.groups.length ? <><h3>Where you could meet them</h3><div className="cos-grid three">{r.groups.map((c) => <Card key={c.id} card={c} />)}</div></> : null}
            </>
          ) : null}</ResourceView>
        </div>
      </div>
    </div>
  );
}

function Toggle({ label, on, onChange }: { label: string; on: boolean; onChange: (v: boolean) => void }) {
  return <div className="cos-row spread"><span>{label}</span><button type="button" className="cos-switch" role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)} /></div>;
}
