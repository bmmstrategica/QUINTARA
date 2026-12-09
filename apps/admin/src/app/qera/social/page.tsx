'use client';

/**
 * QÉRA Social Studio in the Admin Console: aggregates only. Integration health per platform, API use and estimated
 * cost, publishing success and failure, the publishing queue, adoption, autonomy, entitlements and incidents.
 * Staff never see a member's tokens, captions, media or unpublished content.
 */
import { useState } from 'react';
import type { SocialLimits } from '@quintara/domain';
import { Loaded, useAdmin, useLoad, useRun } from '@/lib/admin';

interface PlatformRow { platform: string; label: string; configured: boolean; flag: string; accounts: { live: number; sandbox: number; attention: number }; api: { calls: number; errors: number; throttled: number; latencyMs: number; costUsd: number }; publishing: { published: number; failed: number; retries: number; successRate: number | null; avgMs: number } }
interface SocialAdmin {
  platforms: PlatformRow[];
  queue: Record<string, number | null>;
  adoption: Record<string, number>;
  autonomy: { level: number; brands: number }[];
  errors: { platform: string; outcome: string; status: number | null; error: string; at: string }[];
  incidents: { action: string; n: number; last: string }[];
  plans: { key: string; name: string; social: SocialLimits }[];
  flags: { key: string; stage: string; note: string }[];
  canManage: boolean;
}

const pct = (x: number | null) => (x == null ? '—' : `${Math.round(x * 1000) / 10}%`);
const FLAG_LABEL: Record<string, string> = { social_studio: 'Social Studio', social_instagram: 'Instagram', social_tiktok: 'TikTok', social_youtube: 'YouTube', social_linkedin: 'LinkedIn', social_x: 'X', social_facebook: 'Facebook', social_pinterest: 'Pinterest (and mood boards)', social_autonomous: 'Level 3 autonomous publishing', social_proactive: 'Proactive suggestions', social_sandbox: 'Sandbox connections (simulated)', social_media_generation: 'Image and video generation' };
const INCIDENT: Record<string, string> = { 'social.oauth.rejected': 'Connections refused or failed', 'social.paused': 'Emergency pauses', 'social.account.disconnected': 'Accounts disconnected', 'social.autonomy.changed': 'Autonomy changes' };

export default function SocialAdminPage() {
  const data = useLoad((a) => a.call<SocialAdmin>('GET', '/social'));
  return (
    <>
      <div className="ph"><div><p className="kick">Intelligence</p><h1>QÉRA Social Studio</h1><p className="lede">Integration health, publishing and adoption, in aggregate. Members’ credentials and unpublished content are never visible here.</p></div></div>
      <Loaded state={data}>{(d) => <Body d={d} reload={data.reload} />}</Loaded>
    </>
  );
}

