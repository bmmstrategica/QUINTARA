/**
 * The valuation report as a Board document, in the house style: the value and its range, the five methods on one
 * "football field", the divisions, the five-year forecast, sensitivity, QÉRA's reading, the methodology, the sources
 * and the governance trail. Illustrative figures carry a watermark on every page; an estimate says it is one.
 */
import { ASSUMPTION_INFO, sensitivity, valuationIntelligence, valueCompany, VALUATION_DIVISIONS, VALUATION_METHOD_LABELS, VALUATION_METHODS } from '@quintara/domain';
import type { ValuationAssumptions, ValuationBaseline } from '@quintara/domain';
import { BRAND, quintaraDocument } from '../pdf-brand.ts';
import type { SnapshotRow } from './valuation.ts';

const EM = BRAND.emerald, GOLD = BRAND.gold, INK = BRAND.ink, MUTED = BRAND.muted, RULE = BRAND.rule;
const fmt = (n: number) => { const v = Math.abs(n); const s = v >= 1e9 ? `R ${(v / 1e9).toFixed(2)}bn` : v >= 1e6 ? `R ${(v / 1e6).toFixed(1)}m` : v >= 1e3 ? `R ${Math.round(v / 1e3)}k` : `R ${v.toFixed(2)}`; return n < 0 ? `(${s})` : s; };
const pc = (x: number, d = 1) => `${(x * 100).toFixed(d)}%`;

export interface ValuationPdfInput {
  title: string; entity: string; status: string; baseline: ValuationBaseline; assumptions: ValuationAssumptions;
  snapshot: (SnapshotRow & { sha256: string }) | null; verified: { value: number; firm: string; date: string } | null;
}

