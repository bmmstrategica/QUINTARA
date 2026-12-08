/**
 * Experience packages (see packages/domain/src/packages.ts). Published packages are public; signed-in guests and
 * members ask for dates; staff with the experiences permission edit packages and answer requests.
 */
import { formatMoney, longDay, packageInputSchema, packageQuote, packageRequestSchema } from '@quintara/domain';
import type { ExperiencePackage, PackageItem, PackageRequest } from '@quintara/domain';
import { audit, requireStaff } from './context.ts';
import type { RequestContext } from './context.ts';
import type { Db, Queryable, Row } from './db.ts';
import { conflict, HttpError, notFound, validation } from './errors.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const iso = (v: unknown) => new Date(v as string).toISOString();
const day = (v: unknown) => (v instanceof Date ? v.toISOString() : String(v)).slice(0, 10);

const toPackage = (r: Row): ExperiencePackage => ({
  id: r.id as string, title: r.title as string, audience: r.audience as ExperiencePackage['audience'], summary: r.summary as string, description: r.description as string,
  priceMinor: Number(r.price_minor), currency: String(r.currency).trim(), priceBasis: r.price_basis as ExperiencePackage['priceBasis'], days: Number(r.days),
  minGuests: Number(r.min_guests), maxGuests: Number(r.max_guests), items: (r.items as PackageItem[]) ?? [], included: (r.included as string[]) ?? [],
  scene: r.scene as string, imageId: (r.image_id as string | null) ?? null, status: r.status as ExperiencePackage['status'], position: Number(r.position), updatedAt: iso(r.updated_at),
});

/** Published packages in the city being viewed. Open to everyone, signed in or not. */
export async function listPackages(db: Queryable, ctx: RequestContext): Promise<ExperiencePackage[]> {
  return (await db.query(`SELECT * FROM experience_packages WHERE market_id = $1 AND status = 'published' ORDER BY position, created_at`, [ctx.marketId])).map(toPackage);
}
export async function getPackage(db: Queryable, ctx: RequestContext, id: string): Promise<ExperiencePackage> {
  const r = UUID.test(id) ? (await db.query(`SELECT * FROM experience_packages WHERE id = $1 AND status = 'published'`, [id]))[0] : undefined;
  if (!r) throw notFound('This package is not available.');
  return toPackage(r);
}

/** A signed-in guest or member asks for dates. Nothing is booked or paid: the Lifestyle Curator confirms. */
export async function requestPackage(db: Db, ctx: RequestContext, id: string, body: unknown): Promise<PackageRequest> {
  if (!ctx.userId || (!ctx.session && !ctx.guest)) throw new HttpError(401, 'Create a free guest account, or sign in, to ask for your dates.');
  const parsed = packageRequestSchema.safeParse(body);
  if (!parsed.success) throw validation(parsed.error.issues);
  const p = await getPackage(db, ctx, id);
  const r = parsed.data;
  if (r.guests < p.minGuests || r.guests > p.maxGuests) throw validation([{ path: ['guests'], message: `This package is for ${p.minGuests} to ${p.maxGuests} guests` }]);
  if (r.startDate < new Date().toISOString().slice(0, 10)) throw validation([{ path: ['startDate'], message: 'Choose a date from today' }]);
  const quoted = packageQuote(p, r.guests);
  const row = (await db.query(`INSERT INTO package_requests (package_id, user_id, start_date, guests, notes, quoted_minor) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`, [p.id, ctx.userId, r.startDate, r.guests, r.notes, quoted]))[0]!;
  await db.query(`INSERT INTO notifications (user_id, category, title) VALUES ($1, 'concierge_update', $2)`, [ctx.userId, `We have your request for ${p.title} from ${longDay(r.startDate)} for ${r.guests}. Your Lifestyle Curator will confirm each booking with you; nothing is charged until you agree.`]);
  await audit(db, ctx.userId, 'package.requested', 'package', p.id, { guests: r.guests });
  return toRequest({ ...row, title: p.title, currency: p.currency });
}
export async function listMyPackageRequests(db: Queryable, ctx: RequestContext): Promise<PackageRequest[]> {
  if (!ctx.userId) throw new HttpError(401, 'Please sign in.');
  return (await db.query(`SELECT r.*, p.title, p.currency FROM package_requests r JOIN experience_packages p ON p.id = r.package_id WHERE r.user_id = $1 ORDER BY r.created_at DESC LIMIT 50`, [ctx.userId])).map(toRequest);
}

const toRequest = (r: Row): PackageRequest => ({
  id: r.id as string, packageId: r.package_id as string, packageTitle: r.title as string, startDate: day(r.start_date), guests: Number(r.guests), notes: r.notes as string,
  quotedMinor: Number(r.quoted_minor), currency: String(r.currency ?? 'ZAR').trim(), status: r.status as PackageRequest['status'], staffNote: (r.staff_note as string) ?? '', createdAt: iso(r.created_at),
  ...(r.full_name !== undefined ? { name: (r.full_name as string) ?? '', email: (r.email as string) ?? '', kind: r.is_member ? 'member' as const : 'guest' as const } : {}),
});

