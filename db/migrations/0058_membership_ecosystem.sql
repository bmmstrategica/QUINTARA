-- The Quintara membership ecosystem: a configurable catalogue (Access, Plus, Passport, Private Residency, Private tiers
-- and Corporate), the memberships people hold, lifestyle credits, credentials, campaigns, affiliates, corporate
-- accounts and partner offers. The existing club (membership_tiers, members, applications, renewals) is unchanged:
-- Private membership keeps its application and approval process, and Private tiers are linked to it.
--
-- Every proposed price arrives as a draft. Nothing here is on sale until management approves a product, makes it
-- active, and turns its sales release on.

CREATE TABLE membership_products (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  market_id      UUID NOT NULL REFERENCES markets(id),
  key            TEXT NOT NULL CHECK (key ~ '^[a-z0-9-]{2,60}$'),
  category       TEXT NOT NULL CHECK (category IN ('access', 'plus', 'passport', 'private_residency', 'private', 'corporate')),
  tier           TEXT CHECK (tier IS NULL OR tier IN ('emerald', 'platinum', 'obsidian')),
  name           TEXT NOT NULL CHECK (char_length(name) BETWEEN 2 AND 120),
  line           TEXT NOT NULL DEFAULT '',
  description    TEXT NOT NULL DEFAULT '',
  billing        TEXT NOT NULL CHECK (billing IN ('free', 'month', 'year', 'prepaid')),
  duration_days  INT CHECK (duration_days IS NULL OR duration_days BETWEEN 1 AND 3650),
  price_minor    BIGINT CHECK (price_minor IS NULL OR price_minor >= 0),
  currency_code  CHAR(3) NOT NULL REFERENCES currencies(code),
  credits_minor  BIGINT NOT NULL DEFAULT 0 CHECK (credits_minor >= 0),
  credit_days    INT NOT NULL DEFAULT 0 CHECK (credit_days >= 0),
  admission      TEXT NOT NULL DEFAULT 'open' CHECK (admission IN ('open', 'application', 'invitation', 'approval')),
  group_rules    JSONB,
  benefits       TEXT[] NOT NULL DEFAULT '{}',
  entitlements   JSONB NOT NULL DEFAULT '{}'::jsonb,
  status         TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'active', 'retired')),
  position       INT NOT NULL DEFAULT 0,
  version        INT NOT NULL DEFAULT 1,
  effective_from TIMESTAMPTZ,
  approved_by    UUID REFERENCES users(id) ON DELETE SET NULL,
  approved_at    TIMESTAMPTZ,
  tier_id        UUID REFERENCES membership_tiers(id) ON DELETE SET NULL,   -- Private: the club tier used on approval
  updated_by     UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (market_id, key),
  -- A paid product cannot be on sale without a price; Private products are never sold, only offered on approval.
  CHECK (status <> 'active' OR billing = 'free' OR price_minor IS NOT NULL)
);

