'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useAction, useResource, useSession } from '@quintara/app-core';
import { ActionError, ResourceView } from '@/components/states';
import { TwoFactorSettings } from '@/components/two-factor';
import { MemberCard, YouHeader } from '@/components/you-header';
import { Photo } from '@/components/media';
import { initialsOf, toneOf } from '@/components/people';
import type { MemberProfile } from '@quintara/domain';

const hours = (seconds: number) => { const h = Math.floor(seconds / 3600), m = Math.floor((seconds % 3600) / 60); return h ? `${h} h ${String(m).padStart(2, '0')} min` : `${m} min`; };

/** A guest's own account: name, QÉRA time today, the way to membership, and their data. */
export default function AccountPage() {
  const router = useRouter();
  const { guest, session, status, refresh, deleteGuestAccount, signOut } = useSession();
  const [fullName, setFullName] = useState(guest?.fullName ?? '');
  // The account loads after the page first draws: fill the name in then, unless the guest has started typing.
  useEffect(() => { if (guest?.fullName) setFullName((typed) => typed || guest.fullName); }, [guest?.fullName]);
  const [confirm, setConfirm] = useState('');
  const usage = useResource((api) => (guest ? api.getQeraThread().then((t) => t.usage ?? null) : Promise.resolve(null)), [guest?.userId]);
  const rename = useAction(async (api, name: string) => { await api.updateGuestAccount({ fullName: name }); await refresh(); return true; });
  const exportData = useAction(async (api) => {
    const data = await api.exportGuestData();
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a'); a.href = url; a.download = 'quintara-guest-account.json'; a.click(); URL.revokeObjectURL(url);
    return true;
  });
  const remove = useAction(async () => { await deleteGuestAccount(); return true; });

  if (status === 'loading') return null;
  if (session) return <MemberOverview />;
  if (!guest) return <div className="state"><h2>Your account</h2><p className="lede">Sign in, or create a free guest account.</p><div className="row"><Link className="btn" href="/join">Create a guest account</Link><Link className="btn quiet" href="/sign-in">Sign in</Link></div></div>;

  return (
    <>
    <YouHeader active="overview" />
    <div className="split">
      <div className="stack">
        <p className="lede">{guest.fullName}, guest of Quintara since {new Date(guest.createdAt).toLocaleDateString('en-ZA', { day: 'numeric', month: 'long', year: 'numeric' })}.</p>
        <p className="muted">{guest.email}</p>
        <section className="panel" aria-label="QÉRA today">
          <h3>QÉRA today</h3>
          <ResourceView resource={usage}>
            {(u) => (u ? <p>{u.exhausted ? 'You have used today’s five hours.' : `${hours(u.usedSeconds)} used, ${hours(u.limitSeconds - u.usedSeconds)} left.`} <Link href="/qera">Open QÉRA</Link></p> : null)}
          </ResourceView>
        </section>
        <section className="panel" aria-label="Membership">
          <h3>Membership</h3>
          <p>Members book signature experiences, meet one another through Quintara, use partner privileges, and talk to QÉRA without a daily limit.</p>
          <Link className="btn" href="/apply">Apply for membership</Link>
        </section>
      </div>
      <div className="stack">
        <form className="stack" onSubmit={async (event) => { event.preventDefault(); await rename.run(fullName); }}>
          <label>Full name<input value={fullName} autoComplete="name" onChange={(event) => setFullName(event.target.value)} /></label>
          <ActionError error={rename.error} />
          <div className="row"><button className="btn quiet" disabled={rename.pending || fullName.trim() === guest.fullName}>{rename.pending ? 'Saving' : 'Save name'}</button></div>
        </form>
        <TwoFactorSettings />
        <h3>Your data</h3>
        <p className="muted">Download everything Quintara holds about your guest account, or delete it. Deleting is immediate and cannot be undone.</p>
        <ActionError error={exportData.error ?? remove.error} />
        <div className="row"><button className="btn quiet" disabled={exportData.pending} onClick={() => exportData.run()}>Download my data</button><button className="btn quiet" onClick={async () => { await signOut(); router.push('/'); }}>Sign out</button></div>
        <label>Type DELETE to delete your guest account<input value={confirm} onChange={(event) => setConfirm(event.target.value)} /></label>
        <div className="row"><button className="btn quiet" disabled={confirm !== 'DELETE' || remove.pending} onClick={async () => { if (await remove.run()) router.push('/'); }}>{remove.pending ? 'Deleting' : 'Delete guest account'}</button></div>
      </div>
    </div>
    </>
  );
}

/** For members, as the mockup: the member card, how much is in each part of the account, then their profile as other members see it. */
function MemberOverview() {
  const counts = useResource(async (api) => {
    const [bookings, orders, products, introductions] = await Promise.all([
      api.listBookings().catch(() => []),
      api.listOrders().catch(() => []),
      api.listProducts().catch(() => []),
      api.listIntroductions().catch(() => []),
    ]);
    return {
      bookings: bookings.filter((b) => b.status !== 'cancelled' && b.status !== 'declined').length,
      orders: orders.length,
      saved: products.filter((p) => p.wished).length,
      introductions: introductions.length,
    };
  });
  const c = counts.data;
  const profile = useResource((api) => api.getMyProfile());
  return (
    <>
      <YouHeader active="overview" />
      <div className="you-overview">
        <MemberCard />
        <div className="kpi you-kpi">
          <Link href="/bookings"><b>{c?.bookings ?? '–'}</b><small>Bookings</small></Link>
          <Link href="/boutique#orders"><b>{c?.orders ?? '–'}</b><small>Orders</small></Link>
          <Link href="/boutique?saved=1#shop"><b>{c?.saved ?? '–'}</b><small>Saved</small></Link>
          <Link href="/business"><b>{c?.introductions ?? '–'}</b><small>Introductions</small></Link>
        </div>
      </div>
      <ResourceView resource={profile}>{(p) => <ProfileSummary profile={p} />}</ResourceView>
    </>
  );
}

/** The member's profile, as other members see it in the Club, with the way to change it. */
function ProfileSummary({ profile: p }: { profile: MemberProfile }) {
  const fields: [string, string][] = [['Industry', p.industry], ['City', p.city], ['Looking for', p.lookingFor], ['Can offer', p.canOffer]];
  const empty = !p.biography && !p.interests.length && fields.every(([, v]) => !v);
  return (
    <section className="you-profile" aria-labelledby="you-profile-title">
      <div className="you-profile-head">
        <span className={`face tone-${toneOf(p.id)}`} aria-hidden="true">{p.avatarPath ? <Photo path={p.avatarPath} sizes="88px" /> : initialsOf(p.fullName)}</span>
        <div>
          <p className="kick">Your profile</p>
          <h2 id="you-profile-title">{p.fullName}</h2>
          {p.position || p.company ? <p className="muted">{[p.position, p.company].filter(Boolean).join(', ')}</p> : null}
        </div>
        <Link className="btn quiet small" href="/profile">Edit profile</Link>
      </div>
      {empty ? <p className="muted">Your profile is empty. Add a few lines so members know who you are and what you are looking for. <Link href="/profile">Complete your profile</Link>.</p> : (
        <>
          {p.biography ? <p className="you-bio">{p.biography}</p> : null}
          <dl className="you-fields">{fields.filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
          {p.interests.length ? <div className="chips-row" aria-label="Interests">{p.interests.map((i) => <span className="tag" key={i}>{i}</span>)}</div> : null}
        </>
      )}
      <p className="muted small">This is how members see you in the Club. Contact details are never shown.</p>
    </section>
  );
}
