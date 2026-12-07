/**
 * One-time import of the approved redesign's experiences, partners and services, each with its photograph, its
 * collections ("curated by the house"), the cities announced as opening next, the Maison Quintara pieces and delivery,
 * the Quintara TV series and episodes (pictures and running times; films are added later) and the members shown, into a
 * live database. Requested by Quintara on 4 December 2026. Afterwards everything is ordinary content: staff edit,
 * unpublish or remove it in the admin console like anything they added themselves.
 *
 *   DATABASE_URL=… pnpm --filter @quintara/api run import:content            (writes)
 *   DATABASE_URL=… pnpm --filter @quintara/api run import:content -- --dry   (only says what it would add)
 *
 * It goes through the same functions as the console (validation, audit log), acting as the first administrator.
 * Safe to run again: anything it imported before (even if staff renamed or removed it since), or anything already
 * present by title or name in its city, is left exactly as it is.
 * Cities other than Cape Town are added closed, ready for staff to open under Cities when they choose.
 * Photographs come from Unsplash (Unsplash License; docs/PHOTO-CREDITS.md), falling back to the web app's copies.
 */
import type { MaisonCategory } from '@quintara/domain';
import { createExperience } from './admin.ts';
import { audit } from './context.ts';
import type { RequestContext } from './context.ts';
import { createPostgresDb } from './db.ts';
import type { Db } from './db.ts';
import { createService, createServicePackage } from './lifestyle.ts';
import { createMarket } from './markets.ts';
import sharp from 'sharp';
import { createDbMediaStore, uploadPhoto } from './media.ts';
import { createPartner, createPrivilege } from './partners.ts';
import { createPhotograph } from './photography.ts';
import { createCollection } from './collections.ts';
import { createUpcomingCity } from './upcoming-cities.ts';
import { createDeliveryOption, createProduct } from './boutique.ts';
import { createEpisode, createSeries } from './tv.ts';

type City = 'cape-town' | 'johannesburg' | 'durban';
type Admission = '' | 'Members only' | 'By invitation' | 'By application';
interface Exp { city: City; art: string; title: string; cat: string; adm: Admission; date: string; time: string; place: string; price: number; mprice: number; cap: number; dress: string; host: string; sum: string; story: string; plan: [string, string][]; incl: string[] }
interface Provider { kind: 'partner' | 'service'; city: City; art: string; name: string; cat: string; place: string; desc: string; offers: string; benefit: string }

/** Where each photograph comes from, and what it shows (read aloud to people who cannot see it). */
const PHOTOS: Record<string, { unsplash: string; alt: string }> = {
  dinner: { unsplash: 'photo-1536392706976-e486e2ba97af', alt: 'A long candlelit dinner table set with flowers' },
  dinner2: { unsplash: 'photo-1562050344-f7ad946cee35', alt: 'A table laid with plates, candles and glassware' },
  dinner3: { unsplash: 'photo-1543209773-1ebd92acb7fa', alt: 'A softly lit dining table with candles and greenery' },
  dinner4: { unsplash: 'photo-1731481382640-4859340396a7', alt: 'A warmly lit table set for supper' },
  penthouse: { unsplash: 'photo-1786520809454-f2a77271d908', alt: 'A dark penthouse room looking out over city lights' },
  yacht: { unsplash: 'photo-1414437384035-787b9df782d7', alt: 'A catamaran at anchor in a calm bay at sunset' },
  yacht2: { unsplash: 'photo-1526761122248-c31c93f8b2b9', alt: 'The deck of a sailing yacht at sunset' },
  aura: { unsplash: 'photo-1514214460829-5f081763862a', alt: 'Golden lights glowing out of focus' },
  aura2: { unsplash: 'photo-1780432478362-96fac052084a', alt: 'A tower of champagne coupes at a party' },
  golf: { unsplash: 'photo-1742498626081-a64f9677f468', alt: 'A tree-lined golf fairway at dawn' },
  villa: { unsplash: 'photo-1445546857131-5fc39d1c51f0', alt: 'An infinity pool among trees above the sea' },
  villa2: { unsplash: 'photo-1543489822-c49534f3271f', alt: 'A villa terrace and pool overlooking a bay' },
  villa3: { unsplash: 'photo-1735770517146-e95c872226fc', alt: 'An infinity pool on the edge of the ocean' },
  safari: { unsplash: 'photo-1516026672322-bc52d61a55d5', alt: 'An acacia tree on the savanna at sunset' },
  tennis: { unsplash: 'photo-1729923332637-9d5767bfb2e5', alt: 'A clay tennis court seen from above' },
  johannesburg2: { unsplash: 'photo-1636706519609-988babca3dd5', alt: 'The Johannesburg skyline at sunset' },
  breakfast: { unsplash: 'photo-1678569187178-eab3ece6f778', alt: 'A cup of coffee with latte art on marble' },
  gallery: { unsplash: 'photo-1735605917461-4c1b77a6616f', alt: 'A long gallery hung with paintings' },
  durban2: { unsplash: 'photo-1567625911416-3d6a5d3ecf89', alt: 'The Umhlanga lighthouse above a rocky beach' },
  spa: { unsplash: 'photo-1676302144341-10563603f99a', alt: 'A still indoor pool opening onto a garden' },
  spa2: { unsplash: 'photo-1731336479432-3eb5fdb3ab1c', alt: 'An indoor pool with loungers beside tall windows' },
  chauffeur: { unsplash: 'photo-1636446704248-87d51e963e60', alt: 'A dark saloon car at night' },
  winelands: { unsplash: 'photo-1741550865369-e9f6c2c4a084', alt: 'Rows of vines below the mountains of the Cape Winelands' },
  'cape-town2': { unsplash: 'photo-1779709285873-4f87fe7d9f77', alt: 'The Atlantic coast of Cape Town in the evening light' },
  johannesburg: { unsplash: 'photo-1604348489791-f95132c5d8c0', alt: 'The towers of Johannesburg against the sky' },
  weekender: { unsplash: 'photo-1479219136056-56bb6495a005', alt: 'A tan leather weekender bag' },
  scarf: { unsplash: 'photo-1606259458027-54d2a728b6ab', alt: 'A folded silk scarf' },
  candle: { unsplash: 'photo-1707839568431-c2648f6d5184', alt: 'A lit candle in a glass' },
  'candle-smoke': { unsplash: 'photo-1760804876364-33c5063a7540', alt: 'A candle with a curl of smoke' },
  print: { unsplash: 'photo-1764922168474-8048361bc764', alt: 'A mountain landscape print' },
  throw: { unsplash: 'photo-1637819976869-928427bd7380', alt: 'A soft woven throw folded on a chair' },
  cardcase: { unsplash: 'photo-1628483211662-9bcc692c46dc', alt: 'A leather card case' },
  fragrance: { unsplash: 'photo-1760920250029-36af9369a0bb', alt: 'A bottle of eau de parfum' },
  sunglasses: { unsplash: 'photo-1760446031507-ed534e0f9605', alt: 'Tortoiseshell sunglasses' },
  durban: { unsplash: 'photo-1682065936841-6bb7f68207b7', alt: 'The Durban beachfront' },
};