-- Every change to commercial terms, kept: what it was, who changed it, and from when it applies.
CREATE TABLE membership_product_versions (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id     UUID NOT NULL REFERENCES membership_products(id) ON DELETE CASCADE,
  version        INT NOT NULL,
  snapshot       JSONB NOT NULL,
  status         TEXT NOT NULL,
  note           TEXT NOT NULL DEFAULT '',
  effective_from TIMESTAMPTZ,
  changed_by     UUID REFERENCES users(id) ON DELETE SET NULL,
  changed_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX membership_product_versions_p ON membership_product_versions (product_id, changed_at);

/* ---------- Memberships people hold ---------- */
CREATE TABLE memberships (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_id      UUID NOT NULL REFERENCES membership_products(id),
  market_id       UUID NOT NULL REFERENCES markets(id),
  status          TEXT NOT NULL CHECK (status IN ('registered', 'application_submitted', 'under_review', 'interview_scheduled', 'approved', 'awaiting_payment', 'scheduled', 'active', 'complimentary', 'expiring', 'expired', 'suspended', 'cancelled', 'rejected')),
  starts_at       TIMESTAMPTZ,
  ends_at         TIMESTAMPTZ,
  auto_renew      BOOLEAN NOT NULL DEFAULT false,      -- only ever true when the member turned it on themselves
  group_kind      TEXT NOT NULL DEFAULT 'individual' CHECK (group_kind IN ('individual', 'couple', 'family')),
  extra_adults    INT NOT NULL DEFAULT 0,
  price_minor     BIGINT NOT NULL DEFAULT 0 CHECK (price_minor >= 0),
  discount_minor  BIGINT NOT NULL DEFAULT 0 CHECK (discount_minor >= 0),
  carried_minor   BIGINT NOT NULL DEFAULT 0 CHECK (carried_minor >= 0),   -- paid on the membership it upgrades
  currency_code   CHAR(3) NOT NULL REFERENCES currencies(code),
  credential_no   TEXT NOT NULL UNIQUE,
  source          TEXT NOT NULL DEFAULT 'purchase' CHECK (source IN ('purchase', 'charter', 'admin', 'corporate', 'conversion', 'club')),
  destination     TEXT NOT NULL DEFAULT '',
  arrival_date    DATE,
  departure_date  DATE,
  extends_id      UUID REFERENCES memberships(id) ON DELETE SET NULL,
  upgrades_id     UUID REFERENCES memberships(id) ON DELETE SET NULL,
  campaign_id     UUID,
  affiliate_id    UUID,
  corporate_id    UUID,
  payment_id      UUID REFERENCES payments(id),
  renewal_attempts INT NOT NULL DEFAULT 0,
  next_renewal_at TIMESTAMPTZ,
  notice_sent     TEXT[] NOT NULL DEFAULT '{}',          -- reminders already sent for this term
  cancelled_at    TIMESTAMPTZ,
  note            TEXT NOT NULL DEFAULT '',
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (ends_at IS NULL OR starts_at IS NULL OR ends_at > starts_at)
);
CREATE INDEX memberships_user ON memberships (user_id, status);
CREATE INDEX memberships_due ON memberships (status, ends_at);

-- The people on a couple or family membership. Each signs in with their own account; the membership is theirs too
-- once they do, matched by email. Dependants need a parent's consent.
CREATE TABLE membership_holders (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  membership_id UUID NOT NULL REFERENCES memberships(id) ON DELETE CASCADE,
  email         TEXT NOT NULL,
  name          TEXT NOT NULL DEFAULT '',
  role          TEXT NOT NULL CHECK (role IN ('primary', 'partner', 'adult', 'dependant')),
  birth_year    INT,
  consent       BOOLEAN NOT NULL DEFAULT false,
  user_id       UUID REFERENCES users(id) ON DELETE SET NULL,
  credential_no TEXT NOT NULL UNIQUE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (membership_id, email),
  CHECK (role <> 'dependant' OR consent)
);
CREATE INDEX membership_holders_email ON membership_holders (lower(email));

CREATE TABLE membership_events (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  membership_id UUID NOT NULL REFERENCES memberships(id) ON DELETE CASCADE,
  kind          TEXT NOT NULL,
  note          TEXT NOT NULL DEFAULT '',
  actor_id      UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX membership_events_m ON membership_events (membership_id, created_at);

-- Administrative grants and limits on entitlements, per person, with an end date.
CREATE TABLE entitlement_overrides (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  key        TEXT NOT NULL,
  rule       JSONB,                                    -- NULL withdraws the entitlement
  expires_at TIMESTAMPTZ,
  note       TEXT NOT NULL DEFAULT '',
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE entitlement_usage (
  user_id  UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  key      TEXT NOT NULL,
  period   TEXT NOT NULL,                              -- '2026-12' for a month, or the membership id for a term
  used     INT NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, key, period)
);

/* ---------- The Charter Members designation: an honour, not a product ---------- */
CREATE TABLE charter_designations (
  user_id              UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  charter_no           TEXT NOT NULL UNIQUE,
  complimentary_until  TIMESTAMPTZ,
  privileges           TEXT[] NOT NULL DEFAULT '{}',
  note                 TEXT NOT NULL DEFAULT '',
  granted_by           UUID REFERENCES users(id) ON DELETE SET NULL,
  granted_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Existing Charter Members keep their status, numbered in the order they joined.
INSERT INTO charter_designations (user_id, charter_no, complimentary_until, granted_at)
SELECT m.user_id, 'QC-' || lpad((row_number() OVER (ORDER BY m.joined_at))::text, 4, '0'), m.term_ends_at, m.joined_at
  FROM members m JOIN membership_tiers t ON t.id = m.tier_id WHERE t.is_charter
ON CONFLICT DO NOTHING;

/* ---------- Lifestyle credits: an append-only ledger ---------- */
CREATE TABLE credit_ledger (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  membership_id UUID REFERENCES memberships(id) ON DELETE SET NULL,
  kind          TEXT NOT NULL CHECK (kind IN ('issue', 'promotion', 'partner', 'redeem', 'expire', 'reverse', 'adjust')),
  amount_minor  BIGINT NOT NULL CHECK (amount_minor <> 0),
  currency_code CHAR(3) NOT NULL REFERENCES currencies(code),
  expires_at    TIMESTAMPTZ,
  grant_id      UUID REFERENCES credit_ledger(id),     -- for a redemption or expiry: the grant it draws on
  partner_id    UUID REFERENCES partners(id) ON DELETE SET NULL,
  campaign_id   UUID,
  reference     TEXT NOT NULL DEFAULT '',
  note          TEXT NOT NULL DEFAULT '',
  reversed_id   UUID REFERENCES credit_ledger(id),
  created_by    UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((kind IN ('issue', 'promotion', 'partner') AND amount_minor > 0) OR (kind IN ('redeem', 'expire') AND amount_minor < 0) OR kind IN ('reverse', 'adjust'))
);
CREATE INDEX credit_ledger_user ON credit_ledger (user_id, created_at);
CREATE UNIQUE INDEX credit_ledger_issue_once ON credit_ledger (membership_id, kind) WHERE kind = 'issue';

/* ---------- Campaigns and promotional codes ---------- */
CREATE TABLE membership_campaigns (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  market_id      UUID NOT NULL REFERENCES markets(id),
  name           TEXT NOT NULL,
  code           TEXT UNIQUE,
  kind           TEXT NOT NULL CHECK (kind IN ('percent_off', 'fixed_off', 'extra_credits', 'extra_days', 'upgrade_credit')),
  value          NUMERIC NOT NULL CHECK (value >= 0),
  categories     TEXT[] NOT NULL DEFAULT '{}',
  product_keys   TEXT[] NOT NULL DEFAULT '{}',
  starts_at      TIMESTAMPTZ,
  ends_at        TIMESTAMPTZ,
  max_uses       INT,
  uses           INT NOT NULL DEFAULT 0,
  status         TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'active', 'retired')),
  partner_funded BOOLEAN NOT NULL DEFAULT false,
  affiliate_id   UUID,
  approved_by    UUID REFERENCES users(id) ON DELETE SET NULL,
  approved_at    TIMESTAMPTZ,
  created_by     UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (kind <> 'percent_off' OR value <= 100),
  CHECK (max_uses IS NULL OR uses <= max_uses)
);

/* ---------- Distribution partners and commissions ---------- */
CREATE TABLE membership_affiliates (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  market_id        UUID NOT NULL REFERENCES markets(id),
  name             TEXT NOT NULL,
  kind             TEXT NOT NULL,
  code             TEXT NOT NULL UNIQUE,
  email            TEXT NOT NULL DEFAULT '',
  commission_type  TEXT NOT NULL CHECK (commission_type IN ('percent', 'fixed')),
  commission_value NUMERIC NOT NULL CHECK (commission_value >= 0),
  status           TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'suspended')),
  created_by       UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE affiliate_commissions (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  affiliate_id    UUID NOT NULL REFERENCES membership_affiliates(id),
  membership_id   UUID NOT NULL UNIQUE REFERENCES memberships(id) ON DELETE CASCADE,
  sale_minor      BIGINT NOT NULL,
  commission_minor BIGINT NOT NULL,
  currency_code   CHAR(3) NOT NULL,
  status          TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'paid', 'void')),
  paid_at         TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE memberships ADD CONSTRAINT memberships_affiliate FOREIGN KEY (affiliate_id) REFERENCES membership_affiliates(id) ON DELETE SET NULL;
