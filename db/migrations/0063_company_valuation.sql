-- Company valuation: the Finance Centre's valuation model. Additive only: nothing existing changes shape.
--
--  - fin_valuation_scenarios: management's assumptions for the bear, base and bull cases (the model's presets fill any
--    assumption not saved here).
--  - fin_valuation_assumption_log: every change to an assumption, who made it, the value before and after, and why.
--  - fin_valuation_snapshots: a valuation frozen at a moment, with its baseline, assumptions and result, prepared by one
--    person and approved by another; an independent valuation can be recorded against it, kept apart from the estimate.

CREATE TABLE fin_valuation_scenarios (
  key          TEXT PRIMARY KEY CHECK (key IN ('bear', 'base', 'bull')),
  assumptions  JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_by   UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE fin_valuation_assumption_log (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  scenario     TEXT NOT NULL CHECK (scenario IN ('bear', 'base', 'bull')),
  field        TEXT NOT NULL,
  before_value JSONB,
  after_value  JSONB,
  reason       TEXT NOT NULL DEFAULT '',
  changed_by   UUID REFERENCES users(id) ON DELETE SET NULL,
  changed_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX fin_valuation_assumption_log_at_idx ON fin_valuation_assumption_log (changed_at DESC);

CREATE TABLE fin_valuation_snapshots (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  label            TEXT NOT NULL CHECK (char_length(label) BETWEEN 2 AND 160),
  purpose          TEXT NOT NULL DEFAULT 'board' CHECK (purpose IN ('board', 'fundraising', 'investor', 'strategy', 'other')),
  scenario         TEXT NOT NULL CHECK (scenario IN ('bear', 'base', 'bull', 'custom')),
  data_source      TEXT NOT NULL CHECK (data_source IN ('actual', 'illustrative')),
  baseline         JSONB NOT NULL,
  assumptions      JSONB NOT NULL,
  result           JSONB NOT NULL,
  enterprise_value NUMERIC(20, 2) NOT NULL,
  equity_value     NUMERIC(20, 2) NOT NULL,
  value_low        NUMERIC(20, 2) NOT NULL,
  value_high       NUMERIC(20, 2) NOT NULL,
  price_per_share  NUMERIC(20, 6) NOT NULL DEFAULT 0,
  health_score     INT NOT NULL DEFAULT 0,
  sha256           TEXT NOT NULL,
  status           TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'submitted', 'approved', 'returned', 'superseded')),
  note             TEXT NOT NULL DEFAULT '',
  prepared_by      UUID REFERENCES users(id) ON DELETE SET NULL,
  submitted_at     TIMESTAMPTZ,
  approved_by      UUID REFERENCES users(id) ON DELETE SET NULL,
  approved_at      TIMESTAMPTZ,
  decision_note    TEXT,
  -- An independent valuation, kept apart from the model's estimate.
  verified_value   NUMERIC(20, 2),
  verified_by_firm TEXT,
  verified_on      DATE,
  verified_note    TEXT,
  verified_recorded_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX fin_valuation_snapshots_at_idx ON fin_valuation_snapshots (created_at DESC);
