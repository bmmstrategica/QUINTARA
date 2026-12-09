/**
 * The Operations Team's corporate documents, as Quintara documents in the house style: the organigram, each
 * position's job description and Terms of Reference, the team charter, the employment contract template, the
 * recruitment and onboarding framework, the performance management framework, the annual staffing and payroll budget,
 * and the delegation of authority and reporting framework. Also the payslip, the payroll summary and the departmental
 * cost report. Every download is recorded in the audit log.
 */
import { LEAVE_LABELS, OFFBOARDING_STEPS, ONBOARDING_STEPS, OPS_POSITIONS, OPS_TEAM, staffCan, staffingBudget, SA_TAX_2025 } from '@quintara/domain';
import type { OpsPosition, TaxTable } from '@quintara/domain';
import { audit, requireAnyStaff, requireStaffAny } from './context.ts';
import type { RequestContext } from './context.ts';
import type { Queryable } from './db.ts';
import { notFound } from './errors.ts';
import { BRAND, quintaraDocument } from './pdf-brand.ts';
import type { QuintaraDoc } from './pdf-brand.ts';
import * as wf from './workforce.ts';

const R = (minor: number) => `R ${(minor / 100).toLocaleString('en-ZA', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(/ /g, ' ')}`;
const today = () => new Date().toLocaleDateString('en-ZA', { day: 'numeric', month: 'long', year: 'numeric' });
const ref = (code: string) => `QOT-${code}-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`;

type Col = { label: string; w: number; align?: 'left' | 'right' };
/** A table in the house style: spaced-capital headers over an emerald rule, fine rules between rows, totals in bold. */
function table(q: QuintaraDoc, y: number, cols: Col[], rows: { cells: string[]; total?: boolean }[]) {
  return q.table(cols.map((c) => ({ label: c.label, width: c.w, align: c.align ?? 'left' })), rows.map((r) => r.cells.map((c) => (r.total ? { text: c, bold: true, colour: BRAND.emerald } : c))), y, { size: 7.8 });
}

function bullets(q: QuintaraDoc, y: number, items: readonly string[]) {
  for (const it of items) {
    y = q.ensure(y, 16);
    q.doc.save().circle(q.left + 4, y + 5, 1.6).fill(BRAND.gold).restore();
    y = q.paragraph(it, y, { indent: 14 });
  }
  return y + 4;
}

/* ---------- Organigram ---------- */

async function organigramPdf(db: Queryable) {
  const positions = await db.query<{ key: string; title: string; reports_to: string | null; dotted_to: string | null; persona: string; holder: string | null; status: string; department: string }>(`
    SELECT p.key, p.title, p.reports_to, p.dotted_to, p.persona, e.full_name AS holder, p.status, d.name AS department FROM hr_positions p JOIN hr_departments d ON d.key = p.department LEFT JOIN hr_employees e ON e.id = p.employee_id ORDER BY p.position_order`);
  const q = quintaraDocument({ eyebrow: 'Founding Operations Team · Organigram', title: 'Organisational structure', subtitle: `${OPS_TEAM.motto}`, meta: [['Issued', today()], ['Positions', String(positions.length)]], reference: ref('ORG'), classification: 'Internal', landscape: true });
  const { doc, fonts, left, width } = q;
  let y = q.y;
  const box = (x: number, top: number, w: number, h: number, p: (typeof positions)[number], tone: 'exec' | 'lead' | 'team') => {
    const fill = tone === 'exec' ? BRAND.emerald : tone === 'lead' ? BRAND.panel : '#FFFFFF';
    const ink = tone === 'exec' ? '#FFFFFF' : BRAND.ink;
    doc.save().roundedRect(x, top, w, h, 6).fill(fill).restore();
    doc.save().roundedRect(x, top, w, h, 6).lineWidth(0.8).stroke(tone === 'team' ? BRAND.emerald : BRAND.gold).restore();
    if (p.persona) doc.fillColor(tone === 'exec' ? '#E8D9B5' : BRAND.gold).font(fonts.bodyBold).fontSize(6.6).text(p.persona.toUpperCase(), x + 8, top + 8, { width: w - 16, align: 'center', characterSpacing: 1.2 });
    doc.fillColor(tone === 'exec' ? '#FFFFFF' : BRAND.emerald).font(fonts.display).fontSize(10.5).text(p.title, x + 8, top + (p.persona ? 17 : 9), { width: w - 16, align: 'center', lineGap: -1 });
    doc.fillColor(tone === 'exec' ? '#E9EFEA' : BRAND.muted).font(fonts.body).fontSize(6.8).text(p.department, x + 8, doc.y + 1, { width: w - 16, align: 'center' });
    doc.fillColor(ink).font(fonts.bodyMedium).fontSize(7).text(p.holder ?? (p.status === 'recruiting' ? 'Recruiting' : p.status === 'vacant' ? 'Vacant' : 'Existing leadership'), x + 8, doc.y + 1, { width: w - 16, align: 'center' });
  };
  const exec = positions.find((p) => p.key === 'executive_management')!;
  const brand = positions.find((p) => p.key === 'brand_creative');
  const ops = positions.find((p) => p.key === 'head_operations')!;
  const comm = positions.find((p) => p.key === 'head_partnerships')!;
  const tech = positions.find((p) => p.key === 'technology_manager')!;
  const host = positions.find((p) => p.key === 'membership_experiences_manager')!;
  const W = 176, H = 64, cx = left + width / 2;
  const line = (x1: number, y1: number, x2: number, y2: number, dotted = false) => { doc.save().moveTo(x1, y1).lineTo(x2, y2).lineWidth(0.9); if (dotted) doc.dash(3, { space: 3 }); doc.stroke(dotted ? BRAND.gold : BRAND.emerald).undash().restore(); };
  const top = y + 4;
  box(cx - W / 2, top, W, H, exec, 'exec');
  if (brand) box(left + width - W, top, W, H, brand, 'lead');
  if (brand) line(cx + W / 2, top + H / 2, left + width - W, top + H / 2);
  const row2 = top + H + 34;
  const xs = [left + width * 0.12 - W / 2 + 40, cx - W / 2, left + width * 0.88 - W / 2 - 40];
  line(cx, top + H, cx, row2 - 16);
  line(xs[0]! + W / 2, row2 - 16, xs[2]! + W / 2, row2 - 16);
  [comm, ops, tech].forEach((p, i) => { line(xs[i]! + W / 2, row2 - 16, xs[i]! + W / 2, row2); box(xs[i]!, row2, W, H, p, 'lead'); });
  // Dotted lines: day-to-day coordination through the Head of Operations.
  line(xs[0]! + W, row2 + H / 2, xs[1]!, row2 + H / 2, true);
  line(xs[1]! + W, row2 + H / 2, xs[2]!, row2 + H / 2, true);
  const row3 = row2 + H + 26;
  line(xs[1]! + W / 2, row2 + H, xs[1]! + W / 2, row3);
  box(xs[1]!, row3, W, H, host, 'team');
  // QÉRA beneath the team.
  const qy = row3 + H + 12;
  const keep = doc.page.margins.bottom;
  doc.page.margins.bottom = 0;
  doc.save().roundedRect(left + 60, qy, width - 120, 30, 15).fill(BRAND.ivory).restore();
  doc.fillColor(BRAND.emerald).font(fonts.display).fontSize(12).text('QÉRA · Your Chief of Staff', left + 60, qy + 6, { width: width - 120, align: 'center', lineBreak: false });
  doc.fillColor(BRAND.muted).font(fonts.body).fontSize(7.2).text('Shared AI-powered intelligence across all four positions, under human oversight and role-based access', left + 60, qy + 20, { width: width - 120, align: 'center', lineBreak: false });
  doc.page.margins.bottom = keep;
  y = q.newPage();
  y = q.heading('Reporting lines and decision authority', y);
  y = q.paragraph(OPS_TEAM.oversight, y);
  y = table(q, y + 4, [{ label: 'Position', w: 0.24 }, { label: 'Reports to', w: 0.2 }, { label: 'Decides', w: 0.3 }, { label: 'Escalates', w: 0.26 }],
    OPS_POSITIONS.map((p) => ({ cells: [`${p.title}\n${p.persona}`, `${p.reportsTo}${p.coordinatesThrough ? `\n(coordination: ${p.coordinatesThrough})` : ''}`, p.authority.join('\n'), p.escalates.join('\n')] })));
  return q.finish();
}

