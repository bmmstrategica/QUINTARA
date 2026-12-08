# Quintara membership ecosystem

*Democratising access without compromising exclusivity.*

| Membership | Line |
|---|---|
| Quintara Access | Discover the ecosystem. |
| Quintara Plus | Elevate your everyday lifestyle. |
| Quintara Passport | Belong wherever life takes you. |
| Quintara Private Residency | Experience extraordinary living during your stay. |
| Quintara Private | Belong to something extraordinary. |

This document describes how the membership upgrade is built: what was kept, what was added, and what management decides before anything goes on sale.

## 1. What was kept

The private members' club is unchanged:
- Tiers, applications, the committee, approval with discounts, payment after approval, renewals with a saved card, the lapse grace period and Charter Members (`membership_tiers`, `members`, `membership_applications`, `membership.ts`, `renewals.ts`).
- Existing members, their prices and their agreements are untouched.
- Payment never admits anyone to Private.

**Private tiers:**
- Emerald, Platinum and Obsidian are added as club tiers, *inactive*.
- They become offerable on approval only when management puts the matching catalogue product on sale.
- Obsidian is by invitation only.

**Charter Members:**
- The designation is now also an honour in its own right (`charter_designations`), with a unique number (QC-0001…).
- Existing Charter Members were numbered in the order they joined.
- Their complimentary terms are preserved.
- Nobody is charged or converted without authorisation.

## 2. The catalogue (Membership Centre → Catalogue)

`membership_products` holds every package by city, with:
- price, currency and duration (or monthly or annual billing);
- lifestyle credits;
- admission (open, application, invitation or approval);
- group rules (couple ×1.6, family ×2.2, each additional adult ×0.6, up to 2 dependants);
- benefits;
- entitlements.

The brief's proposed terms are loaded **as drafts**:

| Package | Proposed |
|---|---|
| Plus | R499 a month, R4,990 a year |
| Passport Explorer, Voyager, Nomad, Resident, Seasonal | R750, R1,250, R1,950, R4,950, R8,950, with R100, R200, R350, R750 and R1,500 in credits |
| Private Residency, 14, 30, 90 or 180 days | R5,000, R8,500, R15,000, R22,500 (approval required) |
| Emerald, Platinum, Obsidian | R30,000, R50,000, R100,000 a year (application or invitation) |
| Corporate | Negotiated |

A package is sold only when all three of these hold:
1. Management (admin, CEO, executive admin) approves it.
2. Management puts it **on sale**.
3. Its sales channel is released under **Releases and features**:
   - `plus_sales`;
   - `passport_sales`;
   - `residency_sales`.

The new membership pages (`membership_catalogue`) are released to staff only at first, then members, then everyone. Until then the public keeps the current membership page.

Every edit is kept in `membership_product_versions` with who, when, why and the effective date. An edit by someone who cannot approve sends the package back to draft.

## 3. The entitlement engine (server-side)

`entitlementsFor(user, city)` decides, on every request, what the person may use. It combines:
- their memberships (their own, and any they hold as a partner, family member or corporate seat, matched by email);
- the club;
- Quintara Access;
- the Charter designation;
- administrative grants and withdrawals.

How it is enforced:
- **Inactive memberships give nothing.** Expired, suspended, unpaid or not-yet-started memberships contribute no entitlements.
- **Types supported:**
  - unlimited, allowance (per month or per stay), complimentary;
  - preferential, percentage, fixed;
  - priority, invitation, guest, pay-per-use;
  - city restrictions.
- **Allowances are consumed** with `useEntitlement`.
- **QÉRA follows the membership:**
  - Plus and Passport give QÉRA Plus.
  - Residency and Private give Elite.
  - Corporate gives Enterprise.

## 4. Passport, Plus and Residency

**Passport:**
1. Choose dates; QÉRA suggests a package. You can pick another.
2. Choose individual, couple or family.
3. See the quote: lines, discount and credits.
4. Pay through the existing gateway's hosted checkout (or a direct charge in development).
5. The membership is **scheduled** for its start date and becomes active on that day.
- Before the start date, QÉRA helps with preparation; the privileges begin on the start date.
- Passports never renew by themselves. Reminders go out 7 days before the end.
- **Extending** starts the new package when the current one ends.
- **Upgrading** to a longer package deducts what was paid and replaces the old package, so there is no double charge and no overlap.

**Plus:**
- Monthly or annual.
- Renews only if the member turns renewal on (a saved card is required).
- Cancelling keeps it active to the end of the term.
- Failed renewals are retried twice, then the membership ends.

