-- Quintara Private: every member of the Club has the same privileges. Emerald, Platinum and Obsidian are now terms of
-- the same membership: 3 months (R10,000), 6 months (R17,000) and 12 months (R30,000), each by application and paid once
-- after approval. Products keep their ids; each change is versioned; the linked club tiers follow (price and term).
WITH terms(key, months, days, price, line, description) AS (VALUES
  ('private-emerald', 3, 91, 1000000, 'Three months in the Club.', 'Quintara Private for three months: every privilege of the Club.'),
  ('private-platinum', 6, 182, 1700000, 'Six months in the Club.', 'Quintara Private for six months: every privilege of the Club.'),
  ('private-obsidian', 12, 365, 3000000, 'A year in the Club.', 'Quintara Private for twelve months: every privilege of the Club.')
), unified AS (
  -- The shared privileges: those Platinum had (the fullest common set).
  SELECT p.market_id, p.entitlements FROM membership_products p WHERE p.key = 'private-platinum'
), changed AS (
  UPDATE membership_products p SET billing = 'prepaid', duration_days = t.days,
    price_minor = CASE WHEN m.currency_code = 'ZAR' THEN t.price ELSE p.price_minor END,
    admission = 'application', line = t.line, description = t.description,
    benefits = ARRAY['The private members’ community', 'Quintara Signature Experiences', 'Advanced QÉRA, Your Chief of Staff', 'Personal concierge and bespoke lifestyle coordination', 'Priority reservations and preferential partner privileges', 'Founder, investor and executive introductions', 'Guest privileges for two', 'Personalised travel arrangements and executive assistance', 'Private membership credentials', 'Future Quintara Estate privileges, subject to terms']::text[], entitlements = u.entitlements, version = p.version + 1, updated_at = now()
  FROM terms t, markets m, unified u
  WHERE p.key = t.key AND m.id = p.market_id AND u.market_id = p.market_id
  RETURNING p.*, t.months
), versions AS (
  INSERT INTO membership_product_versions (product_id, version, snapshot, status, note)
  SELECT c.id, c.version, to_jsonb(c) - 'months', c.status, 'Quintara Private restructured: one set of privileges; terms of 3, 6 and 12 months.' FROM changed c
  RETURNING product_id
)
UPDATE membership_tiers r SET price_minor = c.price_minor, billing_period = 'once', term_months = c.months, description = c.description, benefits = c.benefits
FROM changed c WHERE r.id = c.tier_id AND c.price_minor IS NOT NULL;