/* ---------- Job description and Terms of Reference ---------- */

function jobPdf(p: OpsPosition) {
  const q = quintaraDocument({ eyebrow: 'Founding Operations Team · Job description and Terms of Reference', title: p.title, subtitle: `${p.persona}: ${p.personaLine}`,
    meta: [['Department', p.department], ['Reports to', p.reportsTo]], reference: ref(`JD-${p.key.toUpperCase().slice(0, 8)}`), classification: 'Internal' });
  let y = q.y;
  y = table(q, y, [{ label: 'Item', w: 0.3 }, { label: 'Terms', w: 0.7 }], [
    { cells: ['Department', p.department] },
    { cells: ['Reports to', `${p.reportsTo}${p.coordinatesThrough ? `, with operational coordination through the ${p.coordinatesThrough}` : ''}`] },
    { cells: ['Monthly gross salary', R(p.monthlyGrossMinor)] },
    { cells: ['Annual gross salary', R(p.monthlyGrossMinor * 12)] },
    ...(p.remuneration ? [{ cells: ['Commission', p.remuneration] }] : []),
    { cells: ['Career pathway', p.pathway] },
    { cells: ['Console role', `${p.title} (access to the information, systems and functions of this position only)`] },
  ]);
  y = q.heading('Role purpose', y);
  for (const para of p.purpose) y = q.paragraph(para, y, { align: 'justify' });
  y = q.heading('Core responsibilities', y + 4);
  for (const r of p.responsibilities) { y = q.label(r.area, y + 2); y = bullets(q, y, r.items); }
  if (p.note) y = q.paragraph(p.note, y, { italic: true, colour: BRAND.emerald });
  y = q.heading('Ideal candidate profile', y + 4);
  y = bullets(q, y, p.profile);
  y = q.heading('Key performance indicators', y + 4);
  y = table(q, y, [{ label: 'Performance area', w: 0.35 }, { label: 'Measurement', w: 0.65 }], p.kpis.map((k) => ({ cells: [k.area, k.measure] })));
  y = q.heading('Admin Console and QÉRA', y + 4);
  y = q.label('Dashboard', y); y = bullets(q, y, p.dashboard);
  y = q.label('QÉRA assists with', y); y = bullets(q, y, p.qera);
  y = q.paragraph(p.approvals, y, { italic: true });
  y = q.heading('Delegated authority', y + 4);
  y = table(q, y, [{ label: 'Decides', w: 0.5 }, { label: 'Recommends; a senior decision', w: 0.5 }], [{ cells: [p.authority.join('\n'), p.escalates.join('\n')] }, { cells: [`Single commitment limit: ${R(p.spendLimitMinor)}`, ''] }]);
  y = q.heading('What to look for when recruiting', y + 4);
  y = q.paragraph(p.recruiting, y, { align: 'justify' });
  y = q.ensure(y + 6, 50);
  q.doc.save().rect(q.left, y, q.width, 40).fill(BRAND.ivory).restore();
  q.doc.fillColor(BRAND.gold).font(q.fonts.bodyBold).fontSize(6.8).text('GUIDING PRINCIPLE', q.left + 14, y + 8, { characterSpacing: 1.4 });
  q.doc.fillColor(BRAND.emerald).font(q.fonts.displayItalic).fontSize(11).text(p.principle, q.left + 14, y + 19, { width: q.width - 28 });
  return q.finish();
}

