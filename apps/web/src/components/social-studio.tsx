'use client';

/**
 * QÉRA Social Studio: plan, create, schedule, approve and publish across connected social accounts, in one place.
 *
 * Sections: the dashboard (with "Ask QÉRA" and the emergency pause), the calendar (day, week, month), the studio
 * (one publication, adapted and previewed per platform), scheduled publications, approvals, the media library,
 * connected accounts, analytics, brands and autonomy, campaigns, Pinterest mood boards and the activity history.
 *
 * Nothing is presented as published until the platform confirmed it; sandbox accounts are labelled as simulations.
 */
import { useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { useAction, useResource } from '@quintara/app-core';
import { adaptForPlatform, AUTONOMY_LEVELS, PLATFORM_SPECS, platformLabel, sensitiveReasons, STUDIO_PLATFORMS } from '@quintara/domain';
import type { StudioPlatform } from '@quintara/domain';
import { Ic, Sh } from './cos';
import { ActionError, ResourceView } from './states';

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
interface Overview {
  settings: { paused: boolean; timezone: string; pausedReason: string | null };
  brands: Row[]; accounts: Row[]; posts: Row[]; variants: Row[]; campaigns: Row[]; media: Row[]; activity: Row[]; moodboards: Row[];
  plan: string; limits: Row; usage: Row; platforms: { platform: StudioPlatform; label: string; live: boolean; on: boolean; sandbox: boolean }[]; flags: Record<string, boolean>;
  statusLabels: Record<string, string>;
}

const API = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000').replace(/\/$/, '');
const mediaSrc = (id: string) => `${API}/v1/qera/social/media/${id}`;
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-ZA', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) : 'Not scheduled');
const dayKey = (d: Date) => d.toLocaleDateString('en-CA');
const TONE: Record<string, string> = { published: 'ok', scheduled: 'gold', awaiting_user: 'gold', processing: 'watch', publishing: 'watch', pending_approval: 'warn', needs_action: 'bad', failed: 'bad', held: 'warn', draft: '', cancelled: 'muted' };
const PLAT_COLOR: Record<StudioPlatform, string> = { instagram: '#C9719B', tiktok: '#68C5C2', youtube: '#D9534A', linkedin: '#5B8FC7', x: '#B9B4AA', facebook: '#6F86C9', pinterest: '#C9574E' };

function Badge({ status, labels }: { status: string; labels: Record<string, string> }) { return <span className={`soc-badge ${TONE[status] ?? ''}`}>{labels[status] ?? status.replace(/_/g, ' ')}</span>; }
function Plat({ p, small }: { p: StudioPlatform; small?: boolean }) { return <span className={`soc-plat${small ? ' sm' : ''}`} style={{ ['--pc' as string]: PLAT_COLOR[p] }}>{platformLabel(p)}</span>; }

type Tab = 'dashboard' | 'calendar' | 'create' | 'scheduled' | 'approvals' | 'library' | 'accounts' | 'analytics' | 'brands' | 'campaigns' | 'moodboards' | 'activity';
const TABS: [Tab, string][] = [['dashboard', 'Dashboard'], ['calendar', 'Calendar'], ['create', 'Create'], ['scheduled', 'Scheduled'], ['approvals', 'Approvals'], ['library', 'Library'], ['accounts', 'Accounts'], ['analytics', 'Analytics'], ['brands', 'Brands & autonomy'], ['campaigns', 'Campaigns'], ['moodboards', 'Mood boards'], ['activity', 'Activity']];

export function SocialStudio() {
  const params = useSearchParams();
  const data = useResource((api) => api.qera<Overview>('GET', '/social'));
  const [tab, setTab] = useState<Tab>((params.get('tab') as Tab) ?? 'dashboard');
  const [editing, setEditing] = useState<string | null>(params.get('post'));
  const connected = params.get('connected'), result = params.get('result');
  return (
    <div className="cos-page soc">
      <Sh kick="QÉRA · Your Chief of Staff" title="Social Studio"><p>Plan, create and publish across your accounts. QÉRA prepares; nothing goes out beyond what you authorise.</p></Sh>
      {connected ? <p className={`soc-flash ${result === 'connected' ? 'ok' : 'bad'}`} role="status">{result === 'connected' ? `${platformLabel(connected as StudioPlatform)} is connected.` : result === 'cancelled' ? 'Connecting was cancelled.' : `${platformLabel(connected as StudioPlatform)} could not be connected. Try again.`}</p> : null}
      <ResourceView resource={data}>{(o) => (
        <>
          <PauseBar o={o} reload={data.reload} />
          <nav className="soc-tabs" aria-label="Social Studio">
            {TABS.filter(([k]) => k !== 'moodboards' || o.flags.social_pinterest).map(([k, l]) => <button key={k} type="button" aria-current={tab === k ? 'page' : undefined} onClick={() => setTab(k)}>{l}{k === 'approvals' && pending(o).length ? <i>{pending(o).length}</i> : null}</button>)}
          </nav>
          {!o.brands.length && tab !== 'brands' ? <FirstBrand reload={data.reload} /> : null}
          {tab === 'dashboard' ? <Dashboard o={o} reload={data.reload} go={setTab} open={(id) => { setEditing(id); setTab('create'); }} /> : null}
          {tab === 'calendar' ? <Calendar o={o} open={(id) => { setEditing(id); setTab('create'); }} /> : null}
          {tab === 'create' ? <Studio o={o} reload={data.reload} postId={editing} done={() => { setEditing(null); setTab('scheduled'); }} /> : null}
          {tab === 'scheduled' ? <Scheduled o={o} reload={data.reload} open={(id) => { setEditing(id); setTab('create'); }} /> : null}
          {tab === 'approvals' ? <Approvals o={o} reload={data.reload} open={(id) => { setEditing(id); setTab('create'); }} /> : null}
          {tab === 'library' ? <Library o={o} reload={data.reload} /> : null}
          {tab === 'accounts' ? <Accounts o={o} reload={data.reload} /> : null}
          {tab === 'analytics' ? <Analytics o={o} /> : null}
          {tab === 'brands' ? <Brands o={o} reload={data.reload} /> : null}
          {tab === 'campaigns' ? <Campaigns o={o} reload={data.reload} /> : null}
          {tab === 'moodboards' ? <MoodBoards o={o} reload={data.reload} /> : null}
          {tab === 'activity' ? <Activity o={o} /> : null}
        </>
      )}</ResourceView>
    </div>
  );
}

const pending = (o: Overview) => o.posts.filter((p) => p.status === 'pending_approval');
const variantsOf = (o: Overview, postId: string) => o.variants.filter((v) => v.postId === postId);

function PauseBar({ o, reload }: { o: Overview; reload: () => void }) {
  const act = useAction(async (api, paused: boolean) => { await api.qera('POST', '/social/settings/pause', { paused, reason: paused ? window.prompt('Why are you pausing? (optional)') ?? '' : '' }); return true; });
  return (
    <div className={`soc-pause${o.settings.paused ? ' on' : ''}`}>
      <span><Ic name="shield" size={18} /> {o.settings.paused ? <><b>Publishing is paused.</b> Nothing will be published until you resume.{o.settings.pausedReason ? ` (${o.settings.pausedReason})` : ''}</> : <>Publishing is on. Your accounts publish only what you approved or authorised.</>}</span>
      <button type="button" className={`btn small ${o.settings.paused ? '' : 'quiet'}`} disabled={act.pending} onClick={() => void act.run(!o.settings.paused).then(reload)}><Ic name="pause" size={14} /> {o.settings.paused ? 'Resume publishing' : 'Emergency pause'}</button>
    </div>
  );
}

function FirstBrand({ reload }: { reload: () => void }) {
  const make = useAction(async (api, body: Row) => { await api.qera('POST', '/social/brands', body); return true; });
  const [name, setName] = useState('');
  return (
    <section className="cos-card soc-first">
      <p className="kick">Begin</p><h3>Create your first brand profile</h3>
      <p className="cos-sm muted">A brand keeps its own voice, audience, hashtags and accounts. Personal and corporate brands never mix.</p>
      <div className="cos-row wrap"><input className="soc-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name, or your company" />
        <button type="button" className="btn small" disabled={name.trim().length < 1 || make.pending} onClick={() => void make.run({ name, kind: 'personal', pillars: ['Expertise', 'Behind the scenes', 'Community', 'Announcements'] }).then(reload)}>Create</button></div>
      <ActionError error={make.error} />
    </section>
  );
}

/* ---------- Dashboard ---------- */

function AskQera({ o, reload, go }: { o: Overview; reload: () => void; go: (t: Tab) => void }) {
  const [text, setText] = useState('');
  const [brandId, setBrandId] = useState<string>(o.brands[0]?.id ?? '');
  const [summary, setSummary] = useState<string | null>(null);
  const run = useAction(async (api, instruction: string) => { const r = await api.qera<{ summary: string; posts: Row[] }>('POST', '/social/prepare', { instruction, brandId: brandId || null }); setSummary(r.summary); return r; });
  const examples = ['Prepare my LinkedIn content for the next two weeks.', 'Create an Instagram post announcing our upcoming event and publish it on Friday at 6 PM.', 'Prepare a social media campaign for our new product launch.', 'Develop my personal brand content strategy for December.'];
  const voice = () => {
    const R = (window as unknown as { SpeechRecognition?: new () => any; webkitSpeechRecognition?: new () => any }).SpeechRecognition ?? (window as unknown as { webkitSpeechRecognition?: new () => any }).webkitSpeechRecognition; // eslint-disable-line @typescript-eslint/no-explicit-any
    if (!R) return;
    const r = new R(); r.lang = 'en-GB'; r.onresult = (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => setText(Array.from(e.results).map((x) => x[0]?.transcript ?? '').join(' ')); r.start();
  };
  return (
    <section className="soc-ask">
      <div className="soc-ask-h"><Ic name="today" size={18} /><b>Ask QÉRA</b><span className="cos-sm">Say what you want published, where and when. QÉRA prepares it in your brand’s voice.</span></div>
      <div className="soc-ask-row">
        {o.brands.length > 1 ? <select value={brandId} onChange={(e) => setBrandId(e.target.value)} aria-label="Brand">{o.brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select> : null}
        <input value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && text.trim().length > 3) void run.run(text).then((r) => { if (r) { setText(''); reload(); } }); }} placeholder="e.g. Schedule three LinkedIn posts a week for the next month" aria-label="Instruction for QÉRA" />
        <button type="button" className="icon-btn" onClick={voice} aria-label="Speak the instruction"><Ic name="mic" size={18} /></button>
        <button type="button" className="btn small" disabled={text.trim().length < 4 || run.pending} onClick={() => void run.run(text).then((r) => { if (r) { setText(''); reload(); } })}>{run.pending ? 'Preparing' : 'Prepare'}</button>
      </div>
      <div className="cos-chips">{examples.map((e) => <button key={e} type="button" className="cos-chip" onClick={() => setText(e)}>{e}</button>)}</div>
      {summary ? <p className="soc-result"><Ic name="check" size={16} /> {summary} <button type="button" className="cos-link" onClick={() => go('approvals')}>Review</button></p> : null}
      <ActionError error={run.error} />
    </section>
  );
}

