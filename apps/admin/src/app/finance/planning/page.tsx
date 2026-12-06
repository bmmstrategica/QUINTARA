'use client';

/**
 * Planning: the budget, month by month and account by account (compared with actual results as they come in), and
 * the scenarios the five-year forecast is built from. A forecast starts from the last twelve months of actual
 * results in the ledger and the cash in the bank, and runs on at the scenario's growth rates.
 */
import { useEffect, useMemo, useState } from 'react';
import { Drawer } from '@/components/drawer';
import { Icon } from '@/components/shell';
import { Loaded, useAdmin, useLoad, useRun } from '@/lib/admin';
import { DIVISIONS, FinanceHeader, rand, ReportTables, toCents, useFinanceAccess } from '@/lib/finance';
import type { Report, Settings } from '@/lib/finance';

interface Budget { entityId: string; year: number; months: string[]; lines: { account: string; division: string; period: string; amount: number }[]; actuals: { account: string; period: string; division: string; amount: number }[] }
interface Assumptions { revenueGrowth: Record<string, number[]>; costOfSalesShare?: Record<string, number>; opexGrowth: number[]; capex: number[]; funding: number[]; depreciationYears: number }
interface Scenario { id: string; name: string; kind: string; assumptions: Assumptions; updated_at: string }

export default function PlanningPage() {
  const [tab, setTab] = useState<'budget' | 'scenarios'>('budget');
  return (
    <>
      <FinanceHeader title="Planning" lede="Budgets against actual results, and the scenarios behind the five-year forecast and cash projections." />
      <div className="seg" role="group" aria-label="Show"><button aria-pressed={tab === 'budget'} onClick={() => setTab('budget')}>Budget</button><button aria-pressed={tab === 'scenarios'} onClick={() => setTab('scenarios')}>Scenarios and forecast</button></div>
      {tab === 'budget' ? <BudgetEditor /> : <Scenarios />}
    </>
  );
}

function BudgetEditor() {
  const { api } = useAdmin();
  const access = useFinanceAccess();
  const settings = useLoad((a) => a.finance<Settings>('GET', '/settings'));
  const yearEnd = settings.data?.entities[0]?.year_end_month ?? 2;
  const now = new Date();
  const [year, setYear] = useState(now.getUTCMonth() + 1 > yearEnd ? now.getUTCFullYear() + 1 : now.getUTCFullYear());
  const state = useLoad((a) => a.finance<Budget>('GET', `/budget?year=${year}`), [year]);
  const [grid, setGrid] = useState<Record<string, string>>({});
  const [rows, setRows] = useState<string[]>([]);
  const [add, setAdd] = useState('');
  const save = useRun();
  useEffect(() => {
    if (!state.data) return;
    const g: Record<string, string> = {};
    for (const l of state.data.lines) g[`${l.account}|${l.period}`] = String(Math.round((Number(g[`${l.account}|${l.period}`] ?? 0) * 100 + l.amount) / 100));
    setGrid(g);
    setRows([...new Set([...state.data.lines.map((l) => l.account), ...state.data.actuals.map((x) => x.account)])].sort());
  }, [state.data]);
  const accounts = useMemo(() => new Map((settings.data?.accounts ?? []).map((a) => [a.code, a])), [settings.data]);
  return (
    <Loaded state={state}>{(b) => {
      const actual = (code: string) => b.actuals.filter((x) => x.account === code).reduce((s, x) => s + x.amount, 0);
      const planned = (code: string) => b.months.reduce((s, m) => s + (toCents(grid[`${code}|${m}`] ?? '') ?? 0), 0);
      const month = (p: string) => new Date(`${p}-01T00:00:00Z`).toLocaleDateString('en-ZA', { month: 'short', timeZone: 'UTC' });
      return (
        <section className="card">
          <div className="card-h">
            <h3>Budget for the year ending {b.months[11]}</h3>
            <div className="row"><button className="btn ghost sm" onClick={() => setYear(year - 1)} aria-label="Previous year">‹</button><b>{year}</b><button className="btn ghost sm" onClick={() => setYear(year + 1)} aria-label="Next year">›</button></div>
          </div>
          <div className="tblw fin-budget"><table>
            <thead><tr><th scope="col">Account</th>{b.months.map((m) => <th key={m} className="num" scope="col">{month(m)}</th>)}<th className="num" scope="col">Budget</th><th className="num" scope="col">Actual</th></tr></thead>
            <tbody>{rows.map((code) => {
              const a = accounts.get(code);
              return (
                <tr key={code}><td><b>{code}</b> {a?.name}<small>{a?.type}</small></td>
                  {b.months.map((m) => <td key={m} className="num"><input aria-label={`${a?.name ?? code}, ${month(m)}`} inputMode="decimal" disabled={!access.post} value={grid[`${code}|${m}`] ?? ''} onChange={(e) => setGrid({ ...grid, [`${code}|${m}`]: e.target.value })} /></td>)}
                  <td className="num">{rand(planned(code), 0)}</td><td className="num">{rand(actual(code), 0)}</td></tr>
              );
            })}</tbody>
          </table></div>
          {access.post ? (
            <div className="row" style={{ marginTop: 12 }}>
              <select className="small" value={add} onChange={(e) => setAdd(e.target.value)} aria-label="Account to add"><option value="">Add an account</option>{(settings.data?.accounts ?? []).filter((a) => (a.type === 'revenue' || a.type === 'expense') && !rows.includes(a.code)).map((a) => <option key={a.code} value={a.code}>{a.code} {a.name}</option>)}</select>
              <button className="btn ghost sm" disabled={!add} onClick={() => { setRows([...rows, add].sort()); setAdd(''); }}><Icon name="plus" />Add</button>
              <button className="btn gold sm" disabled={save.pending} onClick={() => void save.run(() => api.finance('PUT', '/budget', { entityId: b.entityId, lines: rows.flatMap((code) => b.months.map((m) => ({ account: code, division: accounts.get(code)?.division ?? 'corporate', period: m, amount: toCents(grid[`${code}|${m}`] ?? '') ?? 0 }))) }), state.reload)}>{save.pending ? 'Saving' : 'Save the budget'}</button>
            </div>
          ) : null}
          {save.error ? <p className="error" role="alert">{save.error}</p> : null}
          <p className="muted small">Amounts in rand for each month. Revenue accounts are budgeted as income, expense accounts as costs. See the budget variance report for actual against budget.</p>
        </section>
      );
    }}</Loaded>
  );
}