/* ---------- Team charter ---------- */

function charterPdf() {
  const q = quintaraDocument({ eyebrow: 'Quintara', title: OPS_TEAM.name, subtitle: OPS_TEAM.motto, reference: ref('CHARTER'), classification: 'Internal' });
  let y = q.y;
  y = q.paragraph(OPS_TEAM.philosophy, y, { align: 'justify', size: 10.5 });
  const { doc, fonts, left, width } = q;
  const w = (width - 14) / 2, h = 112;
  OPS_POSITIONS.forEach((p, i) => {
    const x = left + (i % 2) * (w + 14), top = y + 10 + Math.floor(i / 2) * (h + 14);
    doc.save().roundedRect(x, top, w, h, 8).fill(i % 3 === 0 ? BRAND.emerald : BRAND.panel).restore();
    const light = i % 3 === 0;
    doc.fillColor(light ? '#E8D9B5' : BRAND.gold).font(fonts.bodyBold).fontSize(7).text(p.persona.toUpperCase(), x + 16, top + 16, { characterSpacing: 1.6 });
    doc.fillColor(light ? '#FFFFFF' : BRAND.emerald).font(fonts.display).fontSize(15).text(p.title, x + 16, top + 30, { width: w - 32 });
    doc.fillColor(light ? '#E9EFEA' : BRAND.muted).font(fonts.bodyItalic).fontSize(9).text(p.personaLine, x + 16, doc.y + 4, { width: w - 32 });
    doc.fillColor(light ? '#E8D9B5' : BRAND.gold).font(fonts.bodyMedium).fontSize(7.4).text(`Pathway: ${p.pathway}`, x + 16, doc.y + 5, { width: w - 32 });
  });
  y += 10 + 2 * (h + 14) + 6;
  doc.save().roundedRect(left, y, width, 46, 23).fill(BRAND.ivory).restore();
  doc.fillColor(BRAND.emerald).font(fonts.display).fontSize(15).text('QÉRA · Your Chief of Staff.', left, y + 9, { width, align: 'center' });
  doc.fillColor(BRAND.muted).font(fonts.body).fontSize(8).text('Shared AI-powered intelligence across all four positions.', left, y + 28, { width, align: 'center' });
  y += 62;
  y = q.heading('How we work', y);
  y = bullets(q, y, [OPS_TEAM.oversight, 'Each of us sees the information, systems and functions our position needs, and nothing else. Confidential records stay confidential.',
    'QÉRA prepares; a person decides. Nothing is sent, approved or paid without a human.', 'Money moves on two signatures: the person who prepares never authorises.', ...OPS_POSITIONS.map((p) => `${p.persona}: ${p.principle}`)]);
  return q.finish();
}

/* ---------- Employment contract template ---------- */

function contractTemplatePdf() {
  const q = quintaraDocument({ eyebrow: 'Founding Operations Team · Template', title: 'Contract of employment', subtitle: 'Template for the four Founding Operations Team positions. Completed for each appointment from Legal Affairs.',
    reference: ref('EMP-TPL'), classification: 'Confidential', watermark: 'TEMPLATE' });
  let y = q.y;
  const clauses: [string, string][] = [
    ['Parties', 'This contract is between [Company legal name], registration number [number], of [address] ("Quintara"), and [Employee full name], identity number [number], of [address] ("the Employee").'],
    ['Position', 'The Employee is appointed as [Position title] in the [Department] department of the Founding Operations Team, reporting to [Reports to]. The job description and Terms of Reference attached as Schedule A form part of this contract and may be updated by Quintara after consultation.'],
    ['Commencement and probation', 'Employment begins on [start date]. The first [three] months are a probation period, during which performance is reviewed against the agreed 30-60-90 day plan, in line with the Labour Relations Act and its Code of Good Practice.'],
    ['Remuneration', 'Quintara pays a gross salary of R20,000 a month (R240,000 a year), monthly in arrears on or before the [25th], less PAYE, the Employee\'s UIF contribution and any deduction the Employee agrees to in writing. Quintara pays its own UIF contribution and the Skills Development Levy. Payslips are issued each month through the Quintara workspace.'],
    ['Commission (Head of Partnerships & Business Development only)', 'In addition to the base salary, a performance-based commission on qualifying commercial revenue actually received by Quintara, at the percentages approved separately by executive management in a written commission plan. Commission is paid through payroll after the revenue is received.'],
    ['Hours of work', 'Ordinary hours are 45 a week. The position may require attendance at evening, weekend and occasional destination experiences; such time is managed by agreement and in line with the Basic Conditions of Employment Act (time off in lieu, or overtime pay where applicable).'],
    ['Leave', 'Annual leave of [15] working days a year on full pay; sick leave, family responsibility leave, maternity and parental leave as the Basic Conditions of Employment Act provides. Leave is requested and approved in the Quintara workspace.'],
    ['Duties and conduct', 'The Employee serves Quintara diligently and in good faith, follows its policies and standard operating procedures, and acts within the delegated authority of the position. Commitments above that authority are made only with the approval of executive management.'],
    ['Confidentiality and data protection', 'The Employee keeps confidential all information about members, guests, partners, employees, finances and strategy, during and after employment, and processes personal information only as POPIA and Quintara\'s policies allow. Access to systems is limited to what the position needs and is recorded.'],
    ['Intellectual property', 'Work created in the course of employment, including software, content, designs and business methods, belongs to Quintara. The company keeps ownership and control of its digital assets, source code and infrastructure accounts.'],
    ['Use of AI', 'QÉRA and other AI tools assist the Employee. The Employee checks their output, and nothing is sent, approved or paid on an AI suggestion without a person deciding.'],
    ['Termination', 'Either party may end this contract on [one] month\'s written notice after probation (one week during probation), subject to the Labour Relations Act. Company property and access are returned on the last day.'],
    ['General', 'This contract, with its schedules, is the whole agreement. It is governed by the laws of the Republic of South Africa. Changes are valid only in writing signed by both parties.'],
  ];
  clauses.forEach(([t, body], i) => { y = q.label(`${i + 1}. ${t}`, y + 2); y = q.paragraph(body, y, { align: 'justify' }); });
  y = q.ensure(y + 20, 90);
  const half = (q.width - 30) / 2;
  for (const [i, who] of ['For Quintara', 'The Employee'].entries()) {
    const x = q.left + i * (half + 30);
    q.doc.save().moveTo(x, y + 40).lineTo(x + half, y + 40).lineWidth(0.6).stroke(BRAND.emerald).restore();
    q.doc.fillColor(BRAND.muted).font(q.fonts.body).fontSize(8).text(`${who}: name, signature and date`, x, y + 46, { width: half });
  }
  return q.finish();
}