/** Maison Quintara, in Cape Town (couriered countrywide). Prices in rand; made to order, so no stock count. */
const PRODUCTS: { art: string; title: string; maker: string; category: MaisonCategory; subcategory: string; price: number; member?: number; options: string[]; membersOnly?: boolean; note: string; story: string }[] = [
  { art: 'weekender', title: 'Hand-stitched weekender', maker: 'Atelier Ndaba', category: 'Leather goods', subcategory: 'Travel', price: 14500, member: 13000, options: ['Tan', 'Black'], note: 'Full-grain leather and brass hardware, made to order in Gardens.', story: 'Cut from a single hide in Atelier Ndaba’s Gardens workshop and stitched by hand over four days. Sized for a Winelands weekend.' },
  { art: 'scarf', title: 'Silk twill scarf', maker: 'Atelier Ndaba', category: 'Accessories', subcategory: 'Scarves', price: 3200, member: 2800, options: ['Atlantic', 'Protea'], note: 'Hand-rolled edges, printed in Cape Town.', story: 'A 90-centimetre square of silk twill, its print drawn from the tide pools of the Atlantic Seaboard.' },
  { art: 'candle', title: 'Fynbos candle', maker: 'Quintara', category: 'Home and living', subcategory: 'Candles', price: 680, options: ['One size'], note: 'Buchu, wild rosemary and salt air. Sixty hours.', story: 'Poured by hand in small batches into a glass that becomes a tumbler.' },
  { art: 'candle-smoke', title: 'Highveld Smoke candle', maker: 'Quintara', category: 'Home and living', subcategory: 'Candles', price: 680, options: ['One size'], note: 'Wild sage and thunderstorm, poured in Johannesburg.', story: 'The smell of the first summer storm on the Highveld.' },
  { art: 'print', title: 'Cederberg print, edition of fifty', maker: 'Longkloof Pictures', category: 'Art', subcategory: 'Limited editions', price: 6800, member: 6100, options: ['Unframed', 'Framed in oak'], membersOnly: true, note: 'A still from the Cederberg film, signed and numbered.', story: 'Printed on cotton rag from Chloe van der Merwe’s film, signed and numbered. Members have first access to each edition.' },
  { art: 'throw', title: 'Cashmere and mohair throw', maker: 'Karoo Mill', category: 'Home and living', subcategory: 'Textiles', price: 7900, member: 7100, options: ['Oat', 'Stone'], note: 'Karoo mohair and cashmere, woven in Graaff-Reinet.', story: 'Woven on a hundred-year-old loom in the Karoo.' },
  { art: 'cardcase', title: 'Card case in saddle calf', maker: 'Atelier Ndaba', category: 'Leather goods', subcategory: 'Wallets and card cases', price: 1950, member: 1750, options: ['Saddle'], note: 'Four slots, edge-painted by hand. Monogram on request.', story: 'Cut and stitched at the bench in Gardens, finished with a hand-burnished edge.' },
  { art: 'fragrance', title: 'Atlantic Noir eau de parfum', maker: 'Maison Quintara', category: 'Fragrance and beauty', subcategory: 'Fragrance', price: 2600, member: 2300, options: ['100 ml'], note: 'Sea salt, vetiver and smoked amber. 100 ml.', story: 'The house scent, made with a perfumer in Grasse from Cape ingredients.' },
  { art: 'sunglasses', title: 'Tortoiseshell sunglasses', maker: 'Clifton Optics', category: 'Accessories', subcategory: 'Eyewear', price: 4400, options: ['One size'], note: 'Acetate frames, polarised lenses.', story: 'Made in small runs for the Atlantic glare.' },
];
const DELIVERY = { name: 'Courier', description: 'Courier across South Africa, two to four working days, signed for.', feeMinor: 15000, freeOverMinor: 500000, currency: 'ZAR' };

/** Quintara TV, in Cape Town. The mockup has the pictures and running times; films are added in the console when ready. */
const TV: { title: string; art: string; summary: string; members: boolean; episodes: [string, number][] }[] = [
  { title: 'Cederberg, Three Days', art: 'safari', summary: 'A documentary. Three days in the mountains with eight members and no phones.', members: false, episodes: [['Cederberg, Three Days', 52]] },
  { title: 'The Quintara Table', art: 'dinner', summary: '', members: false, episodes: [['Costa Convivio', 24], ['Epísimo Dípno', 27], ['Harvest at Constantia', 22]] },
  { title: 'Founder Stories', art: 'penthouse', summary: '', members: true, episodes: [['Ledgerline, from zero', 31], ['Atlas Health', 28]] },
  { title: 'Three Cities', art: 'durban', summary: '', members: false, episodes: [['Cape Town', 18], ['Johannesburg', 19], ['Durban', 18]] },
  { title: 'The Penthouse Sessions', art: 'aura', summary: '', members: true, episodes: [['Building a brand that travels', 46]] },
];