function Dashboard({ o, reload, go, open }: { o: Overview; reload: () => void; go: (t: Tab) => void; open: (id: string) => void }) {
  const now = Date.now();
  const upcoming = o.variants.filter((v) => ['scheduled', 'awaiting_user', 'held', 'processing', 'pending_approval'].includes(v.status) && v.scheduledAt).sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt)).slice(0, 8);
  const attention = o.variants.filter((v) => ['failed', 'needs_action'].includes(v.status));
  const published7 = o.variants.filter((v) => v.status === 'published' && v.publishedAt && now - Date.parse(v.publishedAt) < 7 * 86_400_000);
  const post = (id: string) => o.posts.find((p) => p.id === id);
  const u = o.usage, l = o.limits;
  return (
    <>
      <AskQera o={o} reload={reload} go={go} />
      <div className="cos-stats wide soc-stats">
        <div><b>{upcoming.length}</b><span>Coming up</span></div>
        <div><b>{pending(o).length}</b><span>Awaiting approval</span></div>
        <div><b>{published7.length}</b><span>Published this week</span></div>
        <div><b>{attention.length}</b><span>Need attention</span></div>
      </div>
      <div className="cos-grid two top">
        <section className="cos-card">
          <div className="cos-row spread"><h3>Coming up</h3><button type="button" className="cos-link" onClick={() => go('calendar')}>Calendar</button></div>
          {upcoming.length ? <ul className="soc-list">{upcoming.map((v) => <li key={v.id}><button type="button" onClick={() => open(v.postId)}><Plat p={v.platform} small /><span><b>{post(v.postId)?.title || v.text.slice(0, 60)}</b><small>{when(v.scheduledAt)}</small></span><Badge status={v.status} labels={o.statusLabels} /></button></li>)}</ul> : <p className="cos-sm muted">Nothing scheduled. Ask QÉRA to prepare your week.</p>}
        </section>
        <section className="cos-card">
          <h3>Needs your attention</h3>
          {attention.length ? <ul className="soc-list">{attention.slice(0, 6).map((v) => <li key={v.id}><button type="button" onClick={() => open(v.postId)}><Plat p={v.platform} small /><span><b>{post(v.postId)?.title || 'Publication'}</b><small>{v.lastError}</small></span><Badge status={v.status} labels={o.statusLabels} /></button></li>)}</ul> : <p className="cos-sm muted">All clear.</p>}
          <h3 style={{ marginTop: 8 }}>Your plan · {o.plan}</h3>
          <div className="soc-meters">
            {([['Accounts', u.accounts, l.accounts], ['Brands', u.brands, l.brands], ['Publications this month', u.monthlyPosts, l.monthlyPosts], ['QÉRA-prepared posts', u.aiGenerations, l.aiGenerations], ['Media (MB)', u.storageMb, l.storageMb]] as [string, number, number][]).map(([k, a, b]) => <div key={k}><span>{k}</span><i><em style={{ width: `${Math.min(100, (a / Math.max(1, b)) * 100)}%` }} /></i><b>{a} / {b}</b></div>)}
          </div>
        </section>
      </div>
      <section className="cos-card">
        <div className="cos-row spread"><h3>Connected accounts</h3><button type="button" className="cos-link" onClick={() => go('accounts')}>Manage</button></div>
        <div className="soc-accs">{o.accounts.length ? o.accounts.map((a) => <span key={a.id} className="soc-acc"><Plat p={a.platform} small /> {a.displayName || a.handle}{a.mode === 'sandbox' ? <em>sandbox</em> : null}{a.status !== 'connected' ? <em className="bad">reconnect</em> : null}</span>) : <span className="cos-sm muted">None yet.</span>}</div>
      </section>
    </>
  );
}

/* ---------- Calendar ---------- */