/* ---------- Frameworks ---------- */

function recruitmentPdf() {
  const q = quintaraDocument({ eyebrow: 'Founding Operations Team · Framework', title: 'Recruitment and onboarding framework', reference: ref('RECRUIT'), classification: 'Internal' });
  let y = q.y;
  y = q.paragraph(OPS_TEAM.philosophy, y, { align: 'justify' });
  y = q.heading('Recruitment', y + 4);
  y = table(q, y, [{ label: 'Stage', w: 0.22 }, { label: 'What happens', w: 0.56 }, { label: 'Owner', w: 0.22 }], [
    { cells: ['1. Vacancy', 'Position, budget and job description confirmed against the organigram; vacancy opened in Admin & HR.', 'HR; Head of Operations'] },
    { cells: ['2. Sourcing', 'Referrals from members and partners, targeted networks in luxury hospitality, partnerships and technology; the advert carries the role purpose and candidate profile.', 'HR'] },
    { cells: ['3. Screening', 'CV and portfolio against the candidate profile; a short call on motivation, presence and entrepreneurial mindset.', 'HR; line manager'] },
    { cells: ['4. Interviews', 'A structured interview on the KPIs, a practical case (an event budget, a partnership pitch, a technical problem, an operating plan), and a conversation with executive management.', 'Line manager; executive management'] },
    { cells: ['5. Hosting test', 'For client-facing roles, an invitation to a Quintara Experience to see how the candidate engages guests.', 'Membership & Experiences'] },
    { cells: ['6. References and checks', 'Two references, qualifications and, with consent, criminal and credit checks proportionate to the role.', 'HR'] },
    { cells: ['7. Offer', 'Executive management approves the appointment and salary; the contract is generated in Legal Affairs from the template.', 'Executive management'] },
  ]);
  y = q.heading('Onboarding checklist', y);
  y = table(q, y, [{ label: 'Step', w: 0.66 }, { label: 'Owner', w: 0.16 }, { label: 'When', w: 0.18 }], ONBOARDING_STEPS.map((s) => ({ cells: [s.step, s.owner, s.dayOffset < 0 ? `${-s.dayOffset} days before` : s.dayOffset === 0 ? 'Day one' : `Day ${s.dayOffset}`] })));
  y = q.heading('Offboarding checklist', y);
  y = table(q, y, [{ label: 'Step', w: 0.66 }, { label: 'Owner', w: 0.16 }, { label: 'When', w: 0.18 }], OFFBOARDING_STEPS.map((s) => ({ cells: [s.step, s.owner, s.dayOffset === 0 ? 'Last day' : `Day ${s.dayOffset}`] })));
  return q.finish();
}

function performancePdf() {
  const q = quintaraDocument({ eyebrow: 'Founding Operations Team · Framework', title: 'Performance management framework', reference: ref('PERF'), classification: 'Internal' });
  let y = q.y;
  y = q.paragraph('Each position has KPIs drawn from its job description, set each quarter with targets and weights in Admin & HR. Progress is visible to the employee in their workspace and to their line manager; HR sees the whole team.', y, { align: 'justify' });
  y = q.heading('The cycle', y + 4);
  y = table(q, y, [{ label: 'When', w: 0.22 }, { label: 'What', w: 0.78 }], [
    { cells: ['Start of quarter', 'KPIs, targets and weights agreed between the employee and their line manager.'] },
    { cells: ['Monthly', 'Actuals updated; a one-to-one on progress, obstacles and support. QÉRA prepares a performance summary for both.'] },
    { cells: ['End of probation', 'A probation appraisal against the 30-60-90 day plan; confirmation or extension.'] },
    { cells: ['Half-year and year end', 'A formal appraisal: KPI attainment (weighted, capped at 150% per KPI), a rating from 1 to 5, strengths, development and objectives. The employee reads it in their workspace, comments and acknowledges it; HR finalises it.'] },
  ]);
  y = q.heading('Ratings', y);
  y = table(q, y, [{ label: 'Rating', w: 0.12 }, { label: 'Meaning', w: 0.88 }], [
    { cells: ['5', 'Exceptional: well beyond the role; ready for more responsibility.'] }, { cells: ['4', 'Strong: all KPIs met, several exceeded.'] },
    { cells: ['3', 'Effective: KPIs met overall.'] }, { cells: ['2', 'Developing: some KPIs missed; a development plan is agreed.'] }, { cells: ['1', 'Below expectations: a formal improvement plan, in line with the Code of Good Practice.'] },
  ]);
  y = q.heading('KPIs by position', y);
  for (const p of OPS_POSITIONS) {
    y = q.label(`${p.title} · ${p.persona}`, y + 2);
    y = table(q, y, [{ label: 'Performance area', w: 0.35 }, { label: 'Measurement', w: 0.65 }], p.kpis.map((k) => ({ cells: [k.area, k.measure] })));
  }
  y = q.heading('Growing senior executives', y);
  bullets(q, y, OPS_POSITIONS.map((p) => `${p.title}: towards ${p.pathway}, with responsibilities added as Quintara expands across South Africa and internationally.`));
  return q.finish();
}