function Body({ d, reload }: { d: SocialAdmin; reload: () => void }) {
  const q = d.queue, a = d.adoption;
  const published = d.platforms.reduce((s, p) => s + p.publishing.published, 0), failed = d.platforms.reduce((s, p) => s + p.publishing.failed, 0);
  const cost = d.platforms.reduce((s, p) => s + p.api.costUsd, 0);
  return (
    <>
      <div className="stats">
        <div className="stat"><span>People using Social Studio</span><b>{a.brand_users ?? 0}</b><small>{a.connected_users ?? 0} with a connected account · {a.active_30d ?? 0} active in 30 days</small></div>
        <div className="stat"><span>Brands</span><b>{a.brands ?? 0}</b><small>{d.autonomy.map((x) => `L${x.level}: ${x.brands}`).join(' · ') || 'No brands yet'}</small></div>
        <div className="stat"><span>Publishing success (30 days)</span><b>{pct(published + failed ? published / (published + failed) : null)}</b><small>{published} published · {failed} failed or needing action</small></div>
        <div className="stat"><span>Queue</span><b>{q.upcoming ?? 0}</b><small>{q.due ?? 0} due now · {q.processing ?? 0} processing · {q.held ?? 0} held by a pause</small></div>
        <div className="stat"><span>Posts (30 days)</span><b>{a.posts_30d ?? 0}</b><small>{a.qera_posts_30d ?? 0} prepared by QÉRA · {a.ai_month ?? 0} generations this month</small></div>
        <div className="stat"><span>Estimated API cost (30 days)</span><b>${cost.toFixed(2)}</b><small>{a.storageMb ?? 0} MB of media · {a.moodboards ?? 0} mood boards</small></div>
      </div>

      <section className="card">
        <div className="card-h"><h3>Platform integrations</h3></div>
        <p className="note">“Configured” means Quintara’s app credentials for the platform are on the server. A platform that is not configured can only be used in sandbox mode, which is simulated and never publishes.</p>
        <div style={{ overflowX: 'auto' }}>
          <table><thead><tr><th>Platform</th><th>Configured</th><th>Stage</th><th className="num">Live accounts</th><th className="num">Sandbox</th><th className="num">Reconnect</th><th className="num">API calls</th><th className="num">Errors</th><th className="num">429s</th><th className="num">Latency</th><th className="num">Published</th><th className="num">Failed</th><th className="num">Retries</th><th className="num">Success</th></tr></thead>
            <tbody>{d.platforms.map((p) => <tr key={p.platform}><td>{p.label}</td><td>{p.configured ? 'Yes' : 'Awaiting approval'}</td><td>{p.flag}</td><td className="num">{p.accounts.live}</td><td className="num">{p.accounts.sandbox}</td><td className="num">{p.accounts.attention}</td><td className="num">{p.api.calls}</td><td className="num">{p.api.errors}</td><td className="num">{p.api.throttled}</td><td className="num">{p.api.latencyMs ? `${p.api.latencyMs} ms` : '—'}</td><td className="num">{p.publishing.published}</td><td className="num">{p.publishing.failed}</td><td className="num">{p.publishing.retries}</td><td className="num">{pct(p.publishing.successRate)}</td></tr>)}</tbody></table>
        </div>
      </section>

      <div className="two">
        <section className="card">
          <div className="card-h"><h3>Background jobs</h3></div>
          <table><tbody>
            <tr><td>Due now</td><td className="num">{q.due ?? 0}</td></tr>
            <tr><td>Scheduled ahead</td><td className="num">{q.upcoming ?? 0}</td></tr>
            <tr><td>Publishing</td><td className="num">{q.publishing ?? 0}</td></tr>
            <tr><td>Processing at the platform</td><td className="num">{q.processing ?? 0}</td></tr>
            <tr><td>Held by an emergency pause</td><td className="num">{q.held ?? 0}</td></tr>
            <tr><td>Need the member’s action</td><td className="num">{q.needs_action ?? 0}</td></tr>
            <tr><td>Failed (7 days)</td><td className="num">{q.failed_7d ?? 0}</td></tr>
            <tr><td>Retried (30 days)</td><td className="num">{q.retried ?? 0}</td></tr>
            <tr><td>Average delay after the scheduled time</td><td className="num">{q.avg_delay_s != null ? `${q.avg_delay_s} s` : '—'}</td></tr>
            <tr><td>Simulated (sandbox) publications</td><td className="num">{q.sandbox_published ?? 0}</td></tr>
          </tbody></table>
        </section>
        <section className="card">
          <div className="card-h"><h3>Incidents (30 days)</h3></div>
          {d.incidents.length ? <table><tbody>{d.incidents.map((i) => <tr key={i.action}><td>{INCIDENT[i.action] ?? i.action}</td><td className="num">{i.n}</td><td className="num">{i.last}</td></tr>)}</tbody></table> : <p className="note">None.</p>}
          <div className="card-h"><h3>Recent publishing errors</h3></div>
          <p className="note">Platform error messages only; no content.</p>
          {d.errors.length ? <table><tbody>{d.errors.map((e, i) => <tr key={i}><td>{e.at}</td><td>{e.platform}</td><td>{e.outcome}{e.status ? ` · ${e.status}` : ''}</td><td>{e.error}</td></tr>)}</tbody></table> : <p className="note">None.</p>}
        </section>
      </div>

      <Flags d={d} reload={reload} />
      <Plans d={d} reload={reload} />
    </>
  );
}

