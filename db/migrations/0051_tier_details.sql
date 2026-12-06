-- Quintara, migration 0051: what a membership tier is and what it includes, shown on the tier cards in the console.
ALTER TABLE membership_tiers ADD COLUMN description TEXT NOT NULL DEFAULT '';
ALTER TABLE membership_tiers ADD COLUMN benefits TEXT[] NOT NULL DEFAULT '{}';
