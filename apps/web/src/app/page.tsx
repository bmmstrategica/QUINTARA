'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useApi, useMarket, usePermission, useResource, useSession } from '@quintara/app-core';
import { cityLine, cityScenes, sceneFor } from '@quintara/design-tokens';
import type { Scene as SceneName } from '@quintara/design-tokens';
import { formatDateTime, formatMoney } from '@quintara/domain';
import { CONCIERGE_SPECIALIST } from '@quintara/domain';
import type { Booking, Experience, HomeCollection, HomeSlide, Product, TvSeries, UpcomingCity } from '@quintara/domain';
import { ExperienceCard } from '@/components/experience';
import { Icon } from '@/components/header';
import { Photo } from '@/components/media';
import { initialsOf, kindOf, toneOf } from '@/components/people';
import { Scene } from '@/components/scene';
import { Loading } from '@/components/states';
import { isEdited, useSection } from '@/components/section-copy';
import { askQeraElsewhere } from '@/components/qera-lodestar';
import { openQeraMessenger } from '@/components/qera-messenger';
import { Announcements } from '@/components/announcements';
import { QeraLanding } from '@/components/qera-landing';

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
    const [experiences, bookings, notifications, products, collections, upcoming, tv, profile] = await Promise.all([
      api.listExperiences(),
      isMember ? api.listBookings() : Promise.resolve([] as Booking[]),
      isMember ? api.listNotifications() : Promise.resolve([]),
      api.listProducts().catch(() => [] as Product[]),
      api.listHomeCollections().catch(() => [] as HomeCollection[]),
      api.listUpcomingCities().catch(() => [] as UpcomingCity[]),
      api.listTvSeries().catch(() => [] as TvSeries[]),
      isMember ? api.getMyProfile().then((p) => p.interests).catch(() => [] as string[]) : Promise.resolve([] as string[]),
    ]);
    return { experiences, bookings, notifications, products, collections, upcoming, tv, interests: profile };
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
  const upcoming = [...live].filter((b) => Date.parse(b.startsAt) >= Date.now() - 3_600_000).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const picks = Math.min(3, chosen.filter((e) => !booked.has(e.id)).length);

  return (
    <div className="view">
      <Welcome isMember={isMember} signedIn={Boolean(session || guest)} firstName={session?.fullName.split(' ')[0] ?? guest?.fullName.split(' ')[0]} next={upcoming[0]} picks={data ? picks : 0} />
      <Announcements />
      {!isMember ? <QeraLanding embedded /> : null}
      {isMember && data ? <Briefing bookings={live} invitations={experiences.filter((e) => e.invited && !booked.has(e.id))} unread={data.notifications.filter((n) => !n.readAt).length} /> : null}
      {chosen.length ? <Season list={chosen.slice(0, 3)} isMember={isMember} statusOf={statusOf} interests={data?.interests ?? []} /> : null}
      {data?.collections.length ? <Curated collections={data.collections} /> : experiences.length ? <Collections experiences={experiences} /> : null}
      <Divisions isMember={isMember} signedIn={Boolean(session || guest)} tv={data?.tv ?? []} />
      {data && data.products.length ? <MaisonEdit products={data.products} canSave={isMember} onChanged={home.reload} /> : null}
      <Cities upcoming={data?.upcoming ?? []} signedIn={Boolean(session || guest)} />
      {!isMember ? <Invitation /> : null}
    </div>
  );
}

/* ---------- The welcome: photographs and films taking turns behind the headline ---------- */

type Slide = { id: string; kind: 'image' | 'video'; src: string; caption: string; scene?: SceneName };

const NUMBER = ['no', 'one', 'two', 'three'];

