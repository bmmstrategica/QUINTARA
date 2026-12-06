# Deploying Quintara

How to put the API and the three web apps live, and what each setting does. The mobile apps are in
[RELEASE.md](RELEASE.md). Nothing here has been deployed: every step below needs Quintara's approval and accounts.
What must be in place before launch, and in what order: [LAUNCH_CHECKLIST.md](LAUNCH_CHECKLIST.md).

## What runs where

| Part | Runs as | Suggested host | Health |
|---|---|---|---|
| API (`apps/api`) | Node 22, one long-running process (it also runs housekeeping every minute) | Render, Fly.io, Railway, AWS ECS or Azure Container Apps, from `apps/api/Dockerfile` | `GET /health` (alive), `GET /ready` (alive and the database answers) |
| Database | PostgreSQL 15+ (tested on 16) | Managed PostgreSQL with daily backups and point-in-time recovery | |
| Web app (`apps/web`) | Next.js 16 | Vercel (or any Node host: `next build && next start`) | |
| Admin console (`apps/admin`) | Next.js 16 | Vercel, on its own domain | |
| Maison Quintara (`apps/maison`) | Next.js 16 | Vercel | |

The three web apps hold no data or secrets: they call the API, which is the only part that touches the database.
They are deployed separately and share the one API. The architecture was not changed for any host.

Suggested addresses: `api.quintaraapp.com`, `quintaraapp.com`, `admin.quintaraapp.com`,
`shop.quintaraapp.com` (Maison Quintara). All HTTPS; the hosts above issue certificates automatically once DNS points at them.

## Web app preview on Vercel (quintaraapp.com), before the API is hosted (ended 3 December 2026)

Approved by Quintara on 19 November 2026: the web app goes live at `quintaraapp.com` before the API, as a preview.
Without an API address, the build runs on sample data kept in each visitor's browser, and search engines are
asked not to index it. Nothing reaches a database and no email is sent. Payments are added later.

**Vercel (done 19 November 2026).**
- **Project:** `quintara-web`, in the team `quintara-web-app`.
- **Build settings:** root `apps/web`, Node 22, `QUINTARA_DEMO_BUILD=1` for Production and Preview.
- **Domains:** `quintaraapp.com`, with `www.quintaraapp.com` redirecting to it.
- **First release:** uploaded from the command line; the build passed.
- **Deployment protection:** "all except custom domains". The `*.vercel.app` addresses need a Vercel login;
  `quintaraapp.com` is public.

