'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useApi, useMarket, usePermission, useResource, useSession } from '@quintara/app-core';
import { cityScenes, DIVISION_SCENE, sceneFor } from '@quintara/design-tokens';
import type { Scene as SceneName } from '@quintara/design-tokens';
import { formatDateTime, formatMoney } from '@quintara/domain';
import type { Booking, Experience, HomeCollection, HomeSlide, Product, UpcomingCity } from '@quintara/domain';
import { ExperienceCard } from '@/components/experience';
import { Photo } from '@/components/media';
import { Scene } from '@/components/scene';
import { Loading } from '@/components/states';
import { useSection } from '@/components/section-copy';

/** The home page: a cinematic welcome, then QÉRA's briefing (members), the season's experiences and each part of the house. */
export default function HomePage() {
  const { status } = useSession();
  const isMember = usePermission('directory.view');
  if (status === 'loading') return <Loading />;
  return <Home isMember={isMember} />;
}

const LIVE = new Set(['confirmed', 'applied', 'waitlisted', 'awaiting_payment']);

function Home({ isMember }: { isMember: boolean }) {
  const { session, guest } = useSession();
  const home = useResource(async (api) => {
    const [experiences, bookings, notifications, products, collections, upcoming] = await Promise.all([
      api.listExperiences(),
      isMember ? api.listBookings() : Promise.resolve([] as Booking[]),
      isMember ? api.listNotifications() : Promise.resolve([]),
      api.listProducts().catch(() => [] as Product[]),
      api.listHomeCollections().catch(() => [] as HomeCollection[]),
      api.listUpcomingCities().catch(() => [] as UpcomingCity[]),
    ]);
    return { experiences, bookings, notifications, products, collections, upcoming };
  }, [isMember]);
  const data = home.data;
  const live = (data?.bookings ?? []).filter((b) => LIVE.has(b.status));
  const booked = new Set(live.map((b) => b.experienceId));
  const statusOf = new Map(live.map((b) => [b.experienceId, b.status] as const));
  const experiences = data?.experiences ?? [];
  // Invitations first, then what the member has not booked; visitors see what is open to them.
  const chosen = isMember
    ? [...experiences.filter((e) => e.invited && !booked.has(e.id)), ...experiences.filter((e) => !e.invited && !booked.has(e.id)), ...experiences.filter((e) => booked.has(e.id))]
    : experiences;

  return (
    <div className="view">
      <Welcome isMember={isMember} firstName={session?.fullName.split(' ')[0] ?? guest?.fullName.split(' ')[0]} />
      {isMember && data ? <Briefing bookings={live} invitations={experiences.filter((e) => e.invited && !booked.has(e.id))} unread={data.notifications.filter((n) => !n.readAt).length} /> : null}
      {chosen.length ? <Season list={chosen.slice(0, 8)} isMember={isMember} statusOf={statusOf} /> : null}
      {data?.collections.length ? <Curated collections={data.collections} /> : experiences.length ? <Collections experiences={experiences} /> : null}
      <Divisions isMember={isMember} />
      {data && data.products.length ? <MaisonEdit products={data.products} /> : null}
      <Cities upcoming={data?.upcoming ?? []} signedIn={Boolean(session || guest)} />
      {!isMember ? <Invitation hasAccount={Boolean(session || guest)} /> : null}
    </div>
  );
}

/* ---------- The welcome: photographs and films taking turns behind the headline ---------- */

type Slide = { id: string; kind: 'image' | 'video'; src: string; caption: string; scene?: SceneName };

