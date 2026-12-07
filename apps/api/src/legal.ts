/**
 * Legal Affairs: contract templates, the contracts made from them (a contract of employment is generated when someone
 * is hired; partner and service-provider agreements from the directory), and the company data room.
 *
 * A contract is drafted from its template with the people and partners filled in, reviewed, sent, then recorded as
 * signed with the signed copy attached; from then on its words never change (the database enforces it). Documents
 * are encrypted at rest, and every download is in the audit log.
 */
import { createHash } from 'node:crypto';
import { staffCan, staffCanAny } from '@quintara/domain';
import { strToU8, zipSync } from 'fflate';
import { z } from 'zod';
import { audit, requireAnyStaff, requireStaff, requireStaffAny } from './context.ts';
import type { RequestContext } from './context.ts';
import type { Db, Queryable } from './db.ts';
import { conflict, forbidden, HttpError, notFound, validation } from './errors.ts';
import { seal, unseal } from './finance/service.ts';
import { openId } from './hr.ts';
import { contractPdf } from './legal-pdf.ts';
import { STARTING_TEMPLATES } from './legal-templates.ts';

function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const r = schema.safeParse(body ?? {});
  if (!r.success) throw validation(r.error.issues);
  return r.data;
}
const uuid = z.uuid();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date as YYYY-MM-DD.');
export const CONTRACT_KINDS = ['employment_permanent', 'employment_fixed_term', 'contractor', 'internship', 'nda', 'partner', 'service_provider', 'sponsorship', 'other'] as const;
export const KIND_LABEL: Record<(typeof CONTRACT_KINDS)[number], string> = {
  employment_permanent: 'Employment (permanent)', employment_fixed_term: 'Employment (fixed term)', contractor: 'Independent contractor', internship: 'Internship',
  nda: 'Non-disclosure', partner: 'Lifestyle partner', service_provider: 'Service provider', sponsorship: 'Sponsorship', other: 'Other',
};
const EMPLOYMENT = new Set(['employment_permanent', 'employment_fixed_term', 'internship', 'contractor']);
const idOk = (id: string, what: string) => { if (!uuid.safeParse(id).success) throw notFound(`There is no such ${what}.`); };

const legalView = (ctx: RequestContext) => requireStaffAny(ctx, ['admin.legal.view', 'admin.legal.manage', 'admin.hr.manage']);
/** Legal Counsel manage every contract; HR manage contracts with employees. */
function canManageContract(ctx: RequestContext, counterpartyType: string) {
  if (!ctx.userId) return false;
  return staffCan(ctx.staffRoles, 'admin.legal.manage') || (counterpartyType === 'employee' && staffCan(ctx.staffRoles, 'admin.hr.manage'));
}
function manageContract(ctx: RequestContext, counterpartyType: string) {
  legalView(ctx);
  if (!canManageContract(ctx, counterpartyType)) throw forbidden('Your role does not include changing this contract.');
  return ctx.userId!;
}

/* ---------- Templates ---------- */

export async function ensureTemplates(db: Queryable) {
  if ((await db.query('SELECT 1 FROM legal_templates LIMIT 1')).length) return;
  for (const t of STARTING_TEMPLATES) await db.query('INSERT INTO legal_templates (kind, title, body) VALUES ($1, $2, $3)', [t.kind, t.title, t.body]);
}

export async function listTemplates(db: Queryable, ctx: RequestContext) {
  legalView(ctx);
  await ensureTemplates(db);
  return db.query(`SELECT t.id, t.kind, t.title, t.body, t.version, t.is_active AS "isActive", to_char(t.updated_at, 'YYYY-MM-DD') AS updated,
      (SELECT full_name FROM staff_accounts WHERE user_id = t.updated_by) AS "updatedBy", (SELECT count(*) FROM legal_contracts c WHERE c.template_id = t.id)::int AS contracts
    FROM legal_templates t ORDER BY t.is_active DESC, array_position(ARRAY[${CONTRACT_KINDS.map((k) => `'${k}'`).join(',')}]::text[], t.kind), t.title`);
}

const templateSchema = z.object({ kind: z.enum(CONTRACT_KINDS), title: z.string().trim().min(3).max(160), body: z.string().min(20).max(100_000), isActive: z.boolean().default(true) });
export async function saveTemplate(db: Queryable, ctx: RequestContext, id: string | null, body: unknown) {
  const me = requireStaff(ctx, 'admin.legal.manage');
  const b = parse(id ? templateSchema.partial() : templateSchema, body);
  let target = id;
  if (!id) target = (await db.query<{ id: string }>('INSERT INTO legal_templates (kind, title, body, is_active, updated_by) VALUES ($1, $2, $3, $4, $5) RETURNING id', [b.kind, b.title, b.body, b.isActive ?? true, me]))[0]!.id;
  else {
    idOk(id, 'template');
    const t = (await db.query<{ body: string }>('SELECT body FROM legal_templates WHERE id = $1', [id]))[0];
    if (!t) throw notFound('There is no such template.');
    // A change to the words is a new version; contracts already made keep the version they were made from.
    const bump = b.body !== undefined && b.body !== t.body;
    await db.query(`UPDATE legal_templates SET kind = COALESCE($2, kind), title = COALESCE($3, title), body = COALESCE($4, body), is_active = COALESCE($5, is_active), version = version + $6, updated_by = $7, updated_at = now() WHERE id = $1`,
      [id, b.kind ?? null, b.title ?? null, b.body ?? null, b.isActive ?? null, bump ? 1 : 0, me]);
  }
  await audit(db, me, id ? 'legal.template.updated' : 'legal.template.created', 'legal_template', target, { title: b.title });
  return { id: target };
}