function Calendar({ o, open }: { o: Overview; open: (id: string) => void }) {
  const [view, setView] = useState<'day' | 'week' | 'month'>('week');
  const [anchor, setAnchor] = useState(() => new Date());
  const start = useMemo(() => {
    const d = new Date(anchor); d.setHours(0, 0, 0, 0);
    if (view === 'week') d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    if (view === 'month') { d.setDate(1); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); }
    return d;
  }, [anchor, view]);
  const days = view === 'day' ? 1 : view === 'week' ? 7 : 42;
  const cells = Array.from({ length: days }, (_, i) => { const d = new Date(start); d.setDate(d.getDate() + i); return d; });
  const by = new Map<string, Row[]>();
  for (const v of o.variants) if (v.scheduledAt && v.status !== 'cancelled') { const k = dayKey(new Date(v.scheduledAt)); by.set(k, [...(by.get(k) ?? []), v]); }
  const shift = (n: number) => { const d = new Date(anchor); if (view === 'month') d.setMonth(d.getMonth() + n); else d.setDate(d.getDate() + n * days); setAnchor(d); };
  const title = view === 'month' ? anchor.toLocaleDateString('en-ZA', { month: 'long', year: 'numeric' }) : view === 'week' ? `Week of ${cells[0]!.toLocaleDateString('en-ZA', { day: 'numeric', month: 'long' })}` : anchor.toLocaleDateString('en-ZA', { weekday: 'long', day: 'numeric', month: 'long' });
  const post = (id: string) => o.posts.find((p) => p.id === id);
  return (
    <section className="cos-card">
      <div className="cos-row spread wrap">
        <div className="cos-row"><button type="button" className="icon-btn" onClick={() => shift(-1)} aria-label="Previous">‹</button><h3>{title}</h3><button type="button" className="icon-btn" onClick={() => shift(1)} aria-label="Next">›</button><button type="button" className="cos-link" onClick={() => setAnchor(new Date())}>Today</button></div>
        <div className="cos-seg" role="group" aria-label="View">{(['day', 'week', 'month'] as const).map((v) => <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)}>{v[0]!.toUpperCase() + v.slice(1)}</button>)}</div>
      </div>
      <div className={`soc-cal ${view}`}>
        {view !== 'day' ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <div key={d} className="soc-cal-h">{d}</div>) : null}
        {cells.map((d) => {
          const items = (by.get(dayKey(d)) ?? []).sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
          const today = dayKey(d) === dayKey(new Date()), out = view === 'month' && d.getMonth() !== anchor.getMonth();
          return (
            <div key={d.toISOString()} className={`soc-cal-d${today ? ' today' : ''}${out ? ' out' : ''}`}>
              <span className="n">{view === 'day' ? '' : d.getDate()}</span>
              {items.slice(0, view === 'month' ? 3 : 12).map((v) => <button key={v.id} type="button" className={`soc-ev ${TONE[v.status] ?? ''}`} style={{ ['--pc' as string]: PLAT_COLOR[v.platform as StudioPlatform] }} onClick={() => open(v.postId)} title={`${platformLabel(v.platform)} · ${o.statusLabels[v.status]}`}>
                <b>{new Date(v.scheduledAt).toLocaleTimeString('en-ZA', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}</b> {post(v.postId)?.title || v.text.slice(0, 40)}</button>)}
              {items.length > 3 && view === 'month' ? <small className="muted">+{items.length - 3} more</small> : null}
            </div>
          );
        })}
      </div>
      <div className="soc-legend">{STUDIO_PLATFORMS.map((p) => <Plat key={p} p={p} small />)}</div>
    </section>
  );
}

/* ---------- The studio ---------- */

function Preview({ platform, text, thread, media, account, warnings }: { platform: StudioPlatform; text: string; thread: string[]; media: Row[]; account: Row | undefined; warnings: string[] }) {
  const spec = PLATFORM_SPECS[platform];
  const first = media[0];
  return (
    <article className={`soc-prev ${platform}`}>
      <header><span className="av">{(account?.displayName ?? platformLabel(platform)).charAt(0)}</span><span><b>{account?.displayName ?? 'Your account'}</b><small>{platformLabel(platform)}{account?.mode === 'sandbox' ? ' · sandbox' : ''}</small></span></header>
      {first && ['instagram', 'tiktok', 'youtube', 'pinterest'].includes(platform) ? <div className={`media ${platform}`}>{first.kind === 'video' ? <video src={mediaSrc(first.id)} muted playsInline /> : <img src={mediaSrc(first.id)} alt="" />}</div> : null}
      <div className="body">{(thread.length ? thread : [text]).map((t, i) => <p key={i}>{t}</p>)}</div>
      {first && !['instagram', 'tiktok', 'youtube', 'pinterest'].includes(platform) ? <div className="media">{first.kind === 'video' ? <video src={mediaSrc(first.id)} muted playsInline /> : <img src={mediaSrc(first.id)} alt="" />}</div> : null}
      <footer><span className={text.length > spec.maxChars ? 'bad' : ''}>{text.length} / {spec.maxChars}</span>{warnings.map((w) => <span key={w} className="warn">{w}</span>)}</footer>
    </article>
  );
}