/* ---------- Staff ---------- */

export async function listPackagesForStaff(db: Queryable, ctx: RequestContext): Promise<ExperiencePackage[]> {
  requireStaff(ctx, 'admin.experiences.manage');
  return (await db.query(`SELECT * FROM experience_packages WHERE market_id = $1 AND status <> 'archived' ORDER BY position, created_at`, [ctx.marketId])).map(toPackage);
}
export async function getPackageForStaff(db: Queryable, ctx: RequestContext, id: string): Promise<ExperiencePackage> {
  requireStaff(ctx, 'admin.experiences.manage');
  const r = UUID.test(id) ? (await db.query('SELECT * FROM experience_packages WHERE id = $1', [id]))[0] : undefined;
  if (!r) throw notFound('There is no such package.');
  return toPackage(r);
}
async function checkExperiences(db: Queryable, items: { experienceId: string | null }[]) {
  const ids = items.map((i) => i.experienceId).filter((x): x is string => Boolean(x));
  if (!ids.length) return;
  const found = await db.query<{ id: string }>('SELECT id FROM experiences WHERE id = ANY($1::uuid[])', [ids]);
  if (found.length !== new Set(ids).size) throw validation([{ path: ['items'], message: 'One of the linked experiences no longer exists' }]);
}
export async function createPackage(db: Db, ctx: RequestContext, body: unknown): Promise<ExperiencePackage> {
  const staffId = requireStaff(ctx, 'admin.experiences.manage');
  const parsed = packageInputSchema.safeParse(body);
  if (!parsed.success) throw validation(parsed.error.issues);
  const p = parsed.data;
  await checkExperiences(db, p.items);
  const currency = (await db.query<{ currency_code: string }>('SELECT currency_code FROM markets WHERE id = $1', [ctx.marketId]))[0]?.currency_code ?? 'ZAR';
  const row = (await db.query(`INSERT INTO experience_packages (market_id, title, audience, summary, description, price_minor, currency, price_basis, days, min_guests, max_guests, items, included, scene, image_id, status, position, updated_by)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13, $14, $15, $16, $17, $18) RETURNING *`,
  [ctx.marketId, p.title, p.audience, p.summary, p.description, p.priceMinor, currency, p.priceBasis, p.days, p.minGuests, p.maxGuests, JSON.stringify(p.items), p.included, p.scene, p.imageId, p.status, p.position, staffId]))[0]!;
  await audit(db, staffId, 'package.created', 'package', row.id as string);
  return toPackage(row);
}
export async function updatePackage(db: Db, ctx: RequestContext, id: string, body: unknown): Promise<ExperiencePackage> {
  const staffId = requireStaff(ctx, 'admin.experiences.manage');
  const before = await getPackageForStaff(db, ctx, id);
  const parsed = packageInputSchema.safeParse(body);
  if (!parsed.success) throw validation(parsed.error.issues);
  const p = parsed.data;
  await checkExperiences(db, p.items);
  const row = (await db.query(`UPDATE experience_packages SET title = $2, audience = $3, summary = $4, description = $5, price_minor = $6, price_basis = $7, days = $8, min_guests = $9, max_guests = $10,
      items = $11::jsonb, included = $12, scene = $13, image_id = $14, status = $15, position = $16, updated_by = $17, updated_at = now() WHERE id = $1 RETURNING *`,
  [id, p.title, p.audience, p.summary, p.description, p.priceMinor, p.priceBasis, p.days, p.minGuests, p.maxGuests, JSON.stringify(p.items), p.included, p.scene, p.imageId, p.status, p.position, staffId]))[0]!;
  // Price changes are kept as evidence: what it was, and what it became.
  await audit(db, staffId, 'package.updated', 'package', id, before.priceMinor !== p.priceMinor ? { price: { from: formatMoney(before.priceMinor, before.currency), to: formatMoney(p.priceMinor, before.currency) } } : { items: p.items.length });
  return toPackage(row);
}
export async function archivePackage(db: Db, ctx: RequestContext, id: string): Promise<void> {
  const staffId = requireStaff(ctx, 'admin.experiences.manage');
  await getPackageForStaff(db, ctx, id);
  await db.query(`UPDATE experience_packages SET status = 'archived', updated_by = $2, updated_at = now() WHERE id = $1`, [id, staffId]);
  await audit(db, staffId, 'package.archived', 'package', id);
}
export async function listPackageRequestsForStaff(db: Queryable, ctx: RequestContext): Promise<PackageRequest[]> {
  requireStaff(ctx, 'admin.experiences.manage');
  return (await db.query(`SELECT r.*, p.title, p.currency, coalesce(pr.full_name, g.full_name, '') AS full_name, u.email, (m.id IS NOT NULL) AS is_member
    FROM package_requests r JOIN experience_packages p ON p.id = r.package_id JOIN users u ON u.id = r.user_id
    LEFT JOIN profiles pr ON pr.user_id = u.id LEFT JOIN guest_accounts g ON g.user_id = u.id LEFT JOIN members m ON m.user_id = u.id AND m.status = 'active'
    WHERE p.market_id = $1 ORDER BY (r.status <> 'requested'), r.start_date, r.created_at LIMIT 200`, [ctx.marketId])).map(toRequest);
}
export async function decidePackageRequest(db: Db, ctx: RequestContext, id: string, body: unknown): Promise<void> {
  const staffId = requireStaff(ctx, 'admin.experiences.manage');
  const b = (body ?? {}) as { status?: unknown; note?: unknown };
  if (b.status !== 'confirmed' && b.status !== 'declined') throw validation([{ path: ['status'], message: 'Confirm or decline' }]);
  const note = typeof b.note === 'string' ? b.note.trim().slice(0, 1000) : '';
  const row = UUID.test(id) ? (await db.query(`UPDATE package_requests r SET status = $2, staff_note = $3, decided_by = $4, decided_at = now() FROM experience_packages p
    WHERE r.id = $1 AND p.id = r.package_id AND r.status = 'requested' RETURNING r.user_id, r.start_date, p.title`, [id, b.status, note, staffId]))[0] : undefined;
  if (!row) throw conflict('This request has already been answered, or does not exist.');
  const when = longDay(day(row.start_date));
  await db.query(`INSERT INTO notifications (user_id, category, title) VALUES ($1, 'concierge_update', $2)`, [row.user_id,
    b.status === 'confirmed' ? `Consider it arranged: ${row.title as string} from ${when} is confirmed.${note ? ` ${note}` : ''}` : `We could not arrange ${row.title as string} from ${when}.${note ? ` ${note}` : ' Your Lifestyle Curator will suggest other dates.'}`]);
  await audit(db, staffId, `package.request_${b.status}`, 'package_request', id);
}

