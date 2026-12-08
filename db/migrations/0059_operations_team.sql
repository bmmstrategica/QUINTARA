-- Quintara, migration 0059: the Operations Team and the workforce system around it.
--
-- The founding Operations Team (four positions), departments and the organigram with reporting lines and decision
-- authority; four staff roles scoped to those positions; payroll with South African statutory deductions (PAYE, UIF,
-- SDL) prepared by one person and authorised by another, posted to the Finance Centre; leave, attendance, onboarding
-- and offboarding, appraisals and personnel documents; and event planning for Quintara Experiences.
-- Nothing here changes an existing employee, salary, contract or experience.

/* ---------- Staff roles for the four positions ---------- */
INSERT INTO roles (key, is_staff) VALUES ('operations', true), ('partnerships', true), ('member_experiences', true), ('technology', true) ON CONFLICT DO NOTHING;
DROP INDEX IF EXISTS user_roles_one_staff_role_idx;
CREATE UNIQUE INDEX user_roles_one_staff_role_idx ON user_roles (user_id)
  WHERE role_key IN ('admin', 'executive_admin', 'membership', 'experiences', 'concierge', 'finance', 'content', 'support',
                     'board', 'ceo', 'cfo', 'accountant', 'auditor', 'shareholder', 'hr', 'legal',
                     'operations', 'partnerships', 'member_experiences', 'technology');

/* ---------- Departments and the organigram ---------- */
CREATE TABLE hr_departments (
  key         TEXT PRIMARY KEY CHECK (key ~ '^[a-z_]{2,40}$'),
  name        TEXT NOT NULL,
  purpose     TEXT NOT NULL DEFAULT '',
  position    INT NOT NULL DEFAULT 0
);
INSERT INTO hr_departments (key, name, purpose, position) VALUES
  ('executive', 'Executive Management', 'Strategy, final decision-making authority, brand strategy, marketing and creative direction (with the creative leadership).', 0),
  ('operations', 'Operations & Corporate Administration', 'Daily operations across all divisions: strategic execution, budgets, procurement and suppliers, the financial governance of Experiences, Maison Quintara operations, corporate administration, reporting, compliance and people.', 1),
  ('partnerships', 'Commercial & Strategic Partnerships', 'Strategic partnerships, member privileges, revenue and commissions, sponsorships, corporate memberships, Maison Quintara retail partnerships and international business development.', 2),
  ('membership_experiences', 'Membership & Experiences', 'The whole member journey, hosting and guest relations, and the planning, coordination and execution of Quintara Experiences.', 3),
  ('technology', 'Technology, Product & Innovation', 'Web and mobile apps, the Admin Console, QÉRA, cloud infrastructure, cybersecurity, Quintara Payments, the product roadmap and technology costs.', 4),
  ('brand_creative', 'Brand & Creative', 'Brand strategy, marketing and creative direction: under the existing executive and creative leadership.', 5);

