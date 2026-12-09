# QÉRA Social Studio

Social media management and publishing inside QÉRA. QÉRA, as Chief of Staff, plans content, writes it in each brand's voice, schedules it, asks for approval and publishes. All of this goes through each platform's official API with OAuth. Pinterest also feeds event mood boards.

- Web: `/qera/social` (dashboard, calendar, create, scheduled, approvals, library, accounts, analytics, brands and autonomy, campaigns, mood boards, activity).
- Mobile: the `Social Studio` screen, reached from QÉRA (ask QÉRA, approve, publish, emergency pause).
- Admin Console: `QÉRA → Social Studio` (`/qera/social`), which shows aggregates only.
- API: `/v1/qera/social/*` for people, `/v1/social/m/:token` for platforms fetching media, `/admin/v1/social/*` for staff.
- Code: `packages/domain/src/social.ts`, `apps/api/src/social/*`, migration `0064_qera_social_studio.sql`.

## Principles enforced in code

- **Official APIs and OAuth only.** There are no passwords, no unofficial APIs and no browser automation. Tokens are sealed with AES-256-GCM (`SOCIAL_TOKEN_KEY`) and never returned to any client.
- **Published means confirmed.** A post counts as published only when the platform confirms it. Instagram and TikTok go through `processing` and a status check first. If a publish attempt is interrupted, it becomes `needs_action` and is never retried automatically, so nothing is posted twice. A unique idempotency key and the platform's external id add a second guard.
- **Retries.** Temporary errors (429, 5xx) back off exponentially, with up to 5 attempts. Permanent errors (rejected content, expired access) stop and ask the person to act.
- **Autonomy levels.**
  - Level 1 (Assisted): QÉRA prepares, and the person approves and presses Publish.
  - Level 2 (Approved scheduling): approved posts publish at their scheduled time.
  - Level 3 (Autonomous, QÉRA Executive): QÉRA publishes within an explicit scope (pillars, accounts, maximum per day and per week, end date), with recorded consent.
  - Sensitive subjects (politics, finance, health, legal, crises, offers) always wait for a person.
- **Emergency pause.** Stops everything at once. Due posts are held, never lost.
- **Brands are kept apart.** One brand's content is never published to another brand's accounts. Corporate brands can invite editors, approvers and viewers.
- **Analytics.** Measured platform figures are kept apart from QÉRA's estimates and recommendations, which are labelled as such. Sandbox figures are never mixed with measured ones.
- **Admin privacy.** Staff see counts, health, cost, errors and entitlements. They never see tokens, captions, media or unpublished content.
- **No prices.** Plan entitlements are limits only (accounts, brands, monthly publications, QÉRA-prepared posts, storage, advanced analytics, Level 3, team). Prices stay with the QÉRA plans and need management approval.

## Sandbox

While a platform's app is awaiting approval, people (and testers) can connect a **sandbox** account. This is clearly labelled everywhere ("Sandbox: simulated, never published"). A sandbox account goes through the full flow (approval, scheduling, publishing, analytics), but nothing reaches the platform. The `social_sandbox` capability switches it off.

## Platform dependencies (what each platform requires before going live)

| Platform | API | Requirement before members can connect |
|---|---|---|
| Instagram | Instagram API with Instagram Login (content publishing) | Professional (Business or Creator) accounts only. Meta App Review with Advanced Access, and Business Verification. Media must be at a public URL (served by `/v1/social/m/:token`). Limited number of published posts per 24 hours. |
| Facebook | Pages API | Pages only, not personal profiles. App Review, Advanced Access, Business Verification. |
| LinkedIn | Posts API (versioned REST) | Personal profiles: "Share on LinkedIn" (self-serve). Company Pages: Community Management API approval (`w_organization_social`). Tokens last about 60 days. |
| X | API v2, OAuth 2.0 with PKCE | Developer account and app. Writing is billed per use. |
| TikTok | Content Posting API | App review for `video.publish`, then the audit. Until audited, posts are private (SELF_ONLY) and the number of users per day is limited. Video only, from a verified domain or by upload. |
| YouTube | YouTube Data API v3 (`videos.insert`, resumable upload), Google OAuth 2.0 with PKCE | A Google Cloud project with the YouTube Data API enabled and an OAuth consent screen; Google verification of the `youtube.upload` scope before people outside the test users can connect. Until the project passes YouTube's API compliance audit, uploads are locked to private. Each upload costs 1,600 of the default 10,000 daily quota units (about six uploads a day across all members) until more quota is granted. Video only; published once YouTube has processed it. |
| Pinterest | API v5 | Developer app. Trial access creates sandbox boards and pins visible only to the owner. Standard access (review) is needed for public boards. Mood boards read the person's boards and pins (`boards:read`, `pins:read`) and can save a secret board (`boards:write`, `pins:write`). |

## Configuration (API server)

| Variable | Purpose |
|---|---|
| `SOCIAL_TOKEN_KEY` | At least 32 characters. Seals the access tokens. Falls back to `CALENDAR_SECRET`. |
| `INSTAGRAM_APP_ID`, `INSTAGRAM_APP_SECRET` | Instagram Login app |
| `META_APP_ID`, `META_APP_SECRET` | Facebook Pages |
| `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET` | LinkedIn |
| `X_CLIENT_ID`, `X_CLIENT_SECRET` | X |
| `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET` | TikTok |
| `YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET` | YouTube (Google OAuth client; falls back to `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`) |
| `PINTEREST_APP_ID`, `PINTEREST_APP_SECRET` | Pinterest |
| `META_GRAPH_VERSION`, `LINKEDIN_VERSION`, `PINTEREST_API_BASE` | Optional API version overrides. `PINTEREST_API_BASE` can point at `https://api-sandbox.pinterest.com/v5` during trial access. |

Each platform's redirect URI is `${API_URL}/v1/qera/social/oauth/<platform>/callback`. It must be registered in the platform's developer console.

A platform with no credentials shows "Awaiting approval" and can only be used in sandbox.

## Capabilities (feature manager)

- `social_studio` (beta at launch).
- One per platform: `social_instagram`, `social_tiktok`, `social_linkedin`, `social_x`, `social_facebook`, `social_youtube`, `social_pinterest`.
- `social_autonomous`, `social_proactive` and `social_sandbox`.
- `social_media_generation` is off: image and video generation is not part of this release.

All of these can be changed in the Admin Console. Switching one off hides and refuses it at once, and deletes nothing.

## Phases

1. **Now.** Studio, brands, approvals, scheduling, sandbox on every platform, live connectors ready (each one starts working when its app is approved), analytics, reports (PDF and Excel), mood boards, Admin Console.
2. **After platform approvals.** Live Instagram, Facebook and LinkedIn, then TikTok after its audit. Measured metrics are synced daily.
3. **Later.** Image and video generation, comment and inbox management, paid promotion (each needs further platform approvals).