/**
 * The members shown in the mockup, as ordinary members of the directory (Quintara's decision, 4 December 2026).
 * They have no email address: nothing is sent to them and nobody signs in as them. Staff add one in the console if
 * the person joins for real, or remove them.
 */
const MEMBERS: { name: string; position: string; company: string; city: City; industry: string; role: 'founder' | 'investor' | 'creative' | 'executive'; bio: string; looking: string; offer: string }[] = [
  { name: 'Daniel Fourie', position: 'Partner', company: 'Helderberg Capital', city: 'cape-town', industry: 'Venture capital', role: 'investor', bio: 'Early-stage investor in consumer and climate.', looking: 'Founders with first revenue', offer: 'Seed funding and board experience' },
  { name: 'Aisha Parker', position: 'Chef and owner', company: 'Saffron House', city: 'cape-town', industry: 'Hospitality', role: 'creative', bio: 'Cape Malay cooking, told properly.', looking: 'A second site on the Atlantic seaboard', offer: 'Private dinners and menu consulting' },
  { name: 'Chloe van der Merwe', position: 'Director', company: 'Longkloof Pictures', city: 'cape-town', industry: 'Film', role: 'creative', bio: 'Commercials and documentaries.', looking: 'Brands with a story worth filming', offer: 'Creative direction' },
  { name: 'Naledi Khumalo', position: 'Founder', company: 'Atlas Health', city: 'cape-town', industry: 'Health technology', role: 'founder', bio: 'Clinics that come to the patient.', looking: 'A growth investor and a COO', offer: 'Introductions in healthcare' },
  { name: 'James Whitfield', position: 'Chief operating officer', company: 'Meridian Hotels', city: 'cape-town', industry: 'Hospitality', role: 'executive', bio: 'Thirty hotels across Africa and the Gulf.', looking: 'Board seats in consumer brands', offer: 'Operations and expansion' },
  { name: 'Sipho Ndlovu', position: 'Chief executive', company: 'Ledgerline', city: 'johannesburg', industry: 'Technology', role: 'founder', bio: 'Payments infrastructure for African merchants.', looking: 'Series A partners', offer: 'Introductions across fintech' },
  { name: 'Kagiso Molefe', position: 'Managing partner', company: 'Highveld Partners', city: 'johannesburg', industry: 'Private equity', role: 'investor', bio: 'Backs founders building for the continent.', looking: 'Growth-stage founders', offer: 'Capital and board experience' },
  { name: 'Lindiwe Dube', position: 'Creative director', company: 'Studio Lindiwe', city: 'johannesburg', industry: 'Fashion', role: 'creative', bio: 'Collections and campaigns from Maboneng.', looking: 'Brand collaborations', offer: 'Creative direction' },
  { name: 'Priya Naidoo', position: 'Managing director', company: 'Naidoo Shipping', city: 'durban', industry: 'Logistics', role: 'executive', bio: 'Third generation at the port.', looking: 'Partners in cold-chain logistics', offer: 'Trade routes across the Indian Ocean' },
  { name: 'Rafael Costa', position: 'Managing director', company: 'Costa & Filhos', city: 'cape-town', industry: 'Property', role: 'investor', bio: 'Hotels and residences in Portugal and the Cape.', looking: 'Local operating partners', offer: 'Access to Lisbon and Comporta' },
];

/** Collections, "curated by the house" on the home page: a title, a line, the type of experience it opens. */
const COLLECTIONS: { city: City; title: string; subtitle: string; art: string; category: string }[] = [
  { city: 'cape-town', title: 'The Winelands Edit', subtitle: 'Long lunches and slow weekends an hour from town', art: 'winelands', category: 'Retreats' },
  { city: 'cape-town', title: 'Atlantic Evenings', subtitle: 'Sunsets on the water and dinners above it', art: 'cape-town2', category: 'Networking' },
  { city: 'cape-town', title: 'The House Table', subtitle: 'Chef-led dinners for a dozen members', art: 'dinner', category: 'Fine dining' },
  { city: 'johannesburg', title: 'Highveld Nights', subtitle: 'Rooftops, galleries and late suppers', art: 'johannesburg', category: 'Fine dining' },
  { city: 'johannesburg', title: 'Gallery Mile', subtitle: 'Private views with the artists', art: 'gallery', category: 'Culture' },
  { city: 'johannesburg', title: 'Founders’ Mornings', subtitle: 'Coffee with the people who build and back', art: 'breakfast', category: 'Conversations' },
  { city: 'durban', title: 'Indian Ocean Mornings', subtitle: 'First light, warm water, long breakfasts', art: 'durban2', category: 'Sport and wellness' },
  { city: 'durban', title: 'Spice and Smoke', subtitle: 'Family recipes at private tables', art: 'dinner3', category: 'Fine dining' },
  { city: 'durban', title: 'Race Season', subtitle: 'The marquee, the course, the long lunch', art: 'aura2', category: 'Signature evenings' },
];

/** The cities announced as opening next. */
const OPENING_NEXT: { name: string; openingLabel: string }[] = [
  { name: 'London', openingLabel: 'Spring 2027' }, { name: 'Lisbon', openingLabel: 'Summer 2027' },
  { name: 'Dubai', openingLabel: 'Autumn 2027' }, { name: 'Mauritius', openingLabel: '2028' },
];

