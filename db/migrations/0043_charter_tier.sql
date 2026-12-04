-- Quintara Charter Members: a tier only the Quintara team can assign, when approving an application. It carries no
-- fee: the applicant is admitted at once, for the term of the plan they applied for, with that plan's fee waived.
-- Applicants never see it: it has no residency or term, so it is never offered as a plan on the application.
ALTER TABLE membership_tiers ADD COLUMN is_charter BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE membership_tiers ADD CONSTRAINT membership_tiers_charter_free CHECK (NOT is_charter OR (price_minor = 0 AND residency IS NULL AND term_months IS NULL));
CREATE UNIQUE INDEX membership_tiers_one_charter ON membership_tiers (market_id) WHERE is_charter;

-- When the waived term ends, the membership renews onto the plan the member applied for (a paid plan).
ALTER TABLE members ADD COLUMN renewal_tier_id UUID REFERENCES membership_tiers(id);

-- Every market has the charter tier. New markets get it when they are created.
INSERT INTO membership_tiers (market_id, name, price_minor, currency_code, billing_period, is_charter)
SELECT m.id, 'Quintara Charter Members', 0, m.currency_code, 'none', true FROM markets m
ON CONFLICT (market_id, name) DO NOTHING;