async function budgetPdf(db: Queryable) {
  const tax = (await db.query<{ year_label: string; brackets: TaxTable['brackets']; rebates: TaxTable['rebates']; uif_rate_pct: string; uif_ceiling_monthly_minor: string; sdl_rate_pct: string; sdl_threshold_annual_minor: string; coida_rate_pct: string; verified: boolean }>(`
    SELECT year_label, brackets, rebates, uif_rate_pct::text, uif_ceiling_monthly_minor::text, sdl_rate_pct::text, sdl_threshold_annual_minor::text, coida_rate_pct::text, verified FROM hr_tax_years ORDER BY starts_on DESC LIMIT 1`))[0];
  const table0: TaxTable = tax ? { brackets: typeof tax.brackets === 'string' ? JSON.parse(tax.brackets) : tax.brackets, rebates: typeof tax.rebates === 'string' ? JSON.parse(tax.rebates) : tax.rebates, uifRatePct: Number(tax.uif_rate_pct),
    uifCeilingMonthlyMinor: Number(tax.uif_ceiling_monthly_minor), sdlRatePct: Number(tax.sdl_rate_pct), sdlThresholdAnnualMinor: Number(tax.sdl_threshold_annual_minor), coidaRatePct: Number(tax.coida_rate_pct) } : SA_TAX_2025;
  const b = staffingBudget(table0);
  const q = quintaraDocument({ eyebrow: 'Founding Operations Team · Budget', title: 'Annual staffing and payroll budget', subtitle: `Tax year ${tax?.year_label ?? '2026/27'}${tax?.verified ? '' : ' · tables to be confirmed against SARS'}`,
    meta: [['Monthly gross', R(b.monthly.grossMinor)], ['Annual gross', R(b.annual.grossMinor)], ['Annual employer cost', R(b.annual.employerCostMinor)]], reference: ref('BUDGET'), classification: 'Confidential', watermark: tax?.verified ? null : 'PROVISIONAL', landscape: true,
    cover: { kicker: 'Finance and HR  ·  Budget', title: 'Annual staffing', accent: 'and payroll budget', lede: `Every position, its cost to company and the employer contributions, for tax year ${tax?.year_label ?? '2026/27'}. Annual employer cost ${R(b.annual.employerCostMinor)}.`,
      strip: [['Tax year', tax?.year_label ?? '2026/27'], ['Annual employer cost', R(b.annual.employerCostMinor)], ['Classification', 'Confidential']] } });
  let y = q.y;
  y = q.heading('Per position, monthly', y);
  const cols: Col[] = [{ label: 'Position', w: 0.24 }, { label: 'Gross', w: 0.11, align: 'right' }, { label: 'PAYE', w: 0.1, align: 'right' }, { label: 'UIF employee', w: 0.1, align: 'right' }, { label: 'Net pay', w: 0.12, align: 'right' },
    { label: 'UIF employer', w: 0.1, align: 'right' }, { label: 'SDL', w: 0.09, align: 'right' }, { label: 'Employer cost', w: 0.14, align: 'right' }];
  const rowOf = (t: string, f: typeof b.monthly, total = false) => ({ cells: [t, R(f.grossMinor), R(f.payeMinor), R(f.uifEmployeeMinor), R(f.netMinor), R(f.uifEmployerMinor), R(f.sdlMinor), R(f.employerCostMinor)], total });
  y = table(q, y, cols, [...b.rows.map((r) => rowOf(r.title, r)), rowOf('Team, monthly', b.monthly, true), rowOf('Team, annual', b.annual, true)]);
  y = q.heading('How the figures are worked out', y);
  y = bullets(q, y, [
    'Gross pay is what each person earns before deductions. Employee deductions (PAYE and the employee\'s UIF) come off gross pay to give net pay. Employer contributions (UIF and SDL) are paid on top, so the employer cost is gross pay plus those contributions.',
    'PAYE: the annual tax on the annualised salary from the SARS individual tables, less the primary rebate, divided by twelve.',
    `UIF: ${table0.uifRatePct}% from the employee and ${table0.uifRatePct}% from Quintara, on remuneration up to ${R(table0.uifCeilingMonthlyMinor)} a month.`,
    `SDL: ${table0.sdlRatePct}% of payroll, payable because the annual payroll is above ${R(table0.sdlThresholdAnnualMinor)}.`,
    'COIDA: the Compensation Fund assessment, at the rate notified to Quintara, is entered in the tax table when known and is included in the employer cost.',
    'Commission for the Head of Partnerships & Business Development is not budgeted here: it is paid only on revenue actually received, at percentages approved separately.',
    'PAYE, UIF and SDL are declared and paid to SARS monthly on the EMP201 by the 7th, and reconciled twice a year on the EMP501.',
  ]);
  y = q.heading('Integration with Finance', y);
  bullets(q, y, ['Payroll is prepared in Admin & HR and authorised by a second person before salaries are paid.', 'On authorisation the run is recorded in the Finance Centre with its journal (salaries and employer contributions as expenses; PAYE, UIF, SDL and net pay as liabilities), so it flows into the budget, cash flow, income statement and management accounts.', 'The departmental cost report and the EMP201 summary come from the same records.']);
  return q.finish();
}