ALTER TABLE memberships ADD CONSTRAINT memberships_campaign FOREIGN KEY (campaign_id) REFERENCES membership_campaigns(id) ON DELETE SET NULL;

/* ---------- Corporate ---------- */
CREATE TABLE corporate_accounts (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  market_id     UUID NOT NULL REFERENCES markets(id),
  name          TEXT NOT NULL,
  contact_name  TEXT NOT NULL DEFAULT '',
  billing_email TEXT NOT NULL,
  product_id    UUID REFERENCES membership_products(id),
  seats         INT NOT NULL DEFAULT 0 CHECK (seats >= 0),
  price_minor   BIGINT CHECK (price_minor IS NULL OR price_minor >= 0),   -- negotiated, per seat
  admin_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  status        TEXT NOT NULL DEFAULT 'enquiry' CHECK (status IN ('enquiry', 'proposed', 'active', 'suspended', 'closed')),
  notes         TEXT NOT NULL DEFAULT '',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE corporate_seats (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id    UUID NOT NULL REFERENCES corporate_accounts(id) ON DELETE CASCADE,
  email         TEXT NOT NULL,
  name          TEXT NOT NULL DEFAULT '',
  membership_id UUID REFERENCES memberships(id) ON DELETE SET NULL,
  assigned_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (account_id, email)
);
ALTER TABLE memberships ADD CONSTRAINT memberships_corporate FOREIGN KEY (corporate_id) REFERENCES corporate_accounts(id) ON DELETE SET NULL;

/* ---------- Partner offers by membership category, and what was redeemed ---------- */
CREATE TABLE partner_member_offers (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id  UUID NOT NULL REFERENCES partners(id) ON DELETE CASCADE,
  title       TEXT NOT NULL,
  detail      TEXT NOT NULL DEFAULT '',
  categories  TEXT[] NOT NULL,
  benefit     TEXT NOT NULL CHECK (benefit IN ('percent', 'fixed', 'complimentary', 'preferential_rate')),
  value       NUMERIC,
  usage_limit INT,
  starts_at   TIMESTAMPTZ,
  ends_at     TIMESTAMPTZ,
  status      TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'paused', 'declined')),
  created_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE partner_redemptions (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id    UUID NOT NULL REFERENCES partners(id) ON DELETE CASCADE,
  offer_id      UUID REFERENCES partner_member_offers(id) ON DELETE SET NULL,
  user_id       UUID REFERENCES users(id) ON DELETE SET NULL,
  credit_id     UUID REFERENCES credit_ledger(id),
  amount_minor  BIGINT NOT NULL DEFAULT 0,
  reference     TEXT NOT NULL DEFAULT '',
  created_by    UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

/* ---------- Settings: the conversion incentive and the credential signing key ---------- */
CREATE TABLE membership_settings (
  id                     BOOLEAN PRIMARY KEY DEFAULT true CHECK (id),
  conversion_pct         INT NOT NULL DEFAULT 50 CHECK (conversion_pct BETWEEN 0 AND 100),
  conversion_days        INT NOT NULL DEFAULT 30 CHECK (conversion_days BETWEEN 0 AND 365),
  conversion_status      TEXT NOT NULL DEFAULT 'draft' CHECK (conversion_status IN ('draft', 'active')),
  credential_secret      TEXT NOT NULL DEFAULT md5(random()::text || clock_timestamp()::text) || md5(random()::text || gen_random_uuid()::text),
  updated_by             UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO membership_settings (id) VALUES (true);

-- Payments for the new memberships.
ALTER TABLE payments DROP CONSTRAINT payments_purpose_check;
ALTER TABLE payments ADD CONSTRAINT payments_purpose_check CHECK (purpose IN ('membership', 'membership_renewal', 'membership_pass', 'membership_subscription', 'experience', 'boutique', 'concierge', 'deposit', 'partner_service'));
ALTER TABLE payments ADD COLUMN membership_id UUID REFERENCES memberships(id) ON DELETE SET NULL;

-- Releases: each sales channel on its own switch, all off until management decides.
INSERT INTO qera_features (key, enabled, audience, note) VALUES
  ('membership_catalogue', true, 'staff', 'The new membership pages (Plus, Passport, Private Residency, Private tiers, Corporate). Only active products are ever shown with a price.'),
  ('plus_sales', false, 'staff', 'Selling Quintara Plus subscriptions'),
  ('passport_sales', false, 'staff', 'Selling Quintara Passport'),
  ('residency_sales', false, 'staff', 'Private Residency payments after approval'),
  ('lifestyle_credits', true, 'everyone', 'Lifestyle credit wallet'),
  ('affiliates', false, 'staff', 'Distribution partners, referral links and commissions')
ON CONFLICT (key) DO NOTHING;