function Welcome({ isMember, signedIn, firstName, next, picks }: { isMember: boolean; signedIn: boolean; firstName?: string; next?: Booking; picks: number }) {
  const words = useSection('home');
  // Staff wording from the console wins; until they write some, the mockup's.
  const edited = isEdited(words, 'home');
  const nextWhen = next ? formatDateTime(next.startsAt, next.timezone) : null;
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
        <p className="kick">{isMember || firstName ? `${greeting}, ${firstName}` : `Quintara · ${market?.name ?? 'South Africa'}`}</p>
        {isMember ? (
          <>
            <h1>Your season, considered.</h1>
            <p className="lede">{next && nextWhen ? `${next.experienceTitle} is ${nextWhen.long}. ` : ''}{picks ? `QÉRA has ${NUMBER[picks]} suggestion${picks > 1 ? 's' : ''} for your week in ${market?.name ?? 'the city'}.` : `QÉRA is keeping an eye on your week in ${market?.name ?? 'the city'}.`}</p>
          </>
        ) : edited ? (
          <>
            <h1 className={words.summary.length > 60 ? 'long' : undefined}>{words.summary}</h1>
            <p className="lede">{words.description}</p>
          </>
        ) : (
          <>
            <h1>The private house for extraordinary living.</h1>
            <p className="lede">Members’ evenings, a discreet concierge and an intelligence that knows the city. For founders, investors, creatives and executives.</p>
          </>
        )}
        <HomeSearch />
        {isMember ? null : (
          <div className="row ctas">
            <Link className="btn champ" href="/apply">Apply for membership</Link>
            <Link className="btn quiet" href={signedIn ? '/experiences' : '/join'}>{signedIn ? 'See what’s on' : 'Explore as a guest'}</Link>
          </div>
        )}
      </div>
      <div className="hero-caption">
        <p>{[current.caption || market?.name, current.scene ? cityLine(market?.slug).replace(/\.$/, '') : ''].filter(Boolean).join(' · ')}</p>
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
          <div className="row" style={{ marginTop: 24 }}><Link className="btn" href="/qera" onClick={(event) => { if (openQeraMessenger()) event.preventDefault(); }}>Ask QÉRA</Link><Link className="btn quiet" href="/bookings">Your bookings</Link></div>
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

function Season({ list, isMember, statusOf, interests }: { list: Experience[]; isMember: boolean; statusOf: Map<string, Booking['status']>; interests: string[] }) {
  const guests = useSection('experiences_guests');
  const { market } = useMarket();
  const own = isEdited(guests, 'experiences_guests');
  const likes = new Set(interests.map((i) => i.toLowerCase()));
  // Why QÉRA suggests it, from what is known: an invitation, the member's own interests, few places left, or simply new.
  const why = (e: Experience) => {
    if (e.invited) return 'You hold an invitation';
    if (statusOf.get(e.id)) return undefined;
    if (likes.has(e.category.toLowerCase())) return `Because you enjoy ${e.category.toLowerCase()}`;
    const left = e.capacity === null ? null : e.capacity - (e.seatsTaken ?? 0);
    if (left !== null && left > 0 && left < 8) return `Only ${left} place${left > 1 ? 's' : ''} left`;
    return market ? `New in ${market.name}` : undefined;
  };
  return (
    <section className="band" aria-labelledby="season-title">
      <div className="sec-h">
        <div>
          <p className="kick">{isMember ? 'Chosen for you' : own ? guests.summary : `This season in ${market?.name ?? 'the city'}`}</p>
          <h2 id="season-title">{isMember ? 'Recommended by QÉRA' : 'Experiences'}</h2>
          <p className="muted">{isMember ? 'Drawn from your interests, your diary and what members like you enjoy.' : own ? guests.description : 'Some evenings are kept for members. Many are open to guests.'}</p>
        </div>
        <Link className="btn quiet small" href="/experiences">All experiences <span aria-hidden="true">→</span></Link>
      </div>
      {/* As the mockup: three cards side by side, the whole calendar one click away. */}
      <div className="xgrid three">
        {list.map((e) => <ExperienceCard key={e.id} experience={e} member={isMember} status={statusOf.get(e.id)} why={isMember ? why(e) : undefined} />)}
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

/* ---------- The house: Lifestyle and Concierge, The Club, Quintara TV ---------- */

const ASK_IDEAS = ['A table for four on Saturday', 'Flowers to a friend tomorrow', 'A villa for New Year'];

function Divisions({ isMember, signedIn, tv }: { isMember: boolean; signedIn: boolean; tv: TvSeries[] }) {
  const club = useSection('club');
  const clubOwn = isEdited(club, 'club');
  const { markets } = useMarket();
  const [ask, setAsk] = useState('');
  const router = useRouter();
  // A sentence for QÉRA goes to the conversation; QÉRA hands what it cannot arrange to the Lifestyle Curator.
  const send = (text: string) => { const t = text.trim(); if (t) askQeraElsewhere(router, t, signedIn); };
  return (
    <>
      <section className="bleed zone-green band" aria-labelledby="lifestyle-title">
        <div className="zone-inner split-ed home-conc">
          <div>
            <p className="kick">Lifestyle and Concierge</p>
            <h2 id="lifestyle-title">Whatever the evening needs.</h2>
            <p className="lede">Tell QÉRA in a sentence. It arranges what it can with our partners, and hands the rest to {CONCIERGE_SPECIALIST.shortName}, your Lifestyle Curator.</p>
            <form className="search-bar ask-bar" onSubmit={(event) => { event.preventDefault(); send(ask); }}>
              <label className="f">Ask the Concierge<input value={ask} maxLength={300} onChange={(event) => setAsk(event.target.value)} placeholder="A driver to the airport on Monday at 6" /></label>
              <button className="go" aria-label="Ask"><span aria-hidden="true">→</span></button>
            </form>
            <div className="row ask-ideas">{ASK_IDEAS.map((idea) => <button key={idea} type="button" className="filter" onClick={() => send(idea)}>{idea}</button>)}</div>
            <p className="small home-conc-more"><Link href="/lifestyle">Partners and services</Link> · <Link href={isMember ? '/concierge' : '/lifestyle#curator'}>{isMember ? 'Concierge requests' : 'Lifestyle Curator'}</Link></p>
          </div>
          <div className="ph r43">
            <Scene name="spa" sizes="(max-width: 760px) 100vw, 50vw" />
            <div className="over"><p className="small">{CONCIERGE_SPECIALIST.shortName}</p><h3>{CONCIERGE_SPECIALIST.role}</h3></div>
          </div>
        </div>
      </section>
      {isMember ? <PeopleWorthMeeting /> : (
        <section className="band" aria-labelledby="club-title">
          <div className="sec-h">
            <div><p className="kick">The Club</p><h2 id="club-title">A house of remarkable people</h2><p className="muted">{clubOwn ? club.description : 'Founders, investors, creatives and executives. Every profile approved by Quintara.'}</p></div>
            <Link className="btn quiet small" href="/membership">The Club <span aria-hidden="true">→</span></Link>
          </div>
          <div className="split-ed">
            <div className="ph r43"><Scene name="lounge" sizes="(max-width: 760px) 100vw, 50vw" /></div>
            <div>
              <p className="lede">Members meet at the house’s evenings, in the directory and through introductions QÉRA arranges only when both sides agree. Contact details stay private until a member chooses to share them.</p>
              <div className="kpi">
                <div><b>{markets.length || 1}</b><small>{markets.length === 1 ? 'city' : 'cities'}</small></div>
                <div><b>100%</b><small>introductions by consent</small></div>
                <div><b>Every</b><small>profile approved by Quintara</small></div>
              </div>
              <Link className="btn" href="/membership" style={{ marginTop: 22 }}>What membership includes</Link>
            </div>
          </div>
        </section>
      )}
      <TvFeature series={tv} />
    </>
  );
}

/** Quintara TV: the featured film (the first series with an episode, in the order staff set), shown wide. */
function TvFeature({ series }: { series: TvSeries[] }) {
  const tv = useSection('tv');
  const featured = series.find((s) => s.episodes.length) ?? series[0];
  const first = featured?.episodes[0];
  return (
    <section className="bleed zone-dark band" aria-labelledby="tv-title">
      <div className="zone-inner">
        <div className="sec-h">
          <div><p className="kick">Quintara TV</p><h2 id="tv-title">Films from inside the club</h2>{featured ? null : <p className="muted">{tv.description}</p>}</div>
          <Link className="btn quiet small" href="/tv">Watch <span aria-hidden="true">→</span></Link>
        </div>
        {featured ? (
          <Link className="xcard tv-feature" href="/tv">
            <div className="ph r239">
              {featured.imagePath ? <Photo path={featured.imagePath} alt="" sizes="100vw" /> : <Scene name="safari" sizes="100vw" />}
              <div className="over">
                <p className="kick">Now showing</p>
                <h3>{featured.title}</h3>
                {featured.summary ? <p>{featured.summary}</p> : null}
                {first ? <span className="btn small is-static"><Icon name={first.locked ? 'lock' : 'play'} />{first.locked ? 'For members' : first.videoUrl ? 'Play' : 'Coming soon'} · {Math.max(1, Math.round(first.durationSeconds / 60))} min</span> : null}
              </div>
            </div>
          </Link>
        ) : null}
      </div>
    </section>
  );
}

/** Maison Quintara: the latest pieces with their own photographs. Members can keep them on their wishlist from here. */
function MaisonEdit({ products, canSave, onChanged }: { products: Product[]; canSave: boolean; onChanged: () => void }) {
  const words = useSection('boutique');
  const own = isEdited(words, 'boutique');
  const api = useApi();
  const [busy, setBusy] = useState<string | null>(null);
  const toggle = async (p: Product) => {
    setBusy(p.id);
    try { await api.setWishlist(p.id, !p.wished); onChanged(); } catch { /* the heart stays as it was */ } finally { setBusy(null); }
  };
  return (
    <section className="band" aria-labelledby="maison-title">
      <div className="sec-h">
        <div><p className="kick">{words.title}</p><h2 id="maison-title">The house edit</h2><p className="muted">{own ? words.description : 'Made in South Africa, chosen by the house. Couriered countrywide.'}</p></div>
        <Link className="btn quiet small" href="/boutique">Shop <span aria-hidden="true">→</span></Link>
      </div>
      <div className="grid four">
        {products.slice(0, 4).map((p) => (
          <div key={p.id} className="prod">
            <Link href="/boutique#shop">
              <div className="ph">
                {p.imagePath ? <Photo path={p.imagePath} alt={p.title} sizes="(max-width: 760px) 50vw, 25vw" /> : <div className={`portrait tone-${p.title.length % 6}`} style={{ width: '100%', height: '100%', display: 'grid', placeItems: 'center', fontFamily: 'var(--display)', fontSize: '2.6rem', color: 'rgba(244,240,230,.85)' }} aria-hidden="true">{p.maker.slice(0, 1) || 'Q'}</div>}
              </div>
              <div className="by">{p.maker}</div>
              <div className="t">{p.title}</div>
              <div className="p">{formatMoney(p.priceMinor, p.currency)}{p.publicPriceMinor ? <s>{formatMoney(p.publicPriceMinor, p.currency)}</s> : null}</div>
            </Link>
            {canSave ? (
              <button type="button" className={`heart${p.wished ? ' on' : ''}`} aria-pressed={p.wished} aria-label={p.wished ? `Remove ${p.title} from your wishlist` : `Add ${p.title} to your wishlist`} disabled={busy === p.id} onClick={() => void toggle(p)}>
                <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" fill={p.wished ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" /></svg>
              </button>
            ) : null}
          </div>
        ))}
      </div>
    </section>
  );
}

const COUNT = ['', 'One city', 'Two cities', 'Three cities', 'Four cities', 'Five cities', 'Six cities'];

/** The cities Quintara is open in; choosing one switches the app to it. */
function Cities({ upcoming, signedIn }: { upcoming: UpcomingCity[]; signedIn: boolean }) {
  const { markets, market, setMarket } = useMarket();
  if (markets.length < 2 && !upcoming.length) return null;
  return (
    <section className="band" aria-labelledby="cities-title">
      <div className="sec-h"><div><p className="kick">{COUNT[markets.length] ?? 'Quintara cities'}</p><h2 id="cities-title">One membership, wherever you are</h2><p className="muted">Your membership travels. Switch city to see what’s on.</p></div></div>
      <div className="city-cards">
        {markets.map((m) => (
          <button key={m.id} type="button" className="xcard" aria-pressed={market?.id === m.id} onClick={() => { setMarket(m.slug); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>
            <div className="ph r43">
              <Scene name={cityScenes(m.slug)[0]!} sizes="(max-width: 760px) 90vw, 30vw" />
              {market?.id === m.id ? <span className="tl"><span className="tag gold glass"><Icon name="pin" />You are here</span></span> : null}
              <div className="over"><h3>{m.name}</h3><p>{cityLine(m.slug) || (market?.id === m.id ? 'You are here' : 'Show this city')}</p></div>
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

/* ---------- Visitors and guests: membership ---------- */

function Invitation() {
  const membership = useSection('membership');
  const own = isEdited(membership, 'membership');
  return (
    <section className="bleed zone-surface band" aria-labelledby="membership-title">
      <div className="zone-inner split-ed rev">
        <div className="ph r43"><Scene name="aura" sizes="(max-width: 760px) 100vw, 50vw" /></div>
        <div>
          <p className="kick">Membership</p>
          <h2 id="membership-title">By application, for people who make things happen.</h2>
          <p className="lede">{own ? membership.description : 'Start free as a guest: book open experiences, shop Maison and meet QÉRA. Apply when you’re ready; a person reads every application.'}</p>
          <div className="row" style={{ marginTop: 22 }}>
            <Link className="btn" href="/apply">Apply</Link>
            <Link className="btn quiet" href="/membership">Compare guest and member</Link>
          </div>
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
            <p className="home-people-meta">{[kindOf(m), m.city].filter(Boolean).join(' · ')}</p>
          </Link>
        ))}
      </div>
    </section>
  );
}