function Studio({ o, reload, postId, done }: { o: Overview; reload: () => void; postId: string | null; done: () => void }) {
  const existing = postId ? o.posts.find((p) => p.id === postId) ?? null : null;
  const [brandId, setBrandId] = useState<string>(existing?.brandId ?? o.brands[0]?.id ?? '');
  const brand = o.brands.find((b) => b.id === brandId);
  const accounts = o.accounts.filter((a) => (a.brandId === brandId || (!a.brandId && o.brands.length === 1)) && a.status === 'connected');
  const [title, setTitle] = useState(existing?.title ?? '');
  const [body, setBody] = useState(existing?.body ?? '');
  const [link, setLink] = useState(existing?.link ?? '');
  const [mediaIds, setMediaIds] = useState<string[]>(existing?.mediaIds ?? []);
  const [chosen, setChosen] = useState<string[]>(() => existing ? [...new Set(variantsOf(o, existing.id).map((v) => v.accountId).filter(Boolean))] : accounts.map((a) => a.id));
  const tz = brand?.timezone ?? 'Africa/Johannesburg';
  const [date, setDate] = useState(existing?.scheduledAt ? new Date(existing.scheduledAt).toLocaleDateString('en-CA', { timeZone: tz }) : '');
  const [time, setTime] = useState(existing?.scheduledAt ? new Date(existing.scheduledAt).toLocaleTimeString('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit' }) : '09:00');
  const [campaignId, setCampaignId] = useState<string>(existing?.campaignId ?? '');
  const [repeat, setRepeat] = useState<{ every: 'day' | 'week'; count: number } | null>(null);
  const [overrides, setOverrides] = useState<Record<string, string>>({});
  useEffect(() => { if (!existing) setChosen(accounts.map((a) => a.id)); }, [brandId]); // eslint-disable-line react-hooks/exhaustive-deps
  const media = o.media.filter((m) => mediaIds.includes(m.id));
  const kinds = media.map((m) => (m.kind === 'video' ? 'video' : 'image')) as ('image' | 'video')[];
  const sensitive = sensitiveReasons(`${title} ${body}`);
  const chosenAccounts = accounts.filter((a) => chosen.includes(a.id));
  const variants = existing ? variantsOf(o, existing.id) : [];
  const locked = existing && ['publishing', 'published', 'partially_published'].includes(existing.status);
  const save = useAction(async (api, then: 'draft' | 'submit' | 'approve' | 'publish') => {
    let id = existing?.id ?? null;
    const payload = { title, body, link: link || null, mediaIds, date: date || null, time: date ? time : null, timezone: tz, campaignId: campaignId || null };
    if (id) await api.qera('PATCH', `/social/posts/${id}`, { ...payload, variants: Object.fromEntries(Object.entries(overrides).map(([k, t]) => [k, { text: t }])) });
    else id = (await api.qera<{ ids: string[] }>('POST', '/social/posts', { ...payload, brandId, accountIds: chosen, recurrence: repeat && date ? { every: repeat.every, interval: 1, count: repeat.count } : null, overrides: Object.fromEntries(Object.entries(overrides).map(([k, t]) => [k, { text: t }])) })).ids[0]!;
    if (then === 'submit') await api.qera('POST', `/social/posts/${id}/submit`);
    if (then === 'approve') await api.qera('POST', '/social/approve', { postIds: [id] });
    if (then === 'publish') await api.qera('POST', `/social/posts/${id}/publish`);
    return id;
  });
  const act = useAction(async (api, path: string) => { await api.qera('POST', path); return true; });
  const go = (then: 'draft' | 'submit' | 'approve' | 'publish') => void save.run(then).then((id) => { if (id) { reload(); done(); } });
  if (!o.brands.length) return null;
  return (
    <div className="soc-studio">
      <section className="cos-card">
        <div className="cos-row spread wrap"><h3>{existing ? 'Edit publication' : 'New publication'}</h3>{existing ? <Badge status={existing.status} labels={o.statusLabels} /> : null}</div>
        <div className="cos-grid two-tight">
          <label className="cos-field">Brand<select value={brandId} disabled={Boolean(existing)} onChange={(e) => setBrandId(e.target.value)}>{o.brands.map((b) => <option key={b.id} value={b.id}>{b.name} · {b.kind}</option>)}</select></label>
          <label className="cos-field">Campaign<select value={campaignId} onChange={(e) => setCampaignId(e.target.value)}><option value="">None</option>{o.campaigns.filter((c) => c.brandId === brandId).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        </div>
        <label className="cos-field">Title (for you; not published)<input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} disabled={Boolean(locked)} /></label>
        <label className="cos-field">What to publish<textarea rows={8} value={body} onChange={(e) => setBody(e.target.value)} disabled={Boolean(locked)} placeholder="Write once. QÉRA adapts it for each platform: length, threads, hashtags and call to action." /></label>
        <label className="cos-field">Link (optional)<input value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://" disabled={Boolean(locked)} /></label>
        {sensitive.length ? <p className="soc-warn"><Ic name="shield" size={15} /> Sensitive subject: {sensitive.join(', ')}. This always waits for a person’s approval.</p> : null}
        <div className="cos-field">Media
          <div className="soc-pick">{o.media.filter((m) => m.kind === 'image' || m.kind === 'video').slice(0, 24).map((m) => <button key={m.id} type="button" aria-pressed={mediaIds.includes(m.id)} disabled={Boolean(locked)} onClick={() => setMediaIds((x) => (x.includes(m.id) ? x.filter((y) => y !== m.id) : [...x, m.id].slice(0, 10)))}>{m.kind === 'video' ? <video src={mediaSrc(m.id)} muted /> : <img src={mediaSrc(m.id)} alt={m.name} />}</button>)}<Uploader brandId={brandId} reload={reload} compact /></div>
        </div>
        <div className="cos-field">Publish to
          {accounts.length ? <div className="cos-chips">{accounts.map((a) => <button key={a.id} type="button" className="cos-chip" aria-pressed={chosen.includes(a.id)} disabled={Boolean(existing)} onClick={() => setChosen((x) => (x.includes(a.id) ? x.filter((y) => y !== a.id) : [...x, a.id]))}><Plat p={a.platform} small /> {a.displayName || a.handle}</button>)}</div> : <p className="cos-sm muted">No account is connected to {brand?.name}. Connect one under Accounts.</p>}
        </div>
        <div className="cos-grid two-tight">
          <label className="cos-field">Date ({tz})<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
          <label className="cos-field">Time<input type="time" value={time} onChange={(e) => setTime(e.target.value)} /></label>
        </div>
        {!existing ? <label className="cos-field">Repeat<select value={repeat ? `${repeat.every}:${repeat.count}` : ''} onChange={(e) => { const [every, count] = e.target.value.split(':'); setRepeat(every ? { every: every as 'day' | 'week', count: Number(count) } : null); }}><option value="">Once</option><option value="day:7">Daily for a week</option><option value="week:4">Weekly for a month</option><option value="week:12">Weekly for three months</option></select></label> : null}
        <div className="cos-row wrap">
          {!locked ? <>
            <button type="button" className="btn quiet small" disabled={save.pending || !body.trim()} onClick={() => go('draft')}>Save draft</button>
            <button type="button" className="btn quiet small" disabled={save.pending || !body.trim()} onClick={() => go('submit')}>Send for approval</button>
            <button type="button" className="btn small" disabled={save.pending || !body.trim() || !chosen.length || sensitive.length > 0 && false} onClick={() => go('approve')}>{brand?.autonomy === 1 ? 'Approve' : date ? 'Approve and schedule' : 'Approve'}</button>
            <button type="button" className="btn small green" disabled={save.pending || !body.trim() || !chosen.length || o.settings.paused} onClick={() => { if (window.confirm('Publish to the selected accounts now?')) go('publish'); }}>Publish now</button>
          </> : null}
          {existing ? <>
            <button type="button" className="btn quiet small" onClick={() => void act.run(`/social/posts/${existing.id}/duplicate`).then(reload)}>Duplicate</button>
            {!['published', 'cancelled'].includes(existing.status) ? <button type="button" className="btn quiet small" onClick={() => { if (window.confirm('Cancel everything still pending for this post?')) void act.run(`/social/posts/${existing.id}/cancel`).then(() => { reload(); done(); }); }}>Cancel publication</button> : null}
          </> : null}
        </div>
        <p className="cos-sm muted">{brand ? `${brand.name}: Level ${brand.autonomy} · ${AUTONOMY_LEVELS[brand.autonomy as 1 | 2 | 3].label}. ${AUTONOMY_LEVELS[brand.autonomy as 1 | 2 | 3].line}` : ''}</p>
        <ActionError error={save.error ?? act.error} />
      </section>
      <section className="soc-prevs" aria-label="Platform previews">
        <p className="kick">Previews, adapted for each platform</p>
        {(existing ? variants.map((v) => ({ key: v.id, platform: v.platform as StudioPlatform, account: o.accounts.find((a) => a.id === v.accountId), v })) : chosenAccounts.map((a) => ({ key: a.id, platform: a.platform as StudioPlatform, account: a, v: null as Row | null }))).map(({ key, platform, account, v }) => {
          const ad = adaptForPlatform(platform, { text: body, link: link || null, mediaKinds: kinds, brand: brand ?? null });
          const text = overrides[key] ?? (v && !body ? v.text : ad.text);
          return (
            <div key={key} className="soc-prev-wrap">
              <Preview platform={platform} text={text} thread={ad.thread} media={media} account={account} warnings={ad.warnings} />
              {v ? <div className="cos-row wrap soc-vstate"><Badge status={v.status} labels={o.statusLabels} />{v.externalUrl ? <a className="cos-link" href={v.externalUrl} target="_blank" rel="noreferrer">View on {platformLabel(platform)}</a> : null}{v.sandbox && v.status === 'published' ? <span className="cos-sm muted">Simulated: not posted to {platformLabel(platform)}.</span> : null}{v.note ? <span className="cos-sm muted">{v.note}</span> : null}{v.lastError ? <span className="cos-sm bad">{v.lastError}</span> : null}
                {['failed', 'needs_action'].includes(v.status) && !v.externalId ? <button type="button" className="btn quiet small" onClick={() => { if (window.confirm(`Check ${platformLabel(platform)} first: was it published? Try again only if it was not.`)) void act.run(`/social/variants/${v.id}/retry`).then(reload); }}>Try again</button> : null}</div> : null}
              {!locked ? <details className="soc-override"><summary>Edit the {platformLabel(platform)} version</summary><textarea rows={4} value={text} onChange={(e) => setOverrides((x) => ({ ...x, [key]: e.target.value }))} /></details> : null}
            </div>
          );
        })}
        {!chosenAccounts.length && !variants.length ? <p className="cos-sm muted">Choose accounts to see how the post looks on each platform.</p> : null}
      </section>
    </div>
  );
}

/* ---------- Scheduled and approvals ---------- */

function PostRow({ o, p, open, children }: { o: Overview; p: Row; open: (id: string) => void; children?: ReactNode }) {
  const vs = variantsOf(o, p.id);
  const brand = o.brands.find((b) => b.id === p.brandId);
  return (
    <li className="soc-post">
      <button type="button" className="main" onClick={() => open(p.id)}>
        <span className="t"><b>{p.title || p.body.slice(0, 60)}</b><small>{brand?.name} · {when(p.scheduledAt)}{p.origin !== 'user' ? ` · prepared by QÉRA${p.origin === 'autonomous' ? ' (Level 3)' : ''}` : ''}</small></span>
        <span className="vs">{vs.map((v) => <span key={v.id} className="v"><Plat p={v.platform} small /><Badge status={v.status} labels={o.statusLabels} /></span>)}</span>
      </button>
      {children ? <div className="acts">{children}</div> : null}
    </li>
  );
}

function Scheduled({ o, reload, open }: { o: Overview; reload: () => void; open: (id: string) => void }) {
  const [filter, setFilter] = useState<'upcoming' | 'published' | 'issues' | 'drafts'>('upcoming');
  const act = useAction(async (api, path: string) => { await api.qera('POST', path); return true; });
  const list = o.posts.filter((p) => filter === 'upcoming' ? ['scheduled', 'approved', 'publishing'].includes(p.status) : filter === 'published' ? ['published', 'partially_published'].includes(p.status) : filter === 'issues' ? variantsOf(o, p.id).some((v) => ['failed', 'needs_action'].includes(v.status)) : p.status === 'draft')
    .sort((a, b) => String(a.scheduledAt ?? a.createdAt).localeCompare(String(b.scheduledAt ?? b.createdAt)) * (filter === 'published' ? -1 : 1));
  return (
    <section className="cos-card">
      <div className="cos-row spread wrap"><h3>Publications</h3><div className="cos-seg" role="group">{(['upcoming', 'published', 'issues', 'drafts'] as const).map((f) => <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)}>{f[0]!.toUpperCase() + f.slice(1)}</button>)}</div></div>
      {list.length ? <ul className="soc-posts">{list.map((p) => <PostRow key={p.id} o={o} p={p} open={open}>
        {variantsOf(o, p.id).some((v) => v.status === 'awaiting_user') && !o.settings.paused ? <button type="button" className="btn small green" onClick={() => void act.run(`/social/posts/${p.id}/publish`).then(reload)}>Publish now</button> : null}
        {['scheduled', 'approved', 'draft'].includes(p.status) ? <button type="button" className="btn quiet small" onClick={() => void act.run(`/social/posts/${p.id}/cancel`).then(reload)}>Cancel</button> : null}
        <button type="button" className="btn quiet small" onClick={() => void act.run(`/social/posts/${p.id}/duplicate`).then(reload)}>Duplicate</button>
      </PostRow>)}</ul> : <p className="cos-sm muted">Nothing here.</p>}
      <ActionError error={act.error} />
    </section>
  );
}