function Scenarios() {
  const { api } = useAdmin();
  const access = useFinanceAccess();
  const state = useLoad((a) => a.finance<{ scenarios: Scenario[]; starting: Omit<Scenario, 'id' | 'updated_at'>[] }>('GET', '/scenarios'));
  const [chosen, setChosen] = useState<string>('');
  const [editing, setEditing] = useState<Scenario | Omit<Scenario, 'id' | 'updated_at'> | null>(null);
  const act = useRun();
  const today = new Date().toISOString().slice(0, 10);
  const from = new Date(Date.now() - 364 * 864e5).toISOString().slice(0, 10);
  const forecast = useLoad((a) => a.finance<Report>('GET', `/reports/forecast?from=${from}&to=${today}${chosen ? `&scenario=${chosen}` : ''}`), [chosen]);
  const compare = useLoad((a) => a.finance<Report>('GET', `/reports/scenarios?from=${from}&to=${today}`), [state.data]);
  return (
    <Loaded state={state}>{(s) => (
      <>
        <section className="card">
          <div className="card-h"><h3>Scenarios</h3>{access.post ? <button className="btn ghost sm" onClick={() => setEditing({ name: '', kind: 'custom', assumptions: (s.scenarios[0] ?? s.starting[0])!.assumptions })}><Icon name="plus" />New scenario</button> : null}</div>
          {s.scenarios.length ? (
            <div className="figs">{s.scenarios.map((x) => (
              <div key={x.id} className={`fig${chosen === x.id || (!chosen && x.kind === 'base') ? ' alert' : ''}`}>
                <b style={{ fontSize: 22 }}>{x.name}</b><span>{x.kind}</span><small>Updated {x.updated_at}</small>
                <div className="row"><button className="btn ghost sm" aria-pressed={chosen === x.id} onClick={() => setChosen(x.id)}>Show forecast</button>{access.post ? <button className="btn ghost sm" onClick={() => setEditing(x)}>Edit</button> : null}</div>
              </div>
            ))}</div>
          ) : (
            <div className="note"><span>No scenarios are saved yet. The forecast below uses the starting base case (35% growth in year one, easing to 15%).{access.post ? ' Save the three starting scenarios, then adjust them to your plan.' : ''}</span>
              {access.post ? <button className="btn sm" disabled={act.pending} onClick={() => void act.run(async () => { for (const x of s.starting) await api.finance('POST', '/scenarios', x); }, state.reload)}>Save the starting scenarios</button> : null}</div>
          )}
          {act.error ? <p className="error" role="alert">{act.error}</p> : null}
        </section>
        <section className="card fin-doc"><Loaded state={forecast}>{(r) => <><div className="fin-doc-h"><div><p className="kick">Forecast</p><h2>{r.title}</h2></div></div><ReportTables report={r} /></>}</Loaded></section>
        <section className="card fin-doc"><Loaded state={compare}>{(r) => <ReportTables report={r} />}</Loaded></section>
        {editing ? <ScenarioDrawer scenario={editing} onClose={() => setEditing(null)} onDone={() => { setEditing(null); state.reload(); forecast.reload(); }} /> : null}
      </>
    )}</Loaded>
  );
}

