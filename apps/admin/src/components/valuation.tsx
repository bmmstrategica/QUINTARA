'use client';

/**
 * The Company Valuation module of the Finance Centre: the executive dashboard, the simulation, the five methods,
 * the forecast and sensitivity, QÉRA's reading, and governance (snapshots, approval, independent valuations, the
 * assumption log and reports). The engine is the one the API uses (@quintara/domain), so every slider recalculates
 * here at once and a saved snapshot reproduces exactly what was on screen.
 *
 * Every figure says where it comes from: actual (the books), illustrative (never actual), a management assumption,
 * market data, or the model. An estimate is never presented as an independent valuation.
 */
import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import {
  ASSUMPTION_GROUPS, ASSUMPTION_INFO, ASSUMPTION_LIMITS, sensitivity, valuationIntelligence, valueCompany, VALUATION_DIVISION_LABELS, VALUATION_DIVISIONS,
  VALUATION_METHOD_LABELS, VALUATION_METHODS, VALUATION_PRESETS, VALUATION_SCENARIO_LABELS, VALUATION_SCENARIOS, VALUATION_SOURCE_LABELS,
  displaySymbol, shownMajor,
} from '@quintara/domain';
import type { ValuationAssumptions, ValuationBaseline, ValuationResult, ValuationScenario, ValuationSource, ValuationMethod, ValuationDivision } from '@quintara/domain';
import { Icon, QMark } from '@/components/shell';
import { Drawer } from '@/components/drawer';
import { Loaded, useAdmin, useLoad, useRun } from '@/lib/admin';
import { Download, FinanceHeader, useFinanceAccess } from '@/lib/finance';

/* ---------- Shapes from the API ---------- */

interface Snapshot {
  id: string; label: string; purpose: string; scenario: string; dataSource: 'actual' | 'illustrative'; status: string; note: string;
  enterpriseValue: number; equityValue: number; low: number; high: number; pricePerShare: number; healthScore: number; sha256: string;
  createdAt: string; approvedAt: string | null; preparedBy: string | null; preparedById: string | null; approvedBy: string | null; decisionNote: string | null;
  verifiedValue: number | null; verifiedBy: string | null; verifiedOn: string | null; verifiedNote: string | null;
}
interface FullSnapshot extends Snapshot { baseline: ValuationBaseline; assumptions: ValuationAssumptions; result: ValuationResult }
interface ScenarioState { assumptions: ValuationAssumptions; updatedAt: string | null; updatedBy: string | null; saved: boolean }
interface LogRow { id: string; scenario: string; field: string; before: unknown; after: unknown; reason: string; changedAt: string; changedBy: string | null }
interface Overview {
  access: { view: boolean; post: boolean; approve: boolean; audit: boolean; investor: boolean };
  investorView: false; source: 'actual' | 'illustrative'; actualAvailable: boolean; actualSufficient: boolean; minActualRevenue: number;
  baseline: ValuationBaseline; actualBaseline: ValuationBaseline | null; scenarios: Record<ValuationScenario, ScenarioState>;
  history: { period: string; revenue: number; ebitda: number; value: number; source: 'actual' | 'illustrative' }[];
  snapshots: Snapshot[]; log: LogRow[];
  approved: { id: string; label: string; baseline: ValuationBaseline; assumptions: ValuationAssumptions; enterpriseValue: number; approvedAt: string; verifiedValue: number | null; verifiedBy: string | null; verifiedOn: string | null } | null;
  peers: { name: string; examples: string; evRevenue: number; evEbitda: number }[];
}
interface InvestorOverview { access: Overview['access']; investorView: true; snapshots: Snapshot[]; latest: FullSnapshot | null }

/* ---------- Formatting ---------- */

export const R = (n: number | null | undefined, digits = 1) => {
  if (n === null || n === undefined || !Number.isFinite(n)) return '–';
  const d = shownMajor(n), v = Math.abs(d.value), c = d.symbol;
  const s = v >= 1e9 ? `${c} ${(v / 1e9).toFixed(2)}bn` : v >= 1e6 ? `${c} ${(v / 1e6).toFixed(digits)}m` : v >= 1e3 ? `${c} ${Math.round(v / 1e3)}k` : `${c} ${v.toFixed(0)}`;
  return d.value < 0 ? `−${s}` : s;
};
const perShare = (n: number) => { const d = shownMajor(n); return `${d.symbol} ${d.value.toFixed(2)}`; };
const P = (x: number | null | undefined, d = 1) => (x === null || x === undefined || !Number.isFinite(x) ? '–' : `${(x * 100).toFixed(d)}%`);
const signed = (x: number, f: (n: number) => string) => { const t = f(Math.abs(x)), sign = x >= 0 ? '+' : '−'; return t.startsWith('≈ ') ? `≈ ${sign}${t.slice(2)}` : `${sign}${t}`; };
const month = (p: string) => new Date(`${p}-01T00:00:00Z`).toLocaleDateString('en-ZA', { month: 'short', year: '2-digit', timeZone: 'UTC' });
const fmtAssumption = (key: string, v: number) => {
  const kind = ASSUMPTION_LIMITS[key as keyof ValuationAssumptions]?.[3];
  return kind === 'pct' ? P(v, 1) : kind === 'x' ? `${v.toFixed(2)}×` : kind === 'rand' ? R(v) : v.toFixed(2);
};
const cloneA = (a: ValuationAssumptions): ValuationAssumptions => ({ ...a, divisionMultiples: { ...a.divisionMultiples }, weights: { ...a.weights } });

const SOURCE_TONE: Record<ValuationSource, string> = { actual: 'ok', illustrative: 'warn', assumption: 'gold', market: '', derived: 'plain' };
function Src({ s, short }: { s: ValuationSource; short?: boolean }) {
  const label = short ? { actual: 'Actual', illustrative: 'Illustrative', assumption: 'Assumption', market: 'Market data', derived: 'Model' }[s] : VALUATION_SOURCE_LABELS[s];
  return <span className={`tag val-src ${SOURCE_TONE[s]}`} title={VALUATION_SOURCE_LABELS[s]}>{label}</span>;
}
const STATUS: Record<string, [string, string]> = { draft: ['Draft', ''], submitted: ['Awaiting approval', 'warn'], approved: ['Approved', 'ok'], returned: ['Returned', 'bad'], superseded: ['Superseded', 'plain'] };
const Status = ({ s }: { s: string }) => <span className={`tag ${STATUS[s]?.[1] ?? ''}`}>{STATUS[s]?.[0] ?? s}</span>;

/* ---------- Charts (SVG, no libraries) ---------- */

