'use client';

/** The Personal Lifestyle Profile: what QÉRA knows, and only what the member allows. Plus connections, plans and privacy. */
import Link from 'next/link';
import { useState } from 'react';
import { useAction, useResource, useSession } from '@quintara/app-core';
import { formatMoney, MEMORY_KINDS } from '@quintara/domain';
import type { LifestyleProfile, MemoryKind, QeraActivityItem } from '@quintara/domain';
import { Ic, Sh, Sheet, Status } from '@/components/cos';
import { ActionError, ResourceView } from '@/components/states';
import { GoogleConnect, useQeraFeatures } from '@/components/qera-launch';

const KIND_LABEL: Record<MemoryKind, string> = { dietary: 'Dining and dietary needs', likes: 'Tastes and interests', favourite: 'A favourite', date: 'An important date', person: 'Someone who matters', note: 'A note' };

export default function ProfilePage() {
  const { session } = useSession();
  const profile = useResource((api) => api.qera<LifestyleProfile>('GET', '/profile'));
  const save = useAction(async (api, patch: unknown) => { await api.qera('PUT', '/profile/settings', patch); return true; });
  const use = useAction(async (api, id: string, inUse: boolean) => { await api.qera('PATCH', `/profile/items/${id}`, { inUse }); return true; });
  const del = useAction(async (api, id: string) => { await api.deleteQeraMemory(id); return true; });
  const add = useAction(async (api, body: { kind: MemoryKind; label: string; detail: string; date?: string }) => { await api.addQeraMemory(body as never); return true; });
  const clear = useAction(async (api) => { await api.clearQeraMemory(); return true; });
  const [log, setLog] = useState(false);
  const { data: mine, on } = useQeraFeatures();
  const reload = () => profile.reload();
  return (
    <div className="cos-page">
      <ResourceView resource={profile}>{(p) => {
        const groups = [...new Set(p.items.map((i) => i.group))];
        return (
          <>
            <Sh kick="Your Personal Lifestyle Profile" title="What QÉRA knows, and only what you allow.">
              <div className="cos-row"><span className="cos-sm">Use my profile for recommendations</span><button type="button" className="cos-switch" role="switch" aria-checked={!p.settings.personalisationPaused} aria-label="Use my profile for recommendations" onClick={async () => { if (await save.run({ personalisationPaused: !p.settings.personalisationPaused })) reload(); }} /></div>
            </Sh>
            {p.settings.personalisationPaused ? <div className="cos-banner"><Ic name="pause" size={18} /><span>Personalisation is paused. QÉRA answers as it would for anyone. Your profile is kept until you delete it.</span></div> : null}
            <ActionError error={save.error ?? use.error ?? del.error ?? add.error ?? clear.error} />

            {session && p.suggestions.length ? (
              <section><h3>Suggestions awaiting your OK</h3>
                <div className="cos-list">{p.suggestions.map((s) => (
                  <div className="cos-li" key={s.label}><div className="t"><b>{s.label}</b><span>{s.reason} Kept only if you agree.</span></div>
                    <button type="button" className="btn green small" disabled={add.pending} onClick={async () => { if (await add.run({ kind: s.kind as MemoryKind, label: s.label, detail: '' })) reload(); }}>Yes</button></div>
                ))}</div>
              </section>
            ) : null}

            {session ? (
              <>
                <div className="cos-grid two">
                  {groups.map((g) => (
                    <div key={g} className="cos-card">
                      <h4>{g}</h4>
                      {p.items.filter((i) => i.group === g).map((i) => (
                        <div key={i.id} className="cos-row spread cos-item">
                          <div className="cos-stack tight"><span>{i.label}{i.date ? ` · ${new Date(`${i.date}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}` : ''}</span>{i.detail ? <span className="cos-sm muted">{i.detail}</span> : null}{i.sensitive ? <span className="cos-sm accent">Sensitive · kept with your consent, shared with a partner only when you approve a booking</span> : null}</div>
                          <div className="cos-row"><button type="button" className="cos-switch" role="switch" aria-checked={i.inUse} aria-label={`Use: ${i.label}`} onClick={async () => { if (await use.run(i.id, !i.inUse)) reload(); }} /><button type="button" className="cos-link" onClick={async () => { if (await del.run(i.id)) reload(); }}>Delete</button></div>
                        </div>
                      ))}
                    </div>
                  ))}
                  <form className="cos-card" onSubmit={async (e) => { e.preventDefault(); const f = new FormData(e.currentTarget); const form = e.currentTarget; if (await add.run({ kind: String(f.get('kind')) as MemoryKind, label: String(f.get('label')), detail: String(f.get('detail') ?? ''), ...(f.get('date') ? { date: String(f.get('date')) } : {}) })) { form.reset(); reload(); } }}>
                    <h4>Tell QÉRA something</h4>
                    <label className="cos-field">What kind<select name="kind" defaultValue="likes">{MEMORY_KINDS.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}</select></label>
                    <label className="cos-field">What<input name="label" required maxLength={120} placeholder="Pescatarian; Franschhoek; Mother’s birthday" /></label>
                    <label className="cos-field">Details (optional)<input name="detail" maxLength={300} /></label>
                    <label className="cos-field">Date (for important dates)<input type="date" name="date" /></label>
                    <button className="btn small" disabled={add.pending}>Add to my profile</button>
                  </form>
                </div>
                <p className="cos-sm muted">Dietary needs are treated as sensitive. Collected only when you tell QÉRA, and used only as you allow.</p>
              </>
            ) : null}

            <section id="connections">
              <Sh title="Connected accounts"><p>Connect only what you want QÉRA to use. You can disconnect at any time.</p></Sh>
              <div className="cos-list">
                {on('agenda') || on('communications') ? <GoogleConnect /> : null}
                {session ? <>
                  <div className="cos-li"><div className="t"><b>Your calendar (Google, Apple or Outlook)</b><span>Meetings in your briefing and Plan my day, by its private address</span></div><Link className="cos-link" href="/qera/calendar">Manage</Link></div>
                  {on('whatsapp') ? <div className="cos-li"><div className="t"><b>WhatsApp</b><span>Speak with QÉRA on WhatsApp</span></div><Link className="cos-link" href="/qera/whatsapp">Manage</Link></div> : null}
                </> : null}
                <div className="cos-li"><div className="t"><b>Voice</b><span>Only while the voice window is open; nothing is recorded or kept</span></div><Status s="confirmed" label="In your browser" /></div>
              </div>
            </section>

            <section>
              <Sh title="QÉRA plans"><p>{mine ? `You have ${mine.planName}${mine.member ? ', with your Quintara membership' : ''}.` : ''}</p></Sh>
              {p.plans.some((x) => x.status !== 'active') ? <div className="cos-banner"><Ic name="shield" size={18} /><span><b>QÉRA Plus and Executive open for subscription soon.</b> Until then nothing is charged: Essential is free for everyone, and Plus and Executive come with Quintara memberships.</span></div> : null}
              <div className="cos-grid">
                {p.plans.map((x) => (
                  <div key={x.key} className={`cos-plan tier-${x.key}${p.myPlan === x.key ? ' cur' : ''}`}>
                    <span className="cos-plan-mark" aria-hidden="true" />
                    <span className="eyebrow">{x.name}</span>
                    <span className="amt">{x.priceMinor === null ? 'Custom' : x.priceMinor === 0 ? 'Free' : formatMoney(x.priceMinor, 'ZAR')}</span>
                    <span className="cos-sm muted">{x.priceMinor === null ? 'for companies' : x.priceMinor === 0 ? 'for everyone' : `a ${x.period}`}{x.includedWith ? ` · with ${x.includedWith}` : ''}</span>
                    <ul>{x.features.map((f) => <li key={f}>{f}</li>)}</ul>
                    {p.myPlan === x.key ? <Status s="confirmed" label="Your plan" /> : x.status !== 'active' ? <Status s="suggestion" label="Proposed" /> : null}
                  </div>
                ))}
              </div>
            </section>

            <section>
              <h3>Privacy and control</h3>
              <div className="cos-row wrap">
                <button type="button" className="btn quiet small" onClick={() => setLog(true)}><Ic name="doc" size={16} /> Everything QÉRA has done for you</button>
                {session ? <Link className="btn quiet small" href="/profile">Download my data</Link> : null}
                {session ? <button type="button" className="btn quiet small" disabled={clear.pending} onClick={async () => { if (window.confirm('Erase everything QÉRA remembers about you?') && window.confirm('Are you sure? This cannot be undone.') && (await clear.run())) reload(); }}>Delete everything QÉRA remembers</button> : null}
              </div>
              <p className="cos-sm muted">Handled under South Africa’s POPIA. QÉRA never asks for card numbers or passwords, and never shares one member’s details with another.</p>
            </section>
          </>
        );
      }}</ResourceView>
      {log ? <ActivityLog onClose={() => setLog(false)} /> : null}
    </div>
  );
}

function ActivityLog({ onClose }: { onClose: () => void }) {
  const items = useResource((api) => api.qera<QeraActivityItem[]>('GET', '/activity'));
  return (
    <Sheet title="Everything QÉRA has done for you" onClose={onClose} wide>
      <ResourceView resource={items}>{(list) => list.length ? (
        <div className="cos-list">{list.map((a) => <div className="cos-li" key={a.id}><span className="cos-sm muted" style={{ width: 120, flex: 'none' }}>{new Date(a.at).toLocaleString('en-ZA', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Africa/Johannesburg' })}</span><div className="t"><b>{a.text}</b></div></div>)}</div>
      ) : <p className="cos-note">Nothing yet. What QÉRA prepares, watches and arranges for you is listed here.</p>}</ResourceView>
    </Sheet>
  );
}