function Approvals({ o, reload, open }: { o: Overview; reload: () => void; open: (id: string) => void }) {
  const list = pending(o).sort((a, b) => String(a.scheduledAt).localeCompare(String(b.scheduledAt)));
  const approve = useAction(async (api, postIds: string[]) => { await api.qera('POST', '/social/approve', { postIds }); return true; });
  const reject = useAction(async (api, id: string) => { const note = window.prompt('What should change?'); if (!note) return false; await api.qera('POST', `/social/posts/${id}/reject`, { note }); return true; });
  return (
    <section className="cos-card">
      <div className="cos-row spread wrap"><h3>Waiting for approval</h3>{list.length > 1 ? <button type="button" className="btn small" disabled={approve.pending} onClick={() => void approve.run(list.map((p) => p.id)).then(reload)}>Approve all {list.length} (the whole calendar)</button> : null}</div>
      <p className="cos-sm muted">Approving authorises QÉRA to publish at the scheduled time (Levels 2 and 3), or to remind you to publish (Level 1). Sensitive subjects always wait here.</p>
      {list.length ? <ul className="soc-posts">{list.map((p) => <PostRow key={p.id} o={o} p={p} open={open}>
        {p.sensitive?.length ? <span className="soc-badge warn">Sensitive: {p.sensitive.join(', ')}</span> : null}
        <button type="button" className="btn small" onClick={() => void approve.run([p.id]).then(reload)}>Approve</button>
        <button type="button" className="btn quiet small" onClick={() => void reject.run(p.id).then(reload)}>Return</button>
      </PostRow>)}</ul> : <p className="cos-sm muted">Nothing is waiting for you.</p>}
      <ActionError error={approve.error ?? reject.error} />
    </section>
  );
}

/* ---------- Library ---------- */

function Uploader({ brandId, reload, compact }: { brandId?: string; reload: () => void; compact?: boolean }) {
  const [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null);
  const upload = async (files: FileList | null, kind?: string) => {
    if (!files?.length) return;
    setBusy(true); setErr(null);
    for (const f of Array.from(files)) {
      const r = await fetch(`${API}/v1/qera/social/media?name=${encodeURIComponent(f.name)}${brandId ? `&brandId=${brandId}` : ''}${kind ? `&kind=${kind}` : ''}`, { method: 'POST', credentials: 'include', headers: { 'content-type': f.type || 'application/octet-stream' }, body: f });
      if (!r.ok) { try { setErr((await r.json()).message ?? 'Upload failed.'); } catch { setErr('Upload failed.'); } }
    }
    setBusy(false); reload();
  };
  return (
    <label className={compact ? 'soc-up compact' : 'btn small quiet'} style={{ cursor: 'pointer' }}>
      <Ic name="upload" size={16} />{compact ? null : busy ? ' Uploading' : ' Upload images, video or documents'}
      <input className="vh" type="file" multiple accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/quicktime,application/pdf" disabled={busy} onChange={(e) => void upload(e.target.files)} />
      {err ? <span className="cos-sm bad">{err}</span> : null}
    </label>
  );
}

function Library({ o, reload }: { o: Overview; reload: () => void }) {
  const del = useAction(async (api, id: string) => { await api.qera('DELETE', `/social/media/${id}`); return true; });
  return (
    <section className="cos-card">
      <div className="cos-row spread wrap"><h3>Media and brand assets</h3><Uploader reload={reload} /></div>
      <p className="cos-sm muted">Images, video, documents and brand guidelines QÉRA may use. Kept privately; a platform receives a file only while a post needs it.</p>
      <div className="soc-lib">{o.media.map((m) => (
        <figure key={m.id}>{m.kind === 'image' ? <img src={mediaSrc(m.id)} alt={m.name} /> : m.kind === 'video' ? <video src={mediaSrc(m.id)} muted controls /> : <div className="doc"><Ic name="doc" size={28} /></div>}
          <figcaption><span>{m.name}</span><small>{m.kind} · {Math.round(m.bytes / 1024)} KB</small><button type="button" className="cos-link" onClick={() => { if (window.confirm(`Delete ${m.name}?`)) void del.run(m.id).then(reload); }}>Delete</button></figcaption></figure>
      ))}{!o.media.length ? <p className="cos-sm muted">Nothing uploaded yet.</p> : null}</div>
      <ActionError error={del.error} />
    </section>
  );
}

/* ---------- Accounts ---------- */

function Accounts({ o, reload }: { o: Overview; reload: () => void }) {
  const [brandId, setBrandId] = useState(o.brands[0]?.id ?? '');
  const connect = useAction(async (api, x: { platform: StudioPlatform; sandbox: boolean }) => { const r = await api.qera<{ url: string }>('POST', `/social/connect/${x.platform}`, { brandId: brandId || null, sandbox: x.sandbox }); window.location.href = r.url; return true; });
  const act = useAction(async (api, x: { method: 'POST' | 'DELETE' | 'PATCH'; path: string; body?: unknown }) => { await api.qera(x.method, x.path, x.body); return true; });
  return (
    <>
      <section className="cos-card">
        <div className="cos-row spread wrap"><h3>Connect an account</h3>{o.brands.length > 1 ? <label className="cos-field inline">For<select value={brandId} onChange={(e) => setBrandId(e.target.value)}>{o.brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label> : null}</div>
        <p className="cos-sm muted">You sign in on the platform’s own page and choose what QÉRA may do. QÉRA never sees your password; access is encrypted and you can revoke it at any time.</p>
        <div className="soc-connect">{o.platforms.map((p) => (
          <div key={p.platform} className="soc-pc" style={{ ['--pc' as string]: PLAT_COLOR[p.platform] }}>
            <b>{p.label}</b>
            <small>{PLATFORM_SPECS[p.platform].audience}</small>
            {!p.on ? <span className="cos-sm muted">Switched off at the moment.</span> : p.live ? <button type="button" className="btn small" disabled={connect.pending} onClick={() => void connect.run({ platform: p.platform, sandbox: false })}>Connect</button> : <span className="cos-sm muted">Awaiting {p.label}’s app approval.</span>}
            {p.on && p.sandbox ? <button type="button" className="btn quiet small" disabled={connect.pending} onClick={() => void connect.run({ platform: p.platform, sandbox: true })}>Sandbox (test)</button> : null}
            <details><summary>What {p.label} requires</summary><p className="cos-sm">{PLATFORM_SPECS[p.platform].api.access}</p></details>
          </div>
        ))}</div>
        <ActionError error={connect.error} />
      </section>
      <section className="cos-card">
        <h3>Connected</h3>
        {o.accounts.length ? <ul className="soc-posts">{o.accounts.map((a) => (
          <li key={a.id} className="soc-post"><div className="main">
            <span className="t"><b><Plat p={a.platform} small /> {a.displayName || a.handle}</b><small>{a.accountType}{a.followers != null ? ` · ${a.followers.toLocaleString('en-ZA')} followers` : ''}{a.mode === 'sandbox' ? ' · Sandbox: simulated, never published' : ''}{a.expiresAt ? ` · access until ${new Date(a.expiresAt).toLocaleDateString('en-ZA')}` : ''}</small>{a.note ? <small className="muted">{a.note}</small> : null}{a.lastError ? <small className="bad">{a.lastError}</small> : null}</span>
            <span className="vs"><select value={a.brandId ?? ''} onChange={(e) => void act.run({ method: 'PATCH', path: `/social/accounts/${a.id}`, body: { brandId: e.target.value || null } }).then(reload)} aria-label="Brand">{[<option key="" value="">No brand</option>, ...o.brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)]}</select></span>
          </div><div className="acts">
            <span className={`soc-badge ${a.status === 'connected' ? 'ok' : 'bad'}`}>{a.status === 'connected' ? 'Healthy' : a.status === 'needs_reauth' ? 'Reconnect' : a.status}</span>
            <button type="button" className="btn quiet small" onClick={() => void act.run({ method: 'POST', path: `/social/accounts/${a.id}/check` }).then(reload)}>Check</button>
            {a.status !== 'connected' ? <button type="button" className="btn small" onClick={() => void connect.run({ platform: a.platform, sandbox: a.mode === 'sandbox' })}>Reconnect</button> : null}
            <button type="button" className="btn quiet small" onClick={() => { if (window.confirm(`Disconnect ${a.displayName || a.handle}? QÉRA’s access is revoked and anything queued for it is cancelled.`)) void act.run({ method: 'DELETE', path: `/social/accounts/${a.id}` }).then(reload); }}>Disconnect</button>
          </div></li>
        ))}</ul> : <p className="cos-sm muted">No accounts connected.</p>}
        <ActionError error={act.error} />
      </section>
    </>
  );
}