const EXPERIENCES: Exp[] = [
  { city: 'cape-town', art: 'dinner', title: 'Epísimo Dípno', cat: 'Fine dining', adm: 'Members only', date: '2026-12-17', time: '19:30', place: 'A private dining room, De Waterkant', price: 2400, mprice: 2400, cap: 18, dress: 'Evening wear', host: 'Chef Aisha Parker',
    sum: 'The art of dining. Considered hospitality, remarkable cuisine and conversation.',
    story: 'One beautifully appointed table, seven courses and a carefully curated circle of members. Chef Aisha Parker cooks the Cape’s seasons with a light, modern hand; the wines are chosen to tell the story of each course.',
    plan: [['19:30', 'Champagne in the courtyard'], ['20:15', 'Seven courses, paired'], ['22:45', 'Digestifs and the fire pit']], incl: ['Seven-course menu', 'Wine pairing', 'Seating arranged by the host'] },
  { city: 'cape-town', art: 'penthouse', title: 'The Penthouse Sessions', cat: 'Conversations', adm: 'By application', date: '2026-12-10', time: '18:30', place: 'A penthouse, Clifton', price: 0, mprice: 0, cap: 30, dress: 'Smart', host: 'Quintara',
    sum: 'Intimate conversations on capital, technology and taste, for 20 to 30 guests.',
    story: 'Hosted in Cape Town’s most exclusive penthouses, the Sessions bring one remarkable speaker and a small audience together for a candid evening. This month: building a hospitality brand that travels.',
    plan: [['18:30', 'Arrival and sundowners'], ['19:15', 'In conversation'], ['20:30', 'Supper and introductions']], incl: ['Supper and drinks', 'Introductions arranged on request'] },
  { city: 'cape-town', art: 'yacht', title: 'The Executive Yacht Club', cat: 'Networking', adm: 'Members only', date: '2026-12-19', time: '18:00', place: 'V&A Waterfront marina', price: 3200, mprice: 2900, cap: 28, dress: 'Summer white', host: 'Quintara',
    sum: 'A sunset sail along the Atlantic Seaboard, champagne and live music.',
    story: 'Three hours on the water as the light goes gold over the Twelve Apostles. A champagne reception, a chef on board and acoustic sets on the deck.',
    plan: [['18:00', 'Boarding at the marina'], ['18:30', 'Sail to Clifton and Camps Bay'], ['20:00', 'Dinner on deck'], ['21:00', 'Return to harbour']], incl: ['Champagne and dinner', 'Live music'] },
  { city: 'cape-town', art: 'aura', title: 'The Aura Enclave', cat: 'Signature evenings', adm: '', date: '2027-01-16', time: '19:00', place: 'A private estate, Constantia', price: 1950, mprice: 1650, cap: 180, dress: 'Black tie, 1920s', host: 'Quintara',
    sum: 'A Gatsby evening. An era reimagined, not recreated.',
    story: 'As the last light dissolves into gold, Quintara opens its most anticipated evening of the summer. A jazz orchestra, champagne towers and a garden lit for dancing.',
    plan: [['19:00', 'Arrival and champagne'], ['20:30', 'The orchestra'], ['22:00', 'Dancing until late']], incl: ['Champagne and canapés', 'Live orchestra'] },
  { city: 'cape-town', art: 'golf', title: 'Quintara Golf Invitational', cat: 'Golf', adm: 'By invitation', date: '2027-01-21', time: '07:30', place: 'Steenberg, Tokai', price: 4200, mprice: 4200, cap: 48, dress: 'Golf attire', host: 'Quintara',
    sum: 'A private golf day; pairings that bring founders, investors and creatives together.',
    story: 'Eighteen holes with pairings chosen by the Quintara team, a halfway house by a chef, and a long lunch at the clubhouse.',
    plan: [['07:30', 'Breakfast'], ['08:30', 'Shotgun start'], ['13:30', 'Lunch and prize-giving']], incl: ['Green fees and cart', 'Breakfast and lunch'] },
  { city: 'cape-town', art: 'villa', title: 'House Feast', cat: 'Parties', adm: '', date: '2026-12-27', time: '16:00', place: 'A private villa, Bantry Bay', price: 750, mprice: 600, cap: 150, dress: 'Summer chic', host: 'Quintara',
    sum: 'The Quintara signature villa party. Afro house at sunset over the Atlantic.',
    story: 'The pool, the view and a sunset DJ set. Bring the people you would want at your own house.',
    plan: [['16:00', 'Doors'], ['18:30', 'Sunset set'], ['22:00', 'Close']], incl: ['Welcome drink', 'Canapés'] },
  { city: 'cape-town', art: 'safari', title: 'Tera Convivio', cat: 'Journeys', adm: 'Members only', date: '2027-02-12', time: '10:00', place: 'A private reserve, Greater Kruger', price: 42000, mprice: 38500, cap: 16, dress: 'Safari', host: 'Palesa Makam, Lifestyle Curator',
    sum: 'Three days of wilderness, refined hospitality and exceptional company.',
    story: 'Charter flights from Cape Town to a private reserve. Game drives at first and last light, bush dinners under the stars and a lodge kept for Quintara alone.',
    plan: [['Day 1', 'Charter flight and sunset drive'], ['Day 2', 'Walking safari and bush dinner'], ['Day 3', 'Morning drive and return flight']], incl: ['Return charter flights', 'Two nights, all meals', 'Game drives with a ranger'] },
  { city: 'cape-town', art: 'tennis', title: 'Quintara Tennis Social', cat: 'Sport and wellness', adm: 'Members only', date: '2026-12-13', time: '15:00', place: 'A private court, Bishopscourt', price: 850, mprice: 850, cap: 20, dress: 'Tennis whites', host: 'Quintara',
    sum: 'Play. Connect. An afternoon of doubles and conversation.',
    story: 'Mixed doubles with a coach, recovery treatments courtside and a garden supper.',
    plan: [['15:00', 'Warm-up with the coach'], ['15:45', 'Doubles'], ['18:00', 'Garden supper']], incl: ['Coaching', 'Supper'] },
  { city: 'johannesburg', art: 'johannesburg2', title: 'The Rooftop Supper', cat: 'Fine dining', adm: 'Members only', date: '2026-12-11', time: '19:00', place: 'A private rooftop, Sandton', price: 1800, mprice: 1800, cap: 24, dress: 'Evening wear', host: 'Quintara',
    sum: 'Supper above the city lights of Sandton.',
    story: 'A long table on a private rooftop, a chef’s menu and the city spread out below.',
    plan: [['19:00', 'Sundowners'], ['20:00', 'Supper'], ['22:30', 'Nightcap']], incl: ['Five courses', 'Wine pairing'] },
  { city: 'johannesburg', art: 'breakfast', title: 'Founders Breakfast', cat: 'Conversations', adm: '', date: '2026-12-09', time: '07:30', place: 'Rosebank', price: 0, mprice: 0, cap: 30, dress: 'Business', host: 'Wayne Huffton, BMM Capital',
    sum: 'Founders and the people who back them. Coffee and candour.',
    story: 'An early start with Johannesburg’s founders and investors. One short talk, then the room.',
    plan: [['07:30', 'Coffee'], ['08:00', 'Talk'], ['08:30', 'Breakfast and introductions']], incl: ['Breakfast'] },
  { city: 'johannesburg', art: 'gallery', title: 'Gallery Night, Parkwood', cat: 'Culture', adm: '', date: '2026-12-15', time: '18:30', place: 'Jan Smuts Avenue galleries', price: 450, mprice: 0, cap: 40, dress: 'Smart', host: 'Lindiwe Dube',
    sum: 'A private walk through three galleries, led by a curator.',
    story: 'Three galleries, after hours. Each opens its doors to Quintara with the artist or curator present, ending in supper at the last.',
    plan: [['18:30', 'First gallery'], ['19:30', 'Second and third'], ['20:30', 'Supper']], incl: ['Curator-led walk', 'Supper'] },
  { city: 'durban', art: 'durban2', title: 'Umhlanga Sunrise Swim', cat: 'Sport and wellness', adm: '', date: '2026-12-12', time: '05:30', place: 'Umhlanga Rocks', price: 350, mprice: 0, cap: 30, dress: 'Swim', host: 'Quintara',
    sum: 'The Indian Ocean at first light, then breakfast on the deck.',
    story: 'A guided ocean swim with lifeguards, a hot outdoor shower and breakfast overlooking the lighthouse.',
    plan: [['05:30', 'Meet on the promenade'], ['05:45', 'Swim'], ['06:45', 'Breakfast']], incl: ['Guided swim', 'Breakfast'] },
  { city: 'durban', art: 'dinner3', title: 'The Spice Route Supper', cat: 'Fine dining', adm: 'Members only', date: '2026-12-18', time: '19:00', place: 'A private home, Morningside', price: 1600, mprice: 1600, cap: 16, dress: 'Smart', host: 'Quintara',
    sum: 'Durban’s great cooking traditions at one long table.',
    story: 'A family recipe for every course, cooked and told by the families who keep them.',
    plan: [['19:00', 'Arrival'], ['19:30', 'Supper'], ['22:00', 'Close']], incl: ['Six courses'] },
  { city: 'durban', art: 'aura2', title: 'Summer Marquee, Greyville', cat: 'Signature evenings', adm: 'By invitation', date: '2027-01-30', time: '12:00', place: 'Greyville', price: 2800, mprice: 2500, cap: 120, dress: 'Race day elegant', host: 'Quintara',
    sum: 'A members’ marquee for a summer race day.',
    story: 'A private marquee with a long lunch, a bar and the best view of the finish.',
    plan: [['12:00', 'Lunch'], ['14:00', 'Races'], ['18:00', 'Sundowners']], incl: ['Lunch and bar'] },
];