-- Positions: the establishment, filled or vacant. Reporting lines: a solid line (reports_to) and, where useful, a
-- dotted line for day-to-day coordination. Authority: what the holder may decide alone, and what goes up.
CREATE TABLE hr_positions (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  key              TEXT NOT NULL UNIQUE CHECK (key ~ '^[a-z_]{2,60}$'),
  title            TEXT NOT NULL,
  department       TEXT NOT NULL REFERENCES hr_departments(key),
  job_id           UUID REFERENCES hr_job_descriptions(id),
  reports_to       TEXT REFERENCES hr_positions(key) DEFERRABLE INITIALLY DEFERRED,
  dotted_to        TEXT REFERENCES hr_positions(key) DEFERRABLE INITIALLY DEFERRED,
  staff_role       TEXT,                                   -- the console role the holder is given
  monthly_budget_minor BIGINT NOT NULL DEFAULT 0 CHECK (monthly_budget_minor >= 0),
  authority        TEXT[] NOT NULL DEFAULT '{}',           -- decides alone
  escalates        TEXT[] NOT NULL DEFAULT '{}',           -- recommends; executive management decides
  spend_limit_minor BIGINT,                                -- single commitment without further approval
  employee_id      UUID REFERENCES hr_employees(id) ON DELETE SET NULL,
  is_leadership    BOOLEAN NOT NULL DEFAULT false,         -- an existing leadership seat (not a new hire)
  persona          TEXT NOT NULL DEFAULT '',               -- The Operator, The Dealmaker, The Host, The Innovator
  pathway          TEXT NOT NULL DEFAULT '',               -- the senior role the position can grow into
  position_order   INT NOT NULL DEFAULT 0,
  status           TEXT NOT NULL DEFAULT 'vacant' CHECK (status IN ('vacant', 'recruiting', 'filled', 'frozen')),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

/* ---------- The four job descriptions (Terms of Reference), from @quintara/domain operations-team.ts ---------- */
INSERT INTO hr_job_descriptions (title, department, grade, reports_to, purpose, responsibilities, requirements, kpis, employment_type, salary_min_minor, salary_max_minor) VALUES
 ('Head of Operations & Administration', 'Operations & Corporate Administration', 'Founding Operations Team', 'Executive Management',
  'Serve as the operational backbone of Quintara, translating the company''s strategic vision into measurable results and ensuring that every business division operates with efficiency, financial discipline and exceptional standards.

The individual should possess a strong sense of ownership, operate with minimal supervision and anticipate operational challenges before they arise. They should approach the business as though they were building their own company.

The position should have the potential to evolve into the Chief Operating Officer (COO) of Quintara.',
  ARRAY['Business operations & strategic execution: Oversee daily operations across all Quintara business divisions.', 'Business operations & strategic execution: Translate executive management''s strategic objectives into actionable operational plans.', 'Business operations & strategic execution: Coordinate the activities of the Founding Operations Team.', 'Business operations & strategic execution: Establish departmental objectives, timelines and deliverables.', 'Business operations & strategic execution: Develop standard operating procedures across the company.', 'Business operations & strategic execution: Identify operational inefficiencies and implement improvements.', 'Business operations & strategic execution: Monitor the company''s progress against its five-year strategic growth plan.', 'Business operations & strategic execution: Support the establishment of operations in new cities and international markets.', 'Financial management & corporate administration: Monitor company revenues, expenditure and operating budgets.', 'Financial management & corporate administration: Oversee procurement, supplier payments and operational expenses.', 'Financial management & corporate administration: Coordinate financial reporting with accounting professionals and BMM Corporation''s shared services.', 'Financial management & corporate administration: Monitor cash flow, departmental profitability and financial performance.', 'Financial management & corporate administration: Maintain corporate records, contracts and administrative documentation.', 'Financial management & corporate administration: Ensure compliance with applicable corporate and regulatory requirements.', 'Financial management & corporate administration: Prepare weekly and monthly management reports.', 'Financial management & corporate administration: Oversee payroll administration and employee-related expenditure.', 'Quintara Experiences: Oversee the financial and operational governance of all Quintara Experiences.', 'Quintara Experiences: Review event budgets and assess commercial viability.', 'Quintara Experiences: Coordinate supplier contracts, procurement and payment approvals.', 'Quintara Experiences: Ensure appropriate insurance, risk management and contractual arrangements.', 'Quintara Experiences: Support the Membership & Experiences Manager in resolving operational challenges.', 'Quintara Experiences: Review post-event financial performance and profitability.', 'Maison Quintara: Oversee the commercial and operational activities of Maison Quintara.', 'Maison Quintara: Manage supplier and manufacturing relationships.', 'Maison Quintara: Monitor inventory, product availability and stock movements.', 'Maison Quintara: Oversee order fulfilment, logistics, returns and customer service processes.', 'Maison Quintara: Monitor product margins and overall commercial performance.', 'Maison Quintara: Coordinate new collection launches with creative leadership.', 'People & organisational management: Coordinate employee recruitment, onboarding and performance management.', 'People & organisational management: Maintain a high-performance organisational culture.', 'People & organisational management: Monitor individual and departmental KPIs.', 'People & organisational management: Ensure effective collaboration between departments.', 'People & organisational management: Identify future staffing requirements as the company expands.', 'People & organisational management: Promote accountability, professionalism and operational excellence.'],
  ARRAY['Entrepreneurial, commercially aware and exceptionally organised.', 'Strong leadership qualities and emotional intelligence.', 'Excellent financial literacy and analytical capabilities.', 'Experience in startup operations, business management, luxury hospitality or corporate administration.', 'Capable of managing multiple business activities simultaneously.', 'Proactive, resourceful and solution-oriented.', 'Comfortable working with senior executives, investors and commercial partners.', 'Technologically proficient and comfortable using AI-powered productivity tools.', 'Highly trustworthy, discreet and capable of handling confidential information.', 'Demonstrates the potential to become a senior executive.'],
  ARRAY['Financial discipline: Budget adherence and cost management', 'Operational efficiency: Process improvements and reduced operating costs', 'Business performance: Revenue and profitability against targets', 'Strategic execution: Achievement of corporate milestones', 'Experiences: Financial performance and budget compliance', 'Maison Quintara: Inventory efficiency and operating margins', 'Workforce management: Employee productivity and KPI achievement', 'Governance: Reporting accuracy and compliance'],
  'permanent', 2000000, 2000000),
 ('Head of Partnerships & Business Development', 'Commercial & Strategic Partnerships', 'Founding Operations Team', 'Executive Management, with operational coordination through the Head of Operations & Administration',
  'Serve as the commercial driving force behind Quintara, building a powerful ecosystem of strategic partnerships, generating revenue and establishing the company as a preferred partner for leading luxury and lifestyle brands.

The individual should be a natural dealmaker, exceptional relationship builder and commercially ambitious professional who can confidently represent Quintara in boardrooms, luxury establishments, corporate meetings and high-profile social environments.

The position should have the potential to evolve into the Chief Commercial Officer (CCO) of Quintara.',
  ARRAY['Strategic partnerships: Identify, approach and secure strategic partnerships with premium and luxury brands.', 'Strategic partnerships: Build relationships with hotels, restaurants, private estates, airlines, automotive companies, wellness establishments and fashion brands.', 'Strategic partnerships: Negotiate exclusive privileges, preferential rates and experiences for Quintara members.', 'Strategic partnerships: Develop long-term commercial agreements that create mutual value.', 'Strategic partnerships: Establish relationships with senior decision-makers and business owners.', 'Strategic partnerships: Maintain an active pipeline of prospective strategic partners.', 'Strategic partnerships: Monitor the performance and commercial value of existing partnerships.', 'Revenue generation & commercial development: Identify and develop new revenue streams across the Quintara ecosystem.', 'Revenue generation & commercial development: Negotiate commission-based commercial arrangements.', 'Revenue generation & commercial development: Generate revenue through partner listings, brand activations, sponsorships and commercial collaborations.', 'Revenue generation & commercial development: Develop corporate membership packages.', 'Revenue generation & commercial development: Identify opportunities for cross-selling Quintara''s products and services.', 'Revenue generation & commercial development: Develop commercial proposals, partnership presentations and sponsorship packages.', 'Revenue generation & commercial development: Negotiate commercial terms within approved authority limits.', 'Revenue generation & commercial development: Monitor revenue targets and commercial conversion rates.', 'Quintara Experiences & sponsorships: Secure premium sponsors and commercial partners for Quintara Experiences.', 'Quintara Experiences & sponsorships: Develop tailored sponsorship opportunities for each signature experience.', 'Quintara Experiences & sponsorships: Negotiate financial contributions, product sponsorships and hospitality arrangements.', 'Quintara Experiences & sponsorships: Coordinate sponsor activations with creative leadership and the Membership & Experiences Manager.', 'Quintara Experiences & sponsorships: Ensure that contractual sponsorship deliverables are fulfilled.', 'Quintara Experiences & sponsorships: Develop post-event sponsorship performance reports.', 'Quintara Experiences & sponsorships: Convert successful event collaborations into long-term strategic partnerships.', 'Maison Quintara: Identify strategic fashion, retail and distribution partnerships.', 'Maison Quintara: Explore collaborations with luxury brands, designers and premium retailers.', 'Maison Quintara: Secure opportunities for Maison Quintara pop-ups and retail activations.', 'Maison Quintara: Identify wholesale and international distribution opportunities.', 'Maison Quintara: Develop commercial collaborations that strengthen Maison Quintara''s brand positioning.', 'International business development: Develop relationships with international travel companies, concierge firms and luxury hospitality groups.', 'International business development: Identify commercial opportunities targeting tourists, expatriates and digital nomads.', 'International business development: Support Quintara''s expansion into Johannesburg and Durban.', 'International business development: Establish preliminary commercial relationships in London, Paris, Los Angeles, Dubai, Monaco and Barcelona.', 'International business development: Conduct market intelligence and competitor analysis.', 'International business development: Identify potential international licensing and strategic alliance opportunities.', 'Relationship management & brand representation: Represent Quintara at business conferences, networking events and industry gatherings.', 'Relationship management & brand representation: Maintain regular communication with strategic partners.', 'Relationship management & brand representation: Host prospective partners at selected Quintara Experiences.', 'Relationship management & brand representation: Develop a reputation as a trusted commercial intermediary.', 'Relationship management & brand representation: Ensure that every partnership reflects Quintara''s positioning and values.', 'Relationship management & brand representation: Maintain strong relationships beyond the signing of commercial agreements.'],
  ARRAY['Naturally charismatic, persuasive and commercially ambitious.', 'Exceptional negotiation, communication and networking skills.', 'Strong personal presentation and professional etiquette.', 'Confident approaching CEOs, founders, investors and senior executives.', 'Experience in business development, luxury sales, sponsorships, hospitality or strategic partnerships.', 'An established professional network within South Africa would be advantageous.', 'Strong understanding of commercial agreements and revenue models.', 'Resilient, persistent and comfortable working towards ambitious targets.', 'Capable of independently identifying and closing commercial opportunities.', 'Internationally minded and culturally aware.'],
  ARRAY['Strategic partnerships: Number and quality of signed agreements', 'Commercial revenue: Monthly and annual revenue generated', 'Sponsorships: Total sponsorship value secured', 'Corporate memberships: Corporate accounts acquired', 'Sales pipeline: Qualified opportunities and pipeline value', 'Conversion: Percentage of proposals converted into agreements', 'Partner retention: Renewal and satisfaction rates', 'Member benefits: Value of exclusive privileges secured', 'Market expansion: Commercial opportunities in new markets'],
  'permanent', 2000000, 2000000),
 ('Membership & Experiences Manager', 'Membership & Experiences', 'Founding Operations Team', 'Head of Operations & Administration',
  'Serve as the face and personality of Quintara''s private membership community, overseeing the entire member journey and taking ownership of the planning, coordination and flawless execution of Quintara Experiences.

The holder embodies Quintara''s luxury lifestyle positioning and creates an atmosphere of exclusivity, warmth, sophistication and genuine social connectivity.',
  ARRAY['Membership & community: Manage membership applications, admissions, onboarding and renewals.', 'Membership & community: Drive membership acquisition, engagement and retention.', 'Membership & community: Develop strong personal relationships with members and prospective members.', 'Membership & community: Manage Charter Members, paying members, visitors and digital nomads.', 'Membership & community: Facilitate meaningful introductions between members, founders, investors, creatives and business leaders.', 'Membership & community: Coordinate personalised concierge services alongside QÉRA.', 'Membership & community: Maintain an understanding of members'' preferences, interests and expectations.', 'Quintara Experiences: Take full ownership of the planning, coordination and execution of all Quintara Experiences.', 'Quintara Experiences: Develop experience concepts, programmes, guest lists and event schedules with executive and creative leadership.', 'Quintara Experiences: Coordinate venues, hospitality partners, suppliers, entertainment and service providers.', 'Quintara Experiences: Conduct venue inspections and pre-event quality assurance checks.', 'Quintara Experiences: Ensure exceptional attention to detail, from invitations and guest arrivals to hospitality, entertainment and departures.', 'Quintara Experiences: Manage RSVPs, seating arrangements, guest preferences and special requests.', 'Quintara Experiences: Coordinate event budgets with the Head of Operations & Administration.', 'Quintara Experiences: Ensure every experience meets Quintara''s luxury hospitality and brand standards.', 'Quintara Experiences: Manage unforeseen circumstances professionally and discreetly.', 'Quintara Experiences: Conduct post-event evaluations, collect feedback and prepare performance reports.', 'Hosting & guest relations: Serve as Quintara''s principal host and social ambassador during experiences.', 'Hosting & guest relations: Personally welcome attendees and ensure they feel comfortable, recognised and included.', 'Hosting & guest relations: Be the life of the party while maintaining sophistication, professionalism and discretion.', 'Hosting & guest relations: Create an engaging atmosphere and ensure guests are actively enjoying themselves.', 'Hosting & guest relations: Facilitate conversations, networking opportunities and meaningful connections.', 'Hosting & guest relations: Build lasting relationships with attendees, VIP guests, partners and prospective members.', 'Hosting & guest relations: Identify commercial and membership opportunities arising from each experience.'],
  ARRAY['Naturally charismatic, sociable, energetic and emotionally intelligent.', 'Exceptional communication, networking and interpersonal skills.', 'Strong personal presentation and professional etiquette.', 'Confident engaging with high-net-worth individuals, executives, celebrities, creatives and international guests.', 'Experience in luxury hospitality, private members'' clubs, premium events, public relations or guest relations.', 'Highly organised, proactive and capable of performing under pressure.', 'Strong understanding of luxury lifestyle, culture, fashion and hospitality.', 'Willing to attend evening, weekend and occasional destination experiences, subject to the applicable employment arrangements.'],
  ARRAY['Acquisition: Membership acquisition and conversion rates', 'Retention: Membership retention and renewal rates', 'Satisfaction: Member and guest satisfaction scores', 'Attendance: Event attendance and RSVP conversion rates', 'Execution: Quality and consistency of experience execution', 'Budgets: Event budget adherence and profitability', 'Engagement: Repeat attendance and member engagement', 'Conversion: Post-event membership conversions', 'Community: Quality of guest relationships and community development'],
  'permanent', 2000000, 2000000),
 ('Technology & Product Manager', 'Technology, Product & Innovation', 'Founding Operations Team', 'Executive Management, with operational coordination through the Head of Operations & Administration',
  'Serve as the custodian of Quintara''s digital ecosystem, ensuring that the company''s technology infrastructure is secure, reliable, innovative and capable of supporting national and international expansion.

The individual should not simply be an IT administrator but a hands-on technology enthusiast, product innovator and problem solver who understands the relationship between technology, customer experience, commercial growth and enterprise value.

The position should have the potential to evolve into the Chief Technology Officer (CTO) of Quintara.',
  ARRAY['Application & platform management: Oversee the Quintara web and mobile applications.', 'Application & platform management: Manage the Quintara Admin Console and partner-facing platforms.', 'Application & platform management: Oversee the Maison Quintara digital commerce infrastructure.', 'Application & platform management: Ensure seamless integration between all applications and business divisions.', 'Application & platform management: Manage application updates, maintenance and technical improvements.', 'Application & platform management: Coordinate Apple App Store and Google Play submissions and releases.', 'Application & platform management: Monitor application performance, availability and functionality.', 'Application & platform management: Identify and resolve technical issues proactively.', 'Application & platform management: Maintain a consistent and premium digital user experience.', 'QÉRA — Artificial Intelligence & innovation: Oversee the development and continuous improvement of QÉRA — Your Chief of Staff.', 'QÉRA — Artificial Intelligence & innovation: Manage AI integrations, model performance and operational capabilities.', 'QÉRA — Artificial Intelligence & innovation: Develop intelligent workflows that enhance member experiences.', 'QÉRA — Artificial Intelligence & innovation: Integrate QÉRA into internal corporate operations.', 'QÉRA — Artificial Intelligence & innovation: Identify opportunities to automate repetitive administrative activities.', 'QÉRA — Artificial Intelligence & innovation: Monitor AI operating costs, response quality and reliability.', 'QÉRA — Artificial Intelligence & innovation: Ensure appropriate AI governance, privacy and human oversight.', 'QÉRA — Artificial Intelligence & innovation: Explore emerging technologies that could provide Quintara with a competitive advantage.', 'Cloud infrastructure & cybersecurity: Manage cloud hosting, databases, APIs and server infrastructure.', 'Cloud infrastructure & cybersecurity: Monitor system uptime, performance and scalability.', 'Cloud infrastructure & cybersecurity: Maintain secure authentication and role-based access controls.', 'Cloud infrastructure & cybersecurity: Oversee data backups and disaster recovery procedures.', 'Cloud infrastructure & cybersecurity: Conduct routine security assessments and coordinate specialist security reviews.', 'Cloud infrastructure & cybersecurity: Manage security vulnerabilities and incident response.', 'Cloud infrastructure & cybersecurity: Support compliance with POPIA, GDPR where applicable, and other relevant data protection requirements.', 'Cloud infrastructure & cybersecurity: Protect confidential member, employee and corporate information.', 'Cloud infrastructure & cybersecurity: Ensure the company retains ownership and control of its digital assets, source code and infrastructure accounts.', 'Quintara Payments & financial technology: Oversee the technical operation of Quintara''s payment ecosystem.', 'Quintara Payments & financial technology: Manage Paystack integrations.', 'Quintara Payments & financial technology: Oversee Apple Pay and Google Pay integrations where supported.', 'Quintara Payments & financial technology: Manage applicable Apple App Store and Google Play billing requirements.', 'Quintara Payments & financial technology: Maintain Quintara Payments as the company''s payment orchestration and financial intelligence layer.', 'Quintara Payments & financial technology: Monitor payment success rates, technical failures and transaction integrity.', 'Quintara Payments & financial technology: Ensure seamless integration between payments, subscriptions, experiences and Maison Quintara.', 'Quintara Payments & financial technology: Coordinate technical aspects of transaction reconciliation, refunds and payment security.', 'Product development & user experience: Develop and maintain Quintara''s product development roadmap.', 'Product development & user experience: Translate business requirements into technical specifications.', 'Product development & user experience: Collaborate with executive and creative leadership on new digital products.', 'Product development & user experience: Analyse user behaviour and identify areas for improvement.', 'Product development & user experience: Monitor user feedback, application reviews and feature requests.', 'Product development & user experience: Coordinate testing before deploying new functionalities.', 'Product development & user experience: Ensure new features support commercial objectives and member satisfaction.', 'Product development & user experience: Maintain high standards of usability, accessibility and performance.', 'Quintara Experiences: Oversee digital invitations, ticketing and RSVP systems.', 'Quintara Experiences: Manage event registration and digital check-in infrastructure.', 'Quintara Experiences: Ensure event payments and booking functionalities operate seamlessly.', 'Quintara Experiences: Provide technical support during signature experiences where necessary.', 'Quintara Experiences: Develop digital tools that enhance guest engagement and event management.', 'Quintara Experiences: Generate experience-related data and analytics.', 'Technology cost management: Monitor cloud hosting, software subscriptions and AI infrastructure costs.', 'Technology cost management: Evaluate technology vendors and service providers.', 'Technology cost management: Identify opportunities to optimise infrastructure expenditure.', 'Technology cost management: Manage external developers and specialist contractors.', 'Technology cost management: Maintain technical documentation and software development standards.', 'Technology cost management: Develop infrastructure capacity plans to support future growth.'],
  ARRAY['Passionate about technology, artificial intelligence and digital innovation.', 'Strong technical problem-solving and analytical capabilities.', 'Practical experience in software development or technical product management.', 'Familiarity with GitHub, cloud infrastructure, databases and API integrations.', 'Understanding of mobile and web application development.', 'Knowledge of AI agents, automation and large language model integrations.', 'Understanding of cybersecurity and data protection principles.', 'Capable of using AI-assisted development tools such as Claude effectively while independently validating their outputs.', 'Strong understanding of customer experience and digital product design.', 'Entrepreneurial, adaptable and committed to continuous learning.', 'Capable of communicating technical matters clearly to non-technical executives.'],
  ARRAY['Platform reliability: System uptime and availability', 'Application performance: Loading speeds and crash rates', 'Technical support: Incident resolution times', 'Cybersecurity: Vulnerability remediation and security incidents', 'Product development: Feature delivery against roadmap', 'QÉRA: Response quality, reliability and adoption', 'Payment infrastructure: Successful transaction rates', 'User experience: Application ratings and technical satisfaction', 'Technology expenditure: Infrastructure costs against budget', 'Automation: Operational hours saved through technology'],
  'permanent', 2000000, 2000000);

INSERT INTO hr_positions (key, title, department, reports_to, dotted_to, staff_role, monthly_budget_minor, authority, escalates, spend_limit_minor, is_leadership, persona, pathway, position_order, status, job_id) VALUES
 ('executive_management', 'Executive Management (Chief Executive Officer and Board)', 'executive', NULL, NULL, 'ceo', 0,
  ARRAY['Strategy, budgets and policies.', 'Final decisions on hiring, remuneration and termination.', 'Authorising payroll and payments above delegated limits.', 'Approving prices, partnerships, sponsorships and agreements above delegated limits.', 'Approving production releases and commission percentages.'], ARRAY[]::text[], NULL, true, '', '', 0, 'filled', NULL),
 ('brand_creative', 'Brand, Marketing & Creative Direction', 'brand_creative', 'executive_management', NULL, NULL, 0,
  ARRAY['Brand strategy, marketing and creative direction.'], ARRAY['Brand budgets above delegated limits.'], NULL, true, '', '', 1, 'filled', NULL),
 ('head_operations', 'Head of Operations & Administration', 'operations', 'executive_management', NULL, 'operations', 2000000,
  ARRAY['Coordinate daily operations across all divisions and set departmental objectives, timelines and deliverables.', 'Approve operational spend and supplier orders within the delegated limit.', 'Approve leave, tasks and KPIs for the Operations Team.', 'Prepare payroll and the weekly and monthly management reports.', 'Approve experience budgets within the delegated limit.'],
  ARRAY['Spend above the delegated limit.', 'Long-term supplier contracts.', 'Hiring, remuneration and termination.', 'Authorising payroll and supplier payments.', 'Policy and strategy changes.'], 2500000, false, 'The Operator', 'Chief Operating Officer (COO)', 2, 'vacant', (SELECT id FROM hr_job_descriptions WHERE title = 'Head of Operations & Administration' AND grade = 'Founding Operations Team' ORDER BY created_at DESC LIMIT 1)),
 ('head_partnerships', 'Head of Partnerships & Business Development', 'partnerships', 'executive_management', 'head_operations', 'partnerships', 2000000,
  ARRAY['Negotiate privileges and commercial terms within approved parameters.', 'Run the partner and sponsorship pipeline and prepare proposals.', 'Onboard approved partners onto the Partner Portal.', 'Commit partner hospitality within the delegated limit.'],
  ARRAY['Signing commercial agreements and sponsorships.', 'Exclusivity, revenue shares and commission rates.', 'Market-entry commitments and international alliances.', 'Commission percentages (approved separately by executive management).'], 1000000, false, 'The Dealmaker', 'Chief Commercial Officer (CCO)', 3, 'vacant', (SELECT id FROM hr_job_descriptions WHERE title = 'Head of Partnerships & Business Development' AND grade = 'Founding Operations Team' ORDER BY created_at DESC LIMIT 1)),
 ('membership_experiences_manager', 'Membership & Experiences Manager', 'membership_experiences', 'head_operations', NULL, 'member_experiences', 2000000,
  ARRAY['Recommend admissions to the membership committee and onboard new members.', 'Run experiences within the approved event budget: suppliers, guest lists, seating and RSVPs.', 'Resolve guest issues on the night.', 'Coordinate concierge services with QÉRA.'],
  ARRAY['Admission decisions (membership committee).', 'Event spend above the approved budget (Head of Operations).', 'Complimentary memberships and discounts (executive management).'], 500000, false, 'The Host', 'Chief Experience Officer', 4, 'vacant', (SELECT id FROM hr_job_descriptions WHERE title = 'Membership & Experiences Manager' AND grade = 'Founding Operations Team' ORDER BY created_at DESC LIMIT 1)),
 ('technology_manager', 'Technology & Product Manager', 'technology', 'executive_management', 'head_operations', 'technology', 2000000,
  ARRAY['Plan releases, maintenance windows and app-store submissions.', 'Respond to security incidents and run access reviews (staff account changes go to the Super Administrator).', 'Configure QÉRA within approved policies.', 'Technology spend within the delegated limit.'],
  ARRAY['Production releases (approved by executive management).', 'Sensitive database changes and payment infrastructure changes.', 'New vendors and platforms on contract.', 'Changes to the data-protection posture or retention.'], 1000000, false, 'The Innovator', 'Chief Technology Officer (CTO)', 5, 'vacant', (SELECT id FROM hr_job_descriptions WHERE title = 'Technology & Product Manager' AND grade = 'Founding Operations Team' ORDER BY created_at DESC LIMIT 1));

/* ---------- Payroll: tax tables, batches and payslips ---------- */
-- Tables are data, not code: updated each tax year from SARS, and marked verified by an approver before use.
CREATE TABLE hr_tax_years (
  year_label        TEXT PRIMARY KEY CHECK (year_label ~ '^[0-9]{4}/[0-9]{2}$'),
  starts_on         DATE NOT NULL,
  ends_on           DATE NOT NULL,
  brackets          JSONB NOT NULL,          -- [{ "upTo": 237100, "base": 0, "rate": 18 }, ...] in rand
  rebates           JSONB NOT NULL,          -- { "primary": 17235, "secondary": 9444, "tertiary": 3145 }
  uif_rate_pct      NUMERIC(5, 2) NOT NULL DEFAULT 1,
  uif_ceiling_monthly_minor BIGINT NOT NULL DEFAULT 1771200,
  sdl_rate_pct      NUMERIC(5, 2) NOT NULL DEFAULT 1,
  sdl_threshold_annual_minor BIGINT NOT NULL DEFAULT 50000000,
  coida_rate_pct    NUMERIC(6, 3) NOT NULL DEFAULT 0,      -- Compensation Fund assessment rate, as notified
  verified          BOOLEAN NOT NULL DEFAULT false,
  verified_by       UUID REFERENCES users(id) ON DELETE SET NULL,
  verified_at       TIMESTAMPTZ,
  note              TEXT NOT NULL DEFAULT ''
);
INSERT INTO hr_tax_years (year_label, starts_on, ends_on, brackets, rebates, note) VALUES
 ('2026/27', '2026-03-01', '2027-02-28',
  '[{"upTo":237100,"base":0,"rate":18},{"upTo":370500,"base":42678,"rate":26},{"upTo":512800,"base":77362,"rate":31},{"upTo":673000,"base":121475,"rate":36},{"upTo":857900,"base":179147,"rate":39},{"upTo":1817000,"base":251258,"rate":41},{"upTo":null,"base":644489,"rate":45}]',
  '{"primary":17235,"secondary":9444,"tertiary":3145}',
  'Loaded with the SARS 2025/26 individual tables (the same as 2024/25). Confirm against the 2026/27 SARS tables, then mark verified: payroll cannot be authorised on an unverified table.');

CREATE TABLE hr_payroll_batches (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  period          TEXT NOT NULL UNIQUE CHECK (period ~ '^[0-9]{4}-[0-9]{2}$'),
  pay_date        DATE NOT NULL,
  tax_year        TEXT NOT NULL REFERENCES hr_tax_years(year_label),
  status          TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'submitted', 'authorised', 'paid', 'cancelled')),
  headcount       INT NOT NULL DEFAULT 0,
  gross_minor     BIGINT NOT NULL DEFAULT 0,
  paye_minor      BIGINT NOT NULL DEFAULT 0,
  uif_employee_minor BIGINT NOT NULL DEFAULT 0,
  uif_employer_minor BIGINT NOT NULL DEFAULT 0,
  sdl_minor       BIGINT NOT NULL DEFAULT 0,
  coida_minor     BIGINT NOT NULL DEFAULT 0,
  other_deductions_minor BIGINT NOT NULL DEFAULT 0,
  net_minor       BIGINT NOT NULL DEFAULT 0,
  employer_cost_minor BIGINT NOT NULL DEFAULT 0,
  prepared_by     UUID REFERENCES users(id) ON DELETE SET NULL,
  submitted_at    TIMESTAMPTZ,
  authorised_by   UUID REFERENCES users(id) ON DELETE SET NULL,
  authorised_at   TIMESTAMPTZ,
  paid_at         TIMESTAMPTZ,
  fin_payroll_run_id UUID REFERENCES fin_payroll_runs(id) ON DELETE SET NULL,
  note            TEXT NOT NULL DEFAULT '',
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- The person who prepares a payroll never authorises it.
  CHECK (authorised_by IS NULL OR authorised_by IS DISTINCT FROM prepared_by)
);
CREATE SEQUENCE hr_payslip_seq;
CREATE TABLE hr_payslips (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id        UUID NOT NULL REFERENCES hr_payroll_batches(id) ON DELETE CASCADE,
  employee_id     UUID NOT NULL REFERENCES hr_employees(id),
  number          TEXT NOT NULL UNIQUE DEFAULT ('QPS-' || lpad(nextval('hr_payslip_seq')::text, 6, '0')),
  department      TEXT NOT NULL,
  title           TEXT NOT NULL,
  gross_minor     BIGINT NOT NULL,
  paye_minor      BIGINT NOT NULL,
  uif_employee_minor BIGINT NOT NULL,
  uif_employer_minor BIGINT NOT NULL,
  sdl_minor       BIGINT NOT NULL,
  coida_minor     BIGINT NOT NULL DEFAULT 0,
  other_deductions_minor BIGINT NOT NULL DEFAULT 0,
  other_note      TEXT NOT NULL DEFAULT '',
  net_minor       BIGINT NOT NULL,
  employer_cost_minor BIGINT NOT NULL,
  ytd_gross_minor BIGINT NOT NULL DEFAULT 0,
  ytd_paye_minor  BIGINT NOT NULL DEFAULT 0,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (batch_id, employee_id)
);