/** The first package, for development and new cities: the same as migration 0056 adds in production. */
export async function addDefaultPackage(db: Queryable, marketId: string): Promise<void> {
  const items: PackageItem[] = [
    { id: 'winelands', title: 'Cape Winelands tour', detail: 'A private day in Stellenbosch and Franschhoek: cellar tastings at three estates, lunch among the vines.', duration: 'Full day', scene: 'winelands', experienceId: null },
    { id: 'helicopter', title: 'Helicopter flight over the peninsula', detail: 'The Atlantic seaboard, the Twelve Apostles and Table Mountain from the air, from the V&A Waterfront.', duration: '30 minutes', scene: 'atlantic-air', experienceId: null },
    { id: 'cape-point', title: 'Cape Point and the Cape of Good Hope', detail: "Chapman's Peak, Boulders Beach penguins and the lighthouse at the tip of the peninsula.", duration: 'Full day', scene: 'cape-town2', experienceId: null },
    { id: 'lions-head', title: "Lion's Head sunrise hike", detail: 'A guided climb for sunrise over the city and the two oceans, then breakfast in Sea Point.', duration: 'Morning', scene: 'cape-town', experienceId: null },
    { id: 'table-mountain', title: 'Table Mountain hike and cableway', detail: 'Up Platteklip Gorge with a guide, and down by the cableway at golden hour.', duration: 'Half day', scene: 'cape-town', experienceId: null },
    { id: 'safari', title: 'Safari day', detail: 'A private game drive at a Big Five reserve within reach of the city, with lunch in the bush.', duration: 'Full day', scene: 'safari', experienceId: null },
  ];
  await db.query(`INSERT INTO experience_packages (market_id, title, audience, summary, description, price_minor, currency, price_basis, days, min_guests, max_guests, items, included, scene, status)
    VALUES ($1, 'Cape Town, the Luxury Week', 'tourists', $2, $3, 6850000, 'ZAR', 'person', 6, 1, 8, $4::jsonb, $5, 'atlantic-air', 'published')`, [marketId,
    'Six days of the Cape at its finest: the Winelands, the peninsula from the air, Cape Point, the mountain on foot and a day on safari.',
    'Our signature journey for visitors to Cape Town. Each day is arranged privately by the Quintara Lifestyle Curator with a dedicated driver-guide, timed around the weather, and finished with dinner at one of our partner tables. Tell us your dates and party, and we confirm every booking before anything is paid.',
    JSON.stringify(items), ['A private driver-guide every day', 'Airport transfers in both directions', 'Park and reserve fees', 'Lunch each touring day', 'Your Lifestyle Curator throughout']]);
}
