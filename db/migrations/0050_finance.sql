-- Quintara, migration 0050: the Finance & Financial Intelligence Centre.
--
-- A double-entry general ledger. Every figure the centre shows is computed from posted journal lines, and journals
-- come from genuine records: payments, refunds, QÉRA's model costs, bank statements, bills and invoices, payroll and
-- journals entered by staff. Nothing here is a stored total that could drift from the ledger.
--
-- Rules the database itself enforces (they hold against the API too):
--  - A journal posts only if its debits equal its credits, into a period that is open.
--  - A posted journal and its lines can never be changed or deleted: a mistake is put right by a reversing journal.
--  - Posted journals form a hash chain, so any change made around the API shows up when the chain is checked.
--  - A locked period stays locked. An approved report keeps its figures; its status only moves forward.

-- Finance roles for the admin console (what each may do is in the domain package).
INSERT INTO roles (key, is_staff) VALUES
  ('board', true), ('ceo', true), ('cfo', true), ('accountant', true), ('auditor', true), ('shareholder', true);
DROP INDEX IF EXISTS user_roles_one_staff_role_idx;
CREATE UNIQUE INDEX user_roles_one_staff_role_idx ON user_roles (user_id)
  WHERE role_key IN ('admin', 'executive_admin', 'membership', 'experiences', 'concierge', 'finance', 'content', 'support',
                     'board', 'ceo', 'cfo', 'accountant', 'auditor', 'shareholder');

-- The companies Quintara reports for. One to start; more for other countries, consolidated in rand.
CREATE TABLE fin_entities (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code               TEXT NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9]{2,8}$'),
  name               TEXT NOT NULL,
  legal_name         TEXT,
  registration_no    TEXT,
  tax_no             TEXT,
  vat_no             TEXT,
  vat_registered     BOOLEAN NOT NULL DEFAULT false,
  vat_rate_bp        INT NOT NULL DEFAULT 1500 CHECK (vat_rate_bp BETWEEN 0 AND 5000),
  cit_rate_bp        INT NOT NULL DEFAULT 2700 CHECK (cit_rate_bp BETWEEN 0 AND 5000),
  functional_currency CHAR(3) NOT NULL DEFAULT 'ZAR',
  framework          TEXT NOT NULL DEFAULT 'IFRS for SMEs' CHECK (framework IN ('IFRS', 'IFRS for SMEs')),
  year_end_month     INT NOT NULL DEFAULT 2 CHECK (year_end_month BETWEEN 1 AND 12),
  is_active          BOOLEAN NOT NULL DEFAULT true,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO fin_entities (code, name) VALUES ('QZA', 'Quintara South Africa');

-- Which company books a city's takings. A city with no row books to the first company.
CREATE TABLE fin_entity_markets (
  market_id UUID PRIMARY KEY REFERENCES markets(id),
  entity_id UUID NOT NULL REFERENCES fin_entities(id)
);