/* ---------- Filling a template ---------- */

const money = (minor: number | null | undefined, currency = 'ZAR') => (minor == null ? '' : new Intl.NumberFormat('en-ZA', { style: 'currency', currency, maximumFractionDigits: 2 }).format(minor / 100).replace(/[\u00a0\u202f]/g, ' ').replace(/^ZAR\s?/, 'R '));
const longDate = (d: string | null | undefined) => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString('en-ZA', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : '');
const bullets = (xs: string[] | null | undefined) => (xs?.length ? xs.map((x) => `- ${x}`).join('\n') : '');

export function fill(body: string, values: Record<string, string>): string {
  return body.replace(/\{\{\s*([a-z_.]+)\s*\}\}/g, (_m, key: string) => {
    const v = values[key];
    return v !== undefined && v !== '' ? v : `[${key.replace(/[._]/g, ' ')} to be completed]`;
  });
}

async function companyValues(db: Queryable) {
  const e = (await db.query<{ name: string; legal_name: string | null; registration_no: string | null; address: string | null; signatory_name: string | null; signatory_title: string | null }>(
    'SELECT name, legal_name, registration_no, address, signatory_name, signatory_title FROM fin_entities WHERE is_active ORDER BY created_at LIMIT 1'))[0];
  return {
    'company.name': e?.name ?? 'Quintara', 'company.legal_name': e?.legal_name ?? e?.name ?? 'Quintara', 'company.registration': e?.registration_no ?? '', 'company.address': e?.address ?? '',
    'company.signatory': e?.signatory_name ?? '', 'company.signatory_title': e?.signatory_title ?? '', today: longDate(new Date().toISOString().slice(0, 10)),
  };
}

async function employeeValues(db: Queryable, key: string, employeeId: string) {
  const e = (await db.query<{ full_name: string; email: string; address: string; id_number_sealed: string | null; title: string; department: string; employment_type: string; start: string; end: string | null; probation_months: number; hours_per_week: number; leave_days: number; work_location: string;
    purpose: string | null; responsibilities: string[] | null; kpis: string[] | null; reports_to: string | null; manager: string | null; amount: string | null; period: string | null; currency: string | null }>(
    `SELECT e.full_name, e.email, e.address, e.id_number_sealed, e.title, e.department, e.employment_type, to_char(e.start_date, 'YYYY-MM-DD') AS start, to_char(e.end_date, 'YYYY-MM-DD') AS "end", e.probation_months, e.hours_per_week, e.leave_days, e.work_location,
            j.purpose, j.responsibilities, j.kpis, j.reports_to, (SELECT full_name || ', ' || title FROM hr_employees m WHERE m.id = e.manager_id) AS manager,
            s.amount_minor::text AS amount, s.period, trim(s.currency) AS currency
       FROM hr_employees e LEFT JOIN hr_job_descriptions j ON j.id = e.job_id
       LEFT JOIN LATERAL (SELECT amount_minor, period, currency FROM hr_salaries WHERE employee_id = e.id ORDER BY effective_from DESC LIMIT 1) s ON true WHERE e.id = $1`, [employeeId]))[0];
  if (!e) throw notFound('There is no such employee.');
  return {
    e,
    values: {
      'employee.full_name': e.full_name, 'employee.email': e.email, 'employee.address': e.address, 'employee.id_number': openId(e.id_number_sealed, key),
      'employee.start_date': longDate(e.start), 'employee.end_date': longDate(e.end), 'employee.probation_months': String(e.probation_months), 'employee.hours_per_week': String(e.hours_per_week),
      'employee.leave_days': String(e.leave_days), 'employee.work_location': e.work_location,
      'job.title': e.title, 'job.department': e.department, 'job.purpose': e.purpose ?? '', 'job.responsibilities': bullets(e.responsibilities), 'job.kpis': bullets(e.kpis),
      'job.reports_to': e.reports_to || e.manager || '', 'salary.amount': e.amount ? money(Number(e.amount), e.currency ?? 'ZAR') : '',
      'salary.period': e.period === 'year' ? 'a year' : e.period === 'hour' ? 'an hour' : e.period ? 'a month' : '',
      'counterparty.name': e.full_name, 'contract.start_date': longDate(e.start), 'contract.until': e.end ? ` to ${longDate(e.end)}` : '',
    } as Record<string, string>,
  };
}

const KIND_FOR_EMPLOYMENT: Record<string, string> = { permanent: 'employment_permanent', part_time: 'employment_permanent', fixed_term: 'employment_fixed_term', intern: 'internship', contractor: 'contractor' };