/* ---------- Analytics ---------- */

function Analytics({ o }: { o: Overview }) {
  const [days, setDays] = useState(30);
  const [brandId, setBrandId] = useState('');
  const a = useResource((api) => api.qera<Row>('GET', `/social/analytics?days=${days}${brandId ? `&brandId=${brandId}` : ''}`), [days, brandId]);
  const pct = (x: number | null) => (x == null ? '–' : `${(x * 100).toFixed(1)}%`);
  return (
    <ResourceView resource={a}>{(r) => (
      <>
        <section className="cos-card">
          <div className="cos-row spread wrap"><h3>Performance</h3><div className="cos-row wrap">
            {o.brands.length > 1 ? <select value={brandId} onChange={(e) => setBrandId(e.target.value)}><option value="">All brands</option>{o.brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select> : null}
            <div className="cos-seg" role="group">{[7, 30, 90].map((d) => <button key={d} type="button" aria-pressed={days === d} onClick={() => setDays(d)}>{d} days</button>)}</div>
            <a className="btn quiet small" href={`${API}/v1/qera/social/report?format=pdf&period=${days <= 7 ? 'week' : 'month'}${brandId ? `&brandId=${brandId}` : ''}`}>PDF report</a>
            <a className="btn quiet small" href={`${API}/v1/qera/social/report?format=xlsx&period=${days <= 7 ? 'week' : 'month'}${brandId ? `&brandId=${brandId}` : ''}`}>Excel</a>
          </div></div>
          <p className={`soc-note ${r.source}`}>{r.source === 'platform' ? 'Measured by the platforms.' : r.source === 'sandbox' ? 'Only simulated (sandbox) publications so far: there are no measured figures yet. Simulated figures are never mixed with measured ones.' : 'Nothing published in this period.'}</p>
          <div className="cos-stats wide soc-stats">
            <div><b>{r.published}</b><span>Published</span></div>
            <div><b>{r.totals.impressions.toLocaleString('en-ZA')}</b><span>Impressions (measured)</span></div>
            <div><b>{pct(r.totals.engagementRate)}</b><span>Engagement rate</span></div>
            <div><b>{r.consistency.met}/{r.consistency.of}</b><span>Weeks on rhythm</span></div>
          </div>
        </section>
        <div className="cos-grid two top">
          <section className="cos-card"><h3>By platform</h3>
            <table className="soc-t"><thead><tr><th>Platform</th><th>Posts</th><th>Reach</th><th>Likes</th><th>Comments</th><th>Shares</th><th>Clicks</th><th>Views</th><th>Rate</th></tr></thead>
              <tbody>{r.byPlatform.map((p: Row) => <tr key={p.platform}><td><Plat p={p.platform} small /></td><td>{p.published}</td><td>{p.reach}</td><td>{p.likes}</td><td>{p.comments}</td><td>{p.shares}</td><td>{p.clicks}</td><td>{p.videoViews}</td><td>{pct(p.engagementRate)}</td></tr>)}</tbody></table>
            <h3>Followers</h3>
            <ul className="soc-list plain">{r.followers.map((f: Row) => <li key={f.accountId}><span>{f.label}{f.sandbox ? ' (sandbox)' : ''}</span><b>{f.now ?? '–'}{f.start != null && f.now != null ? <small> {f.now - f.start >= 0 ? '+' : ''}{f.now - f.start}</small> : null}</b></li>)}</ul>
          </section>
          <section className="cos-card"><h3>QÉRA’s recommendations</h3><p className="cos-sm muted">Suggestions and estimates, not measurements.</p>
            <ul className="soc-recs">{r.recommendations.map((x: Row, i: number) => <li key={i}><span>{x.text}</span><small>{x.basis === 'measured' ? 'Based on measured data' : 'QÉRA estimate'}</small></li>)}</ul>
            {r.advanced ? <>
              <h3>Best content</h3>
              <ul className="soc-list plain">{r.top.map((t: Row) => <li key={t.id}><span><Plat p={t.platform} small /> {t.title}</span><b>{pct(t.engagementRate)}</b></li>)}</ul>
              {r.campaigns.length ? <><h3>Campaigns</h3><ul className="soc-list plain">{r.campaigns.map((c: Row) => <li key={c.id}><span>{c.name} · {c.posts} posts</span><b>{pct(c.engagementRate)}</b></li>)}</ul></> : null}
            </> : <p className="cos-sm muted">Best content, best hours, campaigns and audience come with advanced analytics on QÉRA Plus and above.</p>}
          </section>
        </div>
      </>
    )}</ResourceView>
  );
}

/* ---------- Brands and autonomy ---------- */

const list = (s: string) => s.split(/[,\n]/).map((x) => x.trim()).filter(Boolean);

function BrandForm({ b, reload, close }: { b: Row | null; reload: () => void; close: () => void }) {
  const [f, setF] = useState<Row>(() => b ? { ...b, objectives: b.objectives.join(', '), pillars: b.pillars.join(', '), hashtags: b.hashtags.join(' '), terminology: b.terminology.join('\n'), avoid: b.avoid.join(', '), colours: b.colours.join(', ') } : { name: '', kind: 'personal', tone: '', audience: '', industry: '', positioning: '', identity: '', objectives: '', frequencyPerWeek: 3, pillars: '', hashtags: '', terminology: '', avoid: '', cta: '', guidelines: '', colours: '', timezone: 'Africa/Johannesburg' });
  const save = useAction(async (api) => {
    const body = { name: f.name, kind: f.kind, tone: f.tone, audience: f.audience, industry: f.industry, positioning: f.positioning, identity: f.identity, objectives: list(f.objectives), frequencyPerWeek: Number(f.frequencyPerWeek) || 0, pillars: list(f.pillars), hashtags: f.hashtags.split(/[\s,]+/).filter(Boolean), terminology: f.terminology.split('\n').map((x: string) => x.trim()).filter(Boolean), avoid: list(f.avoid), cta: f.cta, guidelines: f.guidelines, colours: list(f.colours), timezone: f.timezone };
    if (b) await api.qera('PATCH', `/social/brands/${b.id}`, body); else await api.qera('POST', '/social/brands', body);
    return true;
  });
  const field = (k: string, label: string, el: 'input' | 'textarea' = 'input', hint = '') => <label className="cos-field">{label}{el === 'input' ? <input value={f[k] ?? ''} onChange={(e) => setF({ ...f, [k]: e.target.value })} placeholder={hint} /> : <textarea rows={3} value={f[k] ?? ''} onChange={(e) => setF({ ...f, [k]: e.target.value })} placeholder={hint} />}</label>;
  return (
    <section className="cos-card">
      <h3>{b ? `Edit ${b.name}` : 'New brand profile'}</h3>
      <div className="cos-grid two-tight">{field('name', 'Brand name')}<label className="cos-field">Kind<select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}><option value="personal">Personal</option><option value="corporate">Corporate</option></select></label></div>
      {field('identity', 'Identity and story', 'textarea')}
      <div className="cos-grid two-tight">{field('tone', 'Tone of voice', 'input', 'Warm, assured, understated')}{field('audience', 'Target audience', 'input', 'Founders and executives in Africa')}{field('industry', 'Industry')}{field('positioning', 'Market positioning')}</div>
      {field('objectives', 'Communication objectives (comma-separated)')}
      <div className="cos-grid two-tight">{field('pillars', 'Content pillars (comma-separated)')}<label className="cos-field">Posts a week<input type="number" min={0} max={70} value={f.frequencyPerWeek} onChange={(e) => setF({ ...f, frequencyPerWeek: e.target.value })} /></label></div>
      <div className="cos-grid two-tight">{field('hashtags', 'Approved hashtags', 'input', '#Leadership #CapeTown')}{field('avoid', 'Words to avoid (comma-separated)')}</div>
      {field('terminology', 'Preferred terminology (one per line: “customers => members”)', 'textarea')}
      <div className="cos-grid two-tight">{field('cta', 'Call to action', 'input', 'Join us.')}{field('colours', 'Brand colours (hex, comma-separated)')}</div>
      {field('guidelines', 'Brand guidelines', 'textarea', 'Paste guidelines, or upload them to the library as a guideline')}
      <div className="cos-row"><button type="button" className="btn small" disabled={save.pending || !f.name} onClick={() => void save.run().then((ok) => { if (ok) { reload(); close(); } })}>Save</button><button type="button" className="btn quiet small" onClick={close}>Cancel</button></div>
      <ActionError error={save.error} />
    </section>
  );
}

