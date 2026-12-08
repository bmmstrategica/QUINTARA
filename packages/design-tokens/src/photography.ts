/**
 * The house photography: scenes from the approved redesign (licensed under the Unsplash License, see
 * docs/PHOTO-CREDITS.md). They set the mood of pages and stand in for an item's own photographs until staff add
 * some in the console's Photography section; an item's own photographs always come first.
 *
 * Each web app serves them from /photos/<name>.webp (1600 wide) and /photos/<name>-800.webp; the mobile app
 * bundles /assets/photos/<name>.jpg. Replace one with Quintara's own photograph by saving a file of the same name.
 */
export const SCENES = [
  'cape-town', 'cape-town2', 'johannesburg', 'johannesburg2', 'durban', 'durban2', 'winelands',
  'dinner', 'dinner2', 'dinner3', 'dinner4', 'penthouse', 'golf', 'yacht', 'yacht2', 'aura', 'aura2',
  'villa', 'villa2', 'villa3', 'safari', 'spa', 'spa2', 'lounge', 'gallery', 'chauffeur', 'tennis', 'breakfast',
  'weekender', 'scarf', 'candle', 'candle-smoke', 'print', 'throw', 'cardcase', 'fragrance', 'sunglasses',
  'atlantic-air', 'boutique', 'boutique-window', 'knitwear', 'ring', 'street-style', 'tailoring',
] as const;
export type Scene = (typeof SCENES)[number];

/** Words in an item's title or type, and the scenes that suit them. Checked in order; the first match wins. */
const THEMES: [RegExp, Scene[]][] = [
  [/yacht|sail|boat|charter|cruise|ocean|harbour|marina/i, ['yacht', 'yacht2']],
  [/golf/i, ['golf']],
  [/tennis|padel|sport|fitness|run/i, ['tennis']],
  [/spa|wellness|massage|thermal|yoga|health|beauty/i, ['spa', 'spa2']],
  [/safari|bush|wild|game|journey|travel|expedition/i, ['safari']],
  [/wine|vineyard|winelands|estate|retreat|harvest|convivio/i, ['winelands', 'villa3']],
  [/breakfast|brunch|coffee|morning/i, ['breakfast']],
  [/din|supper|table|feast|lunch|chef|gastronom|food|restaurant|culinary|d[ií]pno/i, ['dinner', 'dinner2', 'dinner3', 'dinner4']],
  [/villa|party|parties|stay|hotel|house|suite|resort|residence/i, ['villa', 'villa2', 'villa3']],
  [/penthouse|conversation|talk|salon|session|summit|forum|panel|business|invest/i, ['penthouse', 'lounge']],
  [/aura|gatsby|signature|gala|music|jazz|soir|night|evening|celebrat/i, ['aura', 'aura2']],
  [/gallery|art|culture|museum|photograph|exhibit|film|cinema/i, ['gallery']],
  [/helicopter|scenic flight|from the air|aerial/i, ['atlantic-air']],
  [/chauffeur|car|drive|transfer|mobility|transport|jet|aviation/i, ['chauffeur']],
  [/club|network|lounge|member|social|mixer/i, ['lounge', 'penthouse']],
];

/** Pieces in Maison Quintara, by what they are. */
const PIECES: [RegExp, Scene[]][] = [
  [/bag|weekender|leather|holdall|tote|luggage/i, ['weekender']],
  [/scarf|silk|shawl/i, ['scarf']],
  [/candle|scent|home fragrance|diffuser/i, ['candle', 'candle-smoke']],
  [/print|art|poster|photograph|book/i, ['print']],
  [/throw|blanket|mohair|cashmere|wool|textile|home/i, ['throw']],
  [/card|wallet|case|accessor/i, ['cardcase']],
  [/fragrance|parfum|perfume|cologne/i, ['fragrance']],
  [/sunglass|eyewear|glasses|optic/i, ['sunglasses']],
  [/ring|necklace|bracelet|earring|jewel|pendant/i, ['ring']],
  [/knit|jumper|sweater|cardigan/i, ['knitwear']],
  [/suit|blazer|jacket|tailor/i, ['tailoring']],
];

/** The photograph for each Maison Quintara department, until it has a piece with a photograph of its own. */
export const MAISON_CATEGORY_SCENE: Record<string, Scene> = {
  Clothing: 'knitwear', Accessories: 'sunglasses', 'Leather goods': 'weekender', 'Jewellery and watches': 'ring', Art: 'gallery',
  'Home and living': 'throw', 'Fragrance and beauty': 'fragrance', 'Books and stationery': 'print', 'Gifts and sets': 'candle',
};

const CITY: Record<string, Scene[]> = {
  'cape-town': ['cape-town', 'cape-town2', 'winelands'],
  johannesburg: ['johannesburg', 'johannesburg2'],
  durban: ['durban', 'durban2'],
};