function LineChart({ points, marks = [], height = 180, label }: { points: { x: string; y: number }[]; marks?: { x: string; y: number; label: string }[]; height?: number; label: string }) {
  const W = 640, H = height, pad = { l: 56, r: 14, t: 14, b: 26 };
  const ys = [...points.map((p) => p.y), ...marks.map((m) => m.y)];
  const max = Math.max(...ys, 1) * 1.08, min = Math.min(0, ...ys);
  const x = (i: number) => pad.l + (i / Math.max(1, points.length - 1)) * (W - pad.l - pad.r);
  const y = (v: number) => pad.t + (1 - (v - min) / (max - min)) * (H - pad.t - pad.b);
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.y).toFixed(1)}`).join(' ');
  const area = `${d} L${x(points.length - 1)},${y(min)} L${x(0)},${y(min)} Z`;
  const ticks = [0, 0.5, 1].map((t) => min + (max - min) * t);
  return (
    <svg className="val-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
      <defs><linearGradient id="valArea" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="var(--v-em2)" stopOpacity=".35" /><stop offset="1" stopColor="var(--v-em2)" stopOpacity="0" /></linearGradient></defs>
      {ticks.map((t) => <g key={t}><line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} className="grid" /><text x={pad.l - 8} y={y(t) + 4} textAnchor="end">{R(t, 0)}</text></g>)}
      <path d={area} fill="url(#valArea)" />
      <path d={d} className="ln" />
      {points.map((p, i) => <g key={p.x}><circle cx={x(i)} cy={y(p.y)} r={i === points.length - 1 ? 4.5 : 2.5} className={i === points.length - 1 ? 'dot last' : 'dot'} />{i % 2 === points.length % 2 || i === points.length - 1 ? <text x={x(i)} y={H - 6} textAnchor="middle">{month(p.x)}</text> : null}</g>)}
      {marks.map((m) => { const i = points.findIndex((p) => p.x === m.x); if (i < 0) return null; return <g key={m.label}><rect x={x(i) - 5} y={y(m.y) - 5} width="10" height="10" transform={`rotate(45 ${x(i)} ${y(m.y)})`} className="mk" /><title>{m.label}</title></g>; })}
    </svg>
  );
}

function Football({ result, extra = [] }: { result: ValuationResult; extra?: { label: string; low: number; value: number; high: number; tone?: string }[] }) {
  const rows = [...result.methods.map((m) => ({ label: m.label, low: m.low, value: m.value, high: m.high, weight: m.weight, usable: m.usable, tone: '' })), ...extra.map((e) => ({ ...e, weight: 0, usable: true, tone: e.tone ?? 'alt' }))];
  const max = Math.max(...rows.map((r) => Math.max(r.high, r.value)), result.high) * 1.06 || 1;
  const pos = (v: number) => `${Math.max(0, Math.min(100, (v / max) * 100))}%`;
  return (
    <div className="val-ff" role="table" aria-label="Valuation range by method">
      {rows.map((r) => (
        <div className={`val-ff-row${r.usable ? '' : ' off'} ${r.tone}`} role="row" key={r.label}>
          <div className="lb" role="cell"><b>{r.label}</b><small>{r.usable ? (r.weight ? `Weight ${Math.round(r.weight * 100)}%` : 'Reference') : 'Not used · no positive value'}</small></div>
          <div className="track" role="cell">
            {r.usable ? <><span className="rng" style={{ left: pos(Math.max(0, r.low)), width: `calc(${pos(r.high)} - ${pos(Math.max(0, r.low))})` }} /><span className="pt" style={{ left: pos(r.value) }} /></> : null}
            <span className="ev" style={{ left: pos(result.enterpriseValue) }} aria-hidden="true" />
          </div>
          <div className="v" role="cell">{r.usable ? R(r.value) : '–'}</div>
        </div>
      ))}
      <div className="val-ff-foot"><span><i className="pt" /> Point value</span><span><i className="rng" /> Range</span><span><i className="ev" /> Weighted {R(result.enterpriseValue)}</span></div>
    </div>
  );
}

function Gauge({ score, label, size = 132 }: { score: number; label: string; size?: number }) {
  const r = 52, c = 2 * Math.PI * r, arc = c * 0.75, fill = arc * Math.max(0, Math.min(100, score)) / 100;
  return (
    <svg className="val-gauge" viewBox="0 0 132 132" width={size} height={size} role="img" aria-label={`Financial health ${score} out of 100, ${label}`}>
      <circle cx="66" cy="66" r={r} className="bg" strokeDasharray={`${arc} ${c}`} transform="rotate(135 66 66)" />
      <circle cx="66" cy="66" r={r} className="fg" strokeDasharray={`${fill} ${c}`} transform="rotate(135 66 66)" />
      <text x="66" y="68" textAnchor="middle" className="n">{score}</text>
      <text x="66" y="88" textAnchor="middle" className="l">{label}</text>
    </svg>
  );
}

function Donut({ parts }: { parts: { label: string; value: number }[] }) {
  const total = parts.reduce((s, p) => s + p.value, 0) || 1;
  const r = 46, c = 2 * Math.PI * r;
  let off = 0;
  return (
    <svg className="val-donut" viewBox="0 0 120 120" role="img" aria-label="Ownership">
      {parts.map((p, i) => { const len = (p.value / total) * c; const el = <circle key={p.label} cx="60" cy="60" r={r} className={`s${i % 6}`} strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-off} transform="rotate(-90 60 60)" />; off += len; return el; })}
    </svg>
  );
}

function ForecastChart({ result }: { result: ValuationResult }) {
  const W = 640, H = 220, pad = { l: 56, r: 56, t: 12, b: 26 };
  const fc = result.forecast;
  const maxR = Math.max(...fc.map((f) => f.totalRevenue), 1) * 1.1;
  const minE = Math.min(0, ...fc.map((f) => f.ebitda));
  const maxEV = Math.max(...fc.map((f) => f.enterpriseValue), 1) * 1.1;
  const bw = (W - pad.l - pad.r) / fc.length;
  const y = (v: number) => pad.t + (1 - (v - minE) / (maxR - minE)) * (H - pad.t - pad.b);
  const yv = (v: number) => pad.t + (1 - v / maxEV) * (H - pad.t - pad.b);
  const evPath = fc.map((f, i) => `${i ? 'L' : 'M'}${pad.l + bw * (i + 0.5)},${yv(f.enterpriseValue)}`).join(' ');
  return (
    <svg className="val-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Five-year forecast: revenue by division, EBITDA and enterprise value">
      <line x1={pad.l} x2={W - pad.r} y1={y(0)} y2={y(0)} className="grid" />
      {[0.5, 1].map((t) => <g key={t}><line x1={pad.l} x2={W - pad.r} y1={y(maxR * t)} y2={y(maxR * t)} className="grid" /><text x={pad.l - 8} y={y(maxR * t) + 4} textAnchor="end">{R(maxR * t, 0)}</text><text x={W - pad.r + 8} y={yv(maxEV * t) + 4}>{R(maxEV * t, 0)}</text></g>)}
      {fc.map((f, i) => {
        let acc = 0;
        const x0 = pad.l + bw * i + bw * 0.16;
        return (
          <g key={f.year}>
            {VALUATION_DIVISIONS.map((d, k) => { const h = y(acc) - y(acc + f.revenue[d]); const el = <rect key={d} x={x0} y={y(acc + f.revenue[d])} width={bw * 0.38} height={Math.max(0, h)} className={`dv d${k}`}><title>{`${VALUATION_DIVISION_LABELS[d]}: ${R(f.revenue[d])}`}</title></rect>; acc += f.revenue[d]; return el; })}
            <rect x={x0 + bw * 0.4} y={f.ebitda >= 0 ? y(f.ebitda) : y(0)} width={bw * 0.24} height={Math.max(1, Math.abs(y(0) - y(f.ebitda)))} className="eb"><title>{`EBITDA ${R(f.ebitda)}`}</title></rect>
            <text x={pad.l + bw * (i + 0.5)} y={H - 6} textAnchor="middle">Year {f.year}</text>
          </g>
        );
      })}
      <path d={evPath} className="ln gold" />
      {fc.map((f, i) => <circle key={f.year} cx={pad.l + bw * (i + 0.5)} cy={yv(f.enterpriseValue)} r="3.5" className="dot gold"><title>{`Enterprise value ${R(f.enterpriseValue)}`}</title></circle>)}
    </svg>
  );
}

function Heat({ grid, fmtRow, fmtCol, mid }: { grid: { rowLabel: string; colLabel: string; rows: number[]; cols: number[]; values: number[][] }; fmtRow: (n: number) => string; fmtCol: (n: number) => string; mid: number }) {
  const all = grid.values.flat(); const lo = Math.min(...all), hi = Math.max(...all);
  return (
    <div className="tblw" tabIndex={0}>
      <table className="val-heat">
        <caption>{grid.rowLabel} down, {grid.colLabel} across · {displaySymbol() === 'R' ? 'rand' : `${displaySymbol()}, approximate`}</caption><thead><tr><th />{grid.cols.map((c) => <th key={c}>{fmtCol(c)}</th>)}</tr></thead>
        <tbody>{grid.rows.map((r, i) => <tr key={r}><th>{fmtRow(r)}</th>{grid.values[i]!.map((v, j) => {
          const t = hi > lo ? (v - lo) / (hi - lo) : 0.5;
          return <td key={j} className={i === 2 && j === 2 ? 'mid' : ''} style={{ background: `color-mix(in srgb, var(--v-em2) ${Math.round(8 + t * 52)}%, transparent)` }} title={`${R(v)} · ${signed(v - mid, (n) => R(n))} against the centre`}>{R(v).replace('R ', '')}</td>;
        })}</tr>)}</tbody>
      </table>
    </div>
  );
}

/* ---------- Sliders ---------- */

function Slider({ k, a, base, onChange, disabled }: { k: keyof typeof ASSUMPTION_INFO; a: ValuationAssumptions; base: ValuationAssumptions; onChange: (k: keyof ValuationAssumptions, v: number) => void; disabled?: boolean }) {
  const lim = ASSUMPTION_LIMITS[k]!;
  const info = ASSUMPTION_INFO[k];
  const v = a[k] as number, was = base[k] as number;
  const kind = lim[3];
  const shown = kind === 'pct' ? +(v * 100).toFixed(2) : kind === 'rand' ? Math.round(v) : +v.toFixed(2);
  const changed = Math.abs(v - was) > 1e-9;
  return (
    <label className={`val-sl${changed ? ' changed' : ''}`}>
      <span className="t"><b>{info.label}</b><Src s={info.source} short /></span>
      <span className="c">
        <input type="range" min={lim[0]} max={lim[1]} step={lim[2]} value={v} disabled={disabled} onChange={(e) => onChange(k, Number(e.target.value))} aria-label={info.label} />
        <span className="n">
          <input type="number" value={shown} step={kind === 'pct' ? lim[2] * 100 : lim[2]} disabled={disabled} aria-label={`${info.label}, value`}
            onChange={(e) => { const n = Number(e.target.value); if (Number.isFinite(n)) onChange(k, Math.min(lim[1], Math.max(lim[0], kind === 'pct' ? n / 100 : n))); }} />
          <i>{kind === 'pct' ? '%' : kind === 'x' ? '×' : kind === 'rand' ? 'R' : ''}</i>
        </span>
      </span>
      {changed ? <small>Saved: {fmtAssumption(k, was)}</small> : null}
    </label>
  );
}

/* ---------- The page ---------- */

type Tab = 'dashboard' | 'simulate' | 'methods' | 'forecast' | 'qera' | 'governance';
const TABS: [Tab, string][] = [['dashboard', 'Dashboard'], ['simulate', 'Simulation'], ['methods', 'Methods'], ['forecast', 'Forecast & sensitivity'], ['qera', 'QÉRA intelligence'], ['governance', 'Reports & governance']];

export function ValuationModule() {
  const access = useFinanceAccess();
  const [source, setSource] = useState<'auto' | 'actual' | 'illustrative'>('auto');
  const state = useLoad((api) => api.finance<Overview | InvestorOverview>('GET', `/valuation?source=${source}`), [source]);
  return (
    <div className="val">
      <Loaded state={state}>{(o) => o.investorView ? <InvestorView o={o} /> : <Workspace o={o} source={source} setSource={setSource} reload={state.reload} canView={access.view} />}</Loaded>
    </div>
  );
}

function Workspace({ o, source, setSource, reload }: { o: Overview; source: string; setSource: (s: 'auto' | 'actual' | 'illustrative') => void; reload: () => void; canView: boolean }) {
  const { api } = useAdmin();
  const [tab, setTab] = useState<Tab>('dashboard');
  const [scenario, setScenario] = useState<ValuationScenario>('base');
  const saved = o.scenarios[scenario].assumptions;
  const [work, setWork] = useState<ValuationAssumptions>(() => cloneA(saved));
  useEffect(() => { setWork(cloneA(o.scenarios[scenario].assumptions)); }, [scenario, o]);
  const dirty = JSON.stringify(work) !== JSON.stringify(saved);
  const b = o.baseline;
  const result = useMemo(() => valueCompany(b, work), [b, work]);
  const savedResult = useMemo(() => valueCompany(b, saved), [b, saved]);
  const scenarioResults = useMemo(() => Object.fromEntries(VALUATION_SCENARIOS.map((k) => [k, valueCompany(b, k === scenario ? work : o.scenarios[k].assumptions)])) as Record<ValuationScenario, ValuationResult>, [b, o, work, scenario]);
  const approvedResult = useMemo(() => (o.approved ? valueCompany(o.approved.baseline, o.approved.assumptions) : null), [o.approved]);
  const [saving, setSaving] = useState(false);
  const [snapOpen, setSnapOpen] = useState(false);
  const set = (k: keyof ValuationAssumptions, v: number) => setWork((w) => ({ ...w, [k]: v }));

  const reportUrl = (format: 'pdf' | 'xlsx') => api.financeUrl(`/valuation/report?format=${format}&scenario=${scenario}&source=${source}`);
  return (
    <>
      <FinanceHeader title="Company valuation" lede="Quintara’s estimated value across its divisions, five methods and three scenarios — recalculated as the books and the assumptions change."
        actions={<><Download href={reportUrl('pdf')}>Board report (PDF)</Download><Download href={reportUrl('xlsx')}>Model (Excel)</Download></>} />

      <Provenance o={o} source={source} setSource={setSource} result={result} />

      <div className="val-scen" role="tablist" aria-label="Scenario">
        {VALUATION_SCENARIOS.map((k) => {
          const r = scenarioResults[k];
          return (
            <button key={k} role="tab" aria-selected={scenario === k} className={`val-scen-c ${k}`} onClick={() => setScenario(k)}>
              <span className="k">{VALUATION_SCENARIO_LABELS[k]}{k === scenario && dirty ? <em>Unsaved</em> : null}</span>
              <b>{R(r.enterpriseValue)}</b>
              <small>{R(r.low)} – {R(r.high)} · equity {R(r.equity.equityValue)}</small>
            </button>
          );
        })}
      </div>

      {dirty ? (
        <div className="val-dirty" role="status">
          <span><Icon name="edit" /> You are simulating changes to the {VALUATION_SCENARIO_LABELS[scenario].toLowerCase()}: <b>{signed(result.enterpriseValue - savedResult.enterpriseValue, (n) => R(n))}</b> against the saved assumptions. Reports use saved assumptions.</span>
          <span className="row">
            <button className="btn ghost sm" onClick={() => setWork(cloneA(saved))}>Discard</button>
            {o.access.post ? <button className="btn green sm" onClick={() => setSaving(true)}>Save assumptions</button> : null}
          </span>
        </div>
      ) : null}

      <nav className="val-tabs" aria-label="Valuation">
        {TABS.map(([k, l]) => <button key={k} aria-current={tab === k ? 'page' : undefined} onClick={() => setTab(k)}>{l}</button>)}
      </nav>

      {tab === 'dashboard' ? <Dashboard o={o} result={result} scenario={scenario} scenarioResults={scenarioResults} approvedResult={approvedResult} /> : null}
      {tab === 'simulate' ? <Simulation o={o} work={work} saved={saved} set={set} setWork={setWork} result={result} savedResult={savedResult} scenario={scenario} onSave={() => setSaving(true)} onSnapshot={() => setSnapOpen(true)} /> : null}
      {tab === 'methods' ? <Methods o={o} result={result} work={work} /> : null}
      {tab === 'forecast' ? <ForecastTab b={b} result={result} work={work} /> : null}
      {tab === 'qera' ? <QeraTab o={o} work={work} scenario={scenario} /> : null}
      {tab === 'governance' ? <Governance o={o} reload={reload} onSnapshot={() => setSnapOpen(true)} scenario={scenario} source={source} /> : null}

      {saving ? <SaveDrawer scenario={scenario} work={work} saved={saved} onClose={() => setSaving(false)} onDone={() => { setSaving(false); reload(); }} /> : null}
      {snapOpen ? <SnapshotDrawer scenario={scenario} source={source} dirty={dirty} work={work} o={o} onClose={() => setSnapOpen(false)} onDone={() => { setSnapOpen(false); reload(); setTab('governance'); }} /> : null}
    </>
  );
}

function Provenance({ o, source, setSource, result }: { o: Overview; source: string; setSource: (s: 'auto' | 'actual' | 'illustrative') => void; result: ValuationResult }) {
  const illustrative = o.baseline.source === 'illustrative';
  return (
    <div className={`val-prov${illustrative ? ' ill' : ''}`}>
      <div>
        <b>{illustrative ? 'Illustrative figures — not Quintara’s actual results' : 'Actual figures from the books'}</b>
        <p>{illustrative
          ? (o.actualAvailable && !o.actualSufficient ? `The ledger’s last twelve months (${R(VALUATION_DIVISIONS.reduce((s, d) => s + (o.actualBaseline?.revenue[d] ?? 0), 0))} revenue) are below ${R(o.minActualRevenue)}, too young to value, so the model runs on clearly labelled illustrative figures.` : 'The model runs on illustrative figures to demonstrate it. Switch to actual figures at any time.')
          : `Revenue, margins, cash, debt, members, partnerships and the cap table are read from the ledger and Quintara’s records as at ${o.baseline.asAt}.`}
          {' '}Every value here is a <b>management estimate</b>{o.approved?.verifiedValue ? <>; the last approved valuation was independently valued at <b>{R(o.approved.verifiedValue)}</b> by {o.approved.verifiedBy}</> : ', not an independent valuation'}.</p>
      </div>
      <div className="seg" role="group" aria-label="Figures">
        {(['auto', 'actual', 'illustrative'] as const).map((s) => <button key={s} aria-pressed={source === s} onClick={() => setSource(s)} disabled={s === 'actual' && !o.actualAvailable}>{s === 'auto' ? 'Automatic' : s === 'actual' ? 'Actual' : 'Illustrative'}</button>)}
      </div>
      <span className="val-conf">{result.confidence} confidence</span>
    </div>
  );
}

/* ---------- Dashboard ---------- */

function Dashboard({ o, result: r, scenario, scenarioResults, approvedResult }: { o: Overview; result: ValuationResult; scenario: ValuationScenario; scenarioResults: Record<ValuationScenario, ValuationResult>; approvedResult: ValuationResult | null }) {
  const src: ValuationSource = o.baseline.source;
  const last = o.history.at(-1), first = o.history[0];
  const histChange = first && last && first.value ? last.value / first.value - 1 : null;
  const vsApproved = approvedResult ? r.enterpriseValue / approvedResult.enterpriseValue - 1 : null;
  const pos = (v: number) => `${Math.max(0, Math.min(100, (v - r.low * 0.8) / (r.high * 1.1 - r.low * 0.8) * 100))}%`;
  const sotpTotal = r.sotp.reduce((s, x) => s + x.value, 0) || 1;
  const fc = r.forecast;
  return (
    <>
      <section className="val-hero">
        <div className="main">
          <span className="kick">Estimated enterprise value · {VALUATION_SCENARIO_LABELS[scenario]}</span>
          <b className="big">{R(r.enterpriseValue, 2)}</b>
          <div className="range" aria-label={`Range ${R(r.low)} to ${R(r.high)}`}>
            <span className="bar"><i style={{ left: pos(r.low), width: `calc(${pos(r.high)} - ${pos(r.low)})` }} /><em style={{ left: pos(r.enterpriseValue) }} /></span>
            <span className="ends"><small>{R(r.low)}</small><small>{r.confidence} confidence</small><small>{R(r.high)}</small></span>
          </div>
          <div className="facts">
            <div><small>Equity value</small><b>{R(r.equity.equityValue)}</b></div>
            <div><small>Value per share</small><b>{perShare(r.shares.pricePerShare)}</b></div>
            <div><small>12-month change</small><b className={histChange !== null && histChange < 0 ? 'dn' : 'up'}>{histChange === null ? '–' : signed(histChange, (n) => P(n))}</b></div>
            <div><small>Vs last approved</small><b className={vsApproved !== null && vsApproved < 0 ? 'dn' : 'up'}>{vsApproved === null ? 'None yet' : signed(vsApproved, (n) => P(n))}</b></div>
          </div>
        </div>
        <div className="hs">
          <Gauge score={r.health.score} label={r.health.label} />
          <span className="hcap">Financial health</span>
          <div className="inv"><small>Investor attractiveness</small><b>{r.investor.score}<i>/100</i></b><span>{r.investor.label}</span></div>
        </div>
      </section>

      <section className="val-kpis">
        {([
          ['Revenue, last 12 months', R(r.ttm.revenue), `${signed(r.ttm.growth, (n) => P(n))} on the year before`, src],
          ['ARR', R(r.ttm.arr), 'subscriptions, platform and retainers', src],
          ['MRR', R(r.ttm.mrr), 'membership subscriptions', src],
          ['EBITDA, last 12 months', R(r.ttm.ebitda), `${P(r.ttm.ebitdaMargin)} margin`, src],
          ['Gross margin', P(r.ttm.grossMargin), 'weighted across divisions', src],
          ['Free cash flow, year 1', R(fc[0]!.fcf), `${R(fc[4]!.fcf)} by year 5`, 'derived'],
          ['Cash', R(o.baseline.cash), `debt ${R(o.baseline.debt)}`, src],
          ['Rule of 40', r.investor.ruleOf40.toFixed(0), `growth + EBITDA margin`, 'derived'],
        ] as [string, string, string, ValuationSource][]).map(([l, v, d, s]) => (
          <div className="val-kpi" key={l}><span>{l}</span><b>{v}</b><small>{d}</small><Src s={s} short /></div>
        ))}
      </section>

      <div className="val-g2">
        <section className="card">
          <div className="card-h"><h3>Valuation history</h3><Src s={o.history[0]?.source ?? src} short /></div>
          {o.history.length ? <LineChart label="Indicative enterprise value over twelve months" points={o.history.map((h) => ({ x: h.period, y: h.value }))}
            marks={o.snapshots.filter((s) => s.status === 'approved' || s.status === 'superseded').map((s) => ({ x: s.createdAt.slice(0, 7), y: s.enterpriseValue, label: `${s.label}: ${R(s.enterpriseValue)}` }))} /> : <p className="muted">No history yet.</p>}
          <p className="muted small">Indicative value each month on the forward-multiples method, from the trailing twelve months{o.history[0]?.source === 'illustrative' ? ' (illustrative path)' : ' in the ledger'}. Diamonds mark approved valuations.</p>
        </section>
        <section className="card">
          <div className="card-h"><h3>Scenarios</h3></div>
          <div className="val-scen-bars">
            {VALUATION_SCENARIOS.map((k) => {
              const s = scenarioResults[k]; const max = scenarioResults.bull.high * 1.05 || 1;
              return <div key={k} className={`b ${k}`}><span>{VALUATION_SCENARIO_LABELS[k]}</span><div className="t"><i style={{ left: `${s.low / max * 100}%`, width: `${(s.high - s.low) / max * 100}%` }} /><em style={{ left: `${s.enterpriseValue / max * 100}%` }} /></div><b>{R(s.enterpriseValue)}</b></div>;
            })}
          </div>
          <p className="muted small">{r.investor.positioning}</p>
          <dl className="val-dl">
            <div><dt>Growth trajectory</dt><dd>{R(r.ttm.revenue)} → {R(fc[4]!.totalRevenue)} revenue in five years ({P((fc[4]!.totalRevenue / Math.max(1, r.ttm.revenue)) ** (1 / 5) - 1)} a year)</dd></div>
            <div><dt>Margin path</dt><dd>{P(r.ttm.ebitdaMargin)} → {P(fc[4]!.ebitdaMargin)} EBITDA margin</dd></div>
            <div><dt>Net revenue retention</dt><dd>{P(r.investor.nrr, 0)}{r.investor.ltvToCac ? ` · LTV/CAC ${r.investor.ltvToCac.toFixed(1)}×` : ''}{r.investor.paybackMonths ? ` · payback ${r.investor.paybackMonths.toFixed(0)} months` : ''}</dd></div>
          </dl>
        </section>
      </div>

      <div className="val-g2">
        <section className="card">
          <div className="card-h"><h3>Value by division</h3><span className="muted small">Sum of the parts · {R(sotpTotal)}</span></div>
          <div className="val-stack" aria-hidden="true">{r.sotp.map((s, i) => <i key={s.division} className={`d${i}`} style={{ width: `${s.value / sotpTotal * 100}%` }} title={`${s.label}: ${R(s.value)}`} />)}</div>
          <table className="val-t">
            <thead><tr><th>Division</th><th>Revenue (12m)</th><th>Margin</th><th>Value</th><th>Share</th></tr></thead>
            <tbody>{r.sotp.map((s, i) => <tr key={s.division}><td><i className={`sw d${i}`} />{s.label}</td><td>{R(r.ttm.revenueByDivision[s.division])}</td><td>{P(s.margin, 0)}</td><td>{R(s.value)}</td><td>{P(s.value / sotpTotal, 0)}</td></tr>)}</tbody>
          </table>
          <p className="muted small">Central costs are allocated once across the divisions, internal revenue is eliminated, and cash is added once in the equity bridge, so nothing is counted twice.</p>
        </section>
        <section className="card">
          <div className="card-h"><h3>Ownership and share value</h3><Src s={o.baseline.source === 'actual' && !o.baseline.notes.some((n) => n.includes('cap table has no')) ? 'actual' : 'illustrative'} short /></div>
          <div className="val-own">
            <Donut parts={r.ownership.map((h) => ({ label: h.name, value: h.shares }))} />
            <table className="val-t">
              <thead><tr><th>Holder</th><th>Stake</th><th>Value</th></tr></thead>
              <tbody>{r.ownership.map((h, i) => <tr key={h.name}><td><i className={`sw s${i % 6}`} />{h.name}</td><td>{P(h.stake)}</td><td>{R(h.value)}</td></tr>)}</tbody>
            </table>
          </div>
          <p className="muted small">{Math.round(r.shares.fullyDiluted).toLocaleString('en-ZA')} shares fully diluted at {perShare(r.shares.pricePerShare)} each (pre-money {R(r.shares.preMoney)}).</p>
        </section>
      </div>

      <section className="card">
        <div className="card-h"><h3>Financial health</h3><span className="tag gold plain">{r.health.score} / 100 · {r.health.label}</span></div>
        <div className="val-health">
          {r.health.parts.map((p) => <div key={p.key}><span>{p.label}<small>{p.value}</small></span><div className="t"><i style={{ width: `${p.score * 100}%` }} /></div><b>{Math.round(p.score * 100)}</b></div>)}
        </div>
      </section>
    </>
  );
}

/* ---------- Simulation ---------- */

function Simulation({ o, work, saved, set, setWork, result: r, savedResult, scenario, onSave, onSnapshot }: { o: Overview; work: ValuationAssumptions; saved: ValuationAssumptions; set: (k: keyof ValuationAssumptions, v: number) => void; setWork: (f: (w: ValuationAssumptions) => ValuationAssumptions) => void; result: ValuationResult; savedResult: ValuationResult; scenario: ValuationScenario; onSave: () => void; onSnapshot: () => void }) {
  const [group, setGroup] = useState<string>(ASSUMPTION_GROUPS[0]);
  const keys = (Object.keys(ASSUMPTION_INFO) as (keyof typeof ASSUMPTION_INFO)[]).filter((k) => ASSUMPTION_INFO[k].group === group);
  const delta = r.enterpriseValue - savedResult.enterpriseValue;
  const wsum = VALUATION_METHODS.reduce((s, m) => s + work.weights[m], 0);
  return (
    <div className="val-sim">
      <div className="controls">
        <div className="val-groups" role="tablist" aria-label="Assumptions">
          {[...ASSUMPTION_GROUPS, 'Division multiples', 'Method weights'].map((g) => <button key={g} role="tab" aria-selected={group === g} onClick={() => setGroup(g)}>{g}</button>)}
        </div>
        <section className="card">
          {group === 'Division multiples' ? VALUATION_DIVISIONS.map((d) => (
            <label key={d} className={`val-sl${work.divisionMultiples[d] !== saved.divisionMultiples[d] ? ' changed' : ''}`}>
              <span className="t"><b>{VALUATION_DIVISION_LABELS[d]} · EV / revenue</b><Src s="market" short /></span>
              <span className="c"><input type="range" min={0.3} max={15} step={0.1} value={work.divisionMultiples[d]} onChange={(e) => setWork((w) => ({ ...w, divisionMultiples: { ...w.divisionMultiples, [d]: Number(e.target.value) } }))} aria-label={`${VALUATION_DIVISION_LABELS[d]} multiple`} /><span className="n"><input type="number" step={0.1} value={work.divisionMultiples[d]} onChange={(e) => setWork((w) => ({ ...w, divisionMultiples: { ...w.divisionMultiples, [d]: Math.max(0, Number(e.target.value)) } }))} /><i>×</i></span></span>
            </label>
          )) : group === 'Method weights' ? (
            <>
              {VALUATION_METHODS.map((m) => (
                <label key={m} className={`val-sl${work.weights[m] !== saved.weights[m] ? ' changed' : ''}`}>
                  <span className="t"><b>{VALUATION_METHOD_LABELS[m]}</b><Src s="assumption" short /></span>
                  <span className="c"><input type="range" min={0} max={1} step={0.05} value={work.weights[m]} onChange={(e) => setWork((w) => ({ ...w, weights: { ...w.weights, [m]: Number(e.target.value) } }))} aria-label={`${VALUATION_METHOD_LABELS[m]} weight`} /><span className="n"><input type="number" step={5} value={Math.round(work.weights[m] * 100)} onChange={(e) => setWork((w) => ({ ...w, weights: { ...w.weights, [m]: Math.min(1, Math.max(0, Number(e.target.value) / 100)) } }))} /><i>%</i></span></span>
                </label>
              ))}
              <p className={`small ${Math.abs(wsum - 1) > 0.001 ? 'warn-t' : 'muted'}`}>Weights total {Math.round(wsum * 100)}%; the model scales them to 100% across the methods that give a positive value.</p>
            </>
          ) : keys.map((k) => <Slider key={k} k={k} a={work} base={saved} onChange={set} />)}
        </section>
        <div className="row">
          <button className="btn ghost sm" onClick={() => setWork(() => cloneA(saved))}><Icon name="refresh" />Back to saved</button>
          <button className="btn ghost sm" onClick={() => setWork(() => cloneA(VALUATION_PRESETS[scenario]))}>Model’s {VALUATION_SCENARIO_LABELS[scenario].toLowerCase()} preset</button>
          {o.access.post ? <><button className="btn green sm" onClick={onSave} disabled={JSON.stringify(work) === JSON.stringify(saved)}>Save assumptions</button><button className="btn gold sm" onClick={onSnapshot}>Save as a valuation</button></> : <span className="muted small">Your role can simulate; saving assumptions needs the bookkeeping permission.</span>}
        </div>
      </div>
      <aside className="val-live" aria-live="polite">
        <span className="kick">Live result</span>
        <b className="big">{R(r.enterpriseValue, 2)}</b>
        <span className={`delta ${delta < 0 ? 'dn' : 'up'}`}>{signed(delta, (n) => R(n))} ({savedResult.enterpriseValue ? signed(delta / savedResult.enterpriseValue, (n) => P(n)) : '–'}) vs saved</span>
        <dl>
          <div><dt>Range</dt><dd>{R(r.low)} – {R(r.high)}</dd></div>
          <div><dt>Equity value</dt><dd>{R(r.equity.equityValue)}</dd></div>
          <div><dt>Per share</dt><dd>{perShare(r.shares.pricePerShare)}</dd></div>
          <div><dt>WACC</dt><dd>{P(r.wacc)}</dd></div>
          <div><dt>Health</dt><dd>{r.health.score} · {r.health.label}</dd></div>
          <div><dt>Year-5 revenue</dt><dd>{R(r.forecast[4]!.totalRevenue)}</dd></div>
          <div><dt>Year-5 EBITDA</dt><dd>{R(r.forecast[4]!.ebitda)} ({P(r.forecast[4]!.ebitdaMargin, 0)})</dd></div>
        </dl>
        <div className="mini">
          {r.methods.map((m) => <div key={m.method} className={m.usable ? '' : 'off'}><span>{VALUATION_METHOD_LABELS[m.method as ValuationMethod]}</span><b>{m.usable ? R(m.value) : '–'}</b></div>)}
        </div>
      </aside>
    </div>
  );
}

/* ---------- Methods ---------- */

function Methods({ o, result: r, work }: { o: Overview; result: ValuationResult; work: ValuationAssumptions }) {
  const dcf = r.methods.find((m) => m.method === 'dcf')!;
  return (
    <>
      <section className="card">
        <div className="card-h"><h3>Five methods, one range</h3><span className="muted small">Weighted enterprise value {R(r.enterpriseValue)} · {r.confidence} confidence (methods differ by {P(r.dispersion, 0)})</span></div>
        <Football result={r} extra={o.approved?.verifiedValue ? [{ label: `Independent valuation · ${o.approved.verifiedBy}`, low: o.approved.verifiedValue, value: o.approved.verifiedValue, high: o.approved.verifiedValue, tone: 'ind' }] : []} />
      </section>
      <div className="val-g2">
        <section className="card">
          <div className="card-h"><h3>Discounted cash flow</h3><span className="tag plain">{R(dcf.value)}</span></div>
          <dl className="val-dl">
            <div><dt>Cost of equity</dt><dd>{P(r.costOfEquity)} = {P(work.riskFreeRate)} risk-free + {work.beta.toFixed(2)} β × {P(work.equityRiskPremium)} + {P(work.countryRisk)} country + {P(work.sizePremium)} size</dd></div>
            <div><dt>WACC</dt><dd>{P(r.wacc)} at {P(work.targetDebtRatio, 0)} debt, {P(work.costOfDebt)} pre-tax cost of debt</dd></div>
            <div><dt>Five years of free cash flow</dt><dd>{R(r.dcf.pvForecast)} today</dd></div>
            <div><dt>Terminal value</dt><dd>{R(r.dcf.terminalValue)} at {P(work.terminalGrowth)} growth → {R(r.dcf.pvTerminal)} today ({P(r.dcf.terminalShare, 0)} of the DCF)</dd></div>
            <div><dt>Exit-multiple cross-check</dt><dd>{R(r.dcf.exitCrossCheck)} for the terminal value today</dd></div>
          </dl>
        </section>
        <section className="card">
          <div className="card-h"><h3>Comparable companies</h3><Src s="market" short /></div>
          <table className="val-t">
            <thead><tr><th>Peer group</th><th>EV / revenue</th><th>EV / EBITDA</th></tr></thead>
            <tbody>{o.peers.map((p) => <tr key={p.name}><td>{p.name}<small className="muted"> · {p.examples}</small></td><td>{p.evRevenue.toFixed(1)}×</td><td>{p.evEbitda.toFixed(0)}×</td></tr>)}</tbody>
          </table>
          <p className="muted small">Median on the trailing twelve months, after a {P(work.privateDiscount, 0)} private company discount and {work.marketSentiment.toFixed(2)}× sentiment. Illustrative: refresh from a market data provider before external use.</p>
        </section>
      </div>
      <div className="val-g1">
        <section className="card">
          <div className="card-h"><h3>Sum of the parts</h3></div>
          <table className="val-t">
            <thead><tr><th>Division</th><th>Forward revenue</th><th>Central costs allocated</th><th>Margin after costs</th><th>EV / revenue</th><th>Quality</th><th>Value</th></tr></thead>
            <tbody>
              {r.sotp.map((s) => <tr key={s.division}><td>{s.label}</td><td>{R(s.revenue)}</td><td>{R(s.allocatedCosts)}</td><td>{P(s.margin, 0)}</td><td>{s.multiple.toFixed(1)}×</td><td>{s.quality.toFixed(2)}</td><td>{R(s.value)}</td></tr>)}
              <tr className="tot"><td>Sum of the parts</td><td>{R(r.sotp.reduce((t, s) => t + s.revenue, 0))}</td><td>{R(r.sotp.reduce((t, s) => t + s.allocatedCosts, 0))}</td><td /><td /><td /><td>{R(r.sotp.reduce((t, s) => t + s.value, 0))}</td></tr>
            </tbody>
          </table>
          <p className="muted small">Each division on its own forward revenue multiple, adjusted for quality: its margin after its share of central costs against a benchmark for its sector. Central costs are allocated once; internal revenue is eliminated.</p>
        </section>
      </div>
      <div className="val-g1">
        <section className="card">
          <div className="card-h"><h3>Multiples, venture capital and the equity bridge</h3></div>
          <dl className="val-dl">
            <div><dt>Revenue & EBITDA multiples</dt><dd>{R(r.methods.find((m) => m.method === 'multiples')!.value)} — {work.revenueMultiple.toFixed(1)}× forward revenue {r.forecast[0]!.ebitda > 0 ? `and ${work.ebitdaMultiple.toFixed(1)}× forward EBITDA (60/40)` : '(EBITDA not yet positive)'}</dd></div>
            <div><dt>Venture capital method</dt><dd>{R(r.methods.find((m) => m.method === 'vc')!.value)} — {work.exitMultiple.toFixed(1)}× year-5 revenue of {R(r.forecast[4]!.totalRevenue)}, discounted at {P(work.targetIrr, 0)} a year, after {P(work.dilution, 0)} dilution</dd></div>
            <div><dt>Equity bridge</dt><dd>{R(r.equity.enterpriseValue)} + cash {R(r.equity.cash)} + new equity {R(r.equity.newCapital)} − debt {R(r.equity.debt)} − debt-like {R(r.equity.debtLike)} = <b>{R(r.equity.equityValue)}</b></dd></div>
          </dl>
        </section>
      </div>
    </>
  );
}

/* ---------- Forecast and sensitivity ---------- */

function ForecastTab({ b, result: r, work }: { b: ValuationBaseline; result: ValuationResult; work: ValuationAssumptions }) {
  const s = useMemo(() => sensitivity(b, work), [b, work]);
  const fc = r.forecast;
  const tMax = Math.max(...s.tornado.map((t) => t.high)), tMin = Math.min(...s.tornado.map((t) => t.low));
  const tp = (v: number) => `${(v - tMin) / Math.max(1, tMax - tMin) * 100}%`;
  return (
    <>
      <section className="card">
        <div className="card-h"><h3>Five-year forecast</h3><div className="val-legend">{VALUATION_DIVISIONS.map((d, i) => <span key={d}><i className={`sw d${i}`} />{VALUATION_DIVISION_LABELS[d]}</span>)}<span><i className="sw eb" />EBITDA</span><span><i className="sw gold" />Enterprise value</span></div></div>
        <ForecastChart result={r} />
        <div className="tblw" tabIndex={0}>
          <table className="val-t num">
            <thead><tr><th /><th>Last 12 months</th>{fc.map((f) => <th key={f.year}>Year {f.year}</th>)}</tr></thead>
            <tbody>
              {VALUATION_DIVISIONS.map((d: ValuationDivision) => <tr key={d} className="sub"><td>{VALUATION_DIVISION_LABELS[d]}</td><td>{R(r.ttm.revenueByDivision[d])}</td>{fc.map((f) => <td key={f.year}>{R(f.revenue[d])}</td>)}</tr>)}
              <tr className="tot"><td>Revenue</td><td>{R(r.ttm.revenue)}</td>{fc.map((f) => <td key={f.year}>{R(f.totalRevenue)}</td>)}</tr>
              <tr><td>Growth</td><td>{P(r.ttm.growth)}</td>{fc.map((f) => <td key={f.year}>{P(f.growth)}</td>)}</tr>
              <tr><td>Central costs</td><td />{fc.map((f) => <td key={f.year}>{R(-f.centralCosts)}</td>)}</tr>
              <tr className="tot"><td>EBITDA</td><td>{R(r.ttm.ebitda)}</td>{fc.map((f) => <td key={f.year}>{R(f.ebitda)}</td>)}</tr>
              <tr><td>EBITDA margin</td><td>{P(r.ttm.ebitdaMargin)}</td>{fc.map((f) => <td key={f.year}>{P(f.ebitdaMargin)}</td>)}</tr>
              <tr><td>Free cash flow</td><td />{fc.map((f) => <td key={f.year}>{R(f.fcf)}</td>)}</tr>
              <tr><td>Members at year end</td><td>{Math.round(b.members).toLocaleString('en-ZA')}</td>{fc.map((f) => <td key={f.year}>{Math.round(f.members).toLocaleString('en-ZA')}</td>)}</tr>
              <tr><td>Contracted partnerships</td><td>{Math.round(b.partnerships)}</td>{fc.map((f) => <td key={f.year}>{Math.round(f.partnerships)}</td>)}</tr>
              <tr className="grand"><td>Enterprise value at year end</td><td>{R(r.enterpriseValue)}</td>{fc.map((f) => <td key={f.year}>{R(f.enterpriseValue)}</td>)}</tr>
            </tbody>
          </table>
        </div>
      </section>
      <div className="val-g2">
        <section className="card">
          <div className="card-h"><h3>DCF: WACC against terminal growth</h3></div>
          <Heat grid={s.dcf} fmtRow={(n) => P(n)} fmtCol={(n) => P(n)} mid={s.dcf.values[2]![2]!} />
        </section>
        <section className="card">
          <div className="card-h"><h3>Value: growth against margins</h3></div>
          <Heat grid={s.operating} fmtRow={(n) => P(n, 0)} fmtCol={(n) => `${n >= 0 ? '+' : ''}${(n * 100).toFixed(0)} pp`} mid={s.operating.values[2]![2]!} />
        </section>
      </div>
      <section className="card">
        <div className="card-h"><h3>What moves the value most</h3><span className="muted small">Each assumption swung on its own, everything else held</span></div>
        <div className="val-tornado">
          {s.tornado.map((t) => <div key={t.key}><span>{t.label}<small>{t.range}</small></span><div className="t"><i style={{ left: tp(t.low), width: `calc(${tp(t.high)} - ${tp(t.low)})` }} /><em style={{ left: tp(r.enterpriseValue) }} /></div><b>{R(t.low)} – {R(t.high)}</b></div>)}
        </div>
      </section>
    </>
  );
}

/* ---------- QÉRA ---------- */

function QeraTab({ o, work, scenario }: { o: Overview; work: ValuationAssumptions; scenario: ValuationScenario }) {
  const [compare, setCompare] = useState<'saved' | 'base' | 'approved' | 'none'>(o.approved ? 'approved' : scenario === 'base' ? 'saved' : 'base');
  const insight = useMemo(() => {
    const cmp = compare === 'saved' ? { label: `saved ${VALUATION_SCENARIO_LABELS[scenario].toLowerCase()}`, assumptions: o.scenarios[scenario].assumptions }
      : compare === 'base' ? { label: 'saved base case', assumptions: o.scenarios.base.assumptions }
        : compare === 'approved' && o.approved ? { label: `approved valuation “${o.approved.label}”`, assumptions: o.approved.assumptions, baseline: o.approved.baseline } : undefined;
    return valuationIntelligence(o.baseline, work, cmp);
  }, [o, work, scenario, compare]);
  return (
    <div className="val-qera">
      <section className="hd">
        <span className="orb" aria-hidden="true"><QMark size={56} /></span>
        <div>
          <span className="kick">QÉRA · Financial intelligence</span>
          <h2>{insight.headline}</h2>
          <p>{insight.summary}</p>
        </div>
        <label className="cmp"><span>Explain the movement against</span>
          <select value={compare} onChange={(e) => setCompare(e.target.value as typeof compare)}>
            <option value="saved">Saved assumptions for this scenario</option><option value="base">Saved base case</option>
            <option value="approved" disabled={!o.approved}>Last approved valuation</option><option value="none">Nothing (a reading only)</option>
          </select>
        </label>
      </section>
      <div className="val-g3">
        <section className="card"><div className="card-h"><h3>What drives the value</h3></div>
          <ul className="val-list">{insight.drivers.map((d, i) => <li key={i} className={d.direction}><b>{d.label}</b><span>{d.detail}</span></li>)}</ul></section>
        <section className="card"><div className="card-h"><h3>Risks to the value</h3></div>
          <ul className="val-list">{insight.risks.length ? insight.risks.map((k, i) => <li key={i} className={`risk ${k.level}`}><b><span className={`tag ${k.level === 'high' ? 'bad' : k.level === 'medium' ? 'warn' : 'plain'}`}>{k.level}</span> {k.title}</b><span>{k.detail}</span></li>) : <li><span className="muted">Nothing material.</span></li>}</ul></section>
        <section className="card"><div className="card-h"><h3>Measures that add most</h3></div>
          <ol className="val-list act">{insight.actions.map((x, i) => <li key={i}><b>{x.title}<em>+{R(x.uplift)}</em></b><span>{x.detail}</span></li>)}</ol>
          <p className="muted small">Each measure is costed by running the model again with it in place.</p></section>
      </div>
    </div>
  );
}

/* ---------- Governance ---------- */

function Governance({ o, reload, onSnapshot, scenario, source }: { o: Overview; reload: () => void; onSnapshot: () => void; scenario: ValuationScenario; source: string }) {
  const { api, session } = useAdmin();
  const run = useRun();
  const [verify, setVerify] = useState<Snapshot | null>(null);
  const act = (id: string, action: 'submit' | 'approve' | 'return') => {
    const note = action === 'return' ? window.prompt('What needs to change?') ?? '' : undefined;
    if (action === 'return' && !note) return;
    run.run(() => api.finance('POST', `/valuation/snapshots/${id}/${action}`, { note }), reload);
  };
  const me = session.userId;
  return (
    <>
      <section className="card">
        <div className="card-h"><h3>Valuations</h3>{o.access.post ? <button className="btn green sm" onClick={onSnapshot}><Icon name="plus" />Save a valuation</button> : null}</div>
        {run.error ? <p className="error" role="alert">{run.error}</p> : null}
        {o.snapshots.length ? (
          <div className="tblw" tabIndex={0}>
            <table className="val-t">
              <thead><tr><th>Valuation</th><th>Scenario</th><th>Figures</th><th>Enterprise value</th><th>Equity</th><th>Independent</th><th>Status</th><th /></tr></thead>
              <tbody>{o.snapshots.map((s) => (
                <tr key={s.id}>
                  <td><b>{s.label}</b><small className="muted"><br />{s.createdAt.slice(0, 10)} · {s.preparedBy ?? '–'} · {s.purpose}{s.approvedBy ? ` · approved by ${s.approvedBy}` : ''}{s.decisionNote ? ` · “${s.decisionNote}”` : ''}</small></td>
                  <td>{s.scenario}</td>
                  <td><Src s={s.dataSource} short /></td>
                  <td>{R(s.enterpriseValue)}<small className="muted"><br />{R(s.low)} – {R(s.high)}</small></td>
                  <td>{R(s.equityValue)}</td>
                  <td>{s.verifiedValue ? <span title={s.verifiedNote ?? ''}>{R(s.verifiedValue)}<small className="muted"><br />{s.verifiedBy}, {s.verifiedOn}</small></span> : <span className="muted small">Estimate only</span>}</td>
                  <td><Status s={s.status} /></td>
                  <td><div className="row">
                    <Download href={api.financeUrl(`/valuation/report?format=pdf&snapshot=${s.id}`)}>PDF</Download>
                    <Download href={api.financeUrl(`/valuation/report?format=xlsx&snapshot=${s.id}`)}>Excel</Download>
                    {o.access.post && ['draft', 'returned'].includes(s.status) ? <button className="btn ghost sm" disabled={run.pending} onClick={() => act(s.id, 'submit')}>Submit</button> : null}
                    {o.access.approve && s.status === 'submitted' && s.preparedById !== me ? <><button className="btn green sm" disabled={run.pending || s.dataSource === 'illustrative'} title={s.dataSource === 'illustrative' ? 'Illustrative figures cannot be approved' : ''} onClick={() => act(s.id, 'approve')}>Approve</button><button className="btn ghost sm" disabled={run.pending} onClick={() => act(s.id, 'return')}>Return</button></> : null}
                    {(o.access.approve || o.access.audit) && s.approvedAt ? <button className="btn ghost sm" onClick={() => setVerify(s)}>{s.verifiedValue ? 'Update independent value' : 'Record independent value'}</button> : null}
                  </div></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        ) : <p className="muted">No valuation saved yet. Save one to start the approval trail.</p>}
        <p className="muted small">A valuation is prepared by one person and approved by another; illustrative figures can be saved but never approved. An independent valuation is recorded beside the model’s estimate and never replaces it. Every saved valuation carries a SHA-256 fingerprint of its figures.</p>
      </section>

      <div className="val-g2">
        <section className="card">
          <div className="card-h"><h3>Reports</h3></div>
          <p className="muted small">Board, fundraising and investor reports: a branded PDF with charts, methodology, sources and the governance trail; and an Excel workbook with the summary, forecast, divisions, sensitivity, assumptions by scenario, the assumption log and the valuation history.</p>
          <div className="row">
            <Download className="btn green sm" href={api.financeUrl(`/valuation/report?format=pdf&scenario=${scenario}&source=${source}`)}>{VALUATION_SCENARIO_LABELS[scenario]} · PDF</Download>
            <Download className="btn ghost sm" href={api.financeUrl(`/valuation/report?format=xlsx&scenario=${scenario}&source=${source}`)}>{VALUATION_SCENARIO_LABELS[scenario]} · Excel</Download>
          </div>
          <h4 className="val-h4">Who may do what</h4>
          <ul className="val-roles">
            <li><b>Finance view</b> (Board, CEO, CFO, finance): the dashboard, simulation, methods and reports.</li>
            <li><b>Bookkeeping</b> (CFO, finance, accountant): save assumptions with a reason, prepare and submit valuations.</li>
            <li><b>Approval</b> (CFO, CEO): approve or return a valuation prepared by someone else; record an independent valuation.</li>
            <li><b>Audit</b>: record an independent valuation.</li>
            <li><b>Investors and shareholders</b>: approved valuations and their reports only.</li>
          </ul>
        </section>
        <section className="card">
          <div className="card-h"><h3>Methodology weightings and sources</h3></div>
          <table className="val-t">
            <thead><tr><th>Method</th>{VALUATION_SCENARIOS.map((k) => <th key={k}>{VALUATION_SCENARIO_LABELS[k]}</th>)}</tr></thead>
            <tbody>{VALUATION_METHODS.map((m) => <tr key={m}><td>{VALUATION_METHOD_LABELS[m]}</td>{VALUATION_SCENARIOS.map((k) => <td key={k}>{Math.round(o.scenarios[k].assumptions.weights[m] * 100)}%</td>)}</tr>)}</tbody>
          </table>
          <ul className="val-roles">
            {o.baseline.notes.map((n) => <li key={n}>{n}</li>)}
            <li>Market data (rates, multiples and peer groups) is illustrative and should be refreshed from a market data provider before external use.</li>
          </ul>
          <div className="val-legend"><Src s="actual" /><Src s="illustrative" /><Src s="assumption" /><Src s="market" /><Src s="derived" /></div>
        </section>
      </div>

      <section className="card">
        <div className="card-h"><h3>Assumption log</h3><span className="muted small">Every saved change, with who, when and why</span></div>
        {o.log.length ? (
          <div className="tblw" tabIndex={0}>
            <table className="val-t">
              <thead><tr><th>When</th><th>Who</th><th>Scenario</th><th>Assumption</th><th>Before</th><th>After</th><th>Reason</th></tr></thead>
              <tbody>{o.log.map((l) => {
                const f = (v: unknown) => (typeof v === 'number' ? fmtAssumption(l.field, v) : l.field === 'all' ? 'All' : JSON.stringify(v)?.slice(0, 48));
                return <tr key={l.id}><td>{l.changedAt.replace('T', ' ').slice(0, 16)}</td><td>{l.changedBy ?? '–'}</td><td>{l.scenario}</td><td>{ASSUMPTION_INFO[l.field as keyof typeof ASSUMPTION_INFO]?.label ?? l.field}</td><td>{f(l.before)}</td><td>{f(l.after)}</td><td>{l.reason}</td></tr>;
              })}</tbody>
            </table>
          </div>
        ) : <p className="muted">No assumption has been changed yet; the model’s presets are in use.</p>}
      </section>
      {verify ? <VerifyDrawer s={verify} onClose={() => setVerify(null)} onDone={() => { setVerify(null); reload(); }} /> : null}
    </>
  );
}

/* ---------- Drawers ---------- */

function SaveDrawer({ scenario, work, saved, onClose, onDone }: { scenario: ValuationScenario; work: ValuationAssumptions; saved: ValuationAssumptions; onClose: () => void; onDone: () => void }) {
  const { api } = useAdmin();
  const run = useRun();
  const [reason, setReason] = useState('');
  const changes = (Object.keys(ASSUMPTION_INFO) as (keyof typeof ASSUMPTION_INFO)[]).filter((k) => Math.abs((work[k] as number) - (saved[k] as number)) > 1e-9);
  const other = JSON.stringify(work.divisionMultiples) !== JSON.stringify(saved.divisionMultiples) || JSON.stringify(work.weights) !== JSON.stringify(saved.weights);
  return (
    <Drawer title={`Save the ${VALUATION_SCENARIO_LABELS[scenario].toLowerCase()}`} onClose={onClose}
      footer={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn green" disabled={run.pending || reason.trim().length < 3} onClick={() => run.run(() => api.finance('PUT', `/valuation/scenarios/${scenario}`, { assumptions: work, reason }), onDone)}>Save</button></>}>
      <p className="muted">Each change is written to the assumption log with your name and reason.</p>
      <ul className="val-changes">
        {changes.map((k) => <li key={k}><span>{ASSUMPTION_INFO[k].label}</span><span>{fmtAssumption(k, saved[k] as number)} → <b>{fmtAssumption(k, work[k] as number)}</b></span></li>)}
        {other ? <li><span>Division multiples or method weights</span><span>changed</span></li> : null}
      </ul>
      <label className="field"><span>Why are the assumptions changing?</span><textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Q4 results and the Board strategy session" /></label>
      {run.error ? <p className="error" role="alert">{run.error}</p> : null}
    </Drawer>
  );
}

function SnapshotDrawer({ scenario, source, dirty, work, o, onClose, onDone }: { scenario: ValuationScenario; source: string; dirty: boolean; work: ValuationAssumptions; o: Overview; onClose: () => void; onDone: () => void }) {
  const { api } = useAdmin();
  const run = useRun();
  const [label, setLabel] = useState(`${VALUATION_SCENARIO_LABELS[scenario]} · ${new Date().toLocaleDateString('en-ZA', { month: 'long', year: 'numeric' })}`);
  const [purpose, setPurpose] = useState('board');
  const [note, setNote] = useState('');
  const [useWork, setUseWork] = useState(dirty);
  return (
    <Drawer title="Save a valuation" onClose={onClose}
      footer={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn green" disabled={run.pending || label.trim().length < 2} onClick={() => run.run(() => api.finance('POST', '/valuation/snapshots', { label, purpose, note, source, scenario: useWork ? 'custom' : scenario, assumptions: useWork ? work : undefined }), onDone)}>Save as draft</button></>}>
      <p className="muted">The valuation is frozen with its baseline, assumptions and result, fingerprinted, and starts as a draft for someone else to approve.</p>
      {o.baseline.source === 'illustrative' ? <p className="val-warn">These are illustrative figures. The valuation can be saved to demonstrate the model, but it cannot be approved as Quintara’s valuation.</p> : null}
      <label className="field"><span>Name</span><input value={label} onChange={(e) => setLabel(e.target.value)} /></label>
      <label className="field"><span>For</span><select value={purpose} onChange={(e) => setPurpose(e.target.value)}><option value="board">Board meeting</option><option value="fundraising">Fundraising</option><option value="investor">Investor presentation</option><option value="strategy">Strategic planning</option><option value="other">Other</option></select></label>
      {dirty ? <label className="field check"><input type="checkbox" checked={useWork} onChange={(e) => setUseWork(e.target.checked)} /><span>Use the assumptions on screen (unsaved changes), recorded as a custom scenario</span></label> : null}
      <label className="field"><span>Note for the approver</span><textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} /></label>
      {run.error ? <p className="error" role="alert">{run.error}</p> : null}
    </Drawer>
  );
}

function VerifyDrawer({ s, onClose, onDone }: { s: Snapshot; onClose: () => void; onDone: () => void }) {
  const { api } = useAdmin();
  const run = useRun();
  const [value, setValue] = useState(s.verifiedValue ? String(s.verifiedValue) : '');
  const [firm, setFirm] = useState(s.verifiedBy ?? '');
  const [date, setDate] = useState(s.verifiedOn ?? new Date().toISOString().slice(0, 10));
  const [note, setNote] = useState(s.verifiedNote ?? '');
  const n = Number(value.replace(/[R\s,]/g, ''));
  return (
    <Drawer title="Record an independent valuation" onClose={onClose}
      footer={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn green" disabled={run.pending || !(n > 0) || firm.trim().length < 2} onClick={() => run.run(() => api.finance('POST', `/valuation/snapshots/${s.id}/verify`, { value: n, firm, date, note }), onDone)}>Record</button></>}>
      <p className="muted">For “{s.label}” (model estimate {R(s.enterpriseValue)}). The independent figure is shown beside the estimate and never replaces it.</p>
      <label className="field"><span>Independent enterprise value (R, in rand)</span><input inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} placeholder="e.g. 58000000" /></label>
      <label className="field"><span>Valuer</span><input value={firm} onChange={(e) => setFirm(e.target.value)} placeholder="Firm and partner" /></label>
      <label className="field"><span>Date of the valuation</span><input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
      <label className="field"><span>Note</span><textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Scope, basis of value, reference" /></label>
      {run.error ? <p className="error" role="alert">{run.error}</p> : null}
    </Drawer>
  );
}

/* ---------- Investors ---------- */

function InvestorView({ o }: { o: InvestorOverview }) {
  const { api } = useAdmin();
  const s = o.latest;
  return (
    <>
      <FinanceHeader title="Company valuation" lede="Quintara’s approved valuations, as presented to shareholders." />
      {!s ? <section className="card"><p className="muted">No valuation has been approved for shareholders yet.</p></section> : (
        <>
          <section className="val-hero">
            <div className="main">
              <span className="kick">Approved valuation · {s.label}</span>
              <b className="big">{R(s.enterpriseValue, 2)}</b>
              <span className="muted-l">Enterprise value, {R(s.low)} – {R(s.high)} · approved {s.approvedAt?.slice(0, 10)}</span>
              <div className="facts">
                <div><small>Equity value</small><b>{R(s.equityValue)}</b></div>
                <div><small>Value per share</small><b>{perShare(s.pricePerShare)}</b></div>
                <div><small>Independent valuation</small><b>{s.verifiedValue ? R(s.verifiedValue) : 'Not yet'}</b></div>
              </div>
            </div>
            <div className="hs"><Gauge score={s.healthScore} label={s.result.health.label} /><span className="hcap">Financial health</span></div>
          </section>
          <div className="val-g2">
            <section className="card"><div className="card-h"><h3>Five methods, one range</h3></div><Football result={s.result} /></section>
            <section className="card"><div className="card-h"><h3>Ownership</h3></div>
              <div className="val-own"><Donut parts={s.result.ownership.map((h) => ({ label: h.name, value: h.shares }))} />
                <table className="val-t"><thead><tr><th>Holder</th><th>Stake</th><th>Value</th></tr></thead><tbody>{s.result.ownership.map((h, i) => <tr key={h.name}><td><i className={`sw s${i % 6}`} />{h.name}</td><td>{P(h.stake)}</td><td>{R(h.value)}</td></tr>)}</tbody></table></div></section>
          </div>
        </>
      )}
      <section className="card">
        <div className="card-h"><h3>Approved valuations</h3></div>
        {o.snapshots.length ? <table className="val-t"><thead><tr><th>Approved</th><th>Valuation</th><th>Enterprise value</th><th>Equity</th><th>Independent</th><th /></tr></thead>
          <tbody>{o.snapshots.map((x) => <tr key={x.id}><td>{x.approvedAt?.slice(0, 10)}</td><td>{x.label}</td><td>{R(x.enterpriseValue)}</td><td>{R(x.equityValue)}</td><td>{x.verifiedValue ? `${R(x.verifiedValue)} (${x.verifiedBy})` : 'Estimate'}</td><td><div className="row"><Download href={api.financeUrl(`/valuation/report?format=pdf&snapshot=${x.id}`)}>PDF</Download><Download href={api.financeUrl(`/valuation/report?format=xlsx&snapshot=${x.id}`)}>Excel</Download></div></td></tr>)}</tbody></table>
          : <p className="muted">None yet.</p>}
      </section>
    </>
  );
}

export type { ReactNode };