function delegationPdf() {
  const q = quintaraDocument({ eyebrow: 'Founding Operations Team · Governance', title: 'Delegation of authority and reporting framework', reference: ref('DOA'), classification: 'Internal' });
  let y = q.y;
  y = q.paragraph(OPS_TEAM.oversight, y, { align: 'justify' });
  y = q.heading('Delegated authority', y + 4);
  y = table(q, y, [{ label: 'Matter', w: 0.4 }, { label: 'Prepares / recommends', w: 0.3 }, { label: 'Decides', w: 0.3 }], [
    { cells: ['Strategy, annual budget, policies', 'Head of Operations', 'Executive management'] },
    { cells: ['Hiring, salaries, termination', 'HR; line manager', 'Executive management'] },
    { cells: ['Monthly payroll', 'Head of Operations or HR (preparer)', 'CEO or CFO (authoriser; never the preparer)'] },
    { cells: ['Operational spend and supplier orders', 'Any team member', `Head of Operations up to ${R(OPS_POSITIONS[0]!.spendLimitMinor)}; above, executive management`] },
    { cells: ['Experience budgets', 'Membership & Experiences Manager', `Head of Operations up to ${R(OPS_POSITIONS[0]!.spendLimitMinor)}; above, executive management`] },
    { cells: ['Commercial agreements and sponsorships', 'Head of Partnerships & Business Development', 'Executive management'] },
    { cells: ['Commission percentages', 'HR or Head of Partnerships', 'Executive management (approved separately)'] },
    { cells: ['Membership admissions', 'Membership & Experiences Manager', 'Membership committee'] },
    { cells: ['Complimentary memberships and discounts', 'Membership & Experiences Manager', 'Executive management'] },
    { cells: ['Production releases; database and payment changes', 'Technology & Product Manager (tested, with rollback)', 'Executive management'] },
    { cells: ['Staff console accounts and roles', 'Technology & Product Manager', 'Super Administrator'] },
    { cells: ['Standard operating procedures', 'Head of Operations', 'Executive management'] },
    { cells: ['Leave and tasks', 'Employee', 'Line manager or HR'] },
  ]);
  y = q.heading('Positions', y);
  y = table(q, y, [{ label: 'Position', w: 0.26 }, { label: 'Decides', w: 0.4 }, { label: 'Single commitment limit', w: 0.34 }], OPS_POSITIONS.map((p) => ({ cells: [p.title, p.authority.join('\n'), R(p.spendLimitMinor)] })));
  y = q.heading('Reporting', y);
  y = table(q, y, [{ label: 'Report', w: 0.34 }, { label: 'From', w: 0.33 }, { label: 'To · When', w: 0.33 }], [
    { cells: ['Weekly operations report', 'Head of Operations', 'Executive management · Monday'] },
    { cells: ['Monthly management report and accounts', 'Head of Operations', 'Executive management · by the 10th'] },
    { cells: ['Commercial pipeline and revenue', 'Head of Partnerships', 'Executive management · monthly'] },
    { cells: ['Post-event report', 'Membership & Experiences Manager', 'Head of Operations · within 7 days'] },
    { cells: ['Technology report (uptime, incidents, releases, AI and technology spend)', 'Technology & Product Manager', 'Executive management · monthly'] },
    { cells: ['Payroll summary and EMP201', 'Payroll preparer', 'Authoriser; Finance · monthly'] },
  ]);
  y = q.heading('Access and confidentiality', y);
  bullets(q, y, ['Each position has its own console role with only the permissions it needs; the server checks every request.', 'Salaries and payslips are seen only by those who run payroll and by the employee concerned.', 'Every change and every document downloaded is recorded in the audit log.', 'Nobody approves their own request: payroll, releases, budgets, procedures, agreements and commission each need a second person.']);
  return q.finish();
}

/* ---------- Payroll documents ---------- */