**Automatic deploys from GitHub (to do).** Install the Vercel GitHub app on the `bmmstrategica` account, with access
to the `QUINTARA` repository (https://github.com/apps/vercel). Then connect the repository in Vercel: Project >
Settings > Git. Set the production branch: Settings > Environments > Production > Branch Tracking,
`claude/gifted-wright-qapo61` (`main` still holds the original hand-over).

**GoDaddy** (quintaraapp.com > DNS > DNS Records). First delete the two `A @` records pointing at `3.33.130.190` and
`15.197.148.33` (GoDaddy's parking page), and the `CNAME www` record pointing at `@`. Then add the values Vercel
recommends for this project:

| Type | Name | Value | TTL |
|---|---|---|---|
| A | `@` | `216.198.79.1` | 1 hour |
| CNAME | `www` | `deb4c1d6c12386ca.vercel-dns-017.com` | 1 hour |

Vercel's older values, `A 76.76.21.21` and `CNAME cname.vercel-dns.com`, also work. Vercel issues the certificate
itself once the records resolve, usually within an hour.

**Admin console (deployed 20 November 2026).**
- **Project:** `quintara-admin`, in the same team: root `apps/admin`, Node 22.
- **API address:** `NEXT_PUBLIC_API_URL=https://api.quintaraapp.com`, the API's future address. The console works
  once the API answers there; until then its sign-in reports that the service cannot be reached.
- **Domain:** `admin.quintaraapp.com`. In GoDaddy, add `CNAME admin` → `1ca326493acd0b52.vercel-dns-017.com`.
- **Search engines:** the console is not indexed.
- **To sign in, once the API is live:** run `first-run` with `SETUP_ADMIN_EMAIL`. Then enter that email at
  admin.quintaraapp.com, then the emailed code, then set up an authenticator app.

**API on Render, database on Supabase (set up 1 December 2026).**
- **Database:** Supabase project `quintara-production` (ref `gefiyjllkhddhaywgmph`), Frankfurt (eu-central-1).
  - Roles: `quintara_owner` owns the 88 tables and runs migrations; `quintara_app` is the API's restricted role
    (app-role).
  - Supabase's automatic data API (`anon`, `authenticated`) has no access to the `public` schema. Every access goes
    through the Quintara API.
  - The organisation is on the free plan: no daily backups, and paused after a week without use. Move to Pro before
    real members' data goes in.
- **API:** Render web service `quintara-api` (Starter, Frankfurt), built from `apps/api/Dockerfile` on
  `claude/gifted-wright-qapo61`. Automatic deploys are off. Health check `/ready`.
  - **Database connection:** Supabase's session pooler, `aws-0-eu-central-1.pooler.supabase.com:5432` (Render cannot
    reach the IPv6-only direct address). The user is `quintara_app.gefiyjllkhddhaywgmph`.
  - **Encryption:** verified against the Supabase Root 2021 CA (`DATABASE_CA_CERT`; SHA-256 fingerprint
    `80:70:25:AD:…:CA:FA`, valid until 2031). Compare it with the certificate under Supabase > Database settings >
    SSL.
  - **Pre-deploy command:** runs `migrate` as the owner, from `SETUP_OWNER_PASSWORD`, before each version starts.
    The first deployment also ran `app-role` and `first-run`.
  - **Do not re-run `app-role` on every deployment.** It sets the password again, and Supabase's pooler can then
    refuse the restricted role for a few seconds (its cached login details change).
- **Secrets:** they live only in Render's environment, never in the repository.
- **Address:** `api.quintaraapp.com`. In GoDaddy, add `CNAME api` → `quintara-api.onrender.com`.
- **Live since 3 December 2026.**
  - `/ready` reports the database ok, and sign-in is by emailed code (Resend, from connect@quintaraapp.com).
  - The first Super Administrator is management@quintaralifestyle.com, and Cape Town is open.
  - The API accepts browser requests from quintaraapp.com, admin.quintaraapp.com and shop.quintaraapp.com only.
- **Web app on the live API (done 3 December 2026):** `quintara-web` has
  `NEXT_PUBLIC_API_URL=https://api.quintaraapp.com` and no `QUINTARA_DEMO_BUILD`. It was redeployed and checked:
  - the page's connection rule allows only the API;
  - search-engine indexing is on;
  - sign-in offers "Send me a code";
  - phone-width pages fit.
  Change the variable again only with a redeploy, because the address is built into the pages.
- **Redesigned web app live at quintaraapp.com (4 December 2026, approved by Quintara):**
  - Deployment `dpl_4xjuAabfJ1v1fjANNuHf1td7iR9R`, from commit `613bc70`. Only the web app was redeployed; the API,
    admin console and shop were not changed.
  - Checked on the live site at desktop and phone widths: the pages load with no script errors, nothing is wider
    than the screen, the brand fonts and photographs load, sign-in offers "Send me a code", and the page's
    connection rule still allows only the API.
  - To roll back, promote the previous production deployment `dpl_5dEeeQHMit759vENmf5G8pumdDwZ` in Vercel
    (Project > Deployments > ... > Promote to Production).
- **Redesigned admin console and Maison shop live (4 December 2026, approved by Quintara):** from the same commit.
  - Admin console `dpl_51TgM3rnyd4tNLkxHevqqBp78UEh` (roll back to `dpl_Hwgx8AgRrgJbNNP55oN5WdXSJLwV`).
  - Maison shop `dpl_33GgoFdPLJWUsSXRoKpnZwCd2KaF` (roll back to `dpl_CbzfYNXz4rVSpUV9PHCqvbotNXzt`).
  - Checked at desktop and phone widths: no script errors, nothing wider than the screen, the new fonts load, and
    the console's sign-in sends a code. The pages behind the console's sign-in were checked by the end-to-end
    tests before the deploy, not on the live site.
- **Charter Members, house photographs, vector logo, light-theme menu (4 December 2026, approved by Quintara):**
  all four parts, from commit `339ac16`. The API went first.
  - **API:** Render deploy `dep-dc9ds0e7bikc73ah96pg`. The pre-deploy step ran migrations 0043 (the Charter tier:
    one per city, no fee; `members.renewal_tier_id`) and 0044 (house photographs). Nothing was deleted.
    - To roll back the code, redeploy `dep-dc973g8m7kps73fj6bm0` (commit `769d70a`). The new columns can stay:
      the earlier code ignores them.
    - The API image now also copies `packages/design-tokens`.
  - **Web app:** `dpl_5tzTUc8gaHnveVZj3XpyUCprXcHC` (roll back to `dpl_4xjuAabfJ1v1fjANNuHf1td7iR9R`).
  - **Admin console:** `dpl_DVHJFqEb4qRL6wxjtAe6nAuvxdja` (roll back to `dpl_51TgM3rnyd4tNLkxHevqqBp78UEh`).
  - **Maison shop:** `dpl_7BB3BbWG3t5JtmXZFfmeTkhBW6aG` (roll back to `dpl_33GgoFdPLJWUsSXRoKpnZwCd2KaF`).
  - **Checked live:**
    - `/ready` answers with the database.
    - Applicants are offered the 7 plans and not the Charter tier.
    - The database has the Charter tier for Cape Town at no fee.
    - `/v1/house-photos` answers, and the web app and shop read it.
    - All three sites draw the vector logo, with no script errors.
    - The light-theme menu shows dark text (rgb 22,22,22) on white.
- **Mockup content, Collections, Opening next, decision change (4 December 2026, approved by Quintara):**
  - **API:** Render deploy `dep-dc9ho02fngtc73f8t2jg`, from commit `7771f37`. The pre-deploy step ran migration
    0045 (`upcoming_cities`, `upcoming_city_interest`, `home_collections`). Nothing was deleted.
    - To roll back the code, redeploy `dep-dc9ds0e7bikc73ah96pg`. The new tables can stay: the earlier code ignores them.
  - **Import:** Render job `job-dc9hqkbrjlhs738a1l2g` ran
    `env MALLOC_ARENA_MAX=2 node --max-old-space-size=256 --experimental-strip-types src/import-content-cli.ts`.
    - Two earlier runs were stopped by the 512 MB server's memory limit after about five photographs each. The
      import resumes where it stopped and gave the two half-made experiences their photographs.
    - In all, 57 items: 15 experiences, 8 partners, 3 services, 9 collections, 4 announced cities, 1 delivery
      option, 9 pieces, 5 series with 10 episodes, and 10 members.
    - The database grew from 29 MB to 113 MB, since photographs are kept in the database.
    - Running it again changes nothing.
  - **Web app:** `dpl_Fr4faJXCf1Z9rk46N61rbn4DxZDw`, from commit `d026cbf`: the larger wordmark, and
    photograph captions always ivory. To roll back, promote `dpl_5tzTUc8gaHnveVZj3XpyUCprXcHC`.
  - **Admin console:** `dpl_HM4YQwo2Mt3NPQEGrUZvaaGjpqPw` (roll back to `dpl_DVHJFqEb4qRL6wxjtAe6nAuvxdja`).
  - **Maison shop:** `dpl_2LeeUrKUkvdTUrFy8gfC3jLhXJaY` (roll back to `dpl_7BB3BbWG3t5JtmXZFfmeTkhBW6aG`).
  - **Checked live:**
    - The home page shows the three Cape Town collections, with their lines in ivory (rgb 244,240,230).
    - It shows Opening next with London, Lisbon, Dubai and Mauritius.
    - The shop lists the 8 public pieces. The print is for members only.
    - The courier option is there, and Quintara TV shows the five series.
    - Every experience has a photograph.
- **Quintara TV, QÉRA, People worth meeting and Fashion as the mockup (4 December 2026, approved by Quintara):** web app only.
  - TV `dpl_8nkwUtuFr1HXcdnafsrnFCCjzV3w`.
  - QÉRA and the member home's People worth meeting `dpl_7wDagkkJFwL24XJMiwrx22RW14T6`.
  - Fashion (Maison Quintara) `dpl_6vjsoMZq9ocst6csjo2MPSowZP8N`.
  - To roll back, promote `dpl_Fr4faJXCf1Z9rk46N61rbn4DxZDw` in Vercel.
  - No API or database change. Before each deploy: the type checks and the 34 end-to-end tests passed (accessibility
    included); the screenshot comparison tests were run and the reference screenshots updated for the new pages.
    - Charter admission and photo replacement were tested end to end before the deploy, not on live data.
- **Every web page and sub-page aligned with the redesign mockup (4 December 2026, approved by Quintara):** web app only.
  - Commit `1d0bc59`, deployment `dpl_8JrsvFrRtvK3mi4RiDZUx1Tvu7mK`.
  - To roll back, promote `dpl_6vjsoMZq9ocst6csjo2MPSowZP8N` in Vercel.
  - No API, database, admin console or Maison shop change.
  - Before the deploy:
    - Type checks passed.
    - End-to-end: 33 of 34 passed. The one failure was light-theme colour contrast on Search. It was fixed, and the
      accessibility and routes tests then passed 8 of 8.
    - Reference screenshots were updated. One screen differs on each rerun (about 1%, font anti-aliasing).
  - **Checked live:**
    - The home page, Search (the new Explore layout), The Club as a visitor (the green "The Club is for members"
      card), the new Membership page and Sign in all load (200) with no script errors.
    - The only failed requests are the member-only API calls (`/v1/me/membership`, `/v1/members`), which
      return 401 to a visitor as expected.
  - **Then redeployed the Maison shop and the admin console from the same commit (approved by Quintara):** they only
    take up the shared photography list added to `packages/design-tokens`. No API or database change.
    - **Maison shop:** `dpl_DHm5vQKbHmohBjke9353kipbrvaw` (roll back to `dpl_2LeeUrKUkvdTUrFy8gfC3jLhXJaY`).
    - **Admin console:** `dpl_8FFDpcc2u4mBiPyAswdTbg2Ai7i1` (roll back to `dpl_HM4YQwo2Mt3NPQEGrUZvaaGjpqPw`).
    - **Checked live:** shop.quintaraapp.com and admin.quintaraapp.com (the staff sign-in) load (200) with no
      script errors.
- **Experiences, QÉRA, home and phone fixes (5 December 2026, approved by Quintara):** web app only.
  - Commit `86381ef`, deployment `dpl_5z9GGiEuvNb6hXSMXNm8HToqtYq8`.
  - To roll back, promote `dpl_8JrsvFrRtvK3mi4RiDZUx1Tvu7mK` in Vercel.
  - No API, database, admin console or Maison shop change.
  - What changed:
    - Experience cards (Experiences and the home page) were drawn as small thumbnails: Search's result rows had
      reused their class name. They are the mockup's cards again, and the home page shows three side by side.
    - QÉRA is laid out as the web mockup. Its functions are unchanged, and it no longer jumps down on arrival.
    - Spacing restored around the coloured home sections.
    - Phone: the header and tab bar are solid, and filter chips no longer clip each other.
    - The header's separate search icon was removed.
    - Error pages: a page left open from before a deploy reloads once to pick up the new version, instead of
      showing Next.js's "Application error". Any other failure shows a Quintara page with Try again.
  - Before the deploy:
    - Type checks passed. End-to-end: 34 of 34 passed; routes and accessibility passed again (8 of 8) after the
      error pages were added.
    - Reference screenshots were updated. A few home screens differ by about 1% between runs (font and photo
      anti-aliasing, same size, no layout shift).
    - Phone audit at 390px: 28 pages as a visitor and 45 as a member, with no sideways scrolling and no script
      errors.
    - Experiences was clicked through as a member, a guest and a visitor, on desktop and phone, on a production
      build of this commit and of the previous one, and opened without a crash. A stale page with the previous
      version's code missing recovered on its own.
  - **Checked live:**
    - Experiences in Cape Town, Johannesburg and Durban, and every experience page, on desktop and phone: no
      crash and no script errors.
    - Home, QÉRA (the visitor invitation), Search, The Club, Membership, Sign in, Lifestyle, TV, Maison, Apply
      and Join load (200). The only failed requests are member-only calls answering 401 to a visitor.
- **Experiences fixed for members (5 December 2026, approved by Quintara):** web app only.
  - Commit `ef8c7db`, deployment `dpl_BF2CHZXRJc72skoa18Um4LvXtgB4`.
  - To roll back, promote `dpl_5z9GGiEuvNb6hXSMXNm8HToqtYq8` in Vercel. Rolling back brings the failure back.
  - No API, database, admin console or Maison shop change.
  - What failed:
    - A signed-in member opening Experiences saw "This page did not load".
    - The API logs showed every request answered 200, so the page failed in the browser.
    - The month filter made its key by formatting each date in the en-CA locale and reading the text back as
      YYYY-MM. Browsers do not all format that locale alike ("12/2026" against "2026-12"). The unreadable key
      threw "RangeError: Invalid time value".
    - Only members are sent dates, so visitors and guests were not affected.
  - The fix:
    - The month key is built from the date's parts, and a month that cannot be read is skipped.
    - The error page now shows a short reference to pass on.
  - Before the deploy:
    - Reproduced on a production build, signed in as a member, with the live experiences and the "12/2026"
      month format. It failed before the fix and loaded all nine Cape Town experiences after it.
    - Members, guests and visitors, on desktop and phone: no errors.
    - Type checks passed; end-to-end 34 of 34 passed.
  - **Checked live:**
    - Experiences, with the member data and the "12/2026" month format, loads all nine experiences with no
      errors.
    - Experiences and every experience page in Cape Town, Johannesburg and Durban, on desktop and phone: no
      errors.
- **QÉRA as the redesign mockup, and its messenger box (5 December 2026, approved by Quintara):** web app only.
  - Commits `30f969b`, `02b52b4` and `add576e`, deployment `dpl_D7ut3wLUT8UBHkor8gzUuWbZXokA`.
  - To roll back, promote `dpl_BF2CHZXRJc72skoa18Um4LvXtgB4` in Vercel.
  - No API, database, admin console or Maison shop change. QÉRA's functions are unchanged.
  - What changed:
    - The QÉRA page is the Lodestar again, matched to the owner's mockup screenshots. Its sections: the
      opening, What QÉRA does, In conversation, Connections, The Lodestar, and Trust with Recent activity.
    - Recent activity lists the requests QÉRA sent to partners after a yes, and the documents it prepared.
    - The working conversation, brief, reminders, the day and memory stay where they were.
    - Wording follows the mockup. The opening's green no longer fades to white in the light theme.
    - The page opens at the top and fits a phone.
    - "Ask QÉRA or search" (or Cmd/Ctrl+K), the home page's "Ask QÉRA" and questions typed on the home page
      open QÉRA as a messenger box over the page, as the mockup. It is the same conversation and actions.
    - The phone tab bar's QÉRA button is a champagne ring with the star.
  - Before the deploy:
    - Type checks passed. End-to-end: 35 of 35 passed, including a new test of the messenger box.
    - Reference screenshots were updated and passed on a clean recheck.
    - QÉRA was checked by hand as a member on desktop and phone, in light and dark: the conversation, a plan
      document and the "Please confirm" step all work.
  - **Checked live:**
    - QÉRA as a visitor, on desktop and phone: every mockup section, opened at the top, no sideways scrolling,
      no script errors.
    - Home, Experiences, Search, The Club, Membership, Sign in, Lifestyle, TV, Maison, Apply and Join load
      (200).
- **QÉRA's WhatsApp connection always shown (5 December 2026, approved by Quintara):** web app only.
  - Commit `fabac99`, deployment `dpl_285FrqFQDDjgYpcVESLUP2g3cPZe`.
  - To roll back, promote `dpl_D7ut3wLUT8UBHkor8gzUuWbZXokA` in Vercel.
  - No API, database, admin console or Maison shop change.
  - What changed: the WhatsApp card under "Bring QÉRA into your day" (and WhatsApp in the messenger box) is
    shown, as the mockup, even while Quintara's WhatsApp number is not set up. Until it is, "Connect WhatsApp"
    opens the QÉRA on WhatsApp page, which says it is not available yet.
  - Still to do to switch it on: the six `WHATSAPP_*` settings from Quintara's Meta WhatsApp Business account, on
    the production API (see Environment above), and Meta's webhook pointed at the API.
  - Before the deploy: type checks passed; end-to-end 35 of 35 passed; the section was checked with WhatsApp
    switched off, as in production.
  - **Checked live:** QÉRA shows the Calendar and WhatsApp cards on desktop and phone, with no sideways
    scrolling and no script errors. The main pages load (200).
- **Emerald footer in the light theme (5 December 2026, approved by Quintara):** web app only.
  - Commit `b6cb7a5`, deployment `dpl_EFK9VrFFHQ9D1gtbtFiHrVcfejCx`.
  - To roll back, promote `dpl_285FrqFQDDjgYpcVESLUP2g3cPZe` in Vercel.
  - No API, database, admin console or Maison shop change.
  - What changed: in the light theme the footer is the heritage green (rgb 24, 60, 50) with white text, links
    and logo. The dark theme's footer is unchanged.
  - Before the deploy:
    - Accessibility passed in both themes.
    - Reference screenshots: 20 light-theme screens updated, no dark-theme screen changed.
  - **Checked live:** in the light theme the footer is emerald with white text, links and logo; in the dark theme
    it is as before. The main pages load (200) with no script errors.
- **Social accounts in the footer (5 December 2026, approved by Quintara):** web app only.
  - Commit `3ae7f33`, deployment `dpl_8HmJgVxp7H2XoPHHLnXPKevUvcku`.
  - To roll back, promote `dpl_EFK9VrFFHQ9D1gtbtFiHrVcfejCx` in Vercel.
  - No API, database, admin console or Maison shop change.
  - What changed: beneath the footer's logo, with space above, round icon links to Quintara's Instagram, Facebook,
    LinkedIn and TikTok, in the order quintaralifestyle.com shows them. Each opens in a new tab.
  - The TikTok link is the plain profile address (the site's was a share link with tracking and a personal user
    id).
  - Before the deploy: accessibility and route tests passed (8 of 8); reference screenshots updated.
  - **Checked live:** the four links point to the right accounts and open in a new tab, on desktop and phone, with
    no sideways scrolling and no script errors. The main pages load (200).
- **Photo uploads fixed, announcements, and fixes from a full review (5 December 2026, approved by Quintara):** API,
  web app and admin console. The Maison shop is unchanged.
  - Commit `c6ce23f`.
  - API on Render: deploy `dep-dc9ttbou01pc73bb33eg`, with migration 0046 (announcements) applied before it started.
    To roll back, redeploy `dep-dc9ho02fngtc73f8t2jg` (commit `7771f37f`). The announcements table may stay: the
    older API does not read it.
  - Web: `dpl_AJen2wgqf2QCwDuUxNDBXLJfD3K6` (roll back to `dpl_8HmJgVxp7H2XoPHHLnXPKevUvcku`).
  - Admin console: `dpl_9LABKSaau4Vi76Dg3wB3ApJ61Efq` (roll back to `dpl_8FFDpcc2u4mBiPyAswdTbg2Ai7i1`).
  - Photo uploads:
    - What failed: the API was killed six times for using more than its 512 MB (Render: oomKilled), each right
      after a photo upload, so the upload never finished. Its six screen copies were made at once, each decoding
      the photograph again. A 48-megapixel original peaked at 1.4 GB.
    - The fix: the copies are made one at a time, with the image cache off; WebP copies go up to 3840 px; mozjpeg
      only up to 12 megapixels; one upload at a time; `MALLOC_ARENA_MAX=2` in the image.
    - The master is kept within the server's memory (read from its container, or `MEMORY_LIMIT_MB`). A size that
      would not fit is reduced only as far as needed, and the console says so.
    - Measured with a 48-megapixel, 38 MB photograph under a 512 MB limit: peak 386 to 466 MB, where it was
      1,414 MB.
    - On the Starter plan (512 MB), masters above about 4,000 px may be kept smaller. Render's Standard plan (2 GB)
      takes the full 8,000 px.
  - Announcements: a new console page for content staff to broadcast to everyone (members, guests and visitors) or
    to members only, in every city or one, now or scheduled, or as a draft. They show at the top of the home page.
    Members-only announcements are sent to signed-in members only.
  - Fixes from the review:
    - Business scrolled sideways on a phone.
    - Apply asked a signed-in member to create an account.
    - A guest's name field was empty, its cards touched, and a divider showed as a dot.
  - Before the deploy:
    - Type checks; unit tests (API 248, client 8); end-to-end 36 of 36, also on production builds.
    - Reference screenshots.
    - A page-by-page review of every linked page as a visitor, a guest and a member, at desktop (dark and light)
      and phone width, on production builds.
  - **Checked live:**
    - The API is ready and serves announcements (none published yet); its staff route refuses a visitor (401).
    - The console's Announcements page asks staff to sign in.
    - The website's main pages load (200), with no sideways scrolling on a phone.
- **Phone tab bar shown in full (5 December 2026, approved by Quintara):** web app only.
  - Commit `f602850`, deployment `dpl_7JrQEmjwzzwaVEbkBWod3Mpa8oGF`.
  - To roll back, promote `dpl_AJen2wgqf2QCwDuUxNDBXLJfD3K6` in Vercel.
  - What changed: the QÉRA circle stretched the tab bar's row, pushing every icon and label about 20 px below the
    bottom of the screen. The row is now the bar's own height, and the circle rises above the bar.
  - Before the deploy: the phone-fit test and reference screenshots passed (20 phone screens updated).
  - **Checked live:**
    - The live stylesheet carries the fix.
    - At 375, 390 and 430 px wide every icon and label sits inside the bar.
    - The main pages load (200).
- **Phone header, Fashion piece view, QÉRA chat from the tab bar (5 December 2026, approved by Quintara):** web app only.
  - Commit `25b8dd3`, deployment `dpl_EC6LRDuE2pGRMtFxwy4VfPn4vTGG`.
  - To roll back, promote `dpl_7JrQEmjwzzwaVEbkBWod3Mpa8oGF` in Vercel.
  - What changed:
    - On phones the header and menu sit below the status bar or notch, and pages have 24 px side margins.
    - The home photograph grows so its words start below the header.
    - Fashion: a piece opens large, with its details, options, quantity, Add to bag and wishlist.
    - The QÉRA tab on phones opens the chat box. Its input is 16 px, so iOS doesn't zoom, and it stays above the keyboard.
  - Before the deploy: type checks; end-to-end 36 of 36; reference screenshots (26 updated).
  - **Checked live:**
    - The stylesheet carries the changes.
    - Fashion: a piece opens, shows its details and closes with Escape. No script errors.
    - With a simulated 47 px status bar, the home text starts 32 px below the header.
- **Prices for members, fixed announcements, phone Explore, photo position and cleanup (5 December 2026, approved by Quintara):**
  API, web app and admin console.
  - Commit `eb55952`.
    - API: Render deploy `dep-dca6dfbm8hqs73ae6r3g`, with migration 0047 (`photographs.focus_x`/`focus_y`).
    - Web: `dpl_3hUn8vGqLFcWuVnsSGRtSrh9z8S4`.
    - Admin: `dpl_4WDj26MEgAD8VVH4pPgk2XDM251F`.
  - To roll back:
    - Redeploy `dep-dc9ttbou01pc73bb33eg` on Render. The new columns may stay, because the earlier code ignores them.
    - Promote `dpl_EC6LRDuE2pGRMtFxwy4VfPn4vTGG` (web) and `dpl_9LABKSaau4Vi76Dg3wB3ApJ61Efq` (admin) in Vercel.
  - What changed:
    - Experience prices reach guests and visitors only for open-booking experiences. Elsewhere they see "For members".
    - Announcements have no hide button. Only staff hide or remove them.
    - The phone Explore tab opens `/explore`, with tiles for Experiences, Partners, Services, Maison and QÉRA.
    - Photography: staff can set each photograph's position.
    - A replaced or removed photograph is deleted at once.
    - Every 10 minutes, the API deletes images nothing uses that are more than an hour old.
  - Before the deploy:
    - Type checks.
    - Unit tests: API 249, client 8.
    - End-to-end: 36 of 36.
    - Reference screenshots: 16 home screens updated, because the announcement strip is 5 px shorter.
  - **Checked live:**
    - The API is ready. Seven experiences are open to guests; the five not open booking come with no price.
    - The website shows "For members" on those and R 750 on an open one.
    - There is no hide button on announcements.
    - Explore shows its five tiles. No script errors.
    - Migration 0047 is applied.
    - The sweep deleted the 8 unused images (66 to 58). The database keeps the freed space for new uploads instead of shrinking at once.
- **Passwords, optional two-factor, TV details and coming soon, You overview, Explore, Club, dropdown filters (6 December 2026, approved by Quintara):**
  - Commit `2cc51ff`.
  - API: Render deploy `dep-dcaghbojo6nc73babucg`, live, with migrations 0048 (passwords) and 0049 (TV coming soon).
    To roll back, redeploy `dep-dca6dfbm8hqs73ae6r3g`. The new columns may stay, because the earlier code ignores them.
  - Two-factor is now optional for members, guests and applicants (`TWO_FACTOR`, unset), and stays required for staff
    in production.
  - Web and admin: deployed the same day, after the Vercel connection lost access to the `quintara-web-app` team
    (403, re-authenticate). They went out with a team-scoped Vercel token, saved as a network secret on the
    environment.
    - Web: `dpl_BaouHfQ7qfGTzSoZZ8ZoercF2CPn`. To roll back, promote `dpl_3hUn8vGqLFcWuVnsSGRtSrh9z8S4`.
    - Admin: `dpl_4G97JcbUYWmxpUoRZbNteWPH5EmT`. To roll back, promote `dpl_4WDj26MEgAD8VVH4pPgk2XDM251F`.
  - Before the deploy:
    - Type checks.
    - Unit tests: API 252, client 8.
    - End-to-end: 37 of 37.
    - Reference screenshots: 16 updated.
  - **Checked live (API):**
    - Ready.
    - Password sign-in answers a wrong password with 401.
    - TV programmes carry the coming-soon fields.
    - Both migrations are applied.
  - **Checked live (web):**
    - Sign-in opens on Password, and a wrong password gets the plain refusal.
    - Explore shows its six tiles.
    - Experiences and Lifestyle filters are drop-down menus.
    - The Club has no filters.
    - A TV episode opens its details.
    - The console's TV page loads. No script errors.
- **Maison Quintara shop at shop.quintaraapp.com (deployed 4 December 2026):**
  - Vercel project `quintara-maison`: root `apps/maison`, Node 22, preview deployments behind Vercel sign-in.
  - It has `NEXT_PUBLIC_API_URL=https://api.quintaraapp.com` and `NEXT_PUBLIC_APP_URL=https://quintaraapp.com`.
  - `quintara-web` and `quintara-admin` have `NEXT_PUBLIC_MAISON_URL=https://shop.quintaraapp.com`, so
    "Visit the shop" links go there. Both were redeployed.
  - The API's `WEB_ORIGINS` includes the shop.
  - DNS at GoDaddy: a CNAME record named `shop`, pointing at the target Vercel shows for the domain.
    Vercel issues the certificate once it resolves.
  - Live and checked on 4 December 2026:
    - HTTPS works, and the page's connection rule allows only the API;
    - every API call answers, from the shop's address;
    - the page fits at desktop and phone widths;
    - the links go to quintaraapp.com.
  - The shop lists pieces added under Maison Quintara in the admin console. None were in production at launch.

**Email, for when the API goes live:** sign-in codes and notifications will be sent from `connect@quintaraapp.com`
(`EMAIL_FROM=Quintara <connect@quintaraapp.com>`). Add `quintaraapp.com` as a domain in Resend. Resend then shows
three records to add in GoDaddy:
- an MX record and a TXT (SPF) record, both on `send`;
- a TXT (DKIM) record on `resend._domainkey`, whose key is unique to the account.

Add also `TXT _dmarc` = `v=DMARC1; p=none;`. Those records do not affect the web app and can be added now. To
receive replies at `connect@quintaraapp.com`, the domain also needs a mailbox, for example Microsoft 365 or Google
Workspace through GoDaddy. Its own MX records go on `@` and do not clash with Resend's on `send`.

**Going live properly, once the API is hosted:** set `NEXT_PUBLIC_API_URL=https://api.quintaraapp.com` in Vercel.
Remove `QUINTARA_DEMO_BUILD` and redeploy. The no-index goes away by itself. Sample data kept in
visitors' browsers is no longer used.

## Environments

Use three, each with its own database and secrets:

| | `NODE_ENV` | `DEPLOY_ENV` | Sign-in | Payments |
|---|---|---|---|---|
| Development (a laptop) | `development` | | address alone, or codes | test checkout, or simulated |
| Staging | `production` | `staging` | codes by email, two-factor | test checkout (no money) |
| Production | `production` | `production` | codes by email, two-factor | refused until a real provider is configured |

Staging runs exactly as production does, except that it may simulate payments. Never point staging at the
production database.

## API settings

Production refuses to start without the ones marked *required*. Keep every secret in the host's secret store, never
in the repository. `.env.example` lists them all with notes.

| Setting | Required | What it is |
|---|---|---|
| `NODE_ENV=production` | yes | Turns on production behaviour and the start-up checks. |
| `DATABASE_URL` | yes | PostgreSQL connection string. Use a role that is not a superuser (the audit log's append-only triggers must not be disable-able). |
| `AUTH_MODE=code` | yes | Sign-in by one-time code sent by email. |
| `RESEND_API_KEY`, `EMAIL_FROM` | yes | Email (codes and notifications). Verify the sending domain (SPF, DKIM) first. |
| `MFA_ENCRYPTION_KEY` | yes | 32+ random characters. Encrypts authenticator secrets. Back it up; never change it. |
| `FINANCE_DOCUMENT_KEY` | no | 32+ random characters. Encrypts the Finance Centre's supporting documents. Without it, a key derived from `MFA_ENCRYPTION_KEY` is used. Back it up; never change it once documents are stored. |
| `CALENDAR_SECRET` | for calendars | 32+ random characters, different from the key above. |
| `WEB_ORIGINS` | yes | The web app, admin console and shop addresses, comma-separated. Only these may call with cookies. |
| `WEB_URL`, `ADMIN_URL` | yes | Where email links point. |
| `TRUST_PROXY=true` | behind a load balancer | So rate limits see real addresses. |
| `REDIS_URL` | more than one API process | Shares rate limits across processes. |
| `MEDIA_S3_BUCKET` (+ `_REGION`, `_ENDPOINT`, keys) | recommended | Photographs in object storage instead of the database. |
| `AUDIT_S3_BUCKET` (+ the same), `AUDIT_RETENTION_DAYS` | recommended | Daily write-once copies of the audit log. |
| `RETENTION_*_DAYS` (eight) | optional | How long working records are kept; defaults in SECURITY.md (POPIA). |
| `DEPLOY_ENV` | | `staging` lets a staging deployment use the test checkout. |
| `API_URL` | staging | The API's own public address, for the test checkout's links. |
| `PAYMENTS` | optional | Development and staging: `simulated` charges at once instead of the test checkout. |
| `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY` | optional | QÉRA's hosted models, any or none. Used only once an administrator turns hosted models on in the console's QÉRA Control Centre, which also sets the providers' order, the models, the daily budget and each member's hourly limit. Otherwise, and whenever every provider fails, QÉRA answers from its built-in rules (docs/QERA_ARCHITECTURE.md). |
| `WHATSAPP_*` (six) | optional | QÉRA on WhatsApp; all six or none. |
| `PUSH`, `EXPO_ACCESS_TOKEN` | optional | Push notifications through Expo. |
| `REVIEW_EMAIL`, `REVIEW_CODE`, `REVIEW_2FA_CODE` | app review only | The fixed-code account for App Store and Play reviewers. |
| `STAFF_SEATS` | optional | Admin console accounts that can be active (5). |

Web apps: `NEXT_PUBLIC_API_URL` (all three), `NEXT_PUBLIC_MAISON_URL` (web, admin), `NEXT_PUBLIC_APP_URL` (shop).
These are fixed into each build, so set them before `next build`. A production build without `NEXT_PUBLIC_API_URL`
stops with an error; until this check was added, the web app and shop would silently have run on their offline
demo data. A deliberate demonstration build on sample data sets `QUINTARA_DEMO_BUILD=1` instead.
These are public by design: they are addresses, not secrets.

## First deployment

1. Create the database. Run migrations from a machine or release job that can reach it:
   `DATABASE_URL=… pnpm --filter @quintara/api migrate`. Re-running applies nothing new.
2. First-run setup (opens the first city with the standard plans and creates the first Super Administrator):
   `DATABASE_URL=… SETUP_ADMIN_EMAIL=… SETUP_ADMIN_NAME=… pnpm --filter @quintara/api run first-run`. Safe to repeat.
3. Create the API's restricted database role, as the owner:
   `DATABASE_URL=<owner> APP_ROLE=quintara_app APP_ROLE_PASSWORD=<24+ random characters> pnpm --filter @quintara/api run app-role`.
   The API's `DATABASE_URL` uses this role; the owner's connection is kept for migrations only.
4. Create the two buckets with `deploy/aws/storage.yaml` (below, "Object storage and GitHub environments"): one for
   photographs (`MEDIA_S3_*`), and one **with Object Lock** for the audit log copies (`AUDIT_S3_*`), with a key limited
   to them. The audit copies need S3 Object Lock in compliance mode (Amazon S3, or a service that implements it).
   Upload a photograph in staging and check it is served, before going live.
5. Build and start the API: `docker build -f apps/api/Dockerfile -t quintara-api .` then run it with the settings above.
   Point the host's health check at `/ready`.
6. Check `GET /ready` returns `{"ok":true,"database":"ok"}` and `GET /v1/auth/config` returns `{"method":"code"}`.
7. Deploy the three web apps with their `NEXT_PUBLIC_*` settings; point DNS; confirm HTTPS.
8. Sign in to the admin console as the first administrator, set up two-factor, add the other staff with their roles,
   and add the real content (experiences, partners, services, Maison Quintara, TV, photographs, descriptions).

## Payments

Members pay on the provider's hosted checkout and come back to `https://app…/payments/return` (the shop: its home
page). Once a provider is chosen and its adapter written: register `https://<api>/v1/payments/webhook` with the provider
for payment events, set its keys in the host's secret store, and test end to end in staging with the provider's test
cards before production.

## Confirming the outside services in staging

Each adapter is tested against a local stand-in that answers as the provider's API does (`test/adapters.test.ts`).
A stand-in cannot prove the real service accepts the request, so with real keys in staging, check each once:

| Service | Do this in staging | Expect |
| --- | --- | --- |
| Email (Resend) | Sign in by code with a real address. | The code arrives from `EMAIL_FROM`, not in spam. `email_outbox` shows it `sent`. |
| Push (Expo) | Install a staging build, sign in, and tap "Send a test notification" in the app's notification settings. | The phone shows it. A removed app's device is switched off after the next push. |
| WhatsApp (Cloud API) | Link a number from the app, then send "hello" to the business number. | QÉRA answers. Meta's webhook dashboard shows deliveries answered 200. |
| QÉRA's hosted models | Turn hosted models on in the QÉRA Control Centre; ask QÉRA "What is on this week?" | A reply naming real experiences. The Control Centre's model calls show the provider answering, with its cost. |
| Calendars | Connect a Google or Outlook private address. | Today's events appear in the daily brief within half an hour. |
| Payments | After the provider is chosen: pay, decline and refund with its test cards. | As the e2e checkout journeys, with the provider's own pages. |
| Photographs and audit copies (S3) | Upload a photograph; wait a day. | It is served; `audit:check-copies` reports the day's copy. |

## Object storage and GitHub environments (one command each)

Both are created under Quintara's own accounts, by someone signed in to them. They cannot be created from a
development session.

**The two buckets**, per environment. `deploy/aws/storage.yaml` creates:
- a private, versioned bucket for photographs;
- a bucket **with Object Lock** for the audit copies (Object Lock can only be turned on when a bucket is created);
- an access key for the API, allowed only what it does. It can write audit copies with a retention date, but never
  delete them or shorten a retention. The key's secret goes into Secrets Manager, not the stack's outputs.

Both buckets are kept if the stack is ever deleted. Cape Town (`af-south-1`, enable it once under the account's
Regions) keeps the data in South Africa:

```bash
aws cloudformation deploy --region af-south-1 --template-file deploy/aws/storage.yaml --stack-name quintara-staging-storage --parameter-overrides Environment=staging --capabilities CAPABILITY_NAMED_IAM
```

Then the same with `production` in place of both `staging`s. Bucket names are global; if `quintara-…` is taken, add
`NamePrefix=<something unique>` to `--parameter-overrides`.

Read the settings from the stack's outputs (`aws cloudformation describe-stacks --region af-south-1 --stack-name …`),
and the secret with `aws secretsmanager get-secret-value --region af-south-1 --secret-id quintara/staging/object-storage-key`.
They become:
- `MEDIA_S3_BUCKET`, `AUDIT_S3_BUCKET`;
- `MEDIA_S3_REGION` and `AUDIT_S3_REGION` (`af-south-1`);
- the same key pair, in both `MEDIA_S3_ACCESS_KEY_ID`/`_SECRET_ACCESS_KEY` and `AUDIT_S3_…`.

Before relying on it, confirm on the real buckets what the local emulator could not show:

```bash
aws s3api get-object-lock-configuration --region af-south-1 --bucket quintara-staging-audit
```

It should say `"ObjectLockEnabled": "Enabled"`. Also check `get-bucket-versioning` on both buckets. The template
passes `cfn-lint`, and deploying it to the moto emulator created both buckets, encrypted, with the API's user. moto
does not apply Object Lock, versioning, inline policies or Secrets Manager entries from CloudFormation. The audit-copy
code itself is tested against a lock-enabled bucket.

**The GitHub environments.** `deploy/github/environments.sh` creates `staging` and `production`. Each may be deployed
from the default branch only, and production waits for the reviewers named. Run it as a repository admin signed in
with the GitHub CLI:

```bash
deploy/github/environments.sh <reviewer> <second-reviewer>
```

With two or more reviewers, whoever starts a production run cannot approve it themselves. Then add each
environment's secrets and variables (below, "Release workflow").

## Checks before and after a release

- **Preflight** (`pnpm --filter @quintara/api preflight`), run with the environment's settings:
  - every setting (`src/preflight.ts`): missing or placeholder secrets, the same secret used twice, non-HTTPS or
    localhost addresses, development switches, incomplete WhatsApp settings;
  - with `DATABASE_URL`, the database: the API connects as the restricted role, not the owner; every migration is
    applied; first-run has created a city and an active Super Administrator; no sample (`@example.com`) accounts.

  It prints every problem and exits 1. The API runs the same settings checks when it starts in production, and
  refuses to start, listing every problem at once.
- **Smoke test** (`pnpm --filter @quintara/api smoke`, with `SMOKE_API_URL`, `SMOKE_WEB_URL`, `SMOKE_ADMIN_URL`,
  `SMOKE_MAISON_URL`). Read-only, so it is safe against production. It checks:
  - the API is alive and ready;
  - sign-in is by emailed code;
  - CORS admits the three apps and no one else;
  - each app is served over HTTPS with HSTS, cannot be framed, and was built for this API (its content security
    policy names the API it calls);
  - the console is kept out of search engines.

## Release workflow

`.github/workflows/release.yml` runs by hand only (Actions > Release > Run workflow) and never on a push. It:
1. builds the API image for the exact commit and publishes it to the GitHub Container Registry;
2. runs preflight with the target environment's settings (new migrations allowed to be pending);
3. migrates, with the owner's connection;
4. runs preflight again, strictly;
5. calls the hosts' deploy hooks;
6. waits for `/ready`;
7. runs the smoke test.

It refuses to run unless CI passed for that commit. A production run also needs:
- the typed confirmation `deploy production`;
- approval by the required reviewers set on the `production` environment.

**Setting it up** (once per environment, in GitHub: Settings > Environments > `staging` / `production`):

| Kind | Names |
|---|---|
| Secrets | `DATABASE_URL` (the restricted role), `MIGRATION_DATABASE_URL` (the owner), `RESEND_API_KEY`, `MFA_ENCRYPTION_KEY`, `CALENDAR_SECRET`, `REDIS_URL`, `API_DEPLOY_HOOK_URL`, `WEB_DEPLOY_HOOK_URL`, `ADMIN_DEPLOY_HOOK_URL`, `MAISON_DEPLOY_HOOK_URL`; as used: `PAYMENTS_TEST_SECRET` (staging), `ANTHROPIC_API_KEY`, `EXPO_ACCESS_TOKEN`, `WHATSAPP_NUMBER_SECRET`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`, `MEDIA_S3_ACCESS_KEY_ID`, `MEDIA_S3_SECRET_ACCESS_KEY`, `AUDIT_S3_ACCESS_KEY_ID`, `AUDIT_S3_SECRET_ACCESS_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY` |
| Variables | `API_URL`, `WEB_URL`, `ADMIN_URL`, `MAISON_URL`, `WEB_ORIGINS`, `EMAIL_FROM`, `TRUST_PROXY=true`; as used: `MEDIA_S3_BUCKET`, `AUDIT_S3_BUCKET`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_BUSINESS_NUMBER` |
| Protection | `production`: required reviewers (at least one person who is not the one starting the run), and only the default branch may deploy |

The same values are also set on the hosts themselves (the API host's environment, and each web app's
`NEXT_PUBLIC_*` build settings); the workflow uses its copies for the checks and the migration.

**Deploy hooks.** The API step posts the image address as `imgURL`, which is the form Render's deploy hook takes.
Other hosts differ, so change that one step once the host is chosen:
- Fly.io: `flyctl deploy --image $IMAGE`;
- Railway or ECS: their command-line tools;
- Vercel (for the web apps): its deploy hook needs no parameters, as written.

**Rehearsed here.** The whole sequence was run in this sandbox on 10 November 2026: a fresh PostgreSQL 16 database,
`migrate` (then again, applying nothing), `first-run`, `app-role`, preflight as the restricted role with a staging
configuration ("Ready", five warnings to decide on), and the image built from `apps/api/Dockerfile`, started with
those settings. It then:
- reported itself healthy, with `/ready` ok;
- enforced code sign-in;
- admitted only the staging origins;
- stopped cleanly on SIGTERM, with exit code 0.

The deploy hooks and the smoke test against real HTTPS hosts can only be run once the hosts exist. The smoke test was
run here against production builds of the three apps.

## Each release

1. CI must be green on the branch: types, all tests, production builds, migrations on PostgreSQL 16, the API image and
   the browser journeys (`.github/workflows/ci.yml`).
2. Take a database snapshot.
3. Run `migrate`, then deploy the API, then the web apps. Migrations so far add tables, columns and reference rows;
   none drops a table or column (0008 renamed the `creator` role to `creative` and removed the old key). Read each new
   migration before a release with that in mind.
4. Watch `/ready` and the error log for ten minutes.

**Rolling back.** Redeploy the previous API image and web builds. Because migrations add rather than remove, the
previous API normally runs on the newer schema. If a migration itself must be undone, restore the snapshot from step 2 (and accept losing what
was written since); do this only with approval.

## Backups and recovery

- Managed PostgreSQL with daily backups kept at least 30 days and point-in-time recovery. Test a restore into a
  scratch database once a quarter, and before launch.
- The audit log is copied daily to the write-once bucket (`AUDIT_S3_BUCKET`); check the copies with
  `pnpm --filter @quintara/api run audit:check-copies`.
- Photographs live in their bucket (`MEDIA_S3_BUCKET`): turn on its versioning or replication, since database backups
  no longer contain them. Photographs stored in the database earlier move with `media:to-objects`.
- `MFA_ENCRYPTION_KEY`, `CALENDAR_SECRET` and `WHATSAPP_NUMBER_SECRET` must be backed up with the database: a backup
  without them cannot decrypt those columns.

## Capacity

The load test (`pnpm --filter @quintara/api load` against a staging database) gives a baseline: one API process
handled about 550 requests per second with a 95th percentile under 160 ms at 50 members at once, on 4 shared cores.
Run it against staging after each significant change and before launch.

**More than one API process.** Set `REDIS_URL` (a managed Redis 7, private network, with a password) so rate limits are
shared; otherwise each process counts on its own. The API stops cleanly on SIGTERM: it finishes the requests in flight
(up to 25 seconds) before exiting, so rolling deploys do not cut requests off. Health checks: `/health` for liveness,
`/ready` for readiness.

**Photographs and storage.** Staff add photographs in the console's **Photography** section, for experiences, partners
and services; the first photograph of each is its cover. The section also has a library for photographs kept for later.
The web and mobile apps show them with the item, so a photograph is only seen by people who can see what it shows.
Who manages which photographs:
- experiences: the Experiences and Content Managers;
- partners and services: whoever manages providers (the Concierge and Content Managers);
- the library: any of them.

Each upload keeps a master copy of up to 8000 px (4096 px by default) and up to six WebP copies for screens. A photograph
takes about 2 to 8 MB in all. Without `MEDIA_S3_*` the files are kept in the database: the Supabase free plan's 500 MB
then holds only about a hundred photographs. Before uploading in bulk, set up the bucket:
1. In Supabase, open Storage and create a private bucket, for example `quintara-media`.
2. Under Storage settings, S3 connection, create an access key.
3. On Render, set `MEDIA_S3_BUCKET`, `MEDIA_S3_REGION` (`eu-central-1`) and `MEDIA_S3_ENDPOINT` (the S3 endpoint
   shown there). Also set `MEDIA_S3_PATH_STYLE=true` and the two key variables.
4. Run `pnpm --filter @quintara/api media:to-objects` once, to move photographs already in the database.

## Monitoring

- Uptime checks on `/ready` (API) and the three web addresses.
- Error reporting: the API logs errors as JSON to standard output (Fastify's logger); send the host's logs to an
  error service (for example Sentry or the host's own). Request logs redact cookies, tokens and query values.
- With more than one API process, move the in-process rate limits to Redis (docs/SECURITY.md).
- **Admin console Overview of the whole house, and a redesign after the web app (6 December 2026, approved by Quintara):**
  - Commit `daed7e0`.
    - API: Render deploy `dep-dcaigitg1s2s73b89m20`. To roll back, redeploy `dep-dcaghbojo6nc73babucg`.
    - Admin: `dpl_F1FDnkk6zjv2XGn7Qqp6EXRKjhDw`. To roll back, promote `dpl_4G97JcbUYWmxpUoRZbNteWPH5EmT` in Vercel.
    - No migration. The web app is unchanged.
  - What changed:
    - The Overview now shows needs attention (with member opportunities to review, introductions, reports and
      failed payments) and a seven-day activity timeline.
    - It has cards for Business, the last 30 days, membership, the community, experiences, concierge, lifestyle,
      QÉRA, Maison, payments and content, each by role, counts only.
    - The console is restyled: a grouped menu, the web app's typography, a phone top bar. No page's behaviour changed.
  - Before the deploy:
    - Type checks.
    - Unit tests: API 253, client 8.
    - End-to-end: 37 of 37, including accessibility and every console page per role.
    - Reference screenshots: 8 of 8.
  - **Checked live:**
    - The API is ready, and the Overview refuses anyone signed out (401).
    - The console's sign-in page loads with the new stylesheet. No script errors.
- **Admin console redesigned to the approved mockup, with editing in a side panel (6 December 2026, approved by Quintara):**
  - Commit `20afdc0`.
    - API: Render deploy `dep-dcak4ugjo6nc73blresg`. To roll back, redeploy `dep-dcaigitg1s2s73b89m20`.
    - Admin: `dpl_dNFBBRc56CMu9sLxL1nBtRYvC2tJ`. To roll back, promote `dpl_F1FDnkk6zjv2XGn7Qqp6EXRKjhDw` in Vercel.
    - No migration. The web app is unchanged.
  - What changed:
    - The mockup's shell: a floating green sidebar (city, ⌘K search, groups with counts, QÉRA, you) and a top bar
      (search, look, attention, Create).
    - The mockup's Overview: greeting, figures, revenue by month, attention, coming up, QÉRA, then Business and the
      other parts.
    - Edits open in a side panel: experiences (photo cards), products, partners and privileges, services and
      packages, TV programmes and episodes, Business listings and updates.
    - The API adds the staff name, six months of revenue and photographs to the Overview, and photographs to the
      staff lists of experiences, partners and services.
  - Before the deploy:
    - Type checks.
    - Unit tests: API 253, client 8.
    - End-to-end: 37 of 37, after updating four steps to the new layout.
    - Accessibility passes in both looks.
  - **Checked live:**
    - The API is ready, and the Overview refuses anyone signed out (401).
    - The console's sign-in page loads with the new stylesheet (sidebar, panel, greeting and card styles present).
      No script errors.