function Welcome({ isMember, firstName }: { isMember: boolean; firstName?: string }) {
  const words = useSection('home');
  const { market } = useMarket();
  const uploaded = useResource((api) => api.listHomeSlides());
  // Slides added in the console come first; until there are some, the city's own photographs.
  const own: Slide[] = (uploaded.data ?? []).map((s: HomeSlide) => ({ ...s }));
  const slides: Slide[] = own.length ? own : cityScenes(market?.slug).map((scene) => ({ id: scene, kind: 'image' as const, src: '', caption: market?.name ?? '', scene }));
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (slides.length < 2 || paused) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const timer = window.setInterval(() => setIndex((current) => (current + 1) % slides.length), 7000);
    return () => window.clearInterval(timer);
  }, [slides.length, paused]);
  const at = index % slides.length;
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const current = slides[at]!;

  return (
    <section className="hero-full bleed top-hero" aria-label="Welcome" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}>
      <figure className="slides" aria-hidden={own.length ? undefined : 'true'}>
        {slides.map((s, i) => (
          <div key={s.id} className={`slide${i === at ? ' on' : ''}`}>
            {s.scene ? <Scene name={s.scene} sizes="100vw" eager={i === 0} />
              : s.kind === 'image' ? <Photo path={s.src} alt={s.caption} eager={i === 0} sizes="100vw" />
                : i === at ? <video src={s.src} aria-label={s.caption || 'Film'} autoPlay muted loop playsInline /> : null}
          </div>
        ))}
      </figure>
      <div className="hero-copy">
        {firstName ? <p className="kick">{greeting}, {firstName}</p> : null}
        <h1 className={words.summary.length > 60 ? 'long' : undefined}>{words.summary}</h1>
        <p className="lede">{words.description}</p>
        {isMember ? <HomeSearch /> : (
          <div className="row ctas">
            <Link className="btn" href="/apply">Apply for membership</Link>
            <Link className="btn quiet" href="/experiences">See experiences</Link>
          </div>
        )}
      </div>
      <div className="hero-caption">
        <p>{current.caption || market?.name}</p>
        {slides.length > 1 ? (
          <div className="hero-dots">
            {slides.map((s, i) => <button key={s.id} type="button" aria-label={`Show photograph ${i + 1} of ${slides.length}`} aria-pressed={i === at} onClick={() => setIndex(i)} />)}
          </div>
        ) : null}
      </div>
    </section>
  );
}

/** What and when, then to the experiences or to search. */
function HomeSearch() {
  const router = useRouter();
  const [what, setWhat] = useState('');
  const [when, setWhen] = useState('');
  const months = [0, 1, 2].map((ahead) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + ahead); return d; });
  const key = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  return (
    <form className="search-bar" role="search" onSubmit={(event) => {
      event.preventDefault();
      const text = what.trim();
      router.push(text ? `/search?q=${encodeURIComponent(text)}` : `/experiences${when ? `?month=${when}` : ''}`);
    }}>
      <label className="f">What<input value={what} maxLength={80} onChange={(event) => setWhat(event.target.value)} placeholder="Dinner, a retreat, a person…" /></label>
      <label className="f">When
        <select value={when} onChange={(event) => setWhen(event.target.value)}>
          <option value="">Any time</option>
          {months.map((d) => <option key={key(d)} value={key(d)}>{d.toLocaleDateString('en-ZA', { month: 'long', year: 'numeric' })}</option>)}
        </select>
      </label>
      <button className="go" aria-label="Search"><svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.6"><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.2-4.2" /></svg></button>
    </form>
  );
}

/* ---------- Members: QÉRA's briefing ---------- */

function Briefing({ bookings, invitations, unread }: { bookings: Booking[]; invitations: Experience[]; unread: number }) {
  const upcoming = [...bookings].filter((b) => Date.parse(b.startsAt) >= Date.now() - 3_600_000).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const next = upcoming[0];
  const when = next ? formatDateTime(next.startsAt, next.timezone) : null;
  const notes = [
    invitations.length ? `${invitations.length} invitation${invitations.length > 1 ? 's' : ''} waiting for your answer` : '',
    unread ? `${unread} unread notification${unread > 1 ? 's' : ''}` : '',
  ].filter(Boolean);
  return (
    <section className="band" aria-label="Your briefing from QÉRA">
      <div className="qbrief">
        <div>
          <p className="kick">Your briefing from QÉRA</p>
          <h2>{next && when ? <>{next.experienceTitle}, {when.long}</> : 'Your calendar is open'}</h2>
          <p className="lede">{next ? `${next.seats} seat${next.seats > 1 ? 's' : ''}, ${when!.time}.` : 'Nothing is booked yet.'}{notes.length ? ` You have ${notes.join(' and ')}.` : ''}</p>
          <div className="row" style={{ marginTop: 24 }}><Link className="btn" href="/qera">Ask QÉRA</Link><Link className="btn quiet" href="/bookings">Your bookings</Link></div>
        </div>
        <ol className="tl" aria-label="Coming up">
          {upcoming.slice(0, 3).map((b) => { const w = formatDateTime(b.startsAt, b.timezone); return <li key={b.id}><time dateTime={b.startsAt}>{w.long} · {w.time}</time><p>{b.experienceTitle}, {b.seats} seat{b.seats > 1 ? 's' : ''}.</p></li>; })}
          {invitations.slice(0, 2).map((e) => <li key={e.id}><b>Invitation</b><p><Link href={`/experiences/${e.id}`}>{e.title}</Link></p></li>)}
          {!upcoming.length && !invitations.length ? <li><b>In hand</b><p>Ask QÉRA for a table, a car or a plan for the weekend.</p></li> : null}
        </ol>
      </div>
    </section>
  );
}