function Autonomy({ o, b, reload }: { o: Overview; b: Row; reload: () => void }) {
  const [level, setLevel] = useState<1 | 2 | 3>(b.autonomy);
  const [scope, setScope] = useState<Row>(b.autonomyScope);
  const [consent, setConsent] = useState(false);
  const [sensitiveReview, setSR] = useState<boolean>(b.sensitiveReview);
  const accs = o.accounts.filter((a) => a.brandId === b.id && a.status === 'connected');
  const save = useAction(async (api) => { await api.qera('PUT', `/social/brands/${b.id}/autonomy`, { level, scope, consent, sensitiveReview }); return true; });
  const toggle = (k: 'pillars' | 'accounts', v: string) => setScope((s) => ({ ...s, [k]: s[k].includes(v) ? s[k].filter((x: string) => x !== v) : [...s[k], v] }));
  return (
    <div className="soc-auto">
      <div className="soc-levels" role="radiogroup" aria-label="Publishing autonomy">{([1, 2, 3] as const).map((l) => <button key={l} type="button" role="radio" aria-checked={level === l} onClick={() => setLevel(l)} disabled={l === 3 && (!o.limits.autonomous || !o.flags.social_autonomous)}><b>Level {l} · {AUTONOMY_LEVELS[l].label}</b><small>{AUTONOMY_LEVELS[l].line}</small>{l === 3 && !o.limits.autonomous ? <em>QÉRA Executive</em> : null}</button>)}</div>
      {level === 3 ? <div className="soc-scope">
        <p className="cos-sm">QÉRA may publish on its own only within this scope. You can revoke it, or press the emergency pause, at any time.</p>
        <div className="cos-field">Content pillars<div className="cos-chips">{b.pillars.map((p: string) => <button key={p} type="button" className="cos-chip" aria-pressed={scope.pillars.includes(p)} onClick={() => toggle('pillars', p)}>{p}</button>)}</div></div>
        <div className="cos-field">Accounts<div className="cos-chips">{accs.map((a) => <button key={a.id} type="button" className="cos-chip" aria-pressed={scope.accounts.includes(a.id)} onClick={() => toggle('accounts', a.id)}><Plat p={a.platform} small /> {a.displayName || a.handle}</button>)}</div></div>
        <div className="cos-grid two-tight"><label className="cos-field">At most a day<input type="number" min={1} max={10} value={scope.maxPerDay} onChange={(e) => setScope({ ...scope, maxPerDay: Number(e.target.value) })} /></label><label className="cos-field">At most a week<input type="number" min={1} max={50} value={scope.maxPerWeek} onChange={(e) => setScope({ ...scope, maxPerWeek: Number(e.target.value) })} /></label><label className="cos-field">Until (optional)<input type="date" value={scope.until ?? ''} onChange={(e) => setScope({ ...scope, until: e.target.value || null })} /></label></div>
        <label className="cos-check"><input type="checkbox" checked={sensitiveReview} onChange={(e) => setSR(e.target.checked)} /> Keep sensitive subjects (politics, finance, health, legal, crises, offers) for my approval</label>
        <label className="cos-check"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} /> I authorise QÉRA to prepare, schedule and publish for {b.name} within this scope.</label>
      </div> : null}
      <button type="button" className="btn small" disabled={save.pending || (level === 3 && !consent)} onClick={() => void save.run().then(reload)}>Save autonomy</button>
      <ActionError error={save.error} />
    </div>
  );
}

function Team({ b }: { b: Row }) {
  const m = useResource((api) => api.qera<Row[]>('GET', `/social/brands/${b.id}/members`), [b.id]);
  const [email, setEmail] = useState(''), [role, setRole] = useState('editor');
  const add = useAction(async (api) => { await api.qera('POST', `/social/brands/${b.id}/members`, { email, role }); return true; });
  const rm = useAction(async (api, id: string) => { await api.qera('DELETE', `/social/brands/${b.id}/members/${id}`); return true; });
  return (
    <div className="soc-team"><b>Team</b>
      <ResourceView resource={m}>{(rows) => <ul className="soc-list plain">{rows.map((x) => <li key={x.userId}><span>{x.name} · {x.role}</span><button type="button" className="cos-link" onClick={() => void rm.run(x.userId).then(m.reload)}>Remove</button></li>)}{!rows.length ? <li className="cos-sm muted">Only you.</li> : null}</ul>}</ResourceView>
      <div className="cos-row wrap"><input className="soc-input" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="colleague@company.com" /><select value={role} onChange={(e) => setRole(e.target.value)}><option value="editor">Editor</option><option value="approver">Approver</option><option value="viewer">Viewer</option></select><button type="button" className="btn quiet small" disabled={!email.includes('@')} onClick={() => void add.run().then((ok) => { if (ok) { setEmail(''); m.reload(); } })}>Invite</button></div>
      <ActionError error={add.error ?? rm.error} />
    </div>
  );
}

function Brands({ o, reload }: { o: Overview; reload: () => void }) {
  const [editing, setEditing] = useState<Row | null | 'new'>(null);
  const archive = useAction(async (api, id: string) => { await api.qera('DELETE', `/social/brands/${id}`); return true; });
  if (editing) return <BrandForm b={editing === 'new' ? null : editing} reload={reload} close={() => setEditing(null)} />;
  return (
    <>
      <div className="cos-row spread"><p className="cos-sm muted">Each brand keeps its own voice, accounts and approvals. QÉRA never publishes one brand’s content to another’s accounts.</p><button type="button" className="btn small" onClick={() => setEditing('new')}><Ic name="plus" size={14} /> New brand</button></div>
      {o.brands.map((b) => (
        <section key={b.id} className="cos-card soc-brand">
          <div className="cos-row spread wrap"><div><p className="kick">{b.kind}{b.role !== 'owner' ? ` · you are ${b.role}` : ''}</p><h3>{b.name}</h3></div>{b.role === 'owner' ? <div className="cos-row"><button type="button" className="btn quiet small" onClick={() => setEditing(b)}>Edit profile</button><button type="button" className="btn quiet small" onClick={() => { if (window.confirm(`Archive ${b.name}? Its pending posts are cancelled.`)) void archive.run(b.id).then(reload); }}>Archive</button></div> : null}</div>
          <dl className="soc-dl">
            <div><dt>Tone</dt><dd>{b.tone || '–'}</dd></div><div><dt>Audience</dt><dd>{b.audience || '–'}</dd></div><div><dt>Pillars</dt><dd>{b.pillars.join(' · ') || '–'}</dd></div>
            <div><dt>Hashtags</dt><dd>{b.hashtags.join(' ') || '–'}</dd></div><div><dt>Rhythm</dt><dd>{b.frequencyPerWeek} a week</dd></div><div><dt>Accounts</dt><dd>{o.accounts.filter((a) => a.brandId === b.id).map((a) => `${platformLabel(a.platform)} (${a.displayName || a.handle})`).join(', ') || 'None'}</dd></div>
          </dl>
          {b.role === 'owner' ? <Autonomy o={o} b={b} reload={reload} /> : null}
          {b.role === 'owner' && o.limits.team ? <Team b={b} /> : null}
        </section>
      ))}
      <ActionError error={archive.error} />
    </>
  );
}

/* ---------- Campaigns ---------- */

