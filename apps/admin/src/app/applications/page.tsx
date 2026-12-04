'use client';

import { useState } from 'react';
import type { StaffApplication, StaffTier } from '@quintara/api-client';
import { APPLICATION_STATUS_LABEL, formatHandle, SOCIAL_PLATFORM_LABEL, socialProfileUrl } from '@quintara/domain';
import type { CustomQuestion } from '@quintara/domain';
import { fmtMoney, Loaded, useAdmin, useCan, useLoad, useRun } from '@/lib/admin';

const OPEN = ['submitted', 'under_review', 'interview', 'waitlisted'];

export default function ApplicationsPage() {
  const state = useLoad(async (api) => {
    const [applications, tiers, questions] = await Promise.all([api.listApplications(), api.listTiers(), api.listApplicationQuestions()]);
    return { applications, tiers, questions };
  });
  return (
    <>
      <div><h1>Applications</h1><p className="lede">Applicants are told they are on the waiting list. Approval offers the membership they applied for, or another you choose, and asks them to proceed with payment. Payment activates the membership.</p></div>
      <Loaded state={state}>
        {({ applications, tiers, questions }) =>
          applications.length === 0 ? <p className="note">No applications yet. They appear here as soon as someone applies.</p> : (
            <div className="grid">{applications.map((a) => <ApplicationCard key={a.id} application={a} tiers={tiers} questions={questions.custom} onChanged={state.reload} />)}</div>
          )}
      </Loaded>
    </>
  );
}