async function payslipPdf(db: Queryable, ctx: RequestContext, id: string) {
  const s = await wf.payslipData(db, ctx, id) as Record<string, string | number>;
  const q = quintaraDocument({ eyebrow: 'Payslip', title: String(s.full_name), subtitle: `${s.title} · ${s.department}`, meta: [['Period', String(s.period)], ['Paid on', String(s.pay_date)], ['Employee no.', String(s.employee_number)]],
    reference: String(s.number), classification: 'Strictly confidential', author: String(s.company) });
  let y = q.y;
  y = table(q, y, [{ label: 'Earnings', w: 0.7 }, { label: 'Amount', w: 0.3, align: 'right' }], [
    { cells: ['Basic salary', R(Number(s.gross) - Number(s.commission))] }, ...(Number(s.commission) ? [{ cells: ['Commission', R(Number(s.commission))] }] : []), { cells: ['Gross pay', R(Number(s.gross))], total: true }]);
  y = table(q, y, [{ label: 'Deductions', w: 0.7 }, { label: 'Amount', w: 0.3, align: 'right' }], [
    { cells: ['PAYE (income tax)', R(Number(s.paye))] }, { cells: ['UIF (employee, 1%)', R(Number(s.uife))] }, ...(Number(s.other) ? [{ cells: [`Other${s.other_note ? `: ${s.other_note}` : ''}`, R(Number(s.other))] }] : []),
    { cells: ['Total deductions', R(Number(s.paye) + Number(s.uife) + Number(s.other))], total: true }]);
  y = q.ensure(y, 50);
  q.doc.save().rect(q.left, y, q.width, 40).fill(BRAND.emerald).restore();
  q.doc.fillColor('#E8D9B5').font(q.fonts.bodyBold).fontSize(7).text('NET PAY', q.left + 16, y + 9, { characterSpacing: 1.6 });
  q.doc.fillColor('#FFFFFF').font(q.fonts.display).fontSize(20).text(R(Number(s.net)), q.left + 16, y + 9, { width: q.width - 32, align: 'right' });
  y += 54;
  y = table(q, y, [{ label: 'Employer contributions (not deducted from your pay)', w: 0.7 }, { label: 'Amount', w: 0.3, align: 'right' }], [
    { cells: ['UIF (employer, 1%)', R(Number(s.uifr))] }, { cells: ['Skills Development Levy (1%)', R(Number(s.sdl))] }, ...(Number(s.coida) ? [{ cells: ['COIDA', R(Number(s.coida))] }] : []),
    { cells: ['Cost to company this month', R(Number(s.cost))], total: true }]);
  y = table(q, y, [{ label: `Tax year to date (${s.tax_year})`, w: 0.7 }, { label: 'Amount', w: 0.3, align: 'right' }], [{ cells: ['Gross pay', R(Number(s.ytdg))] }, { cells: ['PAYE', R(Number(s.ytdp))] }]);
  q.paragraph(`Issued by ${s.company}. PAYE and UIF are paid to SARS on your behalf. Keep this payslip for your records; questions go to HR.`, y, { size: 8, colour: BRAND.muted, italic: true });
  return { pdf: await q.finish(), name: `Quintara payslip ${s.period} ${s.number}.pdf` };
}

async function payrollSummaryPdf(db: Queryable, ctx: RequestContext, id: string) {
  const b = await wf.getBatch(db, ctx, id) as Record<string, unknown> & { slips: Record<string, unknown>[]; byDepartment: Record<string, unknown>[] };
  const n = (v: unknown) => Number(v ?? 0);
  const status = String(b.status);
  const q = quintaraDocument({ eyebrow: 'Admin & HR · Payroll', title: `Payroll summary ${b.period}`, subtitle: `Pay date ${b.payDate} · tax year ${b.taxYear}`, landscape: true,
    meta: [['Prepared by', String(b.preparedBy ?? '')], ['Authorised by', String(b.authorisedBy ?? 'awaiting authorisation')], ['Headcount', String(b.headcount)]],
    reference: `PAY-${b.period}`, classification: 'Strictly confidential', watermark: ['authorised', 'paid'].includes(status) ? null : 'DRAFT',
    cover: { kicker: 'Admin and HR  ·  Payroll', title: 'Payroll summary', accent: String(b.period), lede: `Pay date ${b.payDate}, tax year ${b.taxYear}. ${b.headcount} ${b.headcount === 1 ? 'person' : 'people'}, with what is due to SARS.`,
      strip: [['Period', `${b.period}  ·  pay date ${b.payDate}`], ['Authorised by', String(b.authorisedBy ?? 'Awaiting authorisation')], ['Classification', 'Strictly confidential']] },
    pill: { label: status.toUpperCase(), colour: status === 'paid' || status === 'authorised' ? '#2F6B45' : BRAND.gold } });
  let y = q.y;
  const cols: Col[] = [{ label: 'Employee', w: 0.2 }, { label: 'Department', w: 0.16 }, { label: 'Gross', w: 0.09, align: 'right' }, { label: 'PAYE', w: 0.08, align: 'right' }, { label: 'UIF employee', w: 0.08, align: 'right' },
    { label: 'Net pay', w: 0.1, align: 'right' }, { label: 'UIF employer', w: 0.08, align: 'right' }, { label: 'SDL', w: 0.08, align: 'right' }, { label: 'Employer cost', w: 0.13, align: 'right' }];
  y = table(q, y, cols, [...b.slips.map((s) => ({ cells: [`${s.name}\n${s.employeeNumber}`, String(s.department), R(n(s.gross)), R(n(s.paye)), R(n(s.uifEmployee)), R(n(s.net)), R(n(s.uifEmployer)), R(n(s.sdl)), R(n(s.employerCost))] })),
    { cells: ['Total', '', R(n(b.gross)), R(n(b.paye)), R(n(b.uifEmployee)), R(n(b.net)), R(n(b.uifEmployer)), R(n(b.sdl)), R(n(b.employerCost))], total: true }]);
  y = q.heading('Due to SARS (EMP201)', y);
  table(q, y, [{ label: 'Item', w: 0.6 }, { label: 'Amount', w: 0.4, align: 'right' }], [{ cells: ['PAYE', R(n(b.paye))] }, { cells: ['UIF (employee and employer)', R(n(b.uifEmployee) + n(b.uifEmployer))] }, { cells: ['SDL', R(n(b.sdl))] },
    { cells: ['Total payable by the 7th of the following month', R(n(b.paye) + n(b.uifEmployee) + n(b.uifEmployer) + n(b.sdl))], total: true }]);
  return { pdf: await q.finish(), name: `Quintara payroll summary ${b.period}.pdf` };
}

