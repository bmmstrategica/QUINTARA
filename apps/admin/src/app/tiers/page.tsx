'use client';

/**
 * Tiers, as the mockup: a card for each membership level with its status, its fee, what it is and what it includes,
 * and "Edit tier", which opens the side panel. The tier most members hold is shown first and in the house green.
 * A new price applies to applications approved from then on; fees already paid never change.
 */
import { useState } from 'react';
import type { BillingPeriod, StaffTierDetail } from '@quintara/api-client';
import { planName, RESIDENCIES, RESIDENCY_LABEL, termLabel } from '@quintara/domain';
import type { Residency } from '@quintara/domain';
import { Drawer } from '@/components/drawer';
import { Icon } from '@/components/shell';
import { Loaded, useAdmin, useLoad, useRun } from '@/lib/admin';

const PERIOD: Record<BillingPeriod, string> = { year: 'a year', month: 'a month', once: 'once', none: '' };
const PERIOD_LABEL: Record<BillingPeriod, string> = { year: 'Per year', month: 'Per month', once: 'Once', none: 'No fee' };
const amount = (minor: number, currency: string) => new Intl.NumberFormat('en-ZA', { style: 'currency', currency: currency || 'ZAR', maximumFractionDigits: 0 }).format(minor / 100).replace(/^ZAR\s?/, 'R ');

export default function TiersPage() {
  const state = useLoad((api) => api.listAllTiers());
  const [editing, setEditing] = useState<StaffTierDetail | 'new' | null>(null);
  return (
    <>
      <div className="ph">
        <div><h1>Tiers</h1><p className="lede">Membership levels and what they include. A new price applies to applications approved from then on; fees already paid never change.</p></div>
        <button className="btn" onClick={() => setEditing('new')}><Icon name="plus" />Add a tier</button>
      </div>
      <Loaded state={state}>
        {(tiers) => {
          // The tier most members hold leads, in green; then offered tiers, then retired ones.
          const featured = [...tiers].filter((t) => t.isActive).sort((a, b) => b.members - a.members)[0]?.id;
          const ordered = [...tiers].sort((a, b) => Number(b.isActive) - Number(a.isActive));
          return tiers.length === 0 ? <p className="note">No tiers yet.</p> : (
            <>
              <div className="tiers">{ordered.map((t) => (
                <article key={t.id} className={`tier${t.id === featured ? ' feat' : ''}`}>
                  <div className="tier-h"><h3>{t.name}</h3><span className={`tag ${t.isActive ? 'ok' : ''}`}>{t.isActive ? 'Open' : 'Closed'}</span></div>
                  <p className="tier-p">{t.isCharter || t.priceMinor === 0 ? 'Free' : amount(t.priceMinor, t.currency)}{!t.isCharter && t.priceMinor > 0 && PERIOD[t.billingPeriod as BillingPeriod] ? <small>{PERIOD[t.billingPeriod as BillingPeriod]}</small> : null}</p>
                  <p className="tier-d">{t.description || (t.isCharter ? 'Assigned by staff on approval: the fee of the plan applied for is waived for its term.' : t.residency && t.termMonths ? `${RESIDENCY_LABEL[t.residency as Residency]}, ${termLabel(t.termMonths)}. Chosen on the application.` : 'Add a line about this tier.')}</p>
                  <ul className="tier-b">
                    {t.benefits.map((b) => <li key={b}><Icon name="check" />{b}</li>)}
                  </ul>
                  <p className="tier-m">{t.members} {t.members === 1 ? 'member holds' : 'members hold'} it</p>
                  <button className={`btn ${t.id === featured ? 'gold' : 'ghost'} tier-e`} onClick={() => setEditing(t)}><Icon name="edit" />Edit tier</button>
                </article>
              ))}</div>
              {editing ? <TierDrawer tier={editing === 'new' ? null : editing} currency={tiers[0]?.currency ?? 'ZAR'} onClose={() => setEditing(null)} onDone={() => { setEditing(null); state.reload(); }} /> : null}
            </>
          );
        }}
      </Loaded>
      {state.data && state.data.length === 0 && editing === 'new' ? <TierDrawer tier={null} currency="ZAR" onClose={() => setEditing(null)} onDone={() => { setEditing(null); state.reload(); }} /> : null}
    </>
  );
}

