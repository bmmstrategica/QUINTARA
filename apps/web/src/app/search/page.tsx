'use client';

import Link from 'next/link';
import { Suspense, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useMarket, usePermission, useResource, useSession } from '@quintara/app-core';
import { formatMoney, SEARCH_KIND_LABEL } from '@quintara/domain';
import type { Experience, LifestyleService, Partner, Product, SearchResult, SitePhoto } from '@quintara/domain';
import { sceneFor } from '@quintara/design-tokens';
import { FilterChips } from '@/components/filter-chips';
import { experienceScene, priceLine } from '@/components/experience';
import { askQeraElsewhere } from '@/components/qera-lodestar';
import { ItemImage } from '@/components/scene';
import { Photo } from '@/components/media';
import { Icon } from '@/components/header';
import { Loading } from '@/components/states';

type Kind = SearchResult['kind'] | 'service';
const LABEL: Record<Kind, string> = { ...SEARCH_KIND_LABEL, product: 'Maison', service: 'Services' };
const ORDER: Kind[] = ['experience', 'partner', 'service', 'product', 'member', 'listing', 'episode'];
const HREF: Record<Kind, (id: string) => string> = {
  experience: (id) => `/experiences/${id}`, member: (id) => `/members/${id}`, partner: (id) => `/lifestyle/${id}`, service: (id) => `/lifestyle/services/${id}`,
  listing: () => '/business', product: () => '/boutique', episode: () => '/tv',
};
type When = '' | 'week' | 'month' | 'later';
const WHEN: Record<When, string> = { '': 'Any time', week: 'This week', month: 'This month', later: 'Later' };

/** One row of results: what it is, its name, a line, and on the right the price or the benefit. */
interface Row { kind: Kind; id: string; title: string; detail: string; aside?: string; photos?: SitePhoto[]; imagePath?: string | null; scene?: ReturnType<typeof sceneFor>; startsAt?: string | null }

export default function SearchPage() {
  return <Suspense fallback={<Loading />}><Search /></Suspense>;
}

const day = (iso: string) => new Date(iso).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short' });
const words = (text: string) => text.toLowerCase().split(/\s+/).filter(Boolean);
const matches = (q: string, ...fields: (string | null | undefined)[]) => { const hay = fields.join(' ').toLowerCase(); return words(q).every((w) => hay.includes(w)); };

/**
 * Search, as the mockup's Explore: one bar (what, when, where), the kinds as chips, QÉRA for anything vaguer, then the
 * results with their photographs and prices. With nothing typed it shows what is on in the city. ?q= fills the box.
 */