function Campaigns({ o, reload }: { o: Overview; reload: () => void }) {
  const [f, setF] = useState({ brandId: o.brands[0]?.id ?? '', name: '', objective: '', startsOn: '', endsOn: '' });
  const make = useAction(async (api) => { await api.qera('POST', '/social/campaigns', { ...f, startsOn: f.startsOn || null, endsOn: f.endsOn || null }); return true; });
  const set = useAction(async (api, x: { id: string; status: string }) => { await api.qera('PATCH', `/social/campaigns/${x.id}`, { status: x.status }); return true; });
  return (
    <>
      <section className="cos-card"><h3>New campaign</h3>
        <div className="cos-grid two-tight"><label className="cos-field">Brand<select value={f.brandId} onChange={(e) => setF({ ...f, brandId: e.target.value })}>{o.brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label><label className="cos-field">Name<input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
          <label className="cos-field">Starts<input type="date" value={f.startsOn} onChange={(e) => setF({ ...f, startsOn: e.target.value })} /></label><label className="cos-field">Ends<input type="date" value={f.endsOn} onChange={(e) => setF({ ...f, endsOn: e.target.value })} /></label></div>
        <label className="cos-field">Objective<textarea rows={2} value={f.objective} onChange={(e) => setF({ ...f, objective: e.target.value })} /></label>
        <div className="cos-row"><button type="button" className="btn small" disabled={f.name.length < 2 || make.pending} onClick={() => void make.run().then(() => { setF({ ...f, name: '', objective: '' }); reload(); })}>Create</button><span className="cos-sm muted">Or ask QÉRA: “Prepare a campaign for our launch.”</span></div>
        <ActionError error={make.error} />
      </section>
      {o.campaigns.map((c) => (
        <section key={c.id} className="cos-card">
          <div className="cos-row spread wrap"><div><p className="kick">{o.brands.find((b) => b.id === c.brandId)?.name} · {c.posts} posts</p><h3>{c.name}</h3></div><select value={c.status} onChange={(e) => void set.run({ id: c.id, status: e.target.value }).then(reload)}>{['planning', 'active', 'completed', 'cancelled'].map((s) => <option key={s} value={s}>{s}</option>)}</select></div>
          <p className="cos-sm muted">{c.objective}{c.startsOn ? ` · ${c.startsOn} to ${c.endsOn ?? 'open'}` : ''}</p>
          <ul className="soc-list plain">{o.posts.filter((p) => p.campaignId === c.id).slice(0, 10).map((p) => <li key={p.id}><span>{p.title || p.body.slice(0, 60)}</span><small>{when(p.scheduledAt)}</small></li>)}</ul>
        </section>
      ))}
    </>
  );
}

/* ---------- Mood boards (Pinterest) ---------- */

function MoodBoards({ o, reload }: { o: Overview; reload: () => void }) {
  const pins = o.accounts.filter((a) => a.platform === 'pinterest' && a.status === 'connected');
  const [f, setF] = useState({ event: '', date: '', guests: '', venue: '', notes: '', saveToPinterest: false });
  const make = useAction(async (api) => api.qera<Row>('POST', '/social/moodboards', { event: f.event, date: f.date || null, guests: f.guests ? Number(f.guests) : null, venue: f.venue || null, notes: f.notes || null, saveToPinterest: f.saveToPinterest }));
  const del = useAction(async (api, id: string) => { await api.qera('DELETE', `/social/moodboards/${id}`); return true; });
  const connect = useAction(async (api, sandbox: boolean) => { const r = await api.qera<{ url: string }>('POST', '/social/connect/pinterest', { sandbox, returnTo: '/qera/social?tab=moodboards' }); window.location.href = r.url; return true; });
  const pinterest = o.platforms.find((p) => p.platform === 'pinterest');
  return (
    <>
      <section className="cos-card">
        <p className="kick">From your Pinterest</p><h3>A mood board for your event</h3>
        <p className="cos-sm muted">QÉRA reads the ideas you have saved on Pinterest — the themes you return to, the colours you favour — and builds a board for your event, with styling directions. You can also ask in Ask QÉRA: “Create a mood board for my garden wedding.”</p>
        {!pins.length ? <div className="cos-row wrap">{pinterest?.live ? <button type="button" className="btn small" onClick={() => void connect.run(false)}>Connect Pinterest</button> : <span className="cos-sm muted">Pinterest is awaiting app approval.</span>}{pinterest?.sandbox ? <button type="button" className="btn quiet small" onClick={() => void connect.run(true)}>Try with sample pins (sandbox)</button> : null}</div> : <>
          <div className="cos-grid two-tight"><label className="cos-field">Event<input value={f.event} onChange={(e) => setF({ ...f, event: e.target.value })} placeholder="Garden wedding reception" /></label><label className="cos-field">Date<input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></label>
            <label className="cos-field">Guests<input type="number" min={1} value={f.guests} onChange={(e) => setF({ ...f, guests: e.target.value })} /></label><label className="cos-field">Venue<input value={f.venue} onChange={(e) => setF({ ...f, venue: e.target.value })} /></label></div>
          <label className="cos-field">Anything else (optional)<input value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} placeholder="Candlelit, intimate, late summer" /></label>
          <label className="cos-check"><input type="checkbox" checked={f.saveToPinterest} onChange={(e) => setF({ ...f, saveToPinterest: e.target.checked })} /> Also save it to my Pinterest as a secret board</label>
          <button type="button" className="btn small" disabled={f.event.length < 3 || make.pending} onClick={() => void make.run().then((r) => { if (r) reload(); })}>{make.pending ? 'Reading your pins' : 'Create mood board'}</button>
        </>}
        <ActionError error={make.error ?? connect.error} />
      </section>
      {o.moodboards.map((m) => <Board key={m.id} m={m} onDelete={() => void del.run(m.id).then(reload)} />)}
    </>
  );
}

function Board({ m, onDelete }: { m: Row; onDelete: () => void }) {
  const b = m.board;
  return (
    <section className="cos-card soc-board">
      <div className="cos-row spread wrap"><div><p className="kick">Mood board{m.sandbox ? ' · sample pins (sandbox)' : ''}</p><h3>{b.title}</h3></div><div className="cos-row">{m.pinterestUrl ? <a className="btn quiet small" href={m.pinterestUrl} target="_blank" rel="noreferrer">Open on Pinterest</a> : null}<button type="button" className="cos-link" onClick={() => { if (window.confirm('Delete this mood board?')) onDelete(); }}>Delete</button></div></div>
      <p>{b.summary}</p>
      {b.palette.length ? <div className="soc-palette">{b.palette.map((c: Row) => <span key={c.name}><i style={{ background: c.hex }} />{c.name}</span>)}</div> : null}
      {b.themes.length ? <div className="cos-chips">{b.themes.map((t: Row) => <span key={t.name} className="cos-chip">{t.name} · {Math.round(t.weight * 100)}%</span>)}</div> : null}
      <div className="soc-pins">{b.pins.map((p: Row) => <figure key={p.id}>{p.imageUrl ? <img src={p.imageUrl} alt={p.title} loading="lazy" /> : null}<figcaption><b>{p.title}</b><small>{p.why}</small></figcaption></figure>)}</div>
      <dl className="soc-dl">{b.directions.map((d: Row) => <div key={d.area}><dt>{d.area}</dt><dd>{d.suggestion}</dd></div>)}</dl>
      {b.searches.length ? <p className="cos-sm muted">More on Pinterest: {b.searches.map((s: string) => <a key={s} className="cos-link" href={`https://www.pinterest.com/search/pins/?q=${encodeURIComponent(s)}`} target="_blank" rel="noreferrer">{s}</a>).reduce((acc: ReactNode[], x: ReactNode, i: number) => (i ? [...acc, ' · ', x] : [x]), [])}</p> : null}
    </section>
  );
}

/* ---------- Activity ---------- */

function Activity({ o }: { o: Overview }) {
  return (
    <section className="cos-card"><h3>Activity</h3>
      <p className="cos-sm muted">Everything you, your collaborators and QÉRA did in Social Studio.</p>
      <ul className="soc-activity">{o.activity.map((a) => <li key={a.id}><span className={`who ${a.actor}`}>{a.actor === 'qera' ? 'QÉRA' : a.actor === 'system' ? 'System' : a.actor === 'collaborator' ? 'Team' : 'You'}</span><span>{a.summary}</span><small>{when(a.at)}</small></li>)}</ul>
    </section>
  );
}