const PROVIDERS: Provider[] = [
  { kind: 'partner', city: 'cape-town', art: 'spa', name: 'Kelp & Stone Spa', cat: 'Wellness', place: 'Sea Point', desc: 'Thermal pools, massage and red-light therapy a street back from the promenade.', offers: 'Massage, red-light therapy, thermal circuit', benefit: 'Complimentary thermal circuit with any treatment' },
  { kind: 'partner', city: 'cape-town', art: 'dinner2', name: 'Saffron House', cat: 'Dining', place: 'Bo-Kaap', desc: 'Cape Malay cooking in a restored townhouse, with a private room upstairs.', offers: 'Dinner, private dining room, chef’s table', benefit: 'Priority booking and a welcome course' },
  { kind: 'partner', city: 'cape-town', art: 'chauffeur', name: 'Signal Hill Chauffeurs', cat: 'Mobility', place: 'Cape Town', desc: 'Chauffeured cars for airport runs, evenings out and Winelands days.', offers: 'Airport transfer, evening driver, Winelands day', benefit: 'Preferred rates and no waiting charge' },
  { kind: 'partner', city: 'cape-town', art: 'villa2', name: 'Villa Lumen', cat: 'Stays', place: 'Bantry Bay', desc: 'A six-suite villa above the water with a resident chef.', offers: 'Whole-villa stays, private chef, events', benefit: 'Sea-facing suite upgrade when available' },
  { kind: 'service', city: 'cape-town', art: 'gallery', name: 'Suné Photography', cat: 'Photography', place: 'Cape Town', desc: 'Portraits, events and brand photography, edited and retouched.', offers: 'Portraits, events, brand content', benefit: 'Members’ day rate' },
  { kind: 'service', city: 'cape-town', art: 'yacht2', name: 'Atlantic Charters', cat: 'Travel', place: 'V&A Waterfront', desc: 'Yacht and catamaran charters along the peninsula.', offers: 'Sunset sails, day charters', benefit: 'Champagne on board' },
  { kind: 'partner', city: 'johannesburg', art: 'dinner4', name: 'Marula House', cat: 'Dining', place: 'Parkhurst', desc: 'Seasonal Highveld cooking on a leafy street.', offers: 'Dinner, private room', benefit: 'A welcome glass for the table' },
  { kind: 'partner', city: 'johannesburg', art: 'spa2', name: 'Highveld Wellness Rooms', cat: 'Wellness', place: 'Sandton', desc: 'Massage, recovery and a quiet pool above the city.', offers: 'Massage, recovery suite, pool', benefit: 'A complimentary recovery session' },
  { kind: 'service', city: 'johannesburg', art: 'chauffeur', name: 'Gold Reef Drivers', cat: 'Mobility', place: 'Johannesburg', desc: 'Discreet drivers, armoured on request.', offers: 'Airport, city, long distance', benefit: 'Preferred rates' },
  { kind: 'partner', city: 'durban', art: 'villa3', name: 'Saltwater House', cat: 'Stays', place: 'Umhlanga', desc: 'Eight suites on the dune with a tidal pool.', offers: 'Stays, long lunches', benefit: 'Late check-out' },
  { kind: 'partner', city: 'durban', art: 'dinner3', name: 'The Masala Room', cat: 'Dining', place: 'Florida Road', desc: 'A chef’s counter of twelve seats.', offers: 'Chef’s counter, private hire', benefit: 'A course from the chef' },
];