export function valuationPdf(i: ValuationPdfInput): Promise<Buffer> {
  const b = i.baseline, a = i.assumptions;
  const r = valueCompany(b, a);
  const sens = sensitivity(b, a);
  const qera = valuationIntelligence(b, a);
  const approved = i.status === 'approved' || i.status === 'superseded';
  const statusLabel = approved ? 'APPROVED ESTIMATE' : i.status === 'estimate' ? 'MANAGEMENT ESTIMATE' : i.status.toUpperCase();
  const q = quintaraDocument({
    eyebrow: 'Finance Centre · Company valuation', title: i.title, subtitle: `${i.entity}  ·  As at ${b.asAt}`,
    meta: [['Figures', b.source === 'actual' ? 'Actual (ledger)' : 'Illustrative'], ['Currency', 'ZAR'], ['Generated', new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC']],
    reference: i.snapshot ? `VAL-${i.snapshot.id.slice(0, 8).toUpperCase()}` : 'VAL-LIVE', classification: 'Strictly confidential · Board and authorised stakeholders',
    watermark: b.source === 'illustrative' ? 'ILLUSTRATIVE' : approved ? null : 'DRAFT', pill: { label: statusLabel, colour: approved ? '#2F6B45' : '#B5651D' }, author: 'Quintara Finance Centre',
  });
  const { doc, fonts } = q;
  const L = q.left, Rr = q.right, W = q.width;
  let y = q.y;

  // The standing notice: what kind of figure this is.
  const notice = b.source === 'illustrative'
    ? 'Illustrative figures. This valuation runs on illustrative figures prepared to demonstrate the model; they are not Quintara’s actual results and must not be relied on.'
    : i.verified ? `Independently valued at ${fmt(i.verified.value)} by ${i.verified.firm} on ${i.verified.date}. The model’s figure below remains a management estimate.`
      : 'Management estimate. Produced by Quintara’s valuation model from the books and management’s assumptions; not independently verified.';
  doc.font(fonts.body).fontSize(8.6);
  const nh = doc.heightOfString(notice, { width: W - 28 }) + 16;
  doc.save().roundedRect(L, y, W, nh, 6).fill(b.source === 'illustrative' ? '#FBF1E4' : BRAND.ivory).restore();
  doc.save().rect(L, y, 3, nh).fill(b.source === 'illustrative' ? '#B5651D' : GOLD).restore();
  doc.fillColor(INK).font(fonts.body).fontSize(8.6).text(notice, L + 14, y + 8, { width: W - 28 });
  y += nh + 14;

  // The headline figures.
  const kpis: [string, string, string][] = [
    ['Enterprise value', fmt(r.enterpriseValue), `${r.confidence} confidence`], ['Equity value', fmt(r.equity.equityValue), 'after cash and debt'],
    ['Range', `${fmt(r.low)}–${fmt(r.high).replace('R ', '')}`, 'weighted across methods'], ['Per share', `R ${r.shares.pricePerShare.toFixed(2)}`, `${Math.round(r.shares.fullyDiluted).toLocaleString('en-ZA')} shares, diluted`],
    ['Financial health', `${r.health.score} / 100`, r.health.label],
  ];
  const kw = (W - 4 * 8) / 5;
  kpis.forEach(([label, v, sub], n) => {
    const x = L + n * (kw + 8);
    doc.save().roundedRect(x, y, kw, 58, 6).fillAndStroke('#FFFFFF', RULE).restore();
    doc.fillColor(MUTED).font(fonts.bodyBold).fontSize(6.4).text(label.toUpperCase(), x + 9, y + 8, { width: kw - 18, characterSpacing: 0.6, lineBreak: false });
    doc.fillColor(EM).font(fonts.body).fontSize(n === 2 ? 9.5 : 14).text(v, x + 9, y + 21, { width: kw - 18, lineBreak: false, ellipsis: true });
    doc.fillColor(MUTED).font(fonts.body).fontSize(6.8).text(sub, x + 9, y + 42, { width: kw - 18, lineBreak: false, ellipsis: true });
  });
  y += 72;

  // The football field: every method's range, its point value, and the weighted value across them.
  y = q.heading('Valuation by method', y, 14);
  const usable = r.methods;
  const maxV = Math.max(...usable.map((m) => Math.max(m.high, m.value, 0)), r.high) * 1.08 || 1;
  const labW = 150, chartX = L + labW, chartW = W - labW - 70;
  const sx = (v: number) => chartX + Math.max(0, v) / maxV * chartW;
  for (const m of usable) {
    y = q.ensure(y, 22);
    doc.fillColor(INK).font(fonts.bodyMedium).fontSize(8.4).text(m.label, L, y + 3, { width: labW - 8, lineBreak: false });
    doc.fillColor(MUTED).font(fonts.body).fontSize(6.6).text(m.usable ? `weight ${Math.round(m.weight * 100)}%` : 'not used', L, y + 13, { width: labW - 8, lineBreak: false });
    doc.save().rect(chartX, y + 7, chartW, 6).fill('#F1EEE6').restore();
    if (m.usable) {
      doc.save().rect(sx(m.low), y + 5, Math.max(2, sx(m.high) - sx(m.low)), 10).fill(m.weight >= 0.2 ? EM : '#5D8B7A').restore();
      doc.save().rect(sx(m.value) - 1, y + 2, 2, 16).fill(GOLD).restore();
    }
    doc.fillColor(INK).font(fonts.body).fontSize(7.6).text(m.usable ? fmt(m.value) : '–', chartX + chartW + 6, y + 6, { width: 64, lineBreak: false });
    y += 22;
  }
  doc.save().moveTo(sx(r.enterpriseValue), y - usable.length * 22).lineTo(sx(r.enterpriseValue), y).dash(2, { space: 2 }).lineWidth(0.8).stroke(GOLD).undash().restore();
  doc.fillColor(GOLD).font(fonts.bodyBold).fontSize(7).text(`Weighted ${fmt(r.enterpriseValue)}`, sx(r.enterpriseValue) - 50, y + 2, { width: 100, align: 'center', lineBreak: false });
  y += 18;

  // A compact table drawer.
  const table = (cols: { label: string; w: number; align?: 'left' | 'right' }[], rows: { cells: string[]; strong?: boolean }[]) => {
    const total = cols.reduce((s, c) => s + c.w, 0);
    const ws = cols.map((c) => c.w / total * W);
    const head = () => {
      doc.save().rect(L, y, W, 15).fill(EM).restore();
      let x = L;
      cols.forEach((c, n) => { doc.fillColor('#F4F0E6').font(fonts.bodyBold).fontSize(6.8).text(c.label, x + 4, y + 4.5, { width: ws[n]! - 8, align: c.align ?? (n ? 'right' : 'left'), lineBreak: false }); x += ws[n]!; });
      y += 17;
    };
    y = q.ensure(y, 40); head();
    rows.forEach((row, k) => {
      if (y + 14 > q.bottom) { y = q.newPage(); head(); }
      if (row.strong) doc.save().moveTo(L, y - 1).lineTo(Rr, y - 1).lineWidth(0.8).stroke(GOLD).restore();
      else if (k % 2) doc.save().rect(L, y - 1, W, 14).fill(BRAND.ivory).restore();
      let x = L;
      row.cells.forEach((c, n) => { doc.fillColor(INK).font(row.strong ? fonts.bodyBold : fonts.body).fontSize(7.4).text(c, x + 4, y + 2.5, { width: ws[n]! - 8, align: cols[n]!.align ?? (n ? 'right' : 'left'), lineBreak: false, ellipsis: true }); x += ws[n]!; });
      y += 14;
    });
    y += 10;
  };

  y = q.heading('From enterprise value to a share', y, 14);
  table([{ label: 'Bridge', w: 3 }, { label: 'Amount', w: 1.2 }], [
    { cells: ['Enterprise value (weighted)', fmt(r.equity.enterpriseValue)] }, { cells: ['Add: cash', fmt(r.equity.cash)] }, { cells: ['Add: new equity raised', fmt(r.equity.newCapital)] },
    { cells: ['Less: borrowings', fmt(-r.equity.debt)] }, { cells: ['Less: debt-like items', fmt(-r.equity.debtLike)] }, { cells: ['Equity value', fmt(r.equity.equityValue)], strong: true },
    { cells: ['Fully diluted shares', Math.round(r.shares.fullyDiluted).toLocaleString('en-ZA')] }, { cells: ['Value per share', `R ${r.shares.pricePerShare.toFixed(2)}`], strong: true },
  ]);

  // The divisions.
  y = q.ensure(y, r.sotp.length * 17 + 70);
  y = q.heading('The divisions: sum of the parts', y, 14);
  const sotpMax = Math.max(...r.sotp.map((s) => s.value), 1);
  for (const s of r.sotp) {
    y = q.ensure(y, 18);
    doc.fillColor(INK).font(fonts.body).fontSize(8.2).text(s.label, L, y + 2, { width: labW, lineBreak: false });
    doc.save().rect(chartX, y + 3, Math.max(2, s.value / sotpMax * chartW), 9).fill(EM).restore();
    doc.fillColor(INK).font(fonts.body).fontSize(7.6).text(fmt(s.value), chartX + chartW + 6, y + 3, { width: 64, lineBreak: false });
    y += 17;
  }
  doc.fillColor(MUTED).font(fonts.bodyItalic).fontSize(7.4).text('Central costs are allocated to the divisions once and not deducted again; revenue one division charges another is eliminated before any division is valued; cash is added once, in the equity bridge.', L, y + 2, { width: W });
  y = doc.y + 12;

  // The forecast.
  y = q.ensure(y, 300);
  y = q.heading('Five-year forecast', y, 14);
  const fc = r.forecast;
  const ch = 120, cw = W, maxRev = Math.max(...fc.map((f) => f.totalRevenue), 1);
  const minE = Math.min(0, ...fc.map((f) => f.ebitda));
  const scale = (v: number) => (v - minE) / (maxRev - minE) * ch;
  const bw = cw / fc.length;
  doc.save().moveTo(L, y + ch - scale(0)).lineTo(Rr, y + ch - scale(0)).lineWidth(0.4).stroke(RULE).restore();
  fc.forEach((f, n) => {
    const x = L + n * bw + bw * 0.18;
    doc.save().rect(x, y + ch - scale(f.totalRevenue), bw * 0.3, scale(f.totalRevenue) - scale(0)).fill(EM).restore();
    const eh = scale(f.ebitda) - scale(0);
    doc.save().rect(x + bw * 0.32, eh >= 0 ? y + ch - scale(f.ebitda) : y + ch - scale(0), bw * 0.3, Math.max(1, Math.abs(eh))).fill(GOLD).restore();
    doc.fillColor(MUTED).font(fonts.body).fontSize(7).text(`Year ${f.year}`, L + n * bw, y + ch + 4, { width: bw, align: 'center', lineBreak: false });
  });
  doc.fillColor(EM).font(fonts.bodyBold).fontSize(6.8).text('■ Revenue', L, y - 2, { lineBreak: false });
  doc.fillColor(GOLD).font(fonts.bodyBold).fontSize(6.8).text('■ EBITDA', L + 60, y - 2, { lineBreak: false });
  y += ch + 22;
  const yc = fc.map((f) => ({ label: `Year ${f.year}`, w: 1 }));
  table([{ label: 'R', w: 2.2 }, ...yc], [
    { cells: ['Revenue', ...fc.map((f) => fmt(f.totalRevenue))] }, { cells: ['Growth', ...fc.map((f) => pc(f.growth))] },
    { cells: ['EBITDA', ...fc.map((f) => fmt(f.ebitda))] }, { cells: ['EBITDA margin', ...fc.map((f) => pc(f.ebitdaMargin))] },
    { cells: ['Free cash flow', ...fc.map((f) => fmt(f.fcf))] }, { cells: ['Members at year end', ...fc.map((f) => Math.round(f.members).toLocaleString('en-ZA'))] },
    { cells: ['Enterprise value at year end', ...fc.map((f) => fmt(f.enterpriseValue))], strong: true },
  ]);

  // Sensitivity.
  y = q.heading('Sensitivity: discounted cash flow', y, 14);
  const g = sens.dcf;
  table([{ label: 'WACC \\ terminal growth', w: 1.6 }, ...g.cols.map((c) => ({ label: pc(c), w: 1 }))], g.rows.map((row, n) => ({ cells: [pc(row), ...g.values[n]!.map(fmt)], strong: n === 2 })));
  y = q.heading('What moves the value most', y, 14);
  table([{ label: 'Assumption', w: 2.4 }, { label: 'Swing', w: 1 }, { label: 'Low', w: 1 }, { label: 'High', w: 1 }], sens.tornado.slice(0, 7).map((t) => ({ cells: [t.label, t.range, fmt(t.low), fmt(t.high)] })));

  // QÉRA.
  y = q.ensure(y, 120);
  y = q.heading('QÉRA Financial Intelligence', y, 14);
  y = q.paragraph(qera.headline, y, { font: 'bodyMedium' });
  y = q.paragraph(qera.summary, y, { colour: MUTED });
  y += 4; y = q.label('What drives the value', y);
  for (const d of qera.drivers) y = q.paragraph(`${d.direction === 'up' ? '+' : d.direction === 'down' ? '−' : '·'}  ${d.label}: ${d.detail}`, y, { size: 8.6, indent: 6 });
  y += 4; y = q.label('Risks', y);
  for (const k of [...qera.risks].sort((x, z) => ['high', 'medium', 'low'].indexOf(x.level) - ['high', 'medium', 'low'].indexOf(z.level))) y = q.paragraph(`${k.level.toUpperCase()}  ·  ${k.title}: ${k.detail}`, y, { size: 8.6, indent: 6, colour: k.level === 'high' ? BRAND.critical : INK });
  y += 4; y = q.label('Recommended measures, by value added', y);
  for (const x of qera.actions) y = q.paragraph(`+${fmt(x.uplift)}  ·  ${x.title}. ${x.detail}`, y, { size: 8.6, indent: 6 });

  // Methodology, sources and governance.
  y = q.newPage();
  y = q.heading('Methodology and weightings', y, 14);
  table([{ label: 'Method', w: 1.8 }, { label: 'Weight', w: 0.7 }, { label: 'How it is applied', w: 4.5, align: 'left' }], VALUATION_METHODS.map((m) => {
    const res = r.methods.find((x) => x.method === m)!;
    return { cells: [VALUATION_METHOD_LABELS[m], res.usable ? pc(res.weight, 0) : 'not used', res.detail.join('; ')] };
  }));
  y = q.paragraph(`Cost of equity ${pc(r.costOfEquity)} = risk-free ${pc(a.riskFreeRate)} + beta ${a.beta.toFixed(2)} × equity risk premium ${pc(a.equityRiskPremium)} + country risk ${pc(a.countryRisk)} + size and stage ${pc(a.sizePremium)}. WACC ${pc(r.wacc)} at ${pc(a.targetDebtRatio, 0)} debt. Terminal value is ${pc(r.dcf.terminalShare, 0)} of the DCF value; an exit-multiple cross-check gives ${fmt(r.dcf.exitCrossCheck)} for the terminal value today.`, y, { size: 8.4 });
  y += 6;
  y = q.heading('Key assumptions', y, 14);
  const keyA: (keyof typeof ASSUMPTION_INFO)[] = ['revenueGrowth', 'retention', 'memberAcquisition', 'platformAdoption', 'marginExpansion', 'centralCostGrowth', 'inflation', 'riskFreeRate', 'terminalGrowth', 'revenueMultiple', 'ebitdaMultiple', 'privateDiscount', 'marketSentiment', 'targetIrr'];
  table([{ label: 'Assumption', w: 2.6 }, { label: 'Value', w: 1 }, { label: 'Source', w: 2, align: 'left' }], keyA.map((k) => {
    const v = a[k] as number;
    const s = ['revenueMultiple', 'ebitdaMultiple', 'memberAcquisition', 'marketSentiment'].includes(k) ? `${v.toFixed(2)}×` : k === 'beta' ? v.toFixed(2) : pc(v);
    return { cells: [ASSUMPTION_INFO[k].label, s, ASSUMPTION_INFO[k].source === 'market' ? 'Market data (illustrative)' : 'Management assumption'] };
  }));
  y = q.heading('Data sources', y, 14);
  for (const n of [b.source === 'actual' ? 'Baseline: actual figures from the general ledger, membership records, QÉRA usage, the Partnership Network and the cap table.' : 'Baseline: illustrative figures, not actual results.', ...b.notes, 'Market data (rates, multiples and peer groups) is illustrative and must be refreshed from a market data provider before external use.', `Revenue covered by divisions: ${VALUATION_DIVISIONS.length} divisions; no revenue is counted in more than one.`]) y = q.paragraph(`•  ${n}`, y, { size: 8.4 });
  y += 6;
  y = q.heading('Governance', y, 14);
  const s = i.snapshot;
  const gov: [string, string][] = s ? [
    ['Valuation', s.label], ['Prepared by', `${s.preparedBy ?? '–'} on ${s.createdAt.slice(0, 10)}`], ['Status', s.status], ['Approved by', s.approvedBy ? `${s.approvedBy} on ${s.approvedAt?.slice(0, 10)}` : 'Not approved'],
    ['Independent valuation', s.verifiedValue ? `${fmt(s.verifiedValue)} by ${s.verifiedBy} on ${s.verifiedOn}` : 'None recorded: this is an estimate'], ['Integrity (SHA-256)', s.sha256],
  ] : [['Status', 'Live management estimate, not saved or approved'], ['Independent valuation', 'None: this is an estimate']];
  for (const [k, v] of gov) { y = q.ensure(y, 16); doc.fillColor(MUTED).font(fonts.body).fontSize(7.8).text(k, L, y, { width: 130, lineBreak: false }); doc.fillColor(INK).font(fonts.body).fontSize(7.8).text(v, L + 134, y, { width: W - 134 }); y = Math.max(y + 13, doc.y + 3); }
  return q.finish();
}