function Flags({ d, reload }: { d: SocialAdmin; reload: () => void }) {
  const { api } = useAdmin();
  const { run, pending, error } = useRun();
  return (
    <section className="card">
      <div className="card-h"><h3>Capabilities</h3></div>
      <p className="note">Off hides and refuses a capability at once; nothing is deleted. Beta and internal follow the targeting in the QÉRA feature manager.</p>
      <table><tbody>{d.flags.map((f) => <tr key={f.key}><td>{FLAG_LABEL[f.key] ?? f.key}</td><td className="num">
        <select value={f.stage} disabled={!d.canManage || pending} aria-label={`Stage of ${FLAG_LABEL[f.key] ?? f.key}`} onChange={(e) => { const stage = e.target.value; if (stage === 'off' && !window.confirm(`Switch off ${FLAG_LABEL[f.key] ?? f.key}? Nothing is deleted.`)) return; void run(() => api.call('PUT', `/social/flags/${f.key}`, { stage }), reload); }}>
          {['off', 'internal', 'beta', 'live'].map((s) => <option key={s} value={s}>{s}</option>)}
        </select></td></tr>)}</tbody></table>
      {error ? <p className="err" role="alert">{error}</p> : null}
    </section>
  );
}

const NUM_KEYS: [keyof SocialLimits, string][] = [['accounts', 'Connected accounts'], ['brands', 'Brands'], ['monthlyPosts', 'Publications a month'], ['aiGenerations', 'QÉRA-prepared posts a month'], ['storageMb', 'Media storage (MB)']];
const BOOL_KEYS: [keyof SocialLimits, string][] = [['advancedAnalytics', 'Advanced analytics'], ['autonomous', 'Level 3 autonomy'], ['team', 'Team collaboration']];

function Plans({ d, reload }: { d: SocialAdmin; reload: () => void }) {
  const { api } = useAdmin();
  const { run, pending, error } = useRun();
  const [edit, setEdit] = useState<Record<string, SocialLimits>>({});
  return (
    <section className="card">
      <div className="card-h"><h3>Entitlements per plan</h3></div>
      <p className="note">Limits only. Prices are set on the QÉRA plans and approved by management; nothing here changes a price.</p>
      <div style={{ overflowX: 'auto' }}>
        <table><thead><tr><th>Entitlement</th>{d.plans.map((p) => <th key={p.key} className="num">{p.name}</th>)}</tr></thead>
          <tbody>
            {NUM_KEYS.map(([k, label]) => <tr key={k}><td>{label}</td>{d.plans.map((p) => { const v = (edit[p.key] ?? p.social)[k] as number; return <td key={p.key} className="num"><input type="number" min={0} value={v} disabled={!d.canManage} style={{ width: 90, textAlign: 'right' }} onChange={(e) => setEdit((x) => ({ ...x, [p.key]: { ...(x[p.key] ?? p.social), [k]: Number(e.target.value) } }))} /></td>; })}</tr>)}
            {BOOL_KEYS.map(([k, label]) => <tr key={k}><td>{label}</td>{d.plans.map((p) => { const v = Boolean((edit[p.key] ?? p.social)[k]); return <td key={p.key} className="num"><input type="checkbox" checked={v} disabled={!d.canManage} onChange={(e) => setEdit((x) => ({ ...x, [p.key]: { ...(x[p.key] ?? p.social), [k]: e.target.checked } }))} /></td>; })}</tr>)}
            {d.canManage ? <tr><td /><td colSpan={d.plans.length} className="num">{Object.keys(edit).length ? <button type="button" className="btn" disabled={pending} onClick={() => void run(async () => { for (const [key, limits] of Object.entries(edit)) await api.call('PUT', `/social/plans/${key}`, limits); }, () => { setEdit({}); reload(); })}>Save entitlements</button> : null}</td></tr> : null}
          </tbody></table>
      </div>
      {error ? <p className="err" role="alert">{error}</p> : null}
    </section>
  );
}