const CITY_NAME: Record<City, string> = { 'cape-town': 'Cape Town', johannesburg: 'Johannesburg', durban: 'Durban' };
const ADMISSION: Record<Admission, string> = { '': 'open', 'Members only': 'members_only', 'By invitation': 'invitation_only', 'By application': 'application_required' };
const WEB_PHOTOS = 'https://quintaraapp.com/photos';

/** The first paragraph is the story; the programme and what is included follow as their own paragraphs. */
const describe = (e: Exp) => [e.story, ['The programme', ...e.plan.map(([when, what]) => `${when}  ${what}`)].join('\n'), ['Included', ...e.incl.map((x) => `· ${x}`)].join('\n')].join('\n\n');
/** "A private dining room, De Waterkant" is a venue and an area; "Rosebank" is an area. */
function venue(place: string) {
  const i = place.lastIndexOf(', ');
  return i < 0 ? (/^[A-Z][a-z]+( [A-Z][a-z]+)*$/.test(place) && !/marina|galleries/i.test(place) ? { venueName: '', area: place } : { venueName: place, area: '' }) : { venueName: place.slice(0, i), area: place.slice(i + 2) };
}

export type PhotoSource = (art: string) => Promise<{ bytes: Buffer; type: string; from: string }>;

export async function downloadPhoto(art: string): Promise<{ bytes: Buffer; type: string; from: string }> {
  const source = PHOTOS[art]!;
  const tries = [
    { url: `https://images.unsplash.com/${source.unsplash}?w=2400&q=85&fm=jpg&fit=max`, type: 'image/jpeg' },
    { url: `${WEB_PHOTOS}/${art}.webp`, type: 'image/webp' },
  ];
  for (const t of tries) {
    try {
      const res = await fetch(t.url, { signal: AbortSignal.timeout(30_000) });
      if (res.ok) return { bytes: Buffer.from(await res.arrayBuffer()), type: t.type, from: new URL(t.url).host };
    } catch { /* the next source */ }
  }
  throw new Error(`The photograph "${art}" could not be downloaded.`);
}