/** A stable choice from a list: the same item always gets the same photograph. */
function pick<T>(list: readonly T[], seed: string): T {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) | 0;
  return list[Math.abs(h) % list.length]!;
}

/** A scene for an experience, partner or service, from its type and title. */
export function sceneFor(text: string, seed = text): Scene {
  for (const [pattern, scenes] of THEMES) if (pattern.test(text)) return pick(scenes, seed);
  return pick(['lounge', 'dinner2', 'villa', 'aura', 'penthouse', 'winelands'] as const, seed);
}

/**
 * The house photograph of a piece of the same kind (a weekender, a scarf, a candle, a print), matched on its name
 * first and then its category; null when nothing matches, so a piece is never shown as something it is not.
 */
export function pieceSceneMatch(title: string, category = '', seed = title): Scene | null {
  for (const text of [title, category]) for (const [pattern, scenes] of PIECES) if (pattern.test(text)) return pick(scenes, seed);
  return null;
}

/** A scene for a piece in Maison Quintara, from its type and name. */
export function pieceSceneFor(text: string, seed = text): Scene {
  for (const [pattern, scenes] of PIECES) if (pattern.test(text)) return pick(scenes, seed);
  return pick(['weekender', 'scarf', 'candle', 'throw', 'cardcase', 'fragrance'] as const, seed);
}

/** The photographs of a city, for the home page's welcome; the first city's for a city not listed. */
export function cityScenes(slug: string | undefined): Scene[] {
  if (slug && CITY[slug]) return CITY[slug]!;
  const known = slug ? Object.keys(CITY).find((k) => slug.includes(k.split('-')[0]!)) : undefined;
  return known ? CITY[known]! : CITY['cape-town']!;
}

/** A line of mood for each city, shown under its name (the welcome's caption, the cities on the home page). */
export const CITY_LINE: Record<string, string> = {
  'cape-town': 'Mountain, ocean and the long Atlantic light.',
  johannesburg: 'Ambition, art and the Highveld after dark.',
  durban: 'Warm water, spice and Indian Ocean mornings.',
};
export function cityLine(slug: string | undefined): string {
  if (!slug) return '';
  if (CITY_LINE[slug]) return CITY_LINE[slug]!;
  const known = Object.keys(CITY_LINE).find((k) => slug.includes(k.split('-')[0]!));
  return known ? CITY_LINE[known]! : '';
}

/** The scene that sets the mood of each part of the house (menu panels and page headers). */
export const DIVISION_SCENE = {
  discover: 'cape-town',
  club: 'lounge',
  lifestyle: 'spa',
  media: 'aura',
  fashion: 'weekender',
  membership: 'lounge',
  qera: 'penthouse',
  concierge: 'chauffeur',
} as const satisfies Record<string, Scene>;

/** Paths in a web app's public folder. */
export const scenePath = (scene: Scene, width: 800 | 1600 = 1600) => `/photos/${scene}${width === 800 ? '-800' : ''}.webp`;
export const sceneSrcSet = (scene: Scene) => `/photos/${scene}-800.webp 800w, /photos/${scene}.webp 1600w`;

/** How the console lists the house photography, so staff can find the one to replace. */
export const SCENE_GROUPS: { title: string; note: string; scenes: Scene[] }[] = [
  { title: 'Cities', note: 'The home page and city pages, and the Discover menu', scenes: ['cape-town', 'cape-town2', 'johannesburg', 'johannesburg2', 'durban', 'durban2', 'winelands'] },
  { title: 'Page headers and menus', note: 'The Club, Lifestyle, TV, QÉRA and Concierge headers and menu panels', scenes: ['lounge', 'spa', 'aura', 'penthouse', 'chauffeur'] },
  { title: 'Experiences, partners and services', note: 'Shown on an item until it has its own photographs, chosen by what it is', scenes: ['dinner', 'dinner2', 'dinner3', 'dinner4', 'golf', 'yacht', 'yacht2', 'aura2', 'villa', 'villa2', 'villa3', 'safari', 'spa2', 'gallery', 'tennis', 'breakfast', 'atlantic-air'] },
  { title: 'Maison Quintara', note: 'The shop and boutique headers, and pieces without their own photograph', scenes: ['weekender', 'scarf', 'candle', 'candle-smoke', 'print', 'throw', 'cardcase', 'fragrance', 'sunglasses', 'boutique', 'boutique-window', 'knitwear', 'ring', 'street-style', 'tailoring'] },
];

/** A scene's name for people: "cape-town2" is "Cape Town 2". */
export const sceneLabel = (scene: Scene) => scene.replace(/(\d)$/, ' $1').split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