function Search() {
  const params = useSearchParams();
  const router = useRouter();
  const { session, guest } = useSession();
  const isMember = usePermission('privileges.use');
  const { market, markets, setMarket } = useMarket();
  const [text, setText] = useState(params.get('q') ?? '');
  const [query, setQuery] = useState(text.trim());
  const [kind, setKind] = useState<Kind | ''>('');
  const [when, setWhen] = useState<When>('');
  useEffect(() => { const timer = setTimeout(() => setQuery(text.trim()), 300); return () => clearTimeout(timer); }, [text]);
  const ready = query.length >= 2;
  const city = market?.name ?? 'the city';

  // The catalogue gives each result its photograph and price; search itself reaches members, listings and episodes too.
  const catalogue = useResource(async (api) => {
    const [experiences, services, products, partners] = await Promise.all([
      api.listExperiences(), api.listLifestyleServices(), api.listProducts().catch(() => [] as Product[]),
      isMember ? api.listPartners() : Promise.resolve([] as Partner[]),
    ]);
    return { experiences, services, products, partners };
  }, [isMember, market?.slug, Boolean(session || guest)]);
  const found = useResource((api) => (ready ? api.search(query) : Promise.resolve([] as SearchResult[])), [query, ready, market?.slug]);

  const rows = useMemo<Row[]>(() => {
    const c = catalogue.data;
    if (!c) return [];
    const exp = (e: Experience): Row => ({ kind: 'experience', id: e.id, title: e.title, detail: [e.startsAt ? day(e.startsAt) : null, e.venueName || e.area].filter(Boolean).join(' · '), aside: e.priceMinor === 0 ? 'Complimentary' : priceLine(e, isMember), photos: e.photos, scene: experienceScene(e), startsAt: e.startsAt });
    const partner = (p: Partner): Row => ({ kind: 'partner', id: p.id, title: p.name, detail: [p.category, p.area].filter(Boolean).join(' · '), aside: p.privileges.some((v) => v.available) || p.offer ? 'Member benefit' : undefined, photos: p.photos, scene: sceneFor(`${p.category} ${p.name}`, p.id) });
    const service = (s: LifestyleService): Row => ({ kind: 'service', id: s.id, title: s.name, detail: [s.category, s.area].filter(Boolean).join(' · '), aside: s.offer ? 'Member benefit' : undefined, photos: s.photos, scene: sceneFor(`${s.category} ${s.name}`, s.id) });
    const product = (p: Product): Row => ({ kind: 'product', id: p.id, title: p.title, detail: p.maker, aside: formatMoney(p.priceMinor, p.currency), imagePath: p.imagePath, scene: sceneFor(`${p.category} ${p.title}`, p.id) });
    if (!ready) return [...c.experiences.map(exp), ...c.partners.map(partner), ...c.services.map(service), ...c.products.map(product)];
    // The search's own results, in its order, filled in from the catalogue where it can be; services are matched here.
    const byId = new Map<string, Row>([...c.experiences.map(exp), ...c.partners.map(partner), ...c.products.map(product)].map((r) => [`${r.kind}:${r.id}`, r]));
    const searched = (found.data ?? []).map((r): Row => byId.get(`${r.kind}:${r.id}`) ?? { kind: r.kind, id: r.id, title: r.title, detail: r.detail, scene: sceneFor(`${r.kind} ${r.title}`, r.id) });
    const services = c.services.filter((s) => matches(query, s.name, s.category, s.area, s.summary)).map(service);
    return [...searched, ...services].sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
  }, [catalogue.data, found.data, ready, query, isMember]);

  // When narrows the experiences; everything else is not tied to a date.
  const inWindow = (r: Row) => {
    if (!when || r.kind !== 'experience') return true;
    if (!r.startsAt) return when === 'later';
    const days = (new Date(r.startsAt).getTime() - Date.now()) / 86_400_000;
    return when === 'week' ? days <= 7 : when === 'month' ? days <= 31 : days > 31;
  };
  const dated = rows.filter(inWindow);
  const kinds = ORDER.filter((k) => dated.some((r) => r.kind === k));
  const shown = dated.filter((r) => !kind || r.kind === kind);
  const loading = catalogue.status === 'loading' || (ready && found.status === 'loading');
  const failed = catalogue.error ?? (ready ? found.error : null);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    setQuery(text.trim());
    const url = new URL(window.location.href);
    if (text.trim()) url.searchParams.set('q', text.trim()); else url.searchParams.delete('q');
    window.history.replaceState(null, '', url);
  };

  return (
    <div className="explore">
      <h2 className="vh">Search</h2>
      <form className="sbar" role="search" onSubmit={submit}>
        <label className="sbar-what"><span>Search {city}</span>
          <input type="search" value={text} autoFocus maxLength={80} onChange={(event) => setText(event.target.value)} placeholder="Wine, spa, gifts, a driver…" />
        </label>
        <label className="sbar-when"><span>When</span>
          <select value={when} onChange={(event) => setWhen(event.target.value as When)}>{(Object.keys(WHEN) as When[]).map((w) => <option key={w || 'any'} value={w}>{WHEN[w]}</option>)}</select>
        </label>
        <label className="sbar-where"><span>Where</span>
          <select value={market?.slug ?? ''} onChange={(event) => setMarket(event.target.value)}>{markets.filter((m) => m.isOpen || m.slug === market?.slug).map((m) => <option key={m.slug} value={m.slug}>{m.name}</option>)}</select>
        </label>
        <button type="submit" className="sbar-go" aria-label="Search"><Icon name="search" size={18} /></button>
      </form>

      {kinds.length > 1 ? <FilterChips<Kind> label="Show" value={kind} onChange={setKind} options={[['', 'All'], ...kinds.map((k) => [k, LABEL[k], dated.filter((r) => r.kind === k).length] as const)]} /> : null}

      <button type="button" className="qstrip" onClick={() => askQeraElsewhere(router, text.trim() || `Plan something for me in ${city}`, Boolean(session || guest))}>
        <span className="orb" aria-hidden="true" /><p><b>QÉRA</b> · I can plan around a date, a mood or a budget in {city}.</p><span className="go">Ask <span aria-hidden="true">→</span></span>
      </button>

      {loading && rows.length === 0 ? <Loading /> : failed ? <p className="empty" role="alert">Search is not available right now. Please try again shortly.</p> : (
        <>
          <p className="muted small" aria-live="polite">{shown.length} {shown.length === 1 ? 'result' : 'results'}{ready ? <> for &ldquo;{query}&rdquo;</> : null} in {city}</p>
          {shown.length === 0 ? <p className="empty">{ready ? <>Nothing matches &ldquo;{query}&rdquo;. Try fewer or different words, or ask QÉRA.</> : 'Nothing is listed for these choices yet.'}</p> : (
            <ul className="xlist">
              {shown.map((r) => (
                <li key={`${r.kind}:${r.id}`}>
                  <Link href={HREF[r.kind](r.id)} className="xrow">
                    <span className="ph" aria-hidden="true">{r.imagePath ? <Photo path={r.imagePath} sizes="96px" /> : <ItemImage photos={r.photos} scene={r.scene ?? sceneFor(r.title, r.id)} sizes="96px" />}</span>
                    <span className="xrow-main"><span className="kind">{LABEL[r.kind]}</span><strong>{r.title}</strong>{r.detail ? <small>{r.detail}</small> : null}</span>
                    {r.aside ? <span className="xrow-aside">{r.aside}</span> : null}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