/* ---------- Leave and attendance ---------- */
CREATE TABLE hr_leave_requests (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id  UUID NOT NULL REFERENCES hr_employees(id) ON DELETE CASCADE,
  kind         TEXT NOT NULL CHECK (kind IN ('annual', 'sick', 'family', 'maternity', 'parental', 'study', 'unpaid')),
  starts_on    DATE NOT NULL,
  ends_on      DATE NOT NULL,
  days         NUMERIC(5, 1) NOT NULL CHECK (days > 0),
  reason       TEXT NOT NULL DEFAULT '',
  status       TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'declined', 'cancelled')),
  decided_by   UUID REFERENCES users(id) ON DELETE SET NULL,
  decided_at   TIMESTAMPTZ,
  decision_note TEXT NOT NULL DEFAULT '',
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (ends_on >= starts_on)
);
CREATE INDEX hr_leave_employee ON hr_leave_requests (employee_id, starts_on);
CREATE TABLE hr_attendance (
  employee_id  UUID NOT NULL REFERENCES hr_employees(id) ON DELETE CASCADE,
  day          DATE NOT NULL,
  status       TEXT NOT NULL CHECK (status IN ('office', 'remote', 'event', 'leave', 'sick', 'absent', 'public_holiday')),
  hours        NUMERIC(4, 1),
  note         TEXT NOT NULL DEFAULT '',
  recorded_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  PRIMARY KEY (employee_id, day)
);