-- Exchange rates into rand, as published (SARB or the bank's). A foreign amount is converted at the rate on or before its date.
CREATE TABLE fin_fx_rates (
  currency   CHAR(3) NOT NULL,
  rate_date  DATE NOT NULL,
  rate       NUMERIC(18, 8) NOT NULL CHECK (rate > 0),
  source     TEXT,
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (currency, rate_date)
);

-- The chart of accounts, shared by every company so the group consolidates line by line.
CREATE TABLE fin_accounts (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code            TEXT NOT NULL UNIQUE CHECK (code ~ '^[0-9]{4}$'),
  name            TEXT NOT NULL,
  type            TEXT NOT NULL CHECK (type IN ('asset', 'liability', 'equity', 'revenue', 'expense')),
  subtype         TEXT NOT NULL,
  division        TEXT CHECK (division IN ('membership', 'experiences', 'boutique', 'qera', 'concierge', 'partnerships', 'corporate')),
  cash_flow       TEXT CHECK (cash_flow IN ('cash', 'operating', 'investing', 'financing')),
  is_system       BOOLEAN NOT NULL DEFAULT false,
  is_intercompany BOOLEAN NOT NULL DEFAULT false,
  tax_deductible  BOOLEAN NOT NULL DEFAULT true,
  is_active       BOOLEAN NOT NULL DEFAULT true,
  description     TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO fin_accounts (code, name, type, subtype, division, cash_flow, is_system, is_intercompany, tax_deductible) VALUES
  ('1000', 'Bank: current account', 'asset', 'cash', NULL, 'cash', true, false, true),
  ('1010', 'Bank: call account', 'asset', 'cash', NULL, 'cash', false, false, true),
  ('1050', 'Petty cash', 'asset', 'cash', NULL, 'cash', false, false, true),
  ('1100', 'Payment gateway clearing', 'asset', 'cash', NULL, 'cash', true, false, true),
  ('1200', 'Trade receivables', 'asset', 'receivable', NULL, 'operating', true, false, true),
  ('1210', 'Prepayments and other receivables', 'asset', 'current_asset', NULL, 'operating', false, false, true),
  ('1250', 'VAT input tax', 'asset', 'tax', NULL, 'operating', true, false, true),
  ('1300', 'Inventory: Maison Quintara', 'asset', 'inventory', 'boutique', 'operating', false, false, true),
  ('1500', 'Property, plant and equipment', 'asset', 'fixed_asset', NULL, 'investing', false, false, true),
  ('1510', 'Accumulated depreciation', 'asset', 'accumulated_depreciation', NULL, 'operating', false, false, true),
  ('1600', 'Intangible assets and software', 'asset', 'fixed_asset', NULL, 'investing', false, false, true),
  ('1610', 'Accumulated amortisation', 'asset', 'accumulated_depreciation', NULL, 'operating', false, false, true),
  ('1900', 'Intercompany receivable', 'asset', 'current_asset', NULL, 'operating', false, true, true),
  ('2000', 'Trade payables', 'liability', 'payable', NULL, 'operating', true, false, true),
  ('2100', 'Accrued expenses', 'liability', 'current_liability', NULL, 'operating', true, false, true),
  ('2200', 'VAT output tax', 'liability', 'tax', NULL, 'operating', true, false, true),
  ('2210', 'VAT control (SARS)', 'liability', 'tax', NULL, 'operating', true, false, true),
  ('2250', 'PAYE payable', 'liability', 'payroll', NULL, 'operating', true, false, true),
  ('2260', 'UIF payable', 'liability', 'payroll', NULL, 'operating', true, false, true),
  ('2270', 'SDL payable', 'liability', 'payroll', NULL, 'operating', true, false, true),
  ('2280', 'Income tax payable', 'liability', 'tax', NULL, 'operating', true, false, true),
  ('2300', 'Deferred revenue: memberships', 'liability', 'deferred_revenue', 'membership', 'operating', true, false, true),
  ('2310', 'Deferred revenue: experiences', 'liability', 'deferred_revenue', 'experiences', 'operating', true, false, true),
  ('2400', 'Member deposits held', 'liability', 'current_liability', NULL, 'operating', true, false, true),
  ('2500', 'Salaries payable', 'liability', 'payroll', NULL, 'operating', true, false, true),
  ('2600', 'Shareholder loans', 'liability', 'borrowing', NULL, 'financing', false, false, true),
  ('2700', 'Borrowings', 'liability', 'borrowing', NULL, 'financing', false, false, true),
  ('2900', 'Intercompany payable', 'liability', 'current_liability', NULL, 'operating', false, true, true),
  ('3000', 'Share capital', 'equity', 'share_capital', NULL, 'financing', true, false, true),
  ('3100', 'Share premium', 'equity', 'share_premium', NULL, 'financing', true, false, true),
  ('3200', 'Retained earnings', 'equity', 'retained_earnings', NULL, NULL, true, false, true),
  ('3300', 'Dividends declared', 'equity', 'dividends', NULL, 'financing', false, false, true),
  ('3400', 'Foreign currency translation reserve', 'equity', 'reserve', NULL, 'operating', false, false, true),
  ('3900', 'Opening balance equity', 'equity', 'reserve', NULL, 'financing', true, false, true),
  ('4000', 'Membership subscriptions', 'revenue', 'operating_revenue', 'membership', NULL, true, false, true),
  ('4100', 'Experiences', 'revenue', 'operating_revenue', 'experiences', NULL, true, false, true),
  ('4200', 'Maison Quintara sales', 'revenue', 'operating_revenue', 'boutique', NULL, true, false, true),
  ('4300', 'QÉRA services', 'revenue', 'operating_revenue', 'qera', NULL, false, false, true),
  ('4400', 'Concierge fees', 'revenue', 'operating_revenue', 'concierge', NULL, true, false, true),
  ('4500', 'Partner services', 'revenue', 'operating_revenue', 'partnerships', NULL, true, false, true),
  ('4600', 'Partnerships and sponsorship', 'revenue', 'operating_revenue', 'partnerships', NULL, false, false, true),
  ('4700', 'Commissions earned', 'revenue', 'operating_revenue', 'partnerships', NULL, false, false, true),
  ('4900', 'Refunds and discounts', 'revenue', 'contra_revenue', NULL, NULL, true, false, true),
  ('4950', 'Other income', 'revenue', 'other_income', 'corporate', NULL, false, false, true),
  ('4960', 'Interest received', 'revenue', 'finance_income', 'corporate', NULL, false, false, true),
  ('5000', 'Experience direct costs', 'expense', 'cost_of_sales', 'experiences', NULL, false, false, true),
  ('5100', 'Maison cost of goods sold', 'expense', 'cost_of_sales', 'boutique', NULL, false, false, true),
  ('5200', 'Concierge fulfilment costs', 'expense', 'cost_of_sales', 'concierge', NULL, false, false, true),
  ('5300', 'Partner service costs', 'expense', 'cost_of_sales', 'partnerships', NULL, false, false, true),
  ('5400', 'Payment processing fees', 'expense', 'cost_of_sales', 'corporate', NULL, true, false, true),
  ('6000', 'Salaries and wages', 'expense', 'opex_people', 'corporate', NULL, true, false, true),
  ('6010', 'Employer contributions (UIF, SDL)', 'expense', 'opex_people', 'corporate', NULL, true, false, true),
  ('6100', 'Marketing and advertising', 'expense', 'opex_marketing', 'corporate', NULL, false, false, true),
  ('6150', 'Member acquisition and launch events', 'expense', 'opex_marketing', 'membership', NULL, false, false, true),
  ('6200', 'Technology and software', 'expense', 'opex_technology', 'corporate', NULL, false, false, true),
  ('6300', 'QÉRA AI model costs', 'expense', 'opex_technology', 'qera', NULL, true, false, true),
  ('6400', 'Rent and premises', 'expense', 'opex_premises', 'corporate', NULL, false, false, true),
  ('6500', 'Professional fees', 'expense', 'opex_admin', 'corporate', NULL, false, false, true),
  ('6600', 'Travel and entertainment', 'expense', 'opex_admin', 'corporate', NULL, false, false, false),
  ('6700', 'Insurance', 'expense', 'opex_admin', 'corporate', NULL, false, false, true),
  ('6800', 'Bank charges', 'expense', 'opex_admin', 'corporate', NULL, false, false, true),
  ('6900', 'General and administrative', 'expense', 'opex_admin', 'corporate', NULL, false, false, true),
  ('7000', 'Depreciation and amortisation', 'expense', 'depreciation', 'corporate', NULL, false, false, true),
  ('7100', 'Interest paid', 'expense', 'finance_cost', 'corporate', NULL, false, false, true),
  ('7200', 'Foreign exchange (gains) and losses', 'expense', 'finance_cost', 'corporate', NULL, false, false, true),
  ('8000', 'Income tax expense', 'expense', 'income_tax', 'corporate', NULL, true, false, false);

-- Accounting periods (a month each), per company. No row: open.
CREATE TABLE fin_periods (
  entity_id UUID NOT NULL REFERENCES fin_entities(id),
  period    CHAR(7) NOT NULL CHECK (period ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  status    TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed', 'locked')),
  changed_by UUID REFERENCES users(id),
  changed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  note      TEXT,
  PRIMARY KEY (entity_id, period)
);

CREATE FUNCTION fin_period_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'An accounting period cannot be deleted'; END IF;
  IF OLD.status = 'locked' THEN RAISE EXCEPTION 'Period % is locked and cannot be reopened', OLD.period; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER fin_periods_guard BEFORE UPDATE OR DELETE ON fin_periods FOR EACH ROW EXECUTE FUNCTION fin_period_guard();

CREATE SEQUENCE fin_journal_seq;

CREATE TABLE fin_journals (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_id     UUID NOT NULL REFERENCES fin_entities(id),
  number        TEXT,
  date          DATE NOT NULL,
  period        CHAR(7) NOT NULL,
  description   TEXT NOT NULL,
  -- Where it came from. Automatic journals carry the record they were made from, so they are made once only.
  source        TEXT NOT NULL CHECK (source IN ('payment', 'refund', 'recognition', 'qera_cost', 'bank', 'invoice', 'invoice_payment', 'payroll', 'equity', 'manual', 'reversal', 'opening', 'tax')),
  source_ref    TEXT,
  -- The record the journal belongs to (a payment, say), for following one record through the ledger.
  source_key    TEXT,
  status        TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'submitted', 'posted', 'rejected')),
  reverses_id   UUID UNIQUE REFERENCES fin_journals(id),
  created_by    UUID REFERENCES users(id),
  submitted_by  UUID REFERENCES users(id),
  approved_by   UUID REFERENCES users(id),
  rejected_reason TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  posted_at     TIMESTAMPTZ,
  seq           BIGINT UNIQUE,
  prev_hash     TEXT,
  hash          TEXT
);
CREATE UNIQUE INDEX fin_journals_source_idx ON fin_journals (source, source_ref) WHERE source_ref IS NOT NULL;
CREATE INDEX fin_journals_key_idx ON fin_journals (source_key) WHERE source_key IS NOT NULL;
CREATE INDEX fin_journals_date_idx ON fin_journals (entity_id, date) WHERE status = 'posted';
CREATE INDEX fin_journals_status_idx ON fin_journals (status, created_at DESC);

CREATE TABLE fin_lines (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  journal_id  UUID NOT NULL REFERENCES fin_journals(id) ON DELETE CASCADE,
  line_no     INT NOT NULL,
  account_id  UUID NOT NULL REFERENCES fin_accounts(id),
  division    TEXT NOT NULL DEFAULT 'corporate' CHECK (division IN ('membership', 'experiences', 'boutique', 'qera', 'concierge', 'partnerships', 'corporate')),
  description TEXT,
  -- In rand (the group's presentation currency), in cents. One side only.
  debit_minor  BIGINT NOT NULL DEFAULT 0 CHECK (debit_minor >= 0),
  credit_minor BIGINT NOT NULL DEFAULT 0 CHECK (credit_minor >= 0),
  -- As transacted, when that was another currency.
  currency     CHAR(3) NOT NULL DEFAULT 'ZAR',
  txn_minor    BIGINT,
  fx_rate      NUMERIC(18, 8),
  tax_code     TEXT CHECK (tax_code IN ('std', 'zero', 'exempt', 'out_of_scope')),
  counterparty TEXT,
  CHECK ((debit_minor = 0) <> (credit_minor = 0)),
  UNIQUE (journal_id, line_no)
);
CREATE INDEX fin_lines_account_idx ON fin_lines (account_id);

-- A journal is posted once: balanced, into an open period, chained to the one before. After that it is fixed.
CREATE FUNCTION fin_journal_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  dr BIGINT; cr BIGINT; n INT; per TEXT; last TEXT; body TEXT;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status = 'posted' THEN RAISE EXCEPTION 'A posted journal cannot be deleted: reverse it'; END IF;
    RETURN OLD;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.status = 'posted' THEN RAISE EXCEPTION 'A journal is inserted as a draft and posted once its lines are in'; END IF;
    NEW.period := to_char(NEW.date, 'YYYY-MM');
    RETURN NEW;
  END IF;
  IF OLD.status = 'posted' THEN RAISE EXCEPTION 'A posted journal cannot be changed: reverse it'; END IF;
  NEW.period := to_char(NEW.date, 'YYYY-MM');
  IF NEW.status = 'posted' THEN
    SELECT COALESCE(sum(debit_minor), 0), COALESCE(sum(credit_minor), 0), count(*) INTO dr, cr, n FROM fin_lines WHERE journal_id = NEW.id;
    IF n < 2 OR dr <> cr OR dr = 0 THEN RAISE EXCEPTION 'Journal does not balance (debits %, credits %)', dr, cr; END IF;
    SELECT status INTO per FROM fin_periods WHERE entity_id = NEW.entity_id AND period = NEW.period;
    IF per IN ('closed', 'locked') THEN RAISE EXCEPTION 'Period % is %: nothing can be posted into it', NEW.period, per; END IF;
    PERFORM pg_advisory_xact_lock(hashtext('fin_journals'));
    NEW.seq := nextval('fin_journal_seq');
    NEW.number := 'J' || lpad(NEW.seq::text, 6, '0');
    NEW.posted_at := date_trunc('milliseconds', now());
    SELECT hash INTO last FROM fin_journals WHERE seq IS NOT NULL ORDER BY seq DESC LIMIT 1;
    NEW.prev_hash := COALESCE(last, '');
    SELECT string_agg(concat_ws(':', l.line_no, a.code, l.division, l.debit_minor, l.credit_minor, l.currency, COALESCE(l.txn_minor::text, '')), ';' ORDER BY l.line_no)
      INTO body FROM fin_lines l JOIN fin_accounts a ON a.id = l.account_id WHERE l.journal_id = NEW.id;
    NEW.hash := encode(sha256(convert_to(concat_ws('|', NEW.prev_hash, NEW.seq, NEW.entity_id, NEW.date, NEW.description, NEW.source, COALESCE(NEW.source_ref, ''), COALESCE(NEW.reverses_id::text, ''), body), 'UTF8')), 'hex');
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER fin_journals_guard BEFORE INSERT OR UPDATE OR DELETE ON fin_journals FOR EACH ROW EXECUTE FUNCTION fin_journal_guard();

CREATE FUNCTION fin_line_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE st TEXT;
BEGIN
  SELECT status INTO st FROM fin_journals WHERE id = COALESCE(NEW.journal_id, OLD.journal_id);
  IF st = 'posted' THEN RAISE EXCEPTION 'The lines of a posted journal cannot be changed'; END IF;
  IF TG_OP = 'UPDATE' AND OLD.journal_id <> NEW.journal_id THEN
    SELECT status INTO st FROM fin_journals WHERE id = OLD.journal_id;
    IF st = 'posted' THEN RAISE EXCEPTION 'The lines of a posted journal cannot be changed'; END IF;
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$;
CREATE TRIGGER fin_lines_guard BEFORE INSERT OR UPDATE OR DELETE ON fin_lines FOR EACH ROW EXECUTE FUNCTION fin_line_guard();

-- Bank and card-gateway accounts, and the lines of their statements (imported, or fed by the provider).
CREATE TABLE fin_bank_accounts (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_id     UUID NOT NULL REFERENCES fin_entities(id),
  name          TEXT NOT NULL,
  institution   TEXT,
  account_mask  TEXT,
  currency      CHAR(3) NOT NULL DEFAULT 'ZAR',
  kind          TEXT NOT NULL DEFAULT 'bank' CHECK (kind IN ('bank', 'gateway', 'card', 'cash')),
  gl_account_id UUID NOT NULL REFERENCES fin_accounts(id),
  is_active     BOOLEAN NOT NULL DEFAULT true,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO fin_bank_accounts (entity_id, name, kind, gl_account_id)
  SELECT e.id, 'Payment gateway (card payments)', 'gateway', a.id FROM fin_entities e, fin_accounts a WHERE e.code = 'QZA' AND a.code = '1100';

CREATE TABLE fin_bank_lines (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bank_account_id UUID NOT NULL REFERENCES fin_bank_accounts(id),
  date            DATE NOT NULL,
  description     TEXT NOT NULL,
  reference       TEXT,
  amount_minor    BIGINT NOT NULL CHECK (amount_minor <> 0),
  balance_minor   BIGINT,
  fingerprint     TEXT NOT NULL,
  import_batch    UUID,
  status          TEXT NOT NULL DEFAULT 'unmatched' CHECK (status IN ('unmatched', 'matched', 'excluded')),
  journal_id      UUID REFERENCES fin_journals(id),
  matched_by      UUID REFERENCES users(id),
  matched_at      TIMESTAMPTZ,
  created_by      UUID REFERENCES users(id),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (bank_account_id, fingerprint)
);
CREATE INDEX fin_bank_lines_status_idx ON fin_bank_lines (bank_account_id, status, date);

-- Rules that suggest (and with auto, post) the account for a statement line by its description.
CREATE TABLE fin_bank_rules (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pattern     TEXT NOT NULL,
  account_id  UUID NOT NULL REFERENCES fin_accounts(id),
  division    TEXT NOT NULL DEFAULT 'corporate',
  tax_code    TEXT CHECK (tax_code IN ('std', 'zero', 'exempt', 'out_of_scope')),
  created_by  UUID REFERENCES users(id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Supporting documents (invoices, statements, contracts), encrypted at rest with AES-256-GCM.
CREATE TABLE fin_documents (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_id   UUID NOT NULL REFERENCES fin_entities(id),
  name        TEXT NOT NULL,
  mime        TEXT NOT NULL,
  size_bytes  INT NOT NULL,
  sha256      TEXT NOT NULL,
  sealed      BYTEA NOT NULL,
  journal_id  UUID REFERENCES fin_journals(id),
  invoice_id  UUID,
  category    TEXT NOT NULL DEFAULT 'supporting' CHECK (category IN ('supporting', 'statement', 'contract', 'tax', 'audit', 'board', 'other')),
  uploaded_by UUID REFERENCES users(id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Invoices to customers and partners (receivables) and suppliers' bills (payables).
CREATE TABLE fin_invoices (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_id    UUID NOT NULL REFERENCES fin_entities(id),
  kind         TEXT NOT NULL CHECK (kind IN ('receivable', 'payable')),
  number       TEXT NOT NULL,
  counterparty TEXT NOT NULL,
  issue_date   DATE NOT NULL,
  due_date     DATE NOT NULL,
  description  TEXT,
  account_id   UUID NOT NULL REFERENCES fin_accounts(id),
  division     TEXT NOT NULL DEFAULT 'corporate',
  net_minor    BIGINT NOT NULL CHECK (net_minor > 0),
  vat_minor    BIGINT NOT NULL DEFAULT 0 CHECK (vat_minor >= 0),
  paid_minor   BIGINT NOT NULL DEFAULT 0 CHECK (paid_minor >= 0),
  status       TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'paid', 'void')),
  journal_id   UUID REFERENCES fin_journals(id),
  created_by   UUID REFERENCES users(id),
  approved_by  UUID REFERENCES users(id),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (entity_id, kind, number)
);
ALTER TABLE fin_documents ADD CONSTRAINT fin_documents_invoice_fk FOREIGN KEY (invoice_id) REFERENCES fin_invoices(id);

-- Payroll, a run a month: the totals SARS's EMP201 asks for. People's own pay stays in the payroll system.
CREATE TABLE fin_payroll_runs (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_id       UUID NOT NULL REFERENCES fin_entities(id),
  period          CHAR(7) NOT NULL,
  pay_date        DATE NOT NULL,
  headcount       INT NOT NULL CHECK (headcount >= 0),
  gross_minor     BIGINT NOT NULL CHECK (gross_minor >= 0),
  paye_minor      BIGINT NOT NULL DEFAULT 0 CHECK (paye_minor >= 0),
  uif_employee_minor BIGINT NOT NULL DEFAULT 0 CHECK (uif_employee_minor >= 0),
  uif_employer_minor BIGINT NOT NULL DEFAULT 0 CHECK (uif_employer_minor >= 0),
  sdl_minor       BIGINT NOT NULL DEFAULT 0 CHECK (sdl_minor >= 0),
  other_deductions_minor BIGINT NOT NULL DEFAULT 0 CHECK (other_deductions_minor >= 0),
  division        TEXT NOT NULL DEFAULT 'corporate',
  journal_id      UUID REFERENCES fin_journals(id),
  created_by      UUID REFERENCES users(id),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (entity_id, period)
);

-- Budgets: an amount per account (and division) per month.
CREATE TABLE fin_budgets (
  entity_id    UUID NOT NULL REFERENCES fin_entities(id),
  period       CHAR(7) NOT NULL,
  account_id   UUID NOT NULL REFERENCES fin_accounts(id),
  division     TEXT NOT NULL DEFAULT 'corporate',
  amount_minor BIGINT NOT NULL,
  updated_by   UUID REFERENCES users(id),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (entity_id, period, account_id, division)
);

-- Planning scenarios: the assumptions a five-year forecast is built from (growth, margins, costs, funding).
CREATE TABLE fin_scenarios (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name        TEXT NOT NULL UNIQUE,
  kind        TEXT NOT NULL DEFAULT 'custom' CHECK (kind IN ('base', 'upside', 'downside', 'custom')),
  assumptions JSONB NOT NULL,
  updated_by  UUID REFERENCES users(id),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- The cap table: share classes, shareholders and every issue, transfer or buy-back of shares.
CREATE TABLE fin_share_classes (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_id    UUID NOT NULL REFERENCES fin_entities(id),
  name         TEXT NOT NULL,
  par_value_micro BIGINT NOT NULL DEFAULT 0,
  votes_per_share INT NOT NULL DEFAULT 1,
  liquidation_preference NUMERIC(6, 2) NOT NULL DEFAULT 1,
  UNIQUE (entity_id, name)
);
CREATE TABLE fin_shareholders (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name       TEXT NOT NULL,
  kind       TEXT NOT NULL DEFAULT 'investor' CHECK (kind IN ('founder', 'investor', 'employee', 'trust', 'other')),
  email      TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE fin_funding_rounds (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_id   UUID NOT NULL REFERENCES fin_entities(id),
  name        TEXT NOT NULL,
  closed_on   DATE NOT NULL,
  instrument  TEXT NOT NULL DEFAULT 'equity' CHECK (instrument IN ('equity', 'safe', 'convertible', 'loan', 'grant')),
  pre_money_minor BIGINT,
  -- How the money is to be used: { "category": amount in cents }. Actual use is read from the ledger.
  use_of_funds JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by  UUID REFERENCES users(id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE fin_share_issues (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_id      UUID NOT NULL REFERENCES fin_entities(id),
  shareholder_id UUID NOT NULL REFERENCES fin_shareholders(id),
  class_id       UUID NOT NULL REFERENCES fin_share_classes(id),
  round_id       UUID REFERENCES fin_funding_rounds(id),
  kind           TEXT NOT NULL DEFAULT 'issue' CHECK (kind IN ('issue', 'transfer_in', 'transfer_out', 'buyback', 'option_grant')),
  date           DATE NOT NULL,
  shares         BIGINT NOT NULL CHECK (shares > 0),
  price_micro    BIGINT NOT NULL DEFAULT 0,
  consideration_minor BIGINT NOT NULL DEFAULT 0,
  journal_id     UUID REFERENCES fin_journals(id),
  note           TEXT,
  created_by     UUID REFERENCES users(id),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Saved reports: the figures as generated, then reconciled, approved and audited. Figures never change after saving.
CREATE TABLE fin_reports (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kind         TEXT NOT NULL,
  entity_id    UUID REFERENCES fin_entities(id),
  period_from  DATE NOT NULL,
  period_to    DATE NOT NULL,
  version      INT NOT NULL,
  status       TEXT NOT NULL CHECK (status IN ('provisional', 'reconciled', 'approved', 'audited', 'superseded')),
  data         JSONB NOT NULL,
  sha256       TEXT NOT NULL,
  generated_by UUID REFERENCES users(id),
  generated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  approved_by  UUID REFERENCES users(id),
  approved_at  TIMESTAMPTZ,
  audited_by   UUID REFERENCES users(id),
  audited_at   TIMESTAMPTZ,
  note         TEXT
);
CREATE UNIQUE INDEX fin_reports_version_idx ON fin_reports (kind, COALESCE(entity_id, '00000000-0000-0000-0000-000000000000'::uuid), period_from, period_to, version);

CREATE FUNCTION fin_report_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE rank_old INT; rank_new INT;
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'A saved report cannot be deleted'; END IF;
  IF NEW.data IS DISTINCT FROM OLD.data OR NEW.sha256 <> OLD.sha256 OR NEW.kind <> OLD.kind OR NEW.period_from <> OLD.period_from OR NEW.period_to <> OLD.period_to OR NEW.version <> OLD.version THEN
    RAISE EXCEPTION 'The figures of a saved report cannot be changed';
  END IF;
  rank_old := array_position(ARRAY['provisional', 'reconciled', 'approved', 'audited', 'superseded'], OLD.status);
  rank_new := array_position(ARRAY['provisional', 'reconciled', 'approved', 'audited', 'superseded'], NEW.status);
  IF rank_new < rank_old THEN RAISE EXCEPTION 'A report''s status only moves forward (% to %)', OLD.status, NEW.status; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER fin_reports_guard BEFORE UPDATE OR DELETE ON fin_reports FOR EACH ROW EXECUTE FUNCTION fin_report_guard();