async function departmentCostPdf(db: Queryable, ctx: RequestContext) {
  const data = await wf.payrollBudget(db, ctx);
  const rows = await db.query<{ department: string; period: string; gross: string; cost: string }>(`SELECT ps.department, b.period, sum(ps.gross_minor)::text AS gross, sum(ps.employer_cost_minor)::text AS cost FROM hr_payslips ps JOIN hr_payroll_batches b ON b.id = ps.batch_id
    WHERE b.status IN ('authorised', 'paid') GROUP BY 1, 2 ORDER BY 2 DESC, 1 LIMIT 200`);
  const q = quintaraDocument({ eyebrow: 'Admin & HR · Payroll', title: 'Departmental cost report', subtitle: data ? `Tax year ${data.taxYear}` : undefined, reference: ref('DEPTCOST'), classification: 'Confidential',
    cover: { kicker: 'Admin and HR  ·  Payroll', title: 'Departmental', accent: 'cost report', lede: `What each department costs, month by month${data ? `, for tax year ${data.taxYear}` : ''}, against its budget.`,
      strip: [['Tax year', data ? String(data.taxYear) : '—'], ['Prepared by', 'Quintara Admin and HR'], ['Classification', 'Confidential']] } });
  let y = q.y;
  if (data) {
    y = q.heading('Budget against actual, this tax year', y);
    y = table(q, y, [{ label: 'Measure', w: 0.5 }, { label: 'Budget', w: 0.25, align: 'right' }, { label: 'Actual', w: 0.25, align: 'right' }], [
      { cells: ['Gross salaries', R(data.plan.annual.grossMinor), R(data.actual.gross)] }, { cells: ['Employer cost', R(data.plan.annual.employerCostMinor), R(data.actual.employerCost)] }, { cells: ['Months paid', '12', String(data.actual.months)] }]);
  }
  y = q.heading('By department and month', y);
  table(q, y, [{ label: 'Month', w: 0.16 }, { label: 'Department', w: 0.44 }, { label: 'Gross', w: 0.2, align: 'right' }, { label: 'Employer cost', w: 0.2, align: 'right' }],
    rows.length ? rows.map((r) => ({ cells: [r.period, r.department, R(Number(r.gross)), R(Number(r.cost))] })) : [{ cells: ['', 'No authorised payroll yet.', '', ''] }]);
  return { pdf: await q.finish(), name: 'Quintara departmental cost report.pdf' };
}

/* ---------- The catalogue ---------- */

export const OPS_DOCUMENTS = [
  { key: 'organigram', title: 'Organigram, reporting lines and decision authority' },
  { key: 'charter', title: 'The Founding Operations Team (team charter)' },
  ...OPS_POSITIONS.map((p) => ({ key: `job-${p.key}`, title: `Job description and Terms of Reference: ${p.title}` })),
  { key: 'contract-template', title: 'Employment contract template' },
  { key: 'recruitment', title: 'Recruitment and onboarding framework' },
  { key: 'performance', title: 'Performance management framework' },
  { key: 'budget', title: 'Annual staffing and payroll budget', restricted: true },
  { key: 'delegation', title: 'Delegation of authority and reporting framework' },
] as const;

export function listDocuments(ctx: RequestContext) {
  requireStaffAny(ctx, ['admin.ops.view', 'admin.hr.view']);
  const money = ['admin.payroll.prepare', 'admin.payroll.authorise', 'admin.finance.view', 'admin.hr.manage'].some((p) => staffCan(ctx.staffRoles, p as never));
  return OPS_DOCUMENTS.filter((d) => !('restricted' in d) || money);
}

export async function corporateDocument(db: Queryable, ctx: RequestContext, key: string) {
  const me = requireStaffAny(ctx, ['admin.ops.view', 'admin.hr.view']);
  let pdf: Buffer;
  if (key === 'organigram') pdf = await organigramPdf(db);
  else if (key === 'charter') pdf = await charterPdf();
  else if (key.startsWith('job-')) { const p = OPS_POSITIONS.find((x) => `job-${x.key}` === key); if (!p) throw notFound('There is no such document.'); pdf = await jobPdf(p); }
  else if (key === 'contract-template') pdf = await contractTemplatePdf();
  else if (key === 'recruitment') pdf = await recruitmentPdf();
  else if (key === 'performance') pdf = await performancePdf();
  else if (key === 'budget') {
    if (!['admin.payroll.prepare', 'admin.payroll.authorise', 'admin.finance.view', 'admin.hr.manage'].some((p) => staffCan(ctx.staffRoles, p as never))) throw notFound('There is no such document.');
    pdf = await budgetPdf(db);
  } else if (key === 'delegation') pdf = await delegationPdf();
  else throw notFound('There is no such document.');
  await audit(db, me, 'ops.document.downloaded', 'ops_document', null, { key });
  const title = OPS_DOCUMENTS.find((d) => d.key === key)?.title ?? key;
  return { pdf, name: `Quintara ${title.replace(/[^\w &,.-]+/g, ' ').replace(/\s+/g, ' ').trim()}.pdf` };
}

export async function payslipFile(db: Queryable, ctx: RequestContext, id: string) { requireAnyStaff(ctx); return payslipPdf(db, ctx, id); }
export async function payrollSummaryFile(db: Queryable, ctx: RequestContext, id: string) {
  const r = await payrollSummaryPdf(db, ctx, id);
  await audit(db, ctx.userId, 'payroll.summary.downloaded', 'hr_payroll_batch', id, null);
  return r;
}
export async function departmentCostFile(db: Queryable, ctx: RequestContext) {
  requireStaffAny(ctx, ['admin.payroll.prepare', 'admin.payroll.authorise', 'admin.finance.view']);
  const r = await departmentCostPdf(db, ctx);
  await audit(db, ctx.userId, 'payroll.department_costs.downloaded', 'hr_payroll_batch', null, null);
  return r;
}
export { LEAVE_LABELS };