/* ---------- Onboarding and offboarding ---------- */
CREATE TABLE hr_lifecycle_items (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id  UUID NOT NULL REFERENCES hr_employees(id) ON DELETE CASCADE,
  kind         TEXT NOT NULL CHECK (kind IN ('onboarding', 'offboarding')),
  step         TEXT NOT NULL,
  owner        TEXT NOT NULL DEFAULT 'hr' CHECK (owner IN ('hr', 'manager', 'technology', 'operations', 'employee', 'finance')),
  due_on       DATE,
  done_at      TIMESTAMPTZ,
  done_by      UUID REFERENCES users(id) ON DELETE SET NULL,
  position     INT NOT NULL DEFAULT 0
);
CREATE INDEX hr_lifecycle_employee ON hr_lifecycle_items (employee_id, kind, position);

/* ---------- Appraisals ---------- */
CREATE TABLE hr_appraisals (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id   UUID NOT NULL REFERENCES hr_employees(id) ON DELETE CASCADE,
  period        TEXT NOT NULL CHECK (period ~ '^[0-9]{4}(-Q[1-4]|-H[12]|-FY|-PROBATION)$'),
  kpi_score     NUMERIC(5, 1),                      -- weighted KPI attainment, %
  rating        INT CHECK (rating BETWEEN 1 AND 5),
  strengths     TEXT NOT NULL DEFAULT '',
  development   TEXT NOT NULL DEFAULT '',
  objectives    TEXT NOT NULL DEFAULT '',
  employee_comment TEXT NOT NULL DEFAULT '',
  status        TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'shared', 'acknowledged', 'final')),
  reviewer_id   UUID REFERENCES users(id) ON DELETE SET NULL,
  shared_at     TIMESTAMPTZ,
  acknowledged_at TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (employee_id, period)
);