/* ---------- The season ---------- */

function Season({ list, isMember, statusOf }: { list: Experience[]; isMember: boolean; statusOf: Map<string, Booking['status']> }) {
  const guests = useSection('experiences_guests');
  const intro = useSection('experiences');
  return (
    <section className="band" aria-labelledby="season-title">
      <div className="sec-h">
        <div><p className="kick">{isMember ? 'Chosen for you' : guests.summary}</p><h2 id="season-title">{isMember ? 'This season' : intro.summary}</h2><p className="muted">{isMember ? 'Invitations first, then what you have not booked.' : guests.description}</p></div>
        <Link className="btn quiet small" href="/experiences">All experiences →</Link>
      </div>
      <div className="rail">
        {list.map((e) => <ExperienceCard key={e.id} experience={e} member={isMember} status={statusOf.get(e.id)} why={e.invited ? 'You hold an invitation' : undefined} />)}
      </div>
    </section>
  );
}

/** Collections curated by the house in the console: each opens the experiences of one type. */
function Curated({ collections }: { collections: HomeCollection[] }) {
  return (
    <section className="band" aria-labelledby="collections-title">
      <div className="sec-h"><div><p className="kick">Collections</p><h2 id="collections-title">Curated by the house</h2></div></div>
      <div className="coll">
        {collections.map((c) => (
          <Link key={c.id} className="xcard" href={c.category ? `/experiences?category=${encodeURIComponent(c.category)}` : '/experiences'}>
            <div className="ph">
              {c.src ? <Photo path={c.src} alt={c.altText} sizes="(max-width: 760px) 72vw, 33vw" /> : <Scene name={sceneFor(c.category)} sizes="(max-width: 760px) 72vw, 33vw" />}
              <div className="over"><h3>{c.title}</h3>{c.subtitle ? <p>{c.subtitle}</p> : null}</div>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}

/** Without curated collections: the calendar by type of experience, a card each for the three largest. */
function Collections({ experiences }: { experiences: Experience[] }) {
  const counts = new Map<string, number>();
  for (const e of experiences) counts.set(e.category, (counts.get(e.category) ?? 0) + 1);
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 3);
  if (top.length < 2) return null;
  return (
    <section className="band" aria-labelledby="collections-title">
      <div className="sec-h"><div><p className="kick">Collections</p><h2 id="collections-title">Curated by the house</h2></div></div>
      <div className="coll">
        {top.map(([category, count]) => (
          <Link key={category} className="xcard" href={`/experiences?category=${encodeURIComponent(category)}`}>
            <div className="ph">
              <Scene name={sceneFor(category)} sizes="(max-width: 760px) 72vw, 33vw" />
              <div className="over"><h3>{category}</h3><p>{count} experience{count > 1 ? 's' : ''}</p></div>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}

/* ---------- The house: Lifestyle, The Club, Quintara TV ---------- */

function Divisions({ isMember }: { isMember: boolean }) {
  const life = useSection('lifestyle');
  const club = useSection('club');
  const tv = useSection('tv');
  const concierge = useSection('concierge');
  return (
    <>
      <section className="bleed zone-green band" aria-labelledby="lifestyle-title">
        <div className="zone-inner split-ed">
          <div className="ph"><Scene name={DIVISION_SCENE.lifestyle} sizes="(max-width: 760px) 100vw, 50vw" /></div>
          <div>
            <p className="kick">Lifestyle and Concierge</p>
            <h2 id="lifestyle-title">The city, arranged.</h2>
            <p className="lede" style={{ marginTop: 14 }}>{life.description} {isMember ? concierge.summary + '.' : ''}</p>
            <div className="row" style={{ marginTop: 24 }}>
              <Link className="btn" href="/lifestyle">Partners and services</Link>
              <Link className="btn quiet" href={isMember ? '/concierge' : '/lifestyle#curator'}>{isMember ? 'Concierge' : 'Lifestyle Curator'}</Link>
            </div>
          </div>
        </div>
      </section>
      {isMember ? <PeopleWorthMeeting /> : (
      <section className="band" aria-labelledby="club-title">
        <div className="split-ed rev">
          <div className="ph"><Scene name={DIVISION_SCENE.club} sizes="(max-width: 760px) 100vw, 50vw" /></div>
          <div>
            <p className="kick">The Club</p>
            <h2 id="club-title">A house of remarkable people.</h2>
            <p className="lede" style={{ marginTop: 14 }}>{club.summary}. {club.description}</p>
            <div className="row" style={{ marginTop: 24 }}>
              {isMember ? <><Link className="btn" href="/members">Members</Link><Link className="btn quiet" href="/business">Business</Link></> : <Link className="btn" href="/apply">Apply for membership</Link>}
            </div>
          </div>
        </div>
      </section>
      )}
      <section className="bleed zone-dark band" aria-labelledby="tv-title">
        <div className="zone-inner split-ed">
          <div className="ph"><Scene name={DIVISION_SCENE.media} sizes="(max-width: 760px) 100vw, 50vw" /></div>
          <div>
            <p className="kick">Media</p>
            <h2 id="tv-title">{tv.title}</h2>
            <p className="lede" style={{ marginTop: 14 }}>{tv.description}</p>
            <div className="row" style={{ marginTop: 24 }}><Link className="btn" href="/tv">Watch Quintara TV</Link></div>
          </div>
        </div>
      </section>
    </>
  );
}

/** Maison Quintara: the latest pieces with their own photographs. */
function MaisonEdit({ products }: { products: Product[] }) {
  const words = useSection('boutique');
  return (
    <section className="band" aria-labelledby="maison-title">
      <div className="sec-h">
        <div><p className="kick">Fashion</p><h2 id="maison-title">{words.title}</h2><p className="muted">{words.description}</p></div>
        <Link className="btn quiet small" href="/boutique">Shop the edit →</Link>
      </div>
      <div className="grid four">
        {products.slice(0, 4).map((p) => (
          <Link key={p.id} className="prod" href="/boutique">
            <div className="ph">
              {p.imagePath ? <Photo path={p.imagePath} alt={p.title} sizes="(max-width: 760px) 50vw, 25vw" /> : <div className={`portrait tone-${p.title.length % 6}`} style={{ width: '100%', height: '100%', display: 'grid', placeItems: 'center', fontFamily: 'var(--display)', fontSize: '2.6rem', color: 'rgba(244,240,230,.85)' }} aria-hidden="true">{p.maker.slice(0, 1) || 'Q'}</div>}
            </div>
            <div className="by">{p.maker}</div>
            <div className="t">{p.title}</div>
            <div className="p">{formatMoney(p.priceMinor, p.currency)}{p.publicPriceMinor ? <s>{formatMoney(p.publicPriceMinor, p.currency)}</s> : null}</div>
          </Link>
        ))}
      </div>
    </section>
  );
}

/** The cities Quintara is open in; choosing one switches the app to it. */
function Cities({ upcoming, signedIn }: { upcoming: UpcomingCity[]; signedIn: boolean }) {
  const { markets, market, setMarket } = useMarket();
  if (markets.length < 2 && !upcoming.length) return null;
  return (
    <section className="band" aria-labelledby="cities-title">
      <div className="sec-h"><div><p className="kick">Quintara cities</p><h2 id="cities-title">One membership. Every city.</h2></div></div>
      <div className="coll">
        {markets.map((m) => (
          <button key={m.id} type="button" className="xcard" style={{ background: 'none', border: 0, padding: 0, textAlign: 'left', cursor: 'pointer' }} aria-pressed={market?.id === m.id} onClick={() => { setMarket(m.slug); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>
            <div className="ph">
              <Scene name={cityScenes(m.slug)[0]!} sizes="(max-width: 760px) 72vw, 33vw" />
              <div className="over"><h3>{m.name}</h3><p>{market?.id === m.id ? 'You are here' : 'Show this city'}</p></div>
            </div>
          </button>
        ))}
      </div>
      {upcoming.length ? <OpeningNext initial={upcoming} signedIn={signedIn} /> : null}
    </section>
  );
}

/** The cities Quintara opens next. Signed in, anyone can ask to hear when one opens; asking again withdraws it. */
function OpeningNext({ initial, signedIn }: { initial: UpcomingCity[]; signedIn: boolean }) {
  const api = useApi();
  const [cities, setCities] = useState(initial);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  useEffect(() => setCities(initial), [initial]);
  const toggle = async (c: UpcomingCity) => {
    setBusy(c.id); setError('');
    try { setCities(await api.setCityInterest(c.id, !c.interested)); }
    catch { setError('That did not go through. Please try again.'); }
    finally { setBusy(null); }
  };
  return (
    <div className="opening-next">
      <h3 id="opening-next-title">Opening next</h3>
      <ul>
        {cities.map((c) => (
          <li key={c.id}>
            <div><b>{c.name}</b>{c.openingLabel ? <small>{c.openingLabel}</small> : null}{c.note ? <small>{c.note}</small> : null}</div>
            {signedIn
              ? <button type="button" className={c.interested ? 'btn ghost small' : 'btn small'} aria-pressed={c.interested} disabled={busy === c.id} onClick={() => void toggle(c)}>{c.interested ? 'You will hear first' : 'Register interest'}</button>
              : <Link className="btn ghost small" href="/sign-in">Sign in to register interest</Link>}
          </li>
        ))}
      </ul>
      {error ? <p className="error" role="alert">{error}</p> : null}
    </div>
  );
}

/* ---------- Visitors and guests: two ways in ---------- */

function Invitation({ hasAccount }: { hasAccount: boolean }) {
  const guest = useSection('guest');
  const membership = useSection('membership');
  return (
    <section className="band" aria-labelledby="membership-title">
      <div className="sec-h"><div><p className="kick">Membership</p><h2 id="membership-title">Two ways into the house.</h2><p className="muted">Begin as a guest. Apply when you are ready. {membership.summary}.</p></div></div>
      <div className="tiers">
        <div className="tier">
          <p className="kick" style={{ margin: 0 }}>Visitor</p>
          <h3>Look around</h3>
          <ul className="ticks"><li>Experiences open to guests</li><li>Quintara TV</li><li>Maison Quintara</li><li>Lifestyle services</li></ul>
          <Link className="btn quiet" href="/experiences">Keep exploring</Link>
        </div>
        <div className="tier">
          <p className="kick" style={{ margin: 0 }}>Guest · free</p>
          <h3>Book and shop</h3>
          <p className="muted" style={{ margin: 0 }}>{guest.description}</p>
          <Link className={`btn${hasAccount ? ' quiet' : ''}`} href={hasAccount ? '/account' : '/join'}>{hasAccount ? 'Your account' : 'Create a guest account'}</Link>
        </div>
        <div className="tier feat">
          <p className="kick" style={{ margin: 0 }}>Member · by application</p>
          <h3>The whole house</h3>
          <ul className="ticks"><li>Every experience, at member prices</li><li>The directory, introductions and Business</li><li>Partner privileges and the concierge</li><li>QÉRA as your Chief of Staff</li></ul>
          <Link className="btn" href="/apply">Apply for membership</Link>
        </div>
      </div>
    </section>
  );
}

/** For members, as the mockup: four people worth meeting (suggestions first, then the directory), as portraits. */
function PeopleWorthMeeting() {
  const people = useResource(async (api) => {
    const suggested = await api.listSuggestions().catch(() => []);
    const chosen = suggested.map((s) => s.member);
    if (chosen.length < 4) {
      const more = await api.listMembers().catch(() => []);
      for (const m of more) if (chosen.length < 4 && !chosen.some((c) => c.id === m.id)) chosen.push(m);
    }
    return chosen.slice(0, 4);
  });
  const list = people.data ?? [];
  if (people.data && list.length === 0) return null;
  return (
    <section className="band" aria-labelledby="club-title">
      <div className="sec-h">
        <div><p className="kick">The Club</p><h2 id="club-title">People worth meeting</h2><p className="muted">Introductions are always made with both members’ permission.</p></div>
        <Link className="btn quiet small" href="/members">The Club <span aria-hidden="true">→</span></Link>
      </div>
      <div className="pgrid home-people">
        {list.map((m) => (
          <Link key={m.id} className="pcard" href={`/members/${m.id}`}>
            <span className={`portrait tone-${toneOf(m.id)}`} aria-hidden="true">{m.avatarPath ? <Photo path={m.avatarPath} sizes="(max-width: 760px) 50vw, 300px" /> : initialsOf(m.fullName)}</span>
            <h3>{m.fullName}</h3>
            <p>{[m.position, m.company].filter(Boolean).join(', ')}</p>
            <p className="home-people-meta">{[m.industry, m.city].filter(Boolean).join(' · ')}</p>
          </Link>
        ))}
      </div>
    </section>
  );
}

const toneOf = (id: string) => [...id].reduce((sum, ch) => (sum * 31 + ch.charCodeAt(0)) >>> 0, 7) % 6;
const initialsOf = (name: string) => name.split(/\s+/).map((part) => part[0]).slice(0, 2).join('').toUpperCase();
