# Quintara design system (redesign, December 2026)

The web app, admin console, Maison Quintara shop and mobile app follow the approved mockups. Behaviour, data,
APIs, authentication and payments did not change: the redesign changes markup and styling only.

## Foundations
- **Type:** Cormorant Garamond (500 to 700) for headings and names; Jost (400 to 700) for everything else. Web and
  admin load them from Google Fonts. The mobile app bundles them (`@expo-google-fonts/*`) and uses the system
  faces until they have loaded.
- **Colour:** the theme tokens live in `packages/design-tokens` (`palettes`, applied as `--q-*` CSS variables by
  `themeStylesheet()`). Dark is the default; light is `:root[data-theme="light"]`. The fixed brand colours are
  `--q-obsidian` #0A0B0C, `--q-ivory` #F4F0E6, `--q-green` #183C32 and `--q-champagne` #C9AB72.
- **Shape:** buttons are pills with sentence-case labels at weight 600; cards have 14 px corners.

## Photography
`packages/design-tokens/src/photography.ts` names the house photographs (`SCENES`) and chooses one for an
item that has no photo of its own (`sceneFor`, by keywords in its title and category). An item's own uploaded
photo always comes first. Members get monogram portraits until they add a photo. A Maison product with no photo
gets the matching piece photograph only when its name or category matches one (weekender, scarf, candle, print
and so on); otherwise it gets a tone placeholder, so a piece is never shown as something else. Sources and
licence: `docs/PHOTO-CREDITS.md`.

## Web shell
- **Header:** frosted. It is see-through over a page's opening photograph (`.top-hero`) and turns solid after
  scrolling.
- **Navigation:** a mega menu with a photograph for each division. At 900 px and below there is a phone tab bar
  (Home, Explore, QÉRA, Club, You) and a menu sheet.
- **Page openings:** each division has its own opening: a cinematic photograph (The Club, Quintara TV), a green
  band (Lifestyle), the QÉRA orb on green, and a split photograph (Maison Quintara).

## Mobile
The tab bar is Home, Explore, QÉRA (the orb, which opens the QÉRA screen), Club and You. The concierge desk opens
from You.