/* ---------- Personnel documents: the data room's HR files, linked to the employee ---------- */
ALTER TABLE company_documents ADD COLUMN IF NOT EXISTS employee_id UUID REFERENCES hr_employees(id) ON DELETE SET NULL;

/* ---------- Quintara Experiences: planning and execution ---------- */
CREATE TABLE exp_plans (
  experience_id  UUID PRIMARY KEY REFERENCES experiences(id) ON DELETE CASCADE,
  owner_employee_id UUID REFERENCES hr_employees(id) ON DELETE SET NULL,
  concept        TEXT NOT NULL DEFAULT '',
  programme      TEXT NOT NULL DEFAULT '',
  stage          TEXT NOT NULL DEFAULT 'concept' CHECK (stage IN ('concept', 'planning', 'confirmed', 'live', 'completed', 'reviewed')),
  budget_minor   BIGINT NOT NULL DEFAULT 0 CHECK (budget_minor >= 0),
  budget_approved_by UUID REFERENCES users(id) ON DELETE SET NULL,
  budget_approved_at TIMESTAMPTZ,
  dress_code     TEXT NOT NULL DEFAULT '',
  run_of_show    TEXT NOT NULL DEFAULT '',
  post_event_summary TEXT NOT NULL DEFAULT '',
  updated_by     UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE exp_suppliers (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  experience_id  UUID NOT NULL REFERENCES experiences(id) ON DELETE CASCADE,
  name           TEXT NOT NULL,
  kind           TEXT NOT NULL CHECK (kind IN ('venue', 'catering', 'beverage', 'entertainment', 'decor', 'photography', 'transport', 'security', 'staffing', 'other')),
  partner_id     UUID REFERENCES partners(id) ON DELETE SET NULL,
  contact_name   TEXT NOT NULL DEFAULT '',
  phone          TEXT NOT NULL DEFAULT '',
  email          TEXT NOT NULL DEFAULT '',
  arrival_time   TEXT NOT NULL DEFAULT '',
  status         TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'quoted', 'confirmed', 'declined')),
  notes          TEXT NOT NULL DEFAULT '',
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE exp_budget_lines (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  experience_id  UUID NOT NULL REFERENCES experiences(id) ON DELETE CASCADE,
  category       TEXT NOT NULL CHECK (category IN ('venue', 'catering', 'beverage', 'entertainment', 'decor', 'photography', 'transport', 'security', 'staffing', 'marketing', 'gifts', 'other')),
  description    TEXT NOT NULL,
  supplier_id    UUID REFERENCES exp_suppliers(id) ON DELETE SET NULL,
  estimate_minor BIGINT NOT NULL DEFAULT 0 CHECK (estimate_minor >= 0),
  actual_minor   BIGINT CHECK (actual_minor >= 0),
  status         TEXT NOT NULL DEFAULT 'estimate' CHECK (status IN ('estimate', 'committed', 'invoiced', 'paid')),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE exp_checklist (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  experience_id  UUID NOT NULL REFERENCES experiences(id) ON DELETE CASCADE,
  phase          TEXT NOT NULL CHECK (phase IN ('planning', 'inspection', 'pre_event', 'day_of', 'post_event')),
  item           TEXT NOT NULL,
  due_at         TIMESTAMPTZ,
  done_at        TIMESTAMPTZ,
  done_by        UUID REFERENCES users(id) ON DELETE SET NULL,
  position       INT NOT NULL DEFAULT 0
);
CREATE TABLE exp_tables (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  experience_id  UUID NOT NULL REFERENCES experiences(id) ON DELETE CASCADE,
  name           TEXT NOT NULL,
  seats          INT NOT NULL CHECK (seats BETWEEN 1 AND 40),
  position       INT NOT NULL DEFAULT 0
);
CREATE TABLE exp_seats (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  table_id       UUID NOT NULL REFERENCES exp_tables(id) ON DELETE CASCADE,
  booking_id     UUID REFERENCES experience_bookings(id) ON DELETE CASCADE,
  guest_name     TEXT NOT NULL DEFAULT '',
  seat_no        INT,
  UNIQUE (table_id, seat_no)
);
CREATE UNIQUE INDEX exp_seats_booking ON exp_seats (booking_id) WHERE booking_id IS NOT NULL;
-- Guest relations: preferences, special requests and VIP notes for a guest at an experience. Staff-only.
CREATE TABLE exp_guest_notes (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  experience_id  UUID NOT NULL REFERENCES experiences(id) ON DELETE CASCADE,
  booking_id     UUID REFERENCES experience_bookings(id) ON DELETE CASCADE,
  guest_name     TEXT NOT NULL DEFAULT '',
  vip            BOOLEAN NOT NULL DEFAULT false,
  dietary        TEXT NOT NULL DEFAULT '',
  requests       TEXT NOT NULL DEFAULT '',
  host_note      TEXT NOT NULL DEFAULT '',
  opportunity    TEXT NOT NULL DEFAULT '' CHECK (opportunity IN ('', 'membership', 'partnership', 'sponsorship', 'corporate')),
  updated_by     UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX exp_guest_notes_booking ON exp_guest_notes (booking_id) WHERE booking_id IS NOT NULL;
CREATE TABLE exp_feedback (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  experience_id  UUID NOT NULL REFERENCES experiences(id) ON DELETE CASCADE,
  user_id        UUID REFERENCES users(id) ON DELETE SET NULL,
  guest_name     TEXT NOT NULL DEFAULT '',
  rating         INT NOT NULL CHECK (rating BETWEEN 1 AND 5),
  recommend      INT CHECK (recommend BETWEEN 0 AND 10),
  comment        TEXT NOT NULL DEFAULT '',
  source         TEXT NOT NULL DEFAULT 'staff' CHECK (source IN ('member', 'staff', 'survey')),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX exp_feedback_once ON exp_feedback (experience_id, user_id) WHERE user_id IS NOT NULL;

/* ---------- Commercial & Strategic Partnerships: the pipeline, activities and commission ---------- */
CREATE TABLE com_opportunities (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name            TEXT NOT NULL CHECK (char_length(name) BETWEEN 2 AND 160),         -- the organisation
  kind            TEXT NOT NULL CHECK (kind IN ('partnership', 'sponsorship', 'corporate_membership', 'maison_retail', 'international', 'brand_activation', 'listing')),
  sector          TEXT NOT NULL DEFAULT '',                                           -- hotel, restaurant, estate, airline, automotive, wellness, fashion...
  city            TEXT NOT NULL DEFAULT '',
  country         TEXT NOT NULL DEFAULT 'South Africa',
  contact_name    TEXT NOT NULL DEFAULT '',
  contact_role    TEXT NOT NULL DEFAULT '',
  contact_email   TEXT NOT NULL DEFAULT '',
  stage           TEXT NOT NULL DEFAULT 'prospect' CHECK (stage IN ('prospect', 'qualified', 'proposal', 'negotiation', 'awaiting_approval', 'won', 'lost', 'dormant')),
  value_minor     BIGINT NOT NULL DEFAULT 0 CHECK (value_minor >= 0),                 -- expected annual value to Quintara
  probability     INT NOT NULL DEFAULT 10 CHECK (probability BETWEEN 0 AND 100),
  member_benefit  TEXT NOT NULL DEFAULT '',                                           -- the privilege members would get
  benefit_value_minor BIGINT NOT NULL DEFAULT 0 CHECK (benefit_value_minor >= 0),
  experience_id   UUID REFERENCES experiences(id) ON DELETE SET NULL,                 -- for a sponsorship
  partner_id      UUID REFERENCES partners(id) ON DELETE SET NULL,                    -- once onboarded
  corporate_account_id UUID REFERENCES corporate_accounts(id) ON DELETE SET NULL,
  next_step       TEXT NOT NULL DEFAULT '',
  next_step_on    DATE,
  owner_id        UUID REFERENCES users(id) ON DELETE SET NULL,
  approved_by     UUID REFERENCES users(id) ON DELETE SET NULL,                       -- executive sign-off on a won agreement
  approved_at     TIMESTAMPTZ,
  lost_reason     TEXT NOT NULL DEFAULT '',
  renewal_on      DATE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX com_opportunities_stage ON com_opportunities (stage, next_step_on);
CREATE TABLE com_activities (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  opportunity_id  UUID NOT NULL REFERENCES com_opportunities(id) ON DELETE CASCADE,
  kind            TEXT NOT NULL CHECK (kind IN ('note', 'call', 'meeting', 'email', 'proposal', 'hosted', 'follow_up')),
  summary         TEXT NOT NULL CHECK (char_length(summary) BETWEEN 1 AND 2000),
  due_on          DATE,                                                               -- for a follow-up
  done            BOOLEAN NOT NULL DEFAULT true,
  by_user         UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Commission on qualifying commercial revenue actually received. The percentages are approved by executive management.
CREATE TABLE com_commission_plans (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id     UUID REFERENCES hr_employees(id) ON DELETE CASCADE,                 -- NULL: the plan for the position
  position_key    TEXT NOT NULL DEFAULT 'head_partnerships',
  rates           JSONB NOT NULL DEFAULT '{}',                                        -- { "sponsorship": 5, "partnership": 5, ... } percent
  effective_from  DATE NOT NULL,
  status          TEXT NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed', 'approved', 'retired')),
  proposed_by     UUID REFERENCES users(id) ON DELETE SET NULL,
  approved_by     UUID REFERENCES users(id) ON DELETE SET NULL,
  approved_at     TIMESTAMPTZ,
  note            TEXT NOT NULL DEFAULT '',
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (approved_by IS NULL OR approved_by IS DISTINCT FROM proposed_by)
);
CREATE TABLE com_revenue (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  opportunity_id  UUID REFERENCES com_opportunities(id) ON DELETE SET NULL,
  kind            TEXT NOT NULL,
  description     TEXT NOT NULL,
  received_on     DATE NOT NULL,                                                      -- revenue counts once actually received
  amount_minor    BIGINT NOT NULL CHECK (amount_minor > 0),
  qualifying      BOOLEAN NOT NULL DEFAULT true,
  commission_minor BIGINT NOT NULL DEFAULT 0,
  plan_id         UUID REFERENCES com_commission_plans(id) ON DELETE SET NULL,
  payslip_id      UUID REFERENCES hr_payslips(id) ON DELETE SET NULL,                 -- paid through payroll
  recorded_by     UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE hr_payslips ADD COLUMN commission_minor BIGINT NOT NULL DEFAULT 0;
ALTER TABLE hr_payroll_batches ADD COLUMN commission_minor BIGINT NOT NULL DEFAULT 0;

/* ---------- Technology, Product & Innovation ---------- */
CREATE TABLE tech_incidents (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kind            TEXT NOT NULL CHECK (kind IN ('incident', 'security', 'support', 'vulnerability')),
  title           TEXT NOT NULL CHECK (char_length(title) BETWEEN 3 AND 200),
  detail          TEXT NOT NULL DEFAULT '',
  system          TEXT NOT NULL DEFAULT 'web' CHECK (system IN ('web', 'ios', 'android', 'admin', 'api', 'database', 'qera', 'payments', 'partner_portal', 'maison', 'email', 'other')),
  severity        TEXT NOT NULL DEFAULT 'medium' CHECK (severity IN ('low', 'medium', 'high', 'critical')),
  status          TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'investigating', 'mitigated', 'resolved', 'closed')),
  reported_by     UUID REFERENCES users(id) ON DELETE SET NULL,
  owner_id        UUID REFERENCES users(id) ON DELETE SET NULL,
  opened_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at     TIMESTAMPTZ,
  root_cause      TEXT NOT NULL DEFAULT '',
  resolution      TEXT NOT NULL DEFAULT ''
);
CREATE INDEX tech_incidents_open ON tech_incidents (status, severity);
-- Releases to production: tested, then approved by executive management (never the requester), then deployed.
CREATE TABLE tech_releases (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title           TEXT NOT NULL CHECK (char_length(title) BETWEEN 3 AND 200),
  systems         TEXT[] NOT NULL DEFAULT '{}',
  version         TEXT NOT NULL DEFAULT '',
  notes           TEXT NOT NULL DEFAULT '',
  risk            TEXT NOT NULL DEFAULT 'standard' CHECK (risk IN ('standard', 'database', 'payments', 'security')),
  tests_passed    BOOLEAN NOT NULL DEFAULT false,
  rollback_plan   TEXT NOT NULL DEFAULT '',
  planned_for     TIMESTAMPTZ,
  status          TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'awaiting_approval', 'approved', 'deployed', 'rolled_back', 'cancelled')),
  requested_by    UUID REFERENCES users(id) ON DELETE SET NULL,
  approved_by     UUID REFERENCES users(id) ON DELETE SET NULL,
  approved_at     TIMESTAMPTZ,
  deployed_at     TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (approved_by IS NULL OR approved_by IS DISTINCT FROM requested_by)
);
CREATE TABLE tech_roadmap (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title           TEXT NOT NULL CHECK (char_length(title) BETWEEN 3 AND 200),
  area            TEXT NOT NULL DEFAULT 'product' CHECK (area IN ('product', 'qera', 'payments', 'infrastructure', 'security', 'experiences', 'maison', 'internal')),
  quarter         TEXT NOT NULL CHECK (quarter ~ '^[0-9]{4}-Q[1-4]$'),
  status          TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('idea', 'planned', 'in_progress', 'shipped', 'dropped')),
  impact          TEXT NOT NULL DEFAULT '',
  hours_saved_month NUMERIC(6, 1) NOT NULL DEFAULT 0,                                 -- automation KPI
  position        INT NOT NULL DEFAULT 0,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE tech_vendors (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name            TEXT NOT NULL,
  category        TEXT NOT NULL CHECK (category IN ('hosting', 'database', 'ai', 'payments', 'email', 'analytics', 'app_store', 'contractor', 'security', 'software', 'other')),
  monthly_cost_minor BIGINT NOT NULL DEFAULT 0 CHECK (monthly_cost_minor >= 0),
  currency        CHAR(3) NOT NULL DEFAULT 'ZAR',
  renews_on       DATE,
  account_owner   TEXT NOT NULL DEFAULT 'Quintara',                                   -- the company keeps ownership of its accounts
  status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('evaluating', 'active', 'ending', 'ended')),
  notes           TEXT NOT NULL DEFAULT '',
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO tech_vendors (name, category, notes) VALUES
 ('Render (API hosting)', 'hosting', 'The API.'), ('Vercel (web and console hosting)', 'hosting', 'The web app and the Admin Console.'),
 ('Supabase (Postgres)', 'database', 'The production database.'), ('Anthropic (QÉRA models)', 'ai', 'QÉRA''s language models; usage in the QÉRA Control Centre.'),
 ('Paystack', 'payments', 'Card payments (connector pending).'), ('GitHub', 'software', 'Source code. The company owns the organisation and repository.');

/* ---------- Operations & Corporate Administration ---------- */
CREATE TABLE ops_milestones (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title           TEXT NOT NULL CHECK (char_length(title) BETWEEN 3 AND 200),
  horizon         TEXT NOT NULL DEFAULT 'year_1' CHECK (horizon IN ('year_1', 'year_2', 'year_3', 'year_4', 'year_5')),
  department      TEXT REFERENCES hr_departments(key),
  due_on          DATE,
  status          TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'on_track', 'at_risk', 'done', 'deferred')),
  note            TEXT NOT NULL DEFAULT '',
  position        INT NOT NULL DEFAULT 0,
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO ops_milestones (title, horizon, department, status, position) VALUES
 ('Founding Operations Team appointed and onboarded', 'year_1', 'operations', 'planned', 0),
 ('Payment connector live for memberships, experiences and Maison Quintara', 'year_1', 'technology', 'planned', 1),
 ('Signature experience calendar for the year published', 'year_1', 'membership_experiences', 'planned', 2),
 ('Twenty strategic partners live with member privileges', 'year_1', 'partnerships', 'planned', 3),
 ('Johannesburg and Durban operations established', 'year_2', 'operations', 'planned', 4),
 ('First international commercial relationships (London, Dubai)', 'year_3', 'partnerships', 'planned', 5);
CREATE TABLE ops_risks (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title           TEXT NOT NULL CHECK (char_length(title) BETWEEN 3 AND 200),
  category        TEXT NOT NULL CHECK (category IN ('financial', 'operational', 'compliance', 'reputational', 'technology', 'people', 'event', 'supplier')),
  likelihood      INT NOT NULL CHECK (likelihood BETWEEN 1 AND 5),
  impact          INT NOT NULL CHECK (impact BETWEEN 1 AND 5),
  mitigation      TEXT NOT NULL DEFAULT '',
  owner_position  TEXT REFERENCES hr_positions(key),
  status          TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'mitigating', 'accepted', 'closed')),
  review_on       DATE,
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE ops_procedures (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title           TEXT NOT NULL CHECK (char_length(title) BETWEEN 3 AND 200),
  department      TEXT NOT NULL REFERENCES hr_departments(key),
  body            TEXT NOT NULL DEFAULT '',
  version         INT NOT NULL DEFAULT 1,
  status          TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'retired')),
  approved_by     UUID REFERENCES users(id) ON DELETE SET NULL,
  approved_at     TIMESTAMPTZ,
  updated_by      UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

/* ---------- QÉRA for the team: drafts a person reviews before anything is sent or acted upon ---------- */
CREATE TABLE ops_qera_drafts (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  position_key    TEXT,
  kind            TEXT NOT NULL CHECK (kind IN ('briefing', 'guest_message', 'reminder', 'post_event_report', 'proposal', 'follow_up', 'meeting_brief', 'incident_summary', 'management_report', 'release_notes')),
  subject_ref     TEXT NOT NULL DEFAULT '',                                           -- e.g. experience:<id>, opportunity:<id>
  title           TEXT NOT NULL,
  body            TEXT NOT NULL,
  audience_count  INT NOT NULL DEFAULT 0,
  status          TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'sent', 'discarded')),
  reviewed_by     UUID REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at     TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ops_qera_drafts_user ON ops_qera_drafts (user_id, created_at DESC);