**Private Residency:**
- Apply with your dates.
- The team reviews it (under review, interview, approved or declined).
- Payment opens only once approved.

**Expiry:**
- People return to **Quintara Access**.
- Their account, history and wallet are kept.

**Corporate:**
- Enquiry, then proposed, then active (management).
- Then seats: each employee gets their own membership and card, billed centrally (recorded, not charged here).

## 5. Lifestyle credits

Credits live in an append-only ledger (`credit_ledger`):
- **Issued** on activation (twice for a couple or family).
- **Promotional** credits come from campaigns.
- **Redeemed** by staff or by partners at the point of service, earliest-expiring first, never more than the balance.
- **Expired** automatically.
- **Reversed and adjusted** with a reason.

Credits are promotional: not cash, not transferable, not withdrawable. The wallet shows these terms.

## 6. Credentials and partners

**Membership cards** carry:
- name and photograph;
- credential number;
- category and tier;
- status and dates;
- a QR code.

**The QR code:**
- Holds a signed, daily-rotating token, with no personal details.
- Partners (Partner Portal → Members) scan it or paste the code.
- A scan shows only "valid", a first name and initial, the membership, its end date, the partner's applicable offers and the credit balance.
- The partner can then record an offer used (respecting usage limits) and credits taken.

**Partner offers:**
- Partners propose offers per membership category.
- Quintara approves them (Membership Centre → Corporate and partner offers).

**Wallets:** Apple Wallet and Google Wallet need issuer accounts and pass-signing certificates. The card data is ready for them.

## 7. Campaigns and distribution

**Campaigns:**
- Codes or automatic campaigns: percentage or fixed discounts, extra credits, extra days, upgrade credits.
- Scoped by category or package, dates and usage limits.
- They work only once approved; any change returns a campaign to draft.

**Distribution partners:**
- Hotels, agencies, relocation companies, coworking spaces, creators and others.
- Each has a code and a referral link (`/membership?ref=CODE`) and a fixed or percentage commission (management approval).
- Commission is recorded per sale and approved, then marked paid, on the statement.

**Fraud controls:**
- Codes are unique.
- Commissions are tied one-to-one to a paid membership.
- Payouts are approved by management.

**Conversion incentive** (Passport to annual Private):
- Up to 50% of the last Passport fee, within 30 days of it ending.
- It is a draft setting until management activates it.
- When active, the eligible amount shows on the person's record for the committee to apply as a discount.

## 8. Payments and finance

- **New payment purposes:** `membership_pass` (Passport and Residency) and `membership_subscription` (Plus).
- **Reliability:**
  - Each purchase has one idempotent payment.
  - Webhooks are verified as before.
  - Money arriving for a membership no longer waiting is refunded.
- **No stored cards:** Quintara never stores card details.
- **The ledger:** membership sales are posted automatically, and prepaid memberships are **deferred** and recognised over their months (Passport 90 and 180 days, Plus annual), alongside the club's fees.

## 9. The console (Membership)

| Page | What it shows |
|---|---|
| **Membership Centre** | Registered users, active and complimentary memberships, paying members, each category and tier, Passports and Residency, arrivals in the next 30 days, Charter, corporate, applications and approval rate, expiries, renewals, retention, cancellations, conversions, revenue, and the international picture by package (extensions, average length, conversion to annual, channels, countries) |
| **Catalogue and prices** | Editing, versions, approval and the conversion incentive |
| **Memberships and credits** | Search, the full record, credits, Charter, complimentary grants and Residency applications |
| **Campaigns and affiliates** | Campaigns, distribution partners and their statements |
| **Corporate and partner offers** | Company accounts and seats, and partner offers |
| **Revenue simulator** | Forecasts by line: price, volumes, renewal and churn, seasonality, discounts, credit redemption, commission and concierge cost. Clearly labelled as forecasts |

## 10. Outstanding

| Item | What it needs |
|---|---|
| Commercial approval | Management approves each price, credit, benefit, commission and incentive, then puts packages on sale and releases each channel |
| A live payment gateway | Production refuses payments until the real provider's adapter is configured, as for existing membership fees. International cards and currency display follow the provider |
| Apple and Google Wallet | Issuer accounts and certificates |
| Corporate invoicing | Recorded centrally; invoices are issued from the Finance centre |
| Multi-city | Every package, campaign and partner is per city. New cities get the catalogue as drafts in their own currency (prices to be set). Future cities are not shown until management opens them |
