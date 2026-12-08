'use client';

import Link from 'next/link';
import { useSession } from '@quintara/app-core';
import { Scene } from '@/components/scene';
import { isEdited, useSection } from '@/components/section-copy';
import { MembershipLanding } from '@/components/membership-landing';
import { useCatalogue } from '@/components/membership-ecosystem';

/** Membership, as the mockup: the three ways to be at Quintara side by side, then how members are chosen. */
/** The page as it was, shown until management releases the new membership catalogue. */
function CurrentMembershipPage() {
  const { session, guest } = useSession();
  const membership = useSection('membership');
  const guestCopy = useSection('guest');
  return (
    <div className="membership-page">
      <p className="kick">Membership</p>
      <h1>Two ways into the house.</h1>
      <p className="lede">Begin as a guest. Apply when you’re ready. {isEdited(membership, 'membership') ? membership.description : 'Membership is by application and reviewed by the Quintara team.'}</p>
      <div className="tiers">
        <div className="tier">
          <p className="kick">Visitor</p>
          <h3>Look around</h3>
          <ul className="ticks"><li>Browse experiences and Quintara TV</li><li>Shop Maison Quintara</li><li>Ask QÉRA about Quintara, with a free guest account</li></ul>
          <Link className="btn quiet full" href="/experiences">Keep exploring</Link>
        </div>
        <div className="tier">
          <p className="kick">Guest · free</p>
          <h3>Book and shop</h3>
          <ul className="ticks"><li>Book experiences open to guests</li><li>Order from Maison, tracked to your door</li><li>QÉRA for your bookings</li><li>Services from our directory</li></ul>
          {isEdited(guestCopy, 'guest') ? <p className="muted small">{guestCopy.description}</p> : null}
          <Link className="btn quiet full" href={session || guest ? '/account' : '/join'}>{session || guest ? 'Your account' : 'Create a guest account'}</Link>
        </div>
        <div className="tier feat">
          <p className="kick">Member · by application</p>
          <h3>The whole house</h3>
          <ul className="ticks"><li>Members-only evenings, first access and member prices</li><li>The directory, introductions and Business</li><li>Concierge and your Lifestyle Curator</li><li>Partner privileges and codes</li><li>QÉRA as your Chief of Staff</li><li>Member prices at Maison Quintara</li></ul>
          <p className="small tier-note">The membership fee is shared with you on approval.</p>
          {session ? <Link className="btn full" href="/account">Your membership</Link> : <Link className="btn full" href="/apply?for=private">Apply for membership</Link>}
        </div>
      </div>
      {session || guest ? <p className="small"><Link href="/membership/mine">Your membership card, benefits and lifestyle credits</Link></p> : null}
      <section className="split-ed chosen" aria-labelledby="chosen-title">
        <div className="ph"><Scene name="lounge" sizes="(max-width: 760px) 100vw, 50vw" /></div>
        <div>
          <h2 id="chosen-title">How members are chosen</h2>
          <ol className="chosen-steps">
            <li><span>1</span>Apply in a few minutes. A member’s referral helps, but isn’t required.</li>
            <li><span>2</span>The membership committee reviews every application.</li>
            <li><span>3</span>A short conversation with the team.</li>
            <li><span>4</span>Welcome: your card, your Curator and QÉRA.</li>
          </ol>
        </div>
      </section>
    </div>
  );
}

/** Membership: the new ecosystem once released (to staff first, then everyone); until then, the page as it was. */
export default function MembershipPage() {
  const cat = useCatalogue();
  if (cat.status === 'loading') return <div className="membership-page" />;
  return cat.data?.live ? <MembershipLanding catalogue={cat.data} /> : <CurrentMembershipPage />;
}