function ScenarioDrawer({ scenario, onClose, onDone }: { scenario: Scenario | Omit<Scenario, 'id' | 'updated_at'>; onClose: () => void; onDone: () => void }) {
  const { api } = useAdmin();
  const { run, pending, error } = useRun();
  const id = 'id' in scenario ? scenario.id : null;
  const [name, setName] = useState(scenario.name);
  const [kind, setKind] = useState(scenario.kind);
  const a = scenario.assumptions;
  const pctRow = (xs: number[] | undefined) => (xs ?? [0, 0, 0, 0, 0]).map((x) => String(Math.round(x * 1000) / 10));
  const [growth, setGrowth] = useState<Record<string, string[]>>(() => Object.fromEntries(DIVISIONS.filter(([k]) => k !== 'corporate').map(([k]) => [k, pctRow(a.revenueGrowth[k])])));
  const [opex, setOpex] = useState(pctRow(a.opexGrowth));
  const [capex, setCapex] = useState(a.capex.map((x) => String(x / 100)));
  const [funding, setFunding] = useState(a.funding.map((x) => String(x / 100)));
  const [dep, setDep] = useState(String(a.depreciationYears));
  const num = (s: string) => Number(s.replace(/[\s,]/g, '')) || 0;
  const body = () => ({ name, kind, assumptions: {
    revenueGrowth: Object.fromEntries(Object.entries(growth).map(([k, v]) => [k, v.map((x) => num(x) / 100)])), opexGrowth: opex.map((x) => num(x) / 100),
    capex: capex.map((x) => Math.round(num(x) * 100)), funding: funding.map((x) => Math.round(num(x) * 100)), depreciationYears: Math.max(1, Math.round(num(dep))),
  } });
  const yearCells = (values: string[], set: (v: string[]) => void, label: string) => values.map((v, i) => <input key={i} aria-label={`${label}, year ${i + 1}`} inputMode="decimal" value={v} onChange={(e) => set(values.map((x, j) => (j === i ? e.target.value : x)))} />);
  return (
    <Drawer kicker="Planning scenario" title={id ? `Edit ${scenario.name}` : 'New scenario'} wide onClose={onClose} footer={<><span /><div className="row"><button className="btn ghost sm" onClick={onClose}>Cancel</button>
      <button className="btn gold sm" disabled={pending || name.trim().length < 2} onClick={() => void run(() => (id ? api.finance('PUT', `/scenarios/${id}`, body()) : api.finance('POST', '/scenarios', body())), onDone)}>Save</button></div></>}>
      <div className="form">
        <label>Name<input value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label>Kind<select value={kind} onChange={(e) => setKind(e.target.value)}><option value="base">Base</option><option value="upside">Upside</option><option value="downside">Downside</option><option value="custom">Custom</option></select></label>
        <label>Depreciation (years)<input inputMode="numeric" value={dep} onChange={(e) => setDep(e.target.value)} /></label>
      </div>
      <div className="fin-assume">
        <span className="h" /><span className="h">Year 1</span><span className="h">Year 2</span><span className="h">Year 3</span><span className="h">Year 4</span><span className="h">Year 5</span>
        {Object.entries(growth).map(([k, v]) => <div key={k} className="ar"><span>{DIVISIONS.find(([d]) => d === k)?.[1]} growth %</span>{yearCells(v, (nv) => setGrowth({ ...growth, [k]: nv }), `${k} growth`)}</div>)}
        <div className="ar"><span>Operating cost growth %</span>{yearCells(opex, setOpex, 'Operating cost growth')}</div>
        <div className="ar"><span>Capital spending (R)</span>{yearCells(capex, setCapex, 'Capital spending')}</div>
        <div className="ar"><span>Funding raised (R)</span>{yearCells(funding, setFunding, 'Funding')}</div>
      </div>
      <p className="muted small">Growth applies to each division’s last twelve months of net revenue; costs of sales keep their actual share of revenue.</p>
      {error ? <p className="error" role="alert">{error}</p> : null}
    </Drawer>
  );
}