/** Editing a tier, or adding one (with a residency and a term it becomes a plan applicants choose). */
function TierDrawer({ tier: t, currency, onClose, onDone }: { tier: StaffTierDetail | null; currency: string; onClose: () => void; onDone: () => void }) {
  const { api } = useAdmin();
  const { run, pending, error } = useRun();
  const [name, setName] = useState(t?.name ?? '');
  const [price, setPrice] = useState(t ? String(t.priceMinor / 100) : '0');
  const [period, setPeriod] = useState<BillingPeriod>((t?.billingPeriod as BillingPeriod) ?? 'year');
  const [description, setDescription] = useState(t?.description ?? '');
  const [benefits, setBenefits] = useState((t?.benefits ?? []).join('\n'));
  const [residency, setResidency] = useState<Residency | ''>('');
  const [months, setMonths] = useState(12);
  const plan = !t && residency !== '';
  const shownName = plan && !name.trim() ? planName(residency, months) : name;
  const priceMinor = Math.round(Number(price.replace(/[\s,]/g, '')) * 100);
  const list = benefits.split('\n').map((b) => b.trim()).filter(Boolean).slice(0, 8);
  const save = () => {
    if (!Number.isFinite(priceMinor) || priceMinor < 0) return;
    if (t && priceMinor !== t.priceMinor && !window.confirm(`Change the ${t.name} fee from ${amount(t.priceMinor, t.currency)} to ${amount(priceMinor, t.currency)}? It applies to applications approved from now on.`)) return;
    void run(() => (t
      ? api.updateTier(t.id, t.isCharter ? { name: shownName, description, benefits: list } : { name: shownName, priceMinor, billingPeriod: period, description, benefits: list })
      : api.createTier({ name: shownName, priceMinor, currency, billingPeriod: plan ? 'once' : period, residency: plan ? residency : null, termMonths: plan ? months : null, description, benefits: list })), onDone);
  };
  return (
    <Drawer kicker={t ? `${t.members} ${t.members === 1 ? 'member' : 'members'}` : 'Membership'} title={t ? t.name : 'Add a tier'} onClose={onClose} footer={<>
      {t ? <button type="button" className={t.isActive ? 'btn danger' : 'btn ghost'} disabled={pending} onClick={() => { if (!t.isActive || window.confirm(`Close ${t.name} to new members? Members who hold it keep it.`)) void run(() => api.updateTier(t.id, { isActive: !t.isActive }), onDone); }}>{t.isActive ? 'Close to new members' : 'Open again'}</button> : null}
      <span className="sp" />
      <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
      <button type="button" className="btn" disabled={pending || shownName.trim().length < 2} onClick={save}>{pending ? 'Saving' : t ? 'Save changes' : 'Add tier'}</button>
    </>}>
      {!t ? (
        <div className="form">
          <label>On the application<select value={residency} onChange={(e) => setResidency(e.target.value as Residency | '')}><option value="">No</option>{RESIDENCIES.map((r) => <option key={r} value={r}>{RESIDENCY_LABEL[r]}</option>)}</select></label>
          {plan ? <label>Term in months<input type="number" min={1} max={60} value={months} onChange={(e) => setMonths(Number(e.target.value))} /></label> : null}
        </div>
      ) : null}
      <label>Name<input value={name} placeholder={plan ? planName(residency, months) : ''} maxLength={60} onChange={(e) => setName(e.target.value)} /></label>
      {t?.isCharter ? <p className="note">Quintara Charter Members carry no fee: the fee of the plan applied for is waived for its term.</p> : (
        <div className="form">
          <label>Fee ({t?.currency ?? currency})<input inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} /></label>
          {plan ? null : <label>Billed<select value={period} onChange={(e) => setPeriod(e.target.value as BillingPeriod)}>{(Object.keys(PERIOD_LABEL) as BillingPeriod[]).map((k) => <option key={k} value={k}>{PERIOD_LABEL[k]}</option>)}</select></label>}
        </div>
      )}
      <label>What it is (one line)<input value={description} maxLength={240} onChange={(e) => setDescription(e.target.value)} placeholder="The full house, in every open city." /></label>
      <label>What it includes (one per line, up to eight)<textarea rows={5} value={benefits} onChange={(e) => setBenefits(e.target.value)} placeholder={'Members-only experiences and pricing\nThe Club and introductions\nLifestyle privileges'} /></label>
      {t ? <p className="muted small">A new price applies to applications approved from now on. Fees already paid do not change.</p> : null}
      {error ? <p className="error" role="alert">{error}</p> : null}
    </Drawer>
  );
}