/** A draft contract for a new employee, from the template for their kind of appointment. Returns its id. */
export async function generateEmployeeContract(db: Db, me: string, key: string, employeeId: string): Promise<string | null> {
  await ensureTemplates(db);
  const { e, values } = await employeeValues(db, key, employeeId);
  const kind = KIND_FOR_EMPLOYMENT[e.employment_type] ?? 'employment_permanent';
  const t = (await db.query<{ id: string; body: string; version: number; title: string }>(`SELECT id, body, version, title FROM legal_templates WHERE kind = $1 AND is_active ORDER BY updated_at DESC LIMIT 1`, [kind]))[0];
  if (!t) return null;
  const all = { ...(await companyValues(db)), ...values, 'contract.value': values['salary.amount'] ?? '', 'contract.notes': '' };
  const id = (await db.query<{ id: string }>(`INSERT INTO legal_contracts (kind, title, template_id, template_version, counterparty_type, employee_id, counterparty_name, counterparty_email, start_date, end_date, body, created_by)
    VALUES ($1, $2, $3, $4, 'employee', $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
    [kind, `${t.title}: ${e.full_name}`, t.id, t.version, employeeId, e.full_name, e.email, e.start, e.end, fill(t.body, all), me]))[0]!.id;
  await audit(db, me, 'legal.contract.generated', 'legal_contract', id, { employee: employeeId, kind });
  return id;
}

/* ---------- Contracts ---------- */

const CONTRACT_SELECT = `SELECT c.id, c.number, c.kind, c.title, c.counterparty_type AS "counterpartyType", c.employee_id AS "employeeId", c.partner_id AS "partnerId", c.service_id AS "serviceId",
  c.counterparty_name AS "counterpartyName", c.counterparty_email AS "counterpartyEmail", to_char(c.start_date, 'YYYY-MM-DD') AS "startDate", to_char(c.end_date, 'YYYY-MM-DD') AS "endDate",
  c.value_minor::float AS "valueMinor", trim(c.currency) AS currency, c.status, to_char(c.signed_on, 'YYYY-MM-DD') AS "signedOn", c.signed_by_quintara AS "signedByQuintara", c.signed_by_counterparty AS "signedByCounterparty",
  c.signed_document_id AS "signedDocumentId", c.notes, c.template_version AS "templateVersion", (SELECT title FROM legal_templates WHERE id = c.template_id) AS template,
  (SELECT full_name FROM staff_accounts WHERE user_id = c.created_by) AS "createdBy", to_char(c.created_at, 'YYYY-MM-DD') AS created, to_char(c.updated_at, 'YYYY-MM-DD') AS updated,
  (c.end_date IS NOT NULL AND c.end_date BETWEEN CURRENT_DATE AND CURRENT_DATE + 60 AND c.status IN ('signed', 'active')) AS "endingSoon"
  FROM legal_contracts c`;

export async function listContracts(db: Queryable, ctx: RequestContext, query: unknown) {
  legalView(ctx);
  const q = parse(z.object({ kind: z.string().max(30).optional(), status: z.string().max(20).optional(), search: z.string().max(80).optional() }), query);
  // Without the legal permission (HR alone), only contracts with employees.
  const onlyEmployees = !staffCanAny(ctx.staffRoles, ['admin.legal.view', 'admin.legal.manage']);
  const rows = await db.query(`${CONTRACT_SELECT} WHERE ($1::text IS NULL OR c.kind = $1) AND ($2::text IS NULL OR c.status = $2) AND ($3::text IS NULL OR c.counterparty_name ILIKE '%' || $3 || '%' OR c.title ILIKE '%' || $3 || '%' OR c.number ILIKE '%' || $3 || '%')
    AND ($4 = false OR c.counterparty_type = 'employee') ORDER BY c.created_at DESC LIMIT 500`, [q.kind ?? null, q.status ?? null, q.search?.trim() || null, onlyEmployees]);
  const counts = await db.query<{ status: string; n: string }>(`SELECT status, count(*)::text AS n FROM legal_contracts WHERE ($1 = false OR counterparty_type = 'employee') GROUP BY status`, [onlyEmployees]);
  return { contracts: rows, counts: Object.fromEntries(counts.map((c) => [c.status, Number(c.n)])), kinds: KIND_LABEL };
}

async function contractRow(db: Queryable, ctx: RequestContext, id: string) {
  idOk(id, 'contract');
  const c = (await db.query<Record<string, unknown> & { counterpartyType: string; status: string }>(`${CONTRACT_SELECT} WHERE c.id = $1`, [id]))[0];
  if (!c) throw notFound('There is no such contract.');
  if (c.counterpartyType !== 'employee' && !staffCanAny(ctx.staffRoles, ['admin.legal.view', 'admin.legal.manage'])) throw forbidden('Your role covers contracts with employees only.');
  return c;
}

export async function getContract(db: Queryable, ctx: RequestContext, id: string) {
  legalView(ctx);
  const c = await contractRow(db, ctx, id);
  const body = (await db.query<{ body: string }>('SELECT body FROM legal_contracts WHERE id = $1', [id]))[0]!.body;
  const documents = await db.query(`SELECT id, title, file_name AS "fileName", to_char(created_at, 'YYYY-MM-DD') AS created FROM company_documents WHERE contract_id = $1 ORDER BY created_at DESC`, [id]);
  return { ...c, body, documents, canManage: canManageContract(ctx, c.counterpartyType) };
}

const contractSchema = z.object({
  kind: z.enum(CONTRACT_KINDS), templateId: uuid.nullable().optional(), title: z.string().trim().min(3).max(200).optional(),
  counterpartyType: z.enum(['employee', 'partner', 'service', 'other']), employeeId: uuid.optional(), partnerId: uuid.optional(), serviceId: uuid.optional(),
  counterpartyName: z.string().trim().max(160).optional(), counterpartyEmail: z.string().trim().max(200).optional(),
  startDate: date.nullable().optional(), endDate: date.nullable().optional(), valueMinor: z.number().int().min(0).nullable().optional(), notes: z.string().trim().max(4000).default(''),
});

export async function createContract(db: Db, ctx: RequestContext, key: string, body: unknown) {
  const b = parse(contractSchema, body);
  const me = manageContract(ctx, b.counterpartyType);
  await ensureTemplates(db);
  const t = b.templateId
    ? (await db.query<{ id: string; body: string; version: number; title: string; kind: string }>('SELECT id, body, version, title, kind FROM legal_templates WHERE id = $1', [b.templateId]))[0]
    : (await db.query<{ id: string; body: string; version: number; title: string; kind: string }>('SELECT id, body, version, title, kind FROM legal_templates WHERE kind = $1 AND is_active ORDER BY updated_at DESC LIMIT 1', [b.kind]))[0];
  if (!t) throw new HttpError(400, 'There is no active template for this kind of contract: add one under Templates.');
  if (b.endDate && b.startDate && b.endDate < b.startDate) throw new HttpError(400, 'The end date is before the start date.');
  let values: Record<string, string> = {};
  let name = b.counterpartyName ?? '', email = b.counterpartyEmail ?? '';
  if (b.counterpartyType === 'employee') {
    if (!b.employeeId) throw new HttpError(400, 'Choose the employee.');
    const ev = await employeeValues(db, key, b.employeeId);
    values = ev.values; name = ev.e.full_name; email = ev.e.email;
  } else if (b.counterpartyType === 'partner') {
    if (!b.partnerId) throw new HttpError(400, 'Choose the partner.');
    const p = (await db.query<{ name: string; offer: string; address: string; contact_name: string; contact_email: string; contact_phone: string }>('SELECT name, offer, address, contact_name, contact_email, contact_phone FROM partners WHERE id = $1', [b.partnerId]))[0];
    if (!p) throw notFound('There is no such partner.');
    name = p.name; email = p.contact_email;
    values = { 'partner.name': p.name, 'partner.offer': p.offer, 'partner.address': p.address, 'partner.contact': [p.contact_name, p.contact_email, p.contact_phone].filter(Boolean).join(', ') };
  } else if (b.counterpartyType === 'service') {
    if (!b.serviceId) throw new HttpError(400, 'Choose the service provider.');
    const s = (await db.query<{ name: string; description: string; contact_name: string; contact_email: string; contact_phone: string }>('SELECT name, description, contact_name, contact_email, contact_phone FROM lifestyle_services WHERE id = $1', [b.serviceId]))[0];
    if (!s) throw notFound('There is no such service provider.');
    name = s.name; email = s.contact_email;
    values = { 'service.name': s.name, 'service.description': s.description, 'service.contact': [s.contact_name, s.contact_email, s.contact_phone].filter(Boolean).join(', ') };
  } else if (name.length < 2) throw new HttpError(400, 'Name the other party.');
  const start = b.startDate ?? null, end = b.endDate ?? null;
  const all: Record<string, string> = {
    ...(await companyValues(db)), 'counterparty.name': name, 'contract.start_date': longDate(start), 'contract.until': end ? ` to ${longDate(end)}` : '',
    'contract.value': b.valueMinor != null ? money(b.valueMinor) : '', 'contract.value_sentence': b.valueMinor != null ? `The agreed value is ${money(b.valueMinor)}.` : '', 'contract.notes': b.notes, ...values,
  };
  const id = (await db.query<{ id: string }>(`INSERT INTO legal_contracts (kind, title, template_id, template_version, counterparty_type, employee_id, partner_id, service_id, counterparty_name, counterparty_email, start_date, end_date, value_minor, body, notes, created_by)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16) RETURNING id`,
    [b.kind, b.title ?? `${t.title}: ${name}`, t.id, t.version, b.counterpartyType, b.employeeId ?? null, b.partnerId ?? null, b.serviceId ?? null, name, email, start, end, b.valueMinor ?? null, fill(t.body, all), b.notes, me]))[0]!.id;
  await audit(db, me, 'legal.contract.created', 'legal_contract', id, { kind: b.kind, counterparty: name });
  return { id };
}

const NEXT: Record<string, string[]> = { draft: ['in_review', 'sent'], in_review: ['draft', 'sent'], sent: ['draft', 'signed'], signed: ['active', 'terminated', 'expired'], active: ['terminated', 'expired'], expired: [], terminated: [] };

export async function updateContract(db: Db, ctx: RequestContext, id: string, body: unknown) {
  const c = await contractRow(db, ctx, id);
  const me = manageContract(ctx, c.counterpartyType);
  const b = parse(z.object({
    title: z.string().trim().min(3).max(200).optional(), body: z.string().min(20).max(200_000).optional(), startDate: date.nullable().optional(), endDate: date.nullable().optional(),
    valueMinor: z.number().int().min(0).nullable().optional(), notes: z.string().trim().max(4000).optional(), counterpartyEmail: z.string().trim().max(200).optional(),
    status: z.enum(['draft', 'in_review', 'sent', 'signed', 'active', 'expired', 'terminated']).optional(),
    signedOn: date.optional(), signedByQuintara: z.string().trim().max(160).optional(), signedByCounterparty: z.string().trim().max(160).optional(),
  }), body);
  const editable = c.status === 'draft' || c.status === 'in_review';
  if ((b.body !== undefined || b.title !== undefined) && !editable) throw conflict('Only a draft can be edited. Once sent, return it to draft to change it; once signed, its words are fixed.');
  if (b.status && b.status !== c.status && !NEXT[c.status]!.includes(b.status)) throw conflict(`A ${c.status.replace('_', ' ')} contract cannot become ${b.status.replace('_', ' ')}.`);
  if (b.status === 'signed' && !(b.signedOn && b.signedByQuintara && b.signedByCounterparty)) throw new HttpError(400, 'Record the date and who signed for each side.');
  const cols: Record<string, string> = { title: 'title', body: 'body', startDate: 'start_date', endDate: 'end_date', valueMinor: 'value_minor', notes: 'notes', counterpartyEmail: 'counterparty_email', status: 'status', signedOn: 'signed_on', signedByQuintara: 'signed_by_quintara', signedByCounterparty: 'signed_by_counterparty' };
  const keys = Object.keys(cols).filter((k) => (b as Record<string, unknown>)[k] !== undefined);
  if (!keys.length) return;
  try {
    await db.query(`UPDATE legal_contracts SET ${keys.map((k, i) => `${cols[k]} = $${i + 2}`).join(', ')}, updated_at = now() WHERE id = $1`, [id, ...keys.map((k) => (b as Record<string, unknown>)[k] ?? null)]);
  } catch (error) { if (/cannot be changed/.test(String(error))) throw conflict('The text of a signed contract cannot be changed.'); throw error; }
  if (b.status === 'signed' && c.employeeId) await db.query(`UPDATE hr_employees SET status = 'active', updated_at = now() WHERE id = $1 AND status = 'onboarding'`, [c.employeeId]);
  await audit(db, me, b.status && b.status !== c.status ? `legal.contract.${b.status}` : 'legal.contract.updated', 'legal_contract', id, { fields: keys });
}

/** A draft made again from its template, with today's details (after an employee's salary or details change, say). */
export async function regenerateContract(db: Db, ctx: RequestContext, key: string, id: string) {
  const c = await contractRow(db, ctx, id);
  const me = manageContract(ctx, c.counterpartyType);
  if (c.status !== 'draft' && c.status !== 'in_review') throw conflict('Only a draft can be made again.');
  if (c.counterpartyType !== 'employee' || !c.employeeId) throw conflict('Edit this draft directly: only contracts of employment are made again from the employee’s details.');
  const t = (await db.query<{ body: string; version: number; id: string }>(`SELECT t.id, t.body, t.version FROM legal_templates t JOIN legal_contracts c ON c.template_id = t.id WHERE c.id = $1`, [id]))[0];
  if (!t) throw conflict('The template this contract came from no longer exists.');
  const { values } = await employeeValues(db, key, c.employeeId as string);
  await db.query(`UPDATE legal_contracts SET body = $2, template_version = $3, updated_at = now() WHERE id = $1`, [id, fill(t.body, { ...(await companyValues(db)), ...values, 'contract.value': values['salary.amount'] ?? '' }), t.version]);
  await audit(db, me, 'legal.contract.regenerated', 'legal_contract', id);
}

export async function deleteContract(db: Db, ctx: RequestContext, id: string) {
  const c = await contractRow(db, ctx, id);
  const me = manageContract(ctx, c.counterpartyType);
  if (c.status !== 'draft' && c.status !== 'in_review') throw conflict('Only a draft can be deleted.');
  await db.query('UPDATE company_documents SET contract_id = NULL WHERE contract_id = $1', [id]);
  await db.query('DELETE FROM legal_contracts WHERE id = $1', [id]);
  await audit(db, me, 'legal.contract.deleted', 'legal_contract', id, { title: c.title });
}

export async function contractFile(db: Queryable, ctx: RequestContext, id: string) {
  const me = legalView(ctx);
  const c = await contractRow(db, ctx, id);
  const body = (await db.query<{ body: string }>('SELECT body FROM legal_contracts WHERE id = $1', [id]))[0]!.body;
  const company = await companyValues(db);
  const pdf = await contractPdf({ number: c.number as string, title: c.title as string, status: c.status, body, company: company['company.legal_name'], counterparty: c.counterpartyName as string,
    signatory: company['company.signatory'], signatoryTitle: company['company.signatory_title'], signedOn: (c.signedOn as string | null) ?? null, signedByQuintara: (c.signedByQuintara as string | null) ?? null, signedByCounterparty: (c.signedByCounterparty as string | null) ?? null });
  await audit(db, me, 'legal.contract.downloaded', 'legal_contract', id);
  return { name: `${c.number}_${String(c.counterpartyName).replace(/[^\w]+/g, '-')}.pdf`, pdf };
}

/* ---------- The data room ---------- */

export const DOC_CATEGORIES = { incorporation: 'Incorporation (CIPC)', shareholders: 'Shareholders and share register', board: 'Board and resolutions', policies: 'Policies', tax: 'Tax (SARS)', finance: 'Financial statements',
  contracts: 'Contracts', hr: 'People (HR)', ip: 'Intellectual property', insurance: 'Insurance', compliance: 'Compliance and POPIA', property: 'Property and leases', other: 'Other' } as const;
type DocCategory = keyof typeof DOC_CATEGORIES;
const DOC_TYPES = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'text/plain', 'text/csv', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/msword', 'application/vnd.ms-excel', 'application/zip'];
const docKey = (key: string) => `dataroom|${key}`;

/** What a person may see: the data room permission for most; HR files need HR management; restricted ones the data room's managers. */
function docFilter(ctx: RequestContext) {
  const hr = staffCan(ctx.staffRoles, 'admin.hr.manage'), roomAll = staffCan(ctx.staffRoles, 'admin.dataroom.manage'), room = staffCanAny(ctx.staffRoles, ['admin.dataroom.view', 'admin.dataroom.manage']);
  return { hr, roomAll, room, sql: `(($1 AND d.category <> 'hr' AND (d.confidentiality <> 'restricted' OR $3)) OR ($2 AND d.category = 'hr') OR $3)`, params: [room, hr || roomAll, roomAll] };
}

export async function listDocuments(db: Queryable, ctx: RequestContext, query: unknown) {
  requireStaffAny(ctx, ['admin.dataroom.view', 'admin.dataroom.manage', 'admin.hr.manage']);
  const q = parse(z.object({ category: z.string().max(20).optional(), all: z.enum(['1']).optional(), search: z.string().max(80).optional() }), query);
  const f = docFilter(ctx);
  const docs = await db.query(`SELECT d.id, d.category, d.title, d.description, d.file_name AS "fileName", d.mime, d.size_bytes AS size, d.sha256, d.version, d.is_current AS "isCurrent", d.supersedes_id AS "supersedesId",
      to_char(d.effective_date, 'YYYY-MM-DD') AS "effectiveDate", to_char(d.expiry_date, 'YYYY-MM-DD') AS "expiryDate", d.confidentiality, d.contract_id AS "contractId", d.employee_id AS "employeeId",
      (SELECT full_name FROM hr_employees WHERE id = d.employee_id) AS employee, (SELECT number FROM legal_contracts WHERE id = d.contract_id) AS contract,
      (SELECT full_name FROM staff_accounts WHERE user_id = d.uploaded_by) AS "uploadedBy", to_char(d.created_at, 'YYYY-MM-DD') AS created
    FROM company_documents d WHERE ${f.sql} AND ($4::text IS NULL OR d.category = $4) AND ($5 OR d.is_current) AND ($6::text IS NULL OR d.title ILIKE '%' || $6 || '%' OR d.file_name ILIKE '%' || $6 || '%')
    ORDER BY d.category, d.title, d.version DESC LIMIT 1000`, [...f.params, q.category ?? null, q.all === '1', q.search?.trim() || null]);
  const counts = await db.query<{ category: string; n: string }>(`SELECT d.category, count(*)::text AS n FROM company_documents d WHERE ${f.sql} AND d.is_current GROUP BY 1`, f.params);
  const expiring = await db.query(`SELECT d.id, d.title, d.category, to_char(d.expiry_date, 'YYYY-MM-DD') AS "expiryDate" FROM company_documents d WHERE ${f.sql} AND d.is_current AND d.expiry_date IS NOT NULL AND d.expiry_date <= CURRENT_DATE + 60 ORDER BY d.expiry_date`, f.params);
  return { documents: docs, counts: Object.fromEntries(counts.map((c) => [c.category, Number(c.n)])), expiring, categories: DOC_CATEGORIES, canManage: f.roomAll, canHr: f.hr };
}

const uploadSchema = z.object({
  category: z.enum(Object.keys(DOC_CATEGORIES) as [DocCategory, ...DocCategory[]]), title: z.string().trim().min(2).max(160), description: z.string().trim().max(1000).default(''),
  fileName: z.string().trim().min(1).max(200), mime: z.enum(DOC_TYPES as [string, ...string[]]), data: z.string().min(4).max(28_000_000),
  effectiveDate: date.nullable().optional(), expiryDate: date.nullable().optional(), confidentiality: z.enum(['internal', 'confidential', 'restricted']).default('confidential'),
  supersedesId: uuid.nullable().optional(), contractId: uuid.nullable().optional(), employeeId: uuid.nullable().optional(), candidateId: uuid.nullable().optional(),
});

export async function uploadDocument(db: Db, ctx: RequestContext, key: string, body: unknown) {
  requireStaffAny(ctx, ['admin.dataroom.manage', 'admin.hr.manage', 'admin.legal.manage']);
  const b = parse(uploadSchema, body);
  // HR files (a CV, an ID copy, a signed contract of employment) may be added by HR; everything else by the data room's managers.
  const hrFile = b.category === 'hr' || Boolean(b.employeeId || b.candidateId);
  const contract = b.contractId ? await contractRow(db, ctx, b.contractId) : null;
  const me = contract ? manageContract(ctx, contract.counterpartyType)
    : hrFile && staffCan(ctx.staffRoles, 'admin.hr.manage') ? ctx.userId! : requireStaff(ctx, 'admin.dataroom.manage');
  const raw = Buffer.from(b.data, 'base64');
  if (!raw.length || raw.length > 20 * 1024 * 1024) throw new HttpError(400, 'A document can be up to 20 MB.');
  let version = 1;
  if (b.supersedesId) {
    const prev = (await db.query<{ version: number; category: string }>('SELECT version, category FROM company_documents WHERE id = $1', [b.supersedesId]))[0];
    if (!prev) throw notFound('The document being replaced was not found.');
    version = prev.version + 1;
  }
  const id = await db.tx(async (tx) => {
    if (b.supersedesId) await tx.query('UPDATE company_documents SET is_current = false WHERE id = $1', [b.supersedesId]);
    return (await tx.query<{ id: string }>(`INSERT INTO company_documents (category, title, description, file_name, mime, size_bytes, sha256, sealed, version, supersedes_id, effective_date, expiry_date, confidentiality, contract_id, employee_id, candidate_id, uploaded_by)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17) RETURNING id`,
      [b.category, b.title, b.description, b.fileName, b.mime, raw.length, createHash('sha256').update(raw).digest('hex'), seal(raw, docKey(key)), version, b.supersedesId ?? null,
        b.effectiveDate ?? null, b.expiryDate ?? null, b.confidentiality, b.contractId ?? null, b.employeeId ?? null, b.candidateId ?? null, me]))[0]!.id;
  });
  if (contract && !contract.signedDocumentId && ['signed', 'active'].includes(contract.status)) await db.query('UPDATE legal_contracts SET signed_document_id = $2 WHERE id = $1', [b.contractId, id]);
  await audit(db, me, 'dataroom.document.added', 'company_document', id, { title: b.title, category: b.category, version, size: raw.length });
  return { id, version };
}

async function docVisible(db: Queryable, ctx: RequestContext, id: string) {
  idOk(id, 'document');
  const f = docFilter(ctx);
  const d = (await db.query<{ file_name: string; mime: string; sealed: Uint8Array; sha256: string; title: string; contract_id: string | null; ctype: string | null }>(
    `SELECT d.file_name, d.mime, d.sealed, d.sha256, d.title, d.contract_id, (SELECT counterparty_type FROM legal_contracts WHERE id = d.contract_id) AS ctype FROM company_documents d WHERE d.id = $4 AND (${f.sql})`, [...f.params, id]))[0];
  if (d) return d;
  // A contract's signed copy is open to whoever may see the contract.
  const viaContract = (await db.query<{ file_name: string; mime: string; sealed: Uint8Array; sha256: string; title: string; contract_id: string | null; ctype: string | null }>(
    `SELECT d.file_name, d.mime, d.sealed, d.sha256, d.title, d.contract_id, c.counterparty_type AS ctype FROM company_documents d JOIN legal_contracts c ON c.id = d.contract_id WHERE d.id = $1`, [id]))[0];
  if (viaContract && staffCanAny(ctx.staffRoles, ['admin.legal.view', 'admin.legal.manage', ...(viaContract.ctype === 'employee' ? ['admin.hr.manage' as const] : [])])) return viaContract;
  throw notFound('There is no such document, or your role does not include it.');
}

export async function downloadDocument(db: Queryable, ctx: RequestContext, key: string, id: string) {
  requireAnyStaff(ctx);
  const d = await docVisible(db, ctx, id);
  const data = unseal(Buffer.from(d.sealed), docKey(key));
  if (createHash('sha256').update(data).digest('hex') !== d.sha256) throw new HttpError(500, 'This document does not match its fingerprint.');
  await audit(db, ctx.userId, 'dataroom.document.downloaded', 'company_document', id, { title: d.title });
  return { name: d.file_name, mime: d.mime, data };
}

export async function updateDocument(db: Queryable, ctx: RequestContext, id: string, body: unknown) {
  const me = requireStaff(ctx, 'admin.dataroom.manage');
  idOk(id, 'document');
  const b = parse(z.object({ title: z.string().trim().min(2).max(160).optional(), description: z.string().trim().max(1000).optional(), category: z.enum(Object.keys(DOC_CATEGORIES) as [DocCategory, ...DocCategory[]]).optional(),
    effectiveDate: date.nullable().optional(), expiryDate: date.nullable().optional(), confidentiality: z.enum(['internal', 'confidential', 'restricted']).optional(), isCurrent: z.boolean().optional() }), body);
  const cols: Record<string, string> = { title: 'title', description: 'description', category: 'category', effectiveDate: 'effective_date', expiryDate: 'expiry_date', confidentiality: 'confidentiality', isCurrent: 'is_current' };
  const keys = Object.keys(cols).filter((k) => (b as Record<string, unknown>)[k] !== undefined);
  if (!keys.length) return;
  const r = await db.query(`UPDATE company_documents SET ${keys.map((k, i) => `${cols[k]} = $${i + 2}`).join(', ')} WHERE id = $1 RETURNING id`, [id, ...keys.map((k) => (b as Record<string, unknown>)[k] ?? null)]);
  if (!r.length) throw notFound('There is no such document.');
  await audit(db, me, 'dataroom.document.updated', 'company_document', id, { fields: keys });
}

export async function deleteDocument(db: Queryable, ctx: RequestContext, id: string) {
  const me = requireStaff(ctx, 'admin.dataroom.manage');
  idOk(id, 'document');
  if ((await db.query('SELECT 1 FROM legal_contracts WHERE signed_document_id = $1', [id])).length) throw conflict('This is the signed copy of a contract and is kept.');
  if ((await db.query('SELECT 1 FROM company_documents WHERE supersedes_id = $1', [id])).length) throw conflict('A later version replaces this document; it is kept as history. Mark it as not current instead.');
  await db.query('DELETE FROM company_documents WHERE id = $1', [id]);
  await audit(db, me, 'dataroom.document.deleted', 'company_document', id);
}

/** The whole data room as one ZIP: every current document the person may see, by category, with the signed contracts as PDFs and an index. */
export async function exportDataRoom(db: Queryable, ctx: RequestContext, key: string) {
  requireStaffAny(ctx, ['admin.dataroom.view', 'admin.dataroom.manage']);
  const f = docFilter(ctx);
  const docs = await db.query<{ id: string; category: DocCategory; title: string; file_name: string; sealed: Uint8Array; sha256: string; version: number; expiry: string | null }>(
    `SELECT d.id, d.category, d.title, d.file_name, d.sealed, d.sha256, d.version, to_char(d.expiry_date, 'YYYY-MM-DD') AS expiry FROM company_documents d WHERE ${f.sql} AND d.is_current ORDER BY d.category, d.title`, f.params);
  const files: Record<string, Uint8Array> = {};
  const index: string[] = ['Quintara company data room', `Prepared ${new Date().toISOString()}`, ''];
  const cats = Object.keys(DOC_CATEGORIES) as DocCategory[];
  for (const d of docs) {
    const folder = `${String(cats.indexOf(d.category) + 1).padStart(2, '0')} ${DOC_CATEGORIES[d.category]}`;
    const name = `${folder}/${d.title.replace(/[^\w .()-]+/g, '_')} (v${d.version})${d.file_name.includes('.') ? d.file_name.slice(d.file_name.lastIndexOf('.')) : ''}`;
    files[name] = new Uint8Array(unseal(Buffer.from(d.sealed), docKey(key)));
    index.push(`${name}  sha256 ${d.sha256}${d.expiry ? `  expires ${d.expiry}` : ''}`);
  }
  if (staffCanAny(ctx.staffRoles, ['admin.legal.view', 'admin.legal.manage'])) {
    const contracts = await db.query<{ id: string }>(`SELECT id FROM legal_contracts WHERE status IN ('signed', 'active') ORDER BY number`);
    for (const c of contracts) {
      const file = await contractFile(db, ctx, c.id);
      files[`20 Contracts in force/${file.name}`] = new Uint8Array(file.pdf);
      index.push(`20 Contracts in force/${file.name}`);
    }
  }
  files['00 Index.txt'] = strToU8(index.join('\r\n'));
  await audit(db, ctx.userId, 'dataroom.exported', 'company_document', null, { files: Object.keys(files).length });
  return zipSync(files, { level: 6 });
}

/* ---------- The company's details for contracts ---------- */

export async function getCompany(db: Queryable, ctx: RequestContext) {
  legalView(ctx);
  return (await db.query(`SELECT id, name, legal_name AS "legalName", registration_no AS "registrationNo", address, signatory_name AS "signatoryName", signatory_title AS "signatoryTitle" FROM fin_entities WHERE is_active ORDER BY created_at LIMIT 1`))[0] ?? null;
}
export async function saveCompany(db: Queryable, ctx: RequestContext, body: unknown) {
  const me = requireStaff(ctx, 'admin.legal.manage');
  const b = parse(z.object({ legalName: z.string().trim().max(160).optional(), registrationNo: z.string().trim().max(40).optional(), address: z.string().trim().max(300).optional(), signatoryName: z.string().trim().max(120).optional(), signatoryTitle: z.string().trim().max(120).optional() }), body);
  const e = (await db.query<{ id: string }>('SELECT id FROM fin_entities WHERE is_active ORDER BY created_at LIMIT 1'))[0];
  if (!e) throw notFound('No company is set up.');
  await db.query(`UPDATE fin_entities SET legal_name = COALESCE($2, legal_name), registration_no = COALESCE($3, registration_no), address = COALESCE($4, address), signatory_name = COALESCE($5, signatory_name), signatory_title = COALESCE($6, signatory_title) WHERE id = $1`,
    [e.id, b.legalName || null, b.registrationNo || null, b.address || null, b.signatoryName || null, b.signatoryTitle || null]);
  await audit(db, me, 'legal.company.updated', 'fin_entity', e.id, b);
}

/** Who a contract can be with: employees, lifestyle partners and service providers (names only). */
export async function counterparties(db: Queryable, ctx: RequestContext) {
  legalView(ctx);
  const legalToo = staffCanAny(ctx.staffRoles, ['admin.legal.view', 'admin.legal.manage']);
  return {
    employees: await db.query(`SELECT id, full_name AS name, title FROM hr_employees WHERE status <> 'terminated' ORDER BY full_name`),
    partners: legalToo ? await db.query(`SELECT p.id, p.name, m.name AS city FROM partners p JOIN markets m ON m.id = p.market_id WHERE p.status <> 'archived' ORDER BY p.name`) : [],
    services: legalToo ? await db.query(`SELECT s.id, s.name, m.name AS city FROM lifestyle_services s JOIN markets m ON m.id = s.market_id WHERE s.status <> 'archived' ORDER BY s.name`) : [],
  };
}
