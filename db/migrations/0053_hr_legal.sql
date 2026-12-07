-- Quintara, migration 0053: the Admin & Human Resources division and Legal Affairs.
--
-- People: job descriptions, employees (with or without a console account), salary history, recruitment (vacancies
-- and candidates), tasks and KPIs. Legal: contract templates, contracts (staff contracts are generated when someone
-- is hired), and the company data room. Documents are encrypted at rest. A signed contract's text never changes.

INSERT INTO roles (key, is_staff) VALUES ('hr', true), ('legal', true);
DROP INDEX IF EXISTS user_roles_one_staff_role_idx;
CREATE UNIQUE INDEX user_roles_one_staff_role_idx ON user_roles (user_id)
  WHERE role_key IN ('admin', 'executive_admin', 'membership', 'experiences', 'concierge', 'finance', 'content', 'support',
                     'board', 'ceo', 'cfo', 'accountant', 'auditor', 'shareholder', 'hr', 'legal');

-- The company's details for contracts (the registered name and number are already kept for finance).
ALTER TABLE fin_entities ADD COLUMN address TEXT;
ALTER TABLE fin_entities ADD COLUMN signatory_name TEXT;
ALTER TABLE fin_entities ADD COLUMN signatory_title TEXT;

CREATE TABLE hr_job_descriptions (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title            TEXT NOT NULL CHECK (char_length(title) BETWEEN 2 AND 120),
  department       TEXT NOT NULL,
  grade            TEXT NOT NULL DEFAULT '',
  reports_to       TEXT NOT NULL DEFAULT '',
  purpose          TEXT NOT NULL DEFAULT '',
  responsibilities TEXT[] NOT NULL DEFAULT '{}',
  requirements     TEXT[] NOT NULL DEFAULT '{}',
  kpis             TEXT[] NOT NULL DEFAULT '{}',
  employment_type  TEXT NOT NULL DEFAULT 'permanent' CHECK (employment_type IN ('permanent', 'fixed_term', 'part_time', 'contractor', 'intern')),
  salary_min_minor BIGINT CHECK (salary_min_minor >= 0),
  salary_max_minor BIGINT CHECK (salary_max_minor >= 0),
  currency         CHAR(3) NOT NULL DEFAULT 'ZAR',
  status           TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  updated_by       UUID REFERENCES users(id),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE SEQUENCE hr_employee_seq;
CREATE TABLE hr_employees (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_number    TEXT NOT NULL UNIQUE DEFAULT ('QE-' || lpad(nextval('hr_employee_seq')::text, 4, '0')),
  full_name          TEXT NOT NULL CHECK (char_length(full_name) BETWEEN 2 AND 120),
  email              TEXT NOT NULL,
  phone              TEXT NOT NULL DEFAULT '',
  -- South African ID or passport number, encrypted (it appears only in the employee's own contract).
  id_number_sealed   TEXT,
  address            TEXT NOT NULL DEFAULT '',
  job_id             UUID REFERENCES hr_job_descriptions(id),
  title              TEXT NOT NULL,
  department         TEXT NOT NULL,
  manager_id         UUID REFERENCES hr_employees(id),
  employment_type    TEXT NOT NULL DEFAULT 'permanent' CHECK (employment_type IN ('permanent', 'fixed_term', 'part_time', 'contractor', 'intern')),
  start_date         DATE NOT NULL,
  end_date           DATE,
  probation_months   INT NOT NULL DEFAULT 3 CHECK (probation_months BETWEEN 0 AND 12),
  hours_per_week     INT NOT NULL DEFAULT 45 CHECK (hours_per_week BETWEEN 1 AND 45),
  leave_days         INT NOT NULL DEFAULT 15 CHECK (leave_days BETWEEN 0 AND 60),
  work_location      TEXT NOT NULL DEFAULT '',
  status             TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('onboarding', 'active', 'on_leave', 'notice', 'terminated')),
  user_id            UUID UNIQUE REFERENCES users(id),
  terminated_on      DATE,
  termination_reason TEXT,
  created_by         UUID REFERENCES users(id),
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (end_date IS NULL OR end_date >= start_date)
);
CREATE UNIQUE INDEX hr_employees_email_idx ON hr_employees (lower(email)) WHERE status <> 'terminated';

-- Salary history: the current salary is the latest one in effect. Seen only with the HR management permission.
CREATE TABLE hr_salaries (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id    UUID NOT NULL REFERENCES hr_employees(id) ON DELETE CASCADE,
  amount_minor   BIGINT NOT NULL CHECK (amount_minor > 0),
  period         TEXT NOT NULL DEFAULT 'month' CHECK (period IN ('month', 'year', 'hour')),
  currency       CHAR(3) NOT NULL DEFAULT 'ZAR',
  effective_from DATE NOT NULL,
  reason         TEXT NOT NULL DEFAULT '',
  created_by     UUID REFERENCES users(id),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX hr_salaries_employee_idx ON hr_salaries (employee_id, effective_from DESC);

CREATE TABLE hr_vacancies (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id            UUID REFERENCES hr_job_descriptions(id),
  title             TEXT NOT NULL,
  department        TEXT NOT NULL,
  openings          INT NOT NULL DEFAULT 1 CHECK (openings BETWEEN 1 AND 100),
  employment_type   TEXT NOT NULL DEFAULT 'permanent' CHECK (employment_type IN ('permanent', 'fixed_term', 'part_time', 'contractor', 'intern')),
  location          TEXT NOT NULL DEFAULT '',
  description       TEXT NOT NULL DEFAULT '',
  closing_date      DATE,
  hiring_manager_id UUID REFERENCES hr_employees(id),
  status            TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('draft', 'open', 'on_hold', 'filled', 'closed')),
  created_by        UUID REFERENCES users(id),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE hr_candidates (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  vacancy_id         UUID NOT NULL REFERENCES hr_vacancies(id) ON DELETE CASCADE,
  full_name          TEXT NOT NULL CHECK (char_length(full_name) BETWEEN 2 AND 120),
  email              TEXT NOT NULL,
  phone              TEXT NOT NULL DEFAULT '',
  source             TEXT NOT NULL DEFAULT 'other' CHECK (source IN ('referral', 'linkedin', 'website', 'agency', 'member', 'other')),
  stage              TEXT NOT NULL DEFAULT 'applied' CHECK (stage IN ('applied', 'screening', 'interview', 'offer', 'hired', 'rejected', 'withdrawn')),
  rating             INT CHECK (rating BETWEEN 1 AND 5),
  expected_salary_minor BIGINT CHECK (expected_salary_minor >= 0),
  interview_at       TIMESTAMPTZ,
  notes              TEXT NOT NULL DEFAULT '',
  hired_employee_id  UUID REFERENCES hr_employees(id),
  created_by         UUID REFERENCES users(id),
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX hr_candidates_vacancy_idx ON hr_candidates (vacancy_id, stage);

CREATE TABLE hr_tasks (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id  UUID NOT NULL REFERENCES hr_employees(id) ON DELETE CASCADE,
  title        TEXT NOT NULL CHECK (char_length(title) BETWEEN 2 AND 160),
  description  TEXT NOT NULL DEFAULT '',
  due_date     DATE,
  priority     TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  status       TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'in_progress', 'blocked', 'done')),
  created_by   UUID REFERENCES users(id),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ
);
CREATE INDEX hr_tasks_employee_idx ON hr_tasks (employee_id, status, due_date);

CREATE TABLE hr_kpis (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL REFERENCES hr_employees(id) ON DELETE CASCADE,
  period      TEXT NOT NULL CHECK (period ~ '^[0-9]{4}(-Q[1-4]|-[0-9]{2}|-H[12]|-FY)$'),
  name        TEXT NOT NULL CHECK (char_length(name) BETWEEN 2 AND 120),
  target      NUMERIC(18, 2) NOT NULL,
  actual      NUMERIC(18, 2),
  unit        TEXT NOT NULL DEFAULT '',
  direction   TEXT NOT NULL DEFAULT 'higher' CHECK (direction IN ('higher', 'lower')),
  weight      INT NOT NULL DEFAULT 1 CHECK (weight BETWEEN 1 AND 10),
  note        TEXT NOT NULL DEFAULT '',
  updated_by  UUID REFERENCES users(id),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX hr_kpis_employee_idx ON hr_kpis (employee_id, period);

/* ---------- Legal Affairs ---------- */

CREATE TABLE legal_templates (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kind       TEXT NOT NULL CHECK (kind IN ('employment_permanent', 'employment_fixed_term', 'contractor', 'internship', 'nda', 'partner', 'service_provider', 'sponsorship', 'other')),
  title      TEXT NOT NULL,
  body       TEXT NOT NULL,
  version    INT NOT NULL DEFAULT 1,
  is_active  BOOLEAN NOT NULL DEFAULT true,
  updated_by UUID REFERENCES users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE SEQUENCE legal_contract_seq;
CREATE TABLE legal_contracts (
  id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  number                 TEXT NOT NULL UNIQUE DEFAULT ('QC-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('legal_contract_seq')::text, 4, '0')),
  kind                   TEXT NOT NULL CHECK (kind IN ('employment_permanent', 'employment_fixed_term', 'contractor', 'internship', 'nda', 'partner', 'service_provider', 'sponsorship', 'other')),
  title                  TEXT NOT NULL,
  template_id            UUID REFERENCES legal_templates(id),
  template_version       INT,
  counterparty_type      TEXT NOT NULL CHECK (counterparty_type IN ('employee', 'partner', 'service', 'other')),
  employee_id            UUID REFERENCES hr_employees(id),
  partner_id             UUID REFERENCES partners(id),
  service_id             UUID REFERENCES lifestyle_services(id),
  counterparty_name      TEXT NOT NULL,
  counterparty_email     TEXT NOT NULL DEFAULT '',
  start_date             DATE,
  end_date               DATE,
  value_minor            BIGINT CHECK (value_minor >= 0),
  currency               CHAR(3) NOT NULL DEFAULT 'ZAR',
  body                   TEXT NOT NULL,
  status                 TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'in_review', 'sent', 'signed', 'active', 'expired', 'terminated')),
  signed_on              DATE,
  signed_by_quintara     TEXT,
  signed_by_counterparty TEXT,
  signed_document_id     UUID,
  notes                  TEXT NOT NULL DEFAULT '',
  created_by             UUID REFERENCES users(id),
  created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (end_date IS NULL OR start_date IS NULL OR end_date >= start_date)
);
CREATE INDEX legal_contracts_status_idx ON legal_contracts (status, end_date);

-- Once signed, the words of a contract are fixed: amendments are new contracts.
CREATE FUNCTION legal_contract_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status NOT IN ('draft', 'in_review') THEN RAISE EXCEPTION 'A contract that has been sent or signed cannot be deleted'; END IF;
    RETURN OLD;
  END IF;
  IF OLD.status IN ('signed', 'active', 'expired', 'terminated') AND (NEW.body <> OLD.body OR NEW.counterparty_name <> OLD.counterparty_name OR NEW.kind <> OLD.kind) THEN
    RAISE EXCEPTION 'The text of a signed contract cannot be changed: record an amendment as a new contract';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER legal_contracts_guard BEFORE UPDATE OR DELETE ON legal_contracts FOR EACH ROW EXECUTE FUNCTION legal_contract_guard();

-- The company data room: every key document, encrypted, by category, with versions.
CREATE TABLE company_documents (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category         TEXT NOT NULL CHECK (category IN ('incorporation', 'shareholders', 'board', 'policies', 'tax', 'finance', 'contracts', 'hr', 'ip', 'insurance', 'compliance', 'property', 'other')),
  title            TEXT NOT NULL CHECK (char_length(title) BETWEEN 2 AND 160),
  description      TEXT NOT NULL DEFAULT '',
  file_name        TEXT NOT NULL,
  mime             TEXT NOT NULL,
  size_bytes       INT NOT NULL,
  sha256           TEXT NOT NULL,
  sealed           BYTEA NOT NULL,
  version          INT NOT NULL DEFAULT 1,
  supersedes_id    UUID REFERENCES company_documents(id),
  is_current       BOOLEAN NOT NULL DEFAULT true,
  effective_date   DATE,
  expiry_date      DATE,
  confidentiality  TEXT NOT NULL DEFAULT 'confidential' CHECK (confidentiality IN ('internal', 'confidential', 'restricted')),
  contract_id      UUID REFERENCES legal_contracts(id),
  employee_id      UUID REFERENCES hr_employees(id),
  candidate_id     UUID REFERENCES hr_candidates(id) ON DELETE SET NULL,
  uploaded_by      UUID REFERENCES users(id),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX company_documents_category_idx ON company_documents (category, is_current);
ALTER TABLE legal_contracts ADD CONSTRAINT legal_contracts_signed_doc_fk FOREIGN KEY (signed_document_id) REFERENCES company_documents(id);