function ApplicationCard({ application: a, tiers, questions, onChanged }: { application: StaffApplication; tiers: StaffTier[]; questions: CustomQuestion[]; onChanged: () => void }) {
  const { api } = useAdmin();
  const { run, pending, error } = useRun();
  // The membership the applicant asked for is offered unless staff choose another.
  // Changing an approval starts from what was offered.
  const [tierId, setTierId] = useState(a.offer && tiers.some((t) => t.id === a.offer!.tierId) ? a.offer.tierId : a.requestedTier && tiers.some((t) => t.id === a.requestedTier!.id) ? a.requestedTier.id : tiers[0]?.id ?? '');
  // A discount on the fee, granted by finance when approving.
  const canDiscount = useCan('admin.finance.manage');
  const [discountKind, setDiscountKind] = useState<'none' | 'percent' | 'amount'>('none');
  const [discountValue, setDiscountValue] = useState('');
  const [discountReason, setDiscountReason] = useState('');
  const charter = tiers.find((t) => t.id === tierId)?.isCharter ?? false;
  // Charter Members: how many months of free membership. Starts at the term applied for; staff can change it.
  const [freeMonths, setFreeMonths] = useState(String(a.requestedTier?.termMonths ?? 12));
  const months = Number(freeMonths), monthsOk = Number.isInteger(months) && months >= 1 && months <= 60;
  const answers = Object.entries(a.data.answers ?? {}).filter(([, value]) => (Array.isArray(value) ? value.length : String(value).trim()));
  // An approval still awaiting payment can be changed: another tier, discount or Charter, or withdrawn.
  const [editing, setEditing] = useState(false);
  const awaitingPayment = a.status === 'payment_pending';
  const open = OPEN.includes(a.status) || (awaitingPayment && editing);
  const done = () => { setEditing(false); onChanged(); };
  const review = (status: 'under_review' | 'interview' | 'waitlisted' | 'declined') => {
    if (awaitingPayment && !window.confirm(`Withdraw the approval of ${a.data.fullName}${status === 'declined' ? ' and decline the application' : status === 'waitlisted' ? ' and put them on the waiting list' : ' and take the application back into review'}? Any payment they started is cancelled; nothing has been taken.`)) return;
    void run(() => api.reviewApplication(a.id, status), done);
  };
  return (
    <article className="panel">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div><strong style={{ fontWeight: 500 }}>{a.data.fullName}</strong><div className="muted">{a.data.position}{a.data.company ? `, ${a.data.company}` : ''}. {a.data.city}.</div></div>
        <span className={`chip ${a.status === 'active' ? 'ok' : open || a.status === 'payment_pending' ? 'gold' : ''}`}>{APPLICATION_STATUS_LABEL[a.status]}</span>
      </div>
      <div style={{ fontSize: 13 }}>
        <span className="muted">Applying for: </span>{a.requestedTier ? `${a.requestedTier.name}, ${fmtMoney(a.requestedTier.priceMinor, a.requestedTier.currency)}` : 'Not chosen'}
        {a.data.phone ? <><span className="muted">. Phone: </span><a href={`tel:${a.data.phone.replace(/[^+0-9]/g, '')}`}>{a.data.phone}</a></> : null}
      </div>
      <p className="note">{a.data.motivation}</p>
      {answers.length ? (
        <dl className="answers" style={{ fontSize: 13, margin: 0 }}>
          {answers.map(([id, value]) => <div key={id}><dt className="muted">{questions.find((q) => q.id === id)?.label ?? 'A question since removed'}</dt><dd style={{ margin: 0 }}>{Array.isArray(value) ? value.join(', ') : value}</dd></div>)}
        </dl>
      ) : null}
      <SocialHandle application={a} />
      <div className="muted" style={{ fontSize: 13 }}>
        {a.email}{a.data.referral ? `. Referral: ${a.data.referral}` : ''}{a.data.asFounder ? '. Applying as a founder' : ''}{a.data.asInvestor ? '. Asks for investor access' : ''}
        {a.offeredTierName ? `. Offered: ${a.offeredTierName}` : ''}
        {awaitingPayment && a.offer ? `, ${fmtMoney(a.offer.priceMinor - a.offer.discountMinor, a.offer.currency)} due${a.offer.discountMinor ? ` after a discount of ${fmtMoney(a.offer.discountMinor, a.offer.currency)}${a.offer.discountReason ? ` (${a.offer.discountReason})` : ''}` : ''}` : ''}
      </div>
      {error ? <p className="error" role="alert">{error}</p> : null}
      {open ? (
        <>
          <div className="row">
            {awaitingPayment ? <button className="btn ghost" disabled={pending} onClick={() => review('under_review')}>Back to review</button> : null}
            {a.status === 'submitted' ? <button className="btn" disabled={pending} onClick={() => review('under_review')}>Start review</button> : null}
            {a.status === 'under_review' ? <button className="btn ghost" disabled={pending} onClick={() => review('interview')}>Invite to interview</button> : null}
            {a.status !== 'waitlisted' ? <button className="btn ghost" disabled={pending} onClick={() => review('waitlisted')}>Waitlist</button> : null}
            <button className="btn ghost" disabled={pending} onClick={() => review('declined')}>Decline</button>
          </div>
          <div className="row">
            <select className="small" aria-label="Tier to offer" value={tierId} onChange={(event) => setTierId(event.target.value)}>
              {tiers.map((t) => <option key={t.id} value={t.id}>{t.isCharter ? `${t.name}: no fee, admitted at once` : `${t.name}, ${fmtMoney(t.priceMinor, t.currency)}${t.id === a.requestedTier?.id ? ' (applied for)' : ''}`}</option>)}
            </select>
            {charter ? (
              <label className="check" style={{ fontSize: 13 }}>Free for
                <select className="small" aria-label="Months of free membership" value={freeMonths} onChange={(event) => setFreeMonths(event.target.value)}>
                  {[...new Set([1, 3, 6, 12, 18, 24, 36, a.requestedTier?.termMonths ?? 12])].sort((x, y) => x - y).map((n) => <option key={n} value={n}>{n} month{n === 1 ? '' : 's'}{n === a.requestedTier?.termMonths ? ' (applied for)' : ''}</option>)}
                </select>
              </label>
            ) : canDiscount ? (
              <select className="small" aria-label="Discount" value={discountKind} onChange={(event) => setDiscountKind(event.target.value as typeof discountKind)}>
                <option value="none">No discount</option><option value="percent">Discount, %</option><option value="amount">Discount, amount</option>
              </select>
            ) : null}
            {!charter && discountKind !== 'none' ? <>
              <input className="small" type="number" min={1} step="1" aria-label={discountKind === 'percent' ? 'Discount percentage' : 'Discount amount'} placeholder={discountKind === 'percent' ? '%' : 'Amount'} value={discountValue} onChange={(event) => setDiscountValue(event.target.value)} style={{ width: 110 }} />
              <input className="small" aria-label="Reason for the discount" placeholder="Reason (recorded)" maxLength={200} value={discountReason} onChange={(event) => setDiscountReason(event.target.value)} />
            </> : null}
            <button className="btn" disabled={pending || !tierId || (charter && !monthsOk) || (!charter && discountKind !== 'none' && (!(Number(discountValue) > 0) || discountReason.trim().length < 3))} onClick={() => {
              const t = tiers.find((x) => x.id === tierId);
              if (charter) {
                const then = a.requestedTier ? ` After that, the membership renews as ${a.requestedTier.name}.` : '';
                if (window.confirm(`Admit ${a.data.fullName} as a Quintara Charter Member? They become a member now, with no fee for ${months} month${months === 1 ? '' : 's'}.${then}`)) void run(() => api.approveApplication(a.id, tierId, undefined, months), done);
                return;
              }
              const value = Number(discountValue);
              const discount = discountKind === 'none' ? undefined : { kind: discountKind, value: discountKind === 'amount' ? Math.round(value * 100) : value, reason: discountReason.trim() };
              const said = !discount ? '' : discountKind === 'percent' ? ` with a ${value}% discount` : ` with a discount of ${fmtMoney(discount.value, t?.currency ?? 'ZAR')}`;
              const question = awaitingPayment
                ? `Change the offer to ${a.data.fullName}: ${t?.name ?? 'this membership'}${said}? Any payment they started is cancelled and they are asked to pay the new amount.`
                : `Approve ${a.data.fullName} for ${t?.name ?? 'this membership'}${said}? They are asked to proceed with payment.`;
              if (window.confirm(question)) void run(() => api.approveApplication(a.id, tierId, discount), done);
            }}>{charter ? 'Admit as Charter Member' : awaitingPayment ? 'Save the new offer' : 'Approve'}</button>
          </div>
          {charter ? <p className="muted" style={{ fontSize: 13, margin: 0 }}>Charter Members pay no fee. The applicant is admitted at once, free for the months chosen here (the period applied for unless you change it).{a.requestedTier ? ` When it ends, the membership renews as ${a.requestedTier.name}.` : ''}</p> : null}
        </>
      ) : null}
      {awaitingPayment ? (
        <div className="row">
          <p className="muted" style={{ fontSize: 13, margin: 0 }}>{editing ? 'Choose the new decision above, or keep the offer as it is.' : 'Waiting for the applicant to pay. Until they do, the decision can be changed.'}</p>
          <button className="btn ghost" aria-expanded={editing} onClick={() => setEditing(!editing)}>{editing ? 'Keep the offer' : 'Change the decision'}</button>
        </div>
      ) : null}
    </article>
  );
}

/** The applicant's social media handle, linked to the public profile so staff can look before deciding. */
function SocialHandle({ application: a }: { application: StaffApplication }) {
  const platform = a.data.socialPlatform ?? 'instagram', handle = a.data.socialHandle ?? '';
  if (!handle) return <div className="muted" style={{ fontSize: 13 }}>Social media: not given</div>;
  const url = socialProfileUrl(platform, handle);
  return (
    <div style={{ fontSize: 13 }}>
      <span className="muted">{SOCIAL_PLATFORM_LABEL[platform] ?? 'Social media'}: </span>
      {url ? <a href={url} target="_blank" rel="noopener noreferrer nofollow">{formatHandle(handle)}</a> : formatHandle(handle)}
    </div>
  );
}