/** Adds what is missing and returns one line per item. Throws if there is no administrator to act as. */
export async function importContent(db: Db, options: { dry?: boolean; photo?: PhotoSource; onLine?: (line: string) => void } = {}): Promise<string[]> {
  const dry = options.dry ?? false, fetchPhoto = options.photo ?? downloadPhoto;
  const store = createDbMediaStore(db);
  const lines: string[] = [];
  // Each line is reported as it happens, so a run that stops part way shows how far it got.
  const log = { push: (line: string) => { lines.push(line); options.onLine?.(line); }, filter: lines.filter.bind(lines) };
  {
    // Acting as the first administrator, so every addition is validated and audited as if made in the console.
    const admin = (await db.query<{ id: string }>(`SELECT u.id FROM users u JOIN user_roles r ON r.user_id = u.id AND r.role_key = 'admin' JOIN staff_accounts s ON s.user_id = u.id AND s.status = 'active' WHERE u.deleted_at IS NULL ORDER BY s.created_at LIMIT 1`))[0];
    if (!admin) throw new Error('No active administrator to act as. Run first-run first.');
    const ctxFor = (marketId: string): RequestContext => ({ userId: admin.id, session: null, roles: [], staffRoles: ['admin'], guest: null, marketId });

    // The cities. Cape Town exists; the others are added closed.
    const markets = new Map<City, string>();
    for (const city of Object.keys(CITY_NAME) as City[]) {
      let id = (await db.query<{ id: string }>('SELECT id FROM markets WHERE slug = $1', [city]))[0]?.id;
      if (!id) {
        log.push(`${dry ? 'would add' : 'added'} the city ${CITY_NAME[city]}, closed`);
        if (dry) continue;
        id = (await createMarket(db, ctxFor((await db.query<{ id: string }>('SELECT id FROM markets ORDER BY position LIMIT 1'))[0]!.id),
          { name: CITY_NAME[city], countryCode: 'ZA', countryName: 'South Africa', timezone: 'Africa/Johannesburg', currency: 'ZAR' })).id;
      }
      markets.set(city, id);
    }

    // Once imported, an item is the staff's: renamed or deleted, it is never added back.
    const imported = async (kind: string, key: string) => Boolean((await db.query(`SELECT 1 FROM audit_logs WHERE action = 'content.imported' AND entity_type = $1 AND changes->>'key' = $2`, [kind, key]))[0]);
    const attach = async (marketId: string, area: 'experience' | 'partner' | 'service', subjectId: string, art: string) => {
      const photo = await fetchPhoto(art);
      const ctx = ctxFor(marketId);
      const uploaded = await uploadPhoto(db, store, ctx, photo.type, photo.bytes, { maxEdge: '2400', quality: '86' });
      await createPhotograph(db, ctx, { area, subjectId, imageId: uploaded.id, altText: PHOTOS[art]!.alt, credit: 'Unsplash' });
      return `${uploaded.width}×${uploaded.height} from ${photo.from}`;
    };
    // An item found by name that this import made but did not finish (a run stopped between adding it and its
    // photograph) gets its photograph now. Items the staff made, or this import finished, are left as they are.
    const repair = async (marketId: string, area: 'experience' | 'partner' | 'service', subjectId: string, art: string, key: string) => {
      if (dry || await imported(area, key)) return '';
      if ((await db.query('SELECT 1 FROM photographs WHERE area = $1 AND subject_id = $2', [area, subjectId]))[0]) return '';
      const createdByImport = (await db.query(`SELECT 1 FROM audit_logs WHERE entity_id = $1 AND action LIKE '%.created' AND actor_user_id = $2`, [subjectId, admin.id]))[0];
      if (!createdByImport) return '';
      const pictured = await attach(marketId, area, subjectId, art);
      await audit(db, admin.id, 'content.imported', area, subjectId, { key });
      return `, photograph added ${pictured}`;
    };

    for (const e of EXPERIENCES) {
      const marketId = markets.get(e.city);
      const existing = marketId ? (await db.query<{ id: string }>('SELECT id FROM experiences WHERE market_id = $1 AND lower(title) = lower($2)', [marketId, e.title]))[0] : undefined;
      if (existing) { log.push(`kept the existing experience "${e.title}"${await repair(marketId!, 'experience', existing.id, e.art, e.title)}`); continue; }
      if (await imported('experience', e.title)) { log.push(`kept the existing experience "${e.title}"`); continue; }
      if (dry || !marketId) { log.push(`would add the experience "${e.title}" (${CITY_NAME[e.city]})`); continue; }
      const created = await createExperience(db, ctxFor(marketId), marketId, {
        title: e.title, category: e.cat, summary: e.sum, description: describe(e),
        startsAt: `${e.date}T${e.time}:00+02:00`, timezone: 'Africa/Johannesburg', ...venue(e.place), dressCode: e.dress, host: e.host,
        capacity: e.cap, priceMinor: e.price * 100, memberPriceMinor: e.mprice * 100, currency: 'ZAR',
        admission: ADMISSION[e.adm], openToGuests: e.adm === '', maxSeatsPerBooking: e.adm === '' ? 4 : 2, status: 'published',
      });
      const pictured = await attach(marketId, 'experience', created.id, e.art);
      await audit(db, admin.id, 'content.imported', 'experience', created.id, { key: e.title });
      log.push(`added the experience "${e.title}" (${CITY_NAME[e.city]}), photograph ${pictured}`);
    }

    for (const p of PROVIDERS) {
      const marketId = markets.get(p.city);
      const table = p.kind === 'partner' ? 'partners' : 'lifestyle_services';
      const existing = marketId ? (await db.query<{ id: string }>(`SELECT id FROM ${table} WHERE market_id = $1 AND lower(name) = lower($2)`, [marketId, p.name]))[0] : undefined;
      if (existing) { log.push(`kept the existing ${p.kind} "${p.name}"${await repair(marketId!, p.kind, existing.id, p.art, p.name)}`); continue; }
      if (await imported(p.kind, p.name)) { log.push(`kept the existing ${p.kind} "${p.name}"`); continue; }
      if (dry || !marketId) { log.push(`would add the ${p.kind} "${p.name}" (${CITY_NAME[p.city]})`); continue; }
      const ctx = ctxFor(marketId);
      const details = { name: p.name, category: p.cat, summary: p.desc, area: p.place, offer: p.benefit, status: 'published' };
      let id: string;
      if (p.kind === 'partner') {
        id = (await createPartner(db, ctx, marketId, { ...details, description: `${p.desc}\n\nOn offer: ${p.offers}.` })).id;
        await createPrivilege(db, ctx, id, { title: p.benefit, details: `For Quintara members at ${p.name}.`, usesPerMember: 0, status: 'published' });
      } else {
        id = (await createService(db, ctx, marketId, { ...details, description: p.desc })).id;
        let position = 0;
        for (const name of p.offers.split(', ')) {
          await createServicePackage(db, ctx, id, { name: name.charAt(0).toUpperCase() + name.slice(1), priceMinor: null, position: (position += 10), status: 'published' });
        }
      }
      const pictured = await attach(marketId, p.kind, id, p.art);
      await audit(db, admin.id, 'content.imported', p.kind, id, { key: p.name });
      log.push(`added the ${p.kind} "${p.name}" (${CITY_NAME[p.city]}), photograph ${pictured}`);
    }

    for (const c of COLLECTIONS) {
      const marketId = markets.get(c.city);
      if (await imported('home_collection', c.title) || (marketId && (await db.query('SELECT 1 FROM home_collections WHERE market_id = $1 AND lower(title) = lower($2)', [marketId, c.title]))[0])) { log.push(`kept the existing collection "${c.title}"`); continue; }
      if (dry || !marketId) { log.push(`would add the collection "${c.title}" (${CITY_NAME[c.city]})`); continue; }
      const ctx = ctxFor(marketId);
      const photo = await fetchPhoto(c.art);
      const uploaded = await uploadPhoto(db, store, ctx, photo.type, photo.bytes, { maxEdge: '2400', quality: '86' });
      const created = await createCollection(db, ctx, marketId, { title: c.title, subtitle: c.subtitle, category: c.category, imageId: uploaded.id, altText: PHOTOS[c.art]!.alt });
      await audit(db, admin.id, 'content.imported', 'home_collection', created.id, { key: c.title });
      log.push(`added the collection "${c.title}" (${CITY_NAME[c.city]}), photograph ${uploaded.width}×${uploaded.height} from ${photo.from}`);
    }

    for (const u of OPENING_NEXT) {
      if (await imported('upcoming_city', u.name) || (await db.query('SELECT 1 FROM upcoming_cities WHERE lower(name) = lower($1)', [u.name]))[0]) { log.push(`kept the existing announcement of ${u.name}`); continue; }
      if (dry) { log.push(`would add the announcement of ${u.name}, ${u.openingLabel}`); continue; }
      const created = await createUpcomingCity(db, ctxFor(markets.get('cape-town')!), u);
      await audit(db, admin.id, 'content.imported', 'upcoming_city', created.id, { key: u.name });
      log.push(`added the announcement of ${u.name}, ${u.openingLabel}`);
    }

    // Maison Quintara and Quintara TV live in Cape Town.
    const capeTown = markets.get('cape-town')!;
    const upload = async (art: string) => {
      const photo = await fetchPhoto(art);
      const uploaded = await uploadPhoto(db, store, ctxFor(capeTown), photo.type, photo.bytes, { maxEdge: '2400', quality: '86' });
      return { id: uploaded.id, note: `photograph ${uploaded.width}×${uploaded.height} from ${photo.from}` };
    };

    if (await imported('delivery_option', DELIVERY.name) || (await db.query('SELECT 1 FROM delivery_options WHERE market_id = $1', [capeTown]))[0]) log.push('kept the existing delivery options');
    else if (dry) log.push('would add the courier delivery option');
    else {
      const created = await createDeliveryOption(db, ctxFor(capeTown), capeTown, DELIVERY);
      await audit(db, admin.id, 'content.imported', 'delivery_option', created.id, { key: DELIVERY.name });
      log.push('added the courier delivery option (R150, free over R5 000)');
    }

    for (const p of PRODUCTS) {
      if (await imported('product', p.title) || (await db.query('SELECT 1 FROM products WHERE market_id = $1 AND lower(title) = lower($2)', [capeTown, p.title]))[0]) { log.push(`kept the existing piece "${p.title}"`); continue; }
      if (dry) { log.push(`would add the piece "${p.title}"`); continue; }
      const image = await upload(p.art);
      const created = await createProduct(db, ctxFor(capeTown), capeTown, {
        title: p.title, maker: p.maker, category: p.category, subcategory: p.subcategory, description: `${p.note}\n\n${p.story}`, priceMinor: p.price * 100, currency: 'ZAR',
        options: p.options, stock: null, memberPriceMinor: p.member ? p.member * 100 : null, membersOnly: p.membersOnly ?? false, imageId: image.id, status: 'published',
      });
      await audit(db, admin.id, 'content.imported', 'product', created.id, { key: p.title });
      log.push(`added the piece "${p.title}", ${image.note}`);
    }

    for (const t of TV) {
      if (await imported('tv_series', t.title) || (await db.query('SELECT 1 FROM tv_series WHERE market_id = $1 AND lower(title) = lower($2)', [capeTown, t.title]))[0]) { log.push(`kept the existing series "${t.title}"`); continue; }
      if (dry) { log.push(`would add the series "${t.title}" with ${t.episodes.length} episode${t.episodes.length > 1 ? 's' : ''}`); continue; }
      const image = await upload(t.art);
      const series = await createSeries(db, ctxFor(capeTown), capeTown, { title: t.title, summary: t.summary, status: 'published', imageId: image.id });
      for (const [title, minutes] of t.episodes) {
        await createEpisode(db, ctxFor(capeTown), series.id, { title, durationSeconds: minutes * 60, audience: t.members ? 'members' : 'public', status: 'published' });
      }
      await audit(db, admin.id, 'content.imported', 'tv_series', series.id, { key: t.title });
      log.push(`added the series "${t.title}" with ${t.episodes.length} episode${t.episodes.length > 1 ? 's' : ''}, ${image.note}`);
    }

    const tier = (await db.query<{ id: string; market_id: string }>(`SELECT DISTINCT ON (market_id) id, market_id FROM membership_tiers
      WHERE is_active AND NOT is_charter ORDER BY market_id, (residency = 'resident') DESC, term_months DESC NULLS LAST`));
    for (const m of MEMBERS) {
      if (await imported('member', m.name) || (await db.query(`SELECT 1 FROM profiles WHERE lower(full_name) = lower($1)`, [m.name]))[0]) { log.push(`kept the existing member ${m.name}`); continue; }
      const marketId = markets.get(m.city), tierId = tier.find((t) => t.market_id === marketId)?.id;
      if (dry || !marketId || !tierId) { log.push(`would add the member ${m.name} (${CITY_NAME[m.city]})`); continue; }
      const memberId = await db.tx(async (tx) => {
        const userId = (await tx.query<{ id: string }>(`INSERT INTO users (email, status) VALUES (NULL, 'active') RETURNING id`))[0]!.id;
        await tx.query(`INSERT INTO profiles (user_id, full_name, position, company, industry, city, biography, looking_for, can_offer) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [userId, m.name, m.position, m.company, m.industry, CITY_NAME[m.city], m.bio, m.looking, m.offer]);
        const id = (await tx.query<{ id: string }>(`INSERT INTO members (user_id, member_number, home_market_id, tier_id, term_ends_at)
          VALUES ($1, 'Q-' || nextval('member_number_seq'), $2, $3, now() + interval '12 months') RETURNING id`, [userId, marketId, tierId]))[0]!.id;
        for (const role of ['member', m.role]) await tx.query('INSERT INTO user_roles (user_id, role_key) VALUES ($1, $2)', [userId, role]);
        await audit(tx, admin.id, 'content.imported', 'member', id, { key: m.name });
        return id;
      });
      log.push(`added the member ${m.name} (${CITY_NAME[m.city]}), ${memberId ? 'in the directory' : ''}`);
    }
  }
  return lines;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const dry = process.argv.includes('--dry');
  if (!process.env.DATABASE_URL) { console.error('Set DATABASE_URL.'); process.exit(1); }
  // A small server: one photograph in memory at a time, and no image cache kept between them.
  sharp.cache(false);
  sharp.concurrency(1);
  const db: Db = createPostgresDb(process.env.DATABASE_URL);
  try {
    const log = await importContent(db, { dry, onLine: (line) => console.log(`IMPORT ${line}`) });
    console.log(`IMPORT done: ${log.filter((l) => l.startsWith('added')).length} added, ${log.filter((l) => l.startsWith('kept')).length} kept as they were${dry ? ' (dry run: nothing written)' : ''}.`);
  } catch (error) {
    console.error('IMPORT stopped:', error instanceof Error ? error.stack ?? error.message : error);
    process.exitCode = 1;
  } finally {
    await db.close();
  }
}
