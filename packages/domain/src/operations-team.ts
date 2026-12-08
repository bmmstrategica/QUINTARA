/**
 * The Quintara Founding Operations Team: four positions, each with a persona, a purpose, responsibilities by area, a
 * candidate profile, KPIs, the dashboard and QÉRA support it gets in the Admin Console, the decisions it takes and
 * those it escalates, and the senior role it can grow into. One source for the console, the corporate documents
 * (job descriptions and Terms of Reference, the organigram, the delegation of authority) and the seeded records.
 *
 * Also the South African payroll arithmetic: PAYE from the SARS tables, UIF and SDL, so that gross pay, employee
 * deductions, net pay and the employer's cost stay distinct. The tables are data (hr_tax_years) and must be confirmed
 * each tax year before a payroll can be authorised.
 */

export const OPS_TEAM = {
  name: 'Founding Operations Team',
  motto: 'Excellence · Innovation · Relationships · Growth',
  qera: 'QÉRA, Your Chief of Staff: shared AI-powered intelligence across all four positions, under human oversight.',
  philosophy: 'Each position is recruited for someone who goes beyond a traditional job description, embodies Quintara\'s luxury positioning, thinks like an entrepreneur and has the potential to become a senior executive as Quintara expands across South Africa and internationally.',
  oversight: 'The Head of Operations & Administration coordinates daily operations. Executive management keeps strategic oversight and the final decision on strategy, budgets, policy, hiring, remuneration and payments above delegated limits. Brand strategy, marketing and creative direction stay with the existing executive and creative leadership.',
  monthlyGrossMinor: 8_000_000,
  annualGrossMinor: 96_000_000,
} as const;

export type OpsPositionKey = 'head_operations' | 'head_partnerships' | 'membership_experiences_manager' | 'technology_manager';

export interface OpsPosition {
  key: OpsPositionKey;
  title: string;
  persona: string;
  personaLine: string;
  department: string;
  departmentKey: string;
  reportsTo: string;
  reportsToKey: string;
  coordinatesThrough?: string;
  staffRole: 'operations' | 'partnerships' | 'member_experiences' | 'technology';
  monthlyGrossMinor: number;
  pathway: string;
  purpose: string[];
  responsibilities: { area: string; items: string[] }[];
  note?: string;
  profile: string[];
  kpis: { area: string; measure: string }[];
  dashboard: string[];
  qera: string[];
  approvals: string;
  recruiting: string;
  remuneration?: string;
  principle: string;
  authority: string[];
  escalates: string[];
  spendLimitMinor: number;
}

export const OPS_POSITIONS: readonly OpsPosition[] = [
  {
    key: 'head_operations', title: 'Head of Operations & Administration', persona: 'The Operator', personaLine: 'Ensures the company runs exceptionally well.',
    department: 'Operations & Corporate Administration', departmentKey: 'operations', reportsTo: 'Executive Management', reportsToKey: 'executive_management',
    staffRole: 'operations', monthlyGrossMinor: 2_000_000, pathway: 'Chief Operating Officer (COO)',
    purpose: [
      'Serve as the operational backbone of Quintara, translating the company\'s strategic vision into measurable results and ensuring that every business division operates with efficiency, financial discipline and exceptional standards.',
      'The individual should possess a strong sense of ownership, operate with minimal supervision and anticipate operational challenges before they arise. They should approach the business as though they were building their own company.',
      'The position should have the potential to evolve into the Chief Operating Officer (COO) of Quintara.',
    ],
    responsibilities: [
      { area: 'Business operations & strategic execution', items: [
        'Oversee daily operations across all Quintara business divisions.',
        'Translate executive management\'s strategic objectives into actionable operational plans.',
        'Coordinate the activities of the Founding Operations Team.',
        'Establish departmental objectives, timelines and deliverables.',
        'Develop standard operating procedures across the company.',
        'Identify operational inefficiencies and implement improvements.',
        'Monitor the company\'s progress against its five-year strategic growth plan.',
        'Support the establishment of operations in new cities and international markets.'] },
      { area: 'Financial management & corporate administration', items: [
        'Monitor company revenues, expenditure and operating budgets.',
        'Oversee procurement, supplier payments and operational expenses.',
        'Coordinate financial reporting with accounting professionals and BMM Corporation\'s shared services.',
        'Monitor cash flow, departmental profitability and financial performance.',
        'Maintain corporate records, contracts and administrative documentation.',
        'Ensure compliance with applicable corporate and regulatory requirements.',
        'Prepare weekly and monthly management reports.',
        'Oversee payroll administration and employee-related expenditure.'] },
      { area: 'Quintara Experiences', items: [
        'Oversee the financial and operational governance of all Quintara Experiences.',
        'Review event budgets and assess commercial viability.',
        'Coordinate supplier contracts, procurement and payment approvals.',
        'Ensure appropriate insurance, risk management and contractual arrangements.',
        'Support the Membership & Experiences Manager in resolving operational challenges.',
        'Review post-event financial performance and profitability.'] },
      { area: 'Maison Quintara', items: [
        'Oversee the commercial and operational activities of Maison Quintara.',
        'Manage supplier and manufacturing relationships.',
        'Monitor inventory, product availability and stock movements.',
        'Oversee order fulfilment, logistics, returns and customer service processes.',
        'Monitor product margins and overall commercial performance.',
        'Coordinate new collection launches with creative leadership.'] },
      { area: 'People & organisational management', items: [
        'Coordinate employee recruitment, onboarding and performance management.',
        'Maintain a high-performance organisational culture.',
        'Monitor individual and departmental KPIs.',
        'Ensure effective collaboration between departments.',
        'Identify future staffing requirements as the company expands.',
        'Promote accountability, professionalism and operational excellence.'] },
    ],
    note: 'The Membership & Experiences Manager retains responsibility for event execution, hosting and guest relations.',
    profile: [
      'Entrepreneurial, commercially aware and exceptionally organised.',
      'Strong leadership qualities and emotional intelligence.',
      'Excellent financial literacy and analytical capabilities.',
      'Experience in startup operations, business management, luxury hospitality or corporate administration.',
      'Capable of managing multiple business activities simultaneously.',
      'Proactive, resourceful and solution-oriented.',
      'Comfortable working with senior executives, investors and commercial partners.',
      'Technologically proficient and comfortable using AI-powered productivity tools.',
      'Highly trustworthy, discreet and capable of handling confidential information.',
      'Demonstrates the potential to become a senior executive.'],
    kpis: [
      { area: 'Financial discipline', measure: 'Budget adherence and cost management' },
      { area: 'Operational efficiency', measure: 'Process improvements and reduced operating costs' },
      { area: 'Business performance', measure: 'Revenue and profitability against targets' },
      { area: 'Strategic execution', measure: 'Achievement of corporate milestones' },
      { area: 'Experiences', measure: 'Financial performance and budget compliance' },
      { area: 'Maison Quintara', measure: 'Inventory efficiency and operating margins' },
      { area: 'Workforce management', measure: 'Employee productivity and KPI achievement' },
      { area: 'Governance', measure: 'Reporting accuracy and compliance' }],
    dashboard: ['Financial performance', 'Departmental activities', 'Employee management', 'Procurement', 'Inventory', 'Corporate documentation', 'Risk management', 'Strategic milestones'],
    qera: ['Executive briefings', 'Operational intelligence', 'Financial analysis', 'Workflow automation', 'Task allocation', 'Performance reporting'],
    approvals: 'Financial transactions and sensitive administrative actions remain subject to the appropriate executive approvals.',
    recruiting: 'The ideal candidate combines the qualities of a startup COO, a luxury hospitality general manager, a commercially minded business administrator and a strategic executive assistant.',
    principle: 'Every aspect of Quintara should operate with the precision, discipline and efficiency of a world-class luxury company.',
    authority: ['Coordinate daily operations across all divisions and set departmental objectives, timelines and deliverables.', 'Approve operational spend and supplier orders within the delegated limit.', 'Approve leave, tasks and KPIs for the Operations Team.', 'Prepare payroll and the weekly and monthly management reports.', 'Approve experience budgets within the delegated limit.'],
    escalates: ['Spend above the delegated limit.', 'Long-term supplier contracts.', 'Hiring, remuneration and termination.', 'Authorising payroll and supplier payments.', 'Policy and strategy changes.'],
    spendLimitMinor: 2_500_000,
  },
  {
    key: 'head_partnerships', title: 'Head of Partnerships & Business Development', persona: 'The Dealmaker', personaLine: 'Builds relationships and generates commercial value.',
    department: 'Commercial & Strategic Partnerships', departmentKey: 'partnerships', reportsTo: 'Executive Management', reportsToKey: 'executive_management',
    coordinatesThrough: 'Head of Operations & Administration', staffRole: 'partnerships', monthlyGrossMinor: 2_000_000, pathway: 'Chief Commercial Officer (CCO)',
    purpose: [
      'Serve as the commercial driving force behind Quintara, building a powerful ecosystem of strategic partnerships, generating revenue and establishing the company as a preferred partner for leading luxury and lifestyle brands.',
      'The individual should be a natural dealmaker, exceptional relationship builder and commercially ambitious professional who can confidently represent Quintara in boardrooms, luxury establishments, corporate meetings and high-profile social environments.',
      'The position should have the potential to evolve into the Chief Commercial Officer (CCO) of Quintara.',
    ],
    responsibilities: [
      { area: 'Strategic partnerships', items: [
        'Identify, approach and secure strategic partnerships with premium and luxury brands.',
        'Build relationships with hotels, restaurants, private estates, airlines, automotive companies, wellness establishments and fashion brands.',
        'Negotiate exclusive privileges, preferential rates and experiences for Quintara members.',
        'Develop long-term commercial agreements that create mutual value.',
        'Establish relationships with senior decision-makers and business owners.',
        'Maintain an active pipeline of prospective strategic partners.',
        'Monitor the performance and commercial value of existing partnerships.'] },
      { area: 'Revenue generation & commercial development', items: [
        'Identify and develop new revenue streams across the Quintara ecosystem.',
        'Negotiate commission-based commercial arrangements.',
        'Generate revenue through partner listings, brand activations, sponsorships and commercial collaborations.',
        'Develop corporate membership packages.',
        'Identify opportunities for cross-selling Quintara\'s products and services.',
        'Develop commercial proposals, partnership presentations and sponsorship packages.',
        'Negotiate commercial terms within approved authority limits.',
        'Monitor revenue targets and commercial conversion rates.'] },
      { area: 'Quintara Experiences & sponsorships', items: [
        'Secure premium sponsors and commercial partners for Quintara Experiences.',
        'Develop tailored sponsorship opportunities for each signature experience.',
        'Negotiate financial contributions, product sponsorships and hospitality arrangements.',
        'Coordinate sponsor activations with creative leadership and the Membership & Experiences Manager.',
        'Ensure that contractual sponsorship deliverables are fulfilled.',
        'Develop post-event sponsorship performance reports.',
        'Convert successful event collaborations into long-term strategic partnerships.'] },
      { area: 'Maison Quintara', items: [
        'Identify strategic fashion, retail and distribution partnerships.',
        'Explore collaborations with luxury brands, designers and premium retailers.',
        'Secure opportunities for Maison Quintara pop-ups and retail activations.',
        'Identify wholesale and international distribution opportunities.',
        'Develop commercial collaborations that strengthen Maison Quintara\'s brand positioning.'] },
      { area: 'International business development', items: [
        'Develop relationships with international travel companies, concierge firms and luxury hospitality groups.',
        'Identify commercial opportunities targeting tourists, expatriates and digital nomads.',
        'Support Quintara\'s expansion into Johannesburg and Durban.',
        'Establish preliminary commercial relationships in London, Paris, Los Angeles, Dubai, Monaco and Barcelona.',
        'Conduct market intelligence and competitor analysis.',
        'Identify potential international licensing and strategic alliance opportunities.'] },
      { area: 'Relationship management & brand representation', items: [
        'Represent Quintara at business conferences, networking events and industry gatherings.',
        'Maintain regular communication with strategic partners.',
        'Host prospective partners at selected Quintara Experiences.',
        'Develop a reputation as a trusted commercial intermediary.',
        'Ensure that every partnership reflects Quintara\'s positioning and values.',
        'Maintain strong relationships beyond the signing of commercial agreements.'] },
    ],
    profile: [
      'Naturally charismatic, persuasive and commercially ambitious.',
      'Exceptional negotiation, communication and networking skills.',
      'Strong personal presentation and professional etiquette.',
      'Confident approaching CEOs, founders, investors and senior executives.',
      'Experience in business development, luxury sales, sponsorships, hospitality or strategic partnerships.',
      'An established professional network within South Africa would be advantageous.',
      'Strong understanding of commercial agreements and revenue models.',
      'Resilient, persistent and comfortable working towards ambitious targets.',
      'Capable of independently identifying and closing commercial opportunities.',
      'Internationally minded and culturally aware.'],
    kpis: [
      { area: 'Strategic partnerships', measure: 'Number and quality of signed agreements' },
      { area: 'Commercial revenue', measure: 'Monthly and annual revenue generated' },
      { area: 'Sponsorships', measure: 'Total sponsorship value secured' },
      { area: 'Corporate memberships', measure: 'Corporate accounts acquired' },
      { area: 'Sales pipeline', measure: 'Qualified opportunities and pipeline value' },
      { area: 'Conversion', measure: 'Percentage of proposals converted into agreements' },
      { area: 'Partner retention', measure: 'Renewal and satisfaction rates' },
      { area: 'Member benefits', measure: 'Value of exclusive privileges secured' },
      { area: 'Market expansion', measure: 'Commercial opportunities in new markets' }],
    dashboard: ['Partner relationship management (CRM)', 'Sales and partnership pipelines', 'Commercial proposals and agreements', 'Sponsorship management', 'Revenue and commission tracking', 'Partner onboarding and performance analytics', 'Corporate membership acquisition', 'International business development opportunities'],
    qera: ['Prospect research', 'Commercial intelligence', 'Proposal preparation', 'Meeting briefings', 'Negotiation preparation', 'Automated follow-ups'],
    approvals: 'Commercial agreements, sponsorships and exclusive arrangements are signed by executive management; terms are negotiated within approved authority limits.',
    recruiting: 'The ideal candidate combines the qualities of a luxury brand commercial director, a high-performing sales executive, a strategic relationship manager and an entrepreneurial dealmaker, and is capable of walking into an establishment such as Ellerman House, One&Only Cape Town, Delaire Graff or an international corporate headquarters and confidently articulating Quintara\'s value proposition.',
    remuneration: 'A performance-based commission in addition to the R20,000 monthly base salary, calculated on qualifying commercial revenue actually received by Quintara. The applicable percentages are approved separately by executive management.',
    principle: 'Every relationship should create value, every partnership should strengthen the ecosystem and every commercial opportunity should contribute to sustainable growth.',
    authority: ['Negotiate privileges and commercial terms within approved parameters.', 'Run the partner and sponsorship pipeline and prepare proposals.', 'Onboard approved partners onto the Partner Portal.', 'Commit partner hospitality within the delegated limit.'],
    escalates: ['Signing commercial agreements and sponsorships.', 'Exclusivity, revenue shares and commission rates.', 'Market-entry commitments and international alliances.', 'Commission percentages (approved separately by executive management).'],
    spendLimitMinor: 1_000_000,
  },
  {
    key: 'membership_experiences_manager', title: 'Membership & Experiences Manager', persona: 'The Host', personaLine: 'Builds the community and creates unforgettable experiences.',
    department: 'Membership & Experiences', departmentKey: 'membership_experiences', reportsTo: 'Head of Operations & Administration', reportsToKey: 'head_operations',
    staffRole: 'member_experiences', monthlyGrossMinor: 2_000_000, pathway: 'Chief Experience Officer',
    purpose: [
      'Serve as the face and personality of Quintara\'s private membership community, overseeing the entire member journey and taking ownership of the planning, coordination and flawless execution of Quintara Experiences.',
      'The holder embodies Quintara\'s luxury lifestyle positioning and creates an atmosphere of exclusivity, warmth, sophistication and genuine social connectivity.',
    ],
    responsibilities: [
      { area: 'Membership & community', items: [
        'Manage membership applications, admissions, onboarding and renewals.',
        'Drive membership acquisition, engagement and retention.',
        'Develop strong personal relationships with members and prospective members.',
        'Manage Charter Members, paying members, visitors and digital nomads.',
        'Facilitate meaningful introductions between members, founders, investors, creatives and business leaders.',
        'Coordinate personalised concierge services alongside QÉRA.',
        'Maintain an understanding of members\' preferences, interests and expectations.'] },
      { area: 'Quintara Experiences', items: [
        'Take full ownership of the planning, coordination and execution of all Quintara Experiences.',
        'Develop experience concepts, programmes, guest lists and event schedules with executive and creative leadership.',
        'Coordinate venues, hospitality partners, suppliers, entertainment and service providers.',
        'Conduct venue inspections and pre-event quality assurance checks.',
        'Ensure exceptional attention to detail, from invitations and guest arrivals to hospitality, entertainment and departures.',
        'Manage RSVPs, seating arrangements, guest preferences and special requests.',
        'Coordinate event budgets with the Head of Operations & Administration.',
        'Ensure every experience meets Quintara\'s luxury hospitality and brand standards.',
        'Manage unforeseen circumstances professionally and discreetly.',
        'Conduct post-event evaluations, collect feedback and prepare performance reports.'] },
      { area: 'Hosting & guest relations', items: [
        'Serve as Quintara\'s principal host and social ambassador during experiences.',
        'Personally welcome attendees and ensure they feel comfortable, recognised and included.',
        'Be the life of the party while maintaining sophistication, professionalism and discretion.',
        'Create an engaging atmosphere and ensure guests are actively enjoying themselves.',
        'Facilitate conversations, networking opportunities and meaningful connections.',
        'Build lasting relationships with attendees, VIP guests, partners and prospective members.',
        'Identify commercial and membership opportunities arising from each experience.'] },
    ],
    profile: [
      'Naturally charismatic, sociable, energetic and emotionally intelligent.',
      'Exceptional communication, networking and interpersonal skills.',
      'Strong personal presentation and professional etiquette.',
      'Confident engaging with high-net-worth individuals, executives, celebrities, creatives and international guests.',
      'Experience in luxury hospitality, private members\' clubs, premium events, public relations or guest relations.',
      'Highly organised, proactive and capable of performing under pressure.',
      'Strong understanding of luxury lifestyle, culture, fashion and hospitality.',
      'Willing to attend evening, weekend and occasional destination experiences, subject to the applicable employment arrangements.'],
    kpis: [
      { area: 'Acquisition', measure: 'Membership acquisition and conversion rates' },
      { area: 'Retention', measure: 'Membership retention and renewal rates' },
      { area: 'Satisfaction', measure: 'Member and guest satisfaction scores' },
      { area: 'Attendance', measure: 'Event attendance and RSVP conversion rates' },
      { area: 'Execution', measure: 'Quality and consistency of experience execution' },
      { area: 'Budgets', measure: 'Event budget adherence and profitability' },
      { area: 'Engagement', measure: 'Repeat attendance and member engagement' },
      { area: 'Conversion', measure: 'Post-event membership conversions' },
      { area: 'Community', measure: 'Quality of guest relationships and community development' }],
    dashboard: ['Membership management', 'Guest relations', 'Event planning', 'Experience budgets', 'RSVPs', 'Seating arrangements', 'Supplier coordination', 'Event execution checklists', 'Guest feedback', 'Performance analytics'],
    qera: ['Guest communications', 'Member intelligence', 'Event coordination', 'Reminders', 'Post-event reporting'],
    approvals: 'Admissions are decided by the membership committee; event spend above the approved budget goes to the Head of Operations; complimentary memberships and discounts to executive management.',
    recruiting: 'The ideal candidate is a natural host: the face and personality of the community, as at home with a guest list and a supplier schedule as with a room full of high-net-worth guests.',
    principle: 'Every guest should feel recognised, every experience should be flawless, and every evening should leave the community stronger.',
    authority: ['Recommend admissions to the membership committee and onboard new members.', 'Run experiences within the approved event budget: suppliers, guest lists, seating and RSVPs.', 'Resolve guest issues on the night.', 'Coordinate concierge services with QÉRA.'],
    escalates: ['Admission decisions (membership committee).', 'Event spend above the approved budget (Head of Operations).', 'Complimentary memberships and discounts (executive management).'],
    spendLimitMinor: 500_000,
  },
  {
    key: 'technology_manager', title: 'Technology & Product Manager', persona: 'The Innovator', personaLine: 'Builds and protects the digital ecosystem.',
    department: 'Technology, Product & Innovation', departmentKey: 'technology', reportsTo: 'Executive Management', reportsToKey: 'executive_management',
    coordinatesThrough: 'Head of Operations & Administration', staffRole: 'technology', monthlyGrossMinor: 2_000_000, pathway: 'Chief Technology Officer (CTO)',
    purpose: [
      'Serve as the custodian of Quintara\'s digital ecosystem, ensuring that the company\'s technology infrastructure is secure, reliable, innovative and capable of supporting national and international expansion.',
      'The individual should not simply be an IT administrator but a hands-on technology enthusiast, product innovator and problem solver who understands the relationship between technology, customer experience, commercial growth and enterprise value.',
      'The position should have the potential to evolve into the Chief Technology Officer (CTO) of Quintara.',
    ],
    responsibilities: [
      { area: 'Application & platform management', items: [
        'Oversee the Quintara web and mobile applications.',
        'Manage the Quintara Admin Console and partner-facing platforms.',
        'Oversee the Maison Quintara digital commerce infrastructure.',
        'Ensure seamless integration between all applications and business divisions.',
        'Manage application updates, maintenance and technical improvements.',
        'Coordinate Apple App Store and Google Play submissions and releases.',
        'Monitor application performance, availability and functionality.',
        'Identify and resolve technical issues proactively.',
        'Maintain a consistent and premium digital user experience.'] },
      { area: 'QÉRA — Artificial Intelligence & innovation', items: [
        'Oversee the development and continuous improvement of QÉRA — Your Chief of Staff.',
        'Manage AI integrations, model performance and operational capabilities.',
        'Develop intelligent workflows that enhance member experiences.',
        'Integrate QÉRA into internal corporate operations.',
        'Identify opportunities to automate repetitive administrative activities.',
        'Monitor AI operating costs, response quality and reliability.',
        'Ensure appropriate AI governance, privacy and human oversight.',
        'Explore emerging technologies that could provide Quintara with a competitive advantage.'] },
      { area: 'Cloud infrastructure & cybersecurity', items: [
        'Manage cloud hosting, databases, APIs and server infrastructure.',
        'Monitor system uptime, performance and scalability.',
        'Maintain secure authentication and role-based access controls.',
        'Oversee data backups and disaster recovery procedures.',
        'Conduct routine security assessments and coordinate specialist security reviews.',
        'Manage security vulnerabilities and incident response.',
        'Support compliance with POPIA, GDPR where applicable, and other relevant data protection requirements.',
        'Protect confidential member, employee and corporate information.',
        'Ensure the company retains ownership and control of its digital assets, source code and infrastructure accounts.'] },
      { area: 'Quintara Payments & financial technology', items: [
        'Oversee the technical operation of Quintara\'s payment ecosystem.',
        'Manage Paystack integrations.',
        'Oversee Apple Pay and Google Pay integrations where supported.',
        'Manage applicable Apple App Store and Google Play billing requirements.',
        'Maintain Quintara Payments as the company\'s payment orchestration and financial intelligence layer.',
        'Monitor payment success rates, technical failures and transaction integrity.',
        'Ensure seamless integration between payments, subscriptions, experiences and Maison Quintara.',
        'Coordinate technical aspects of transaction reconciliation, refunds and payment security.'] },
      { area: 'Product development & user experience', items: [
        'Develop and maintain Quintara\'s product development roadmap.',
        'Translate business requirements into technical specifications.',
        'Collaborate with executive and creative leadership on new digital products.',
        'Analyse user behaviour and identify areas for improvement.',
        'Monitor user feedback, application reviews and feature requests.',
        'Coordinate testing before deploying new functionalities.',
        'Ensure new features support commercial objectives and member satisfaction.',
        'Maintain high standards of usability, accessibility and performance.'] },
      { area: 'Quintara Experiences', items: [
        'Oversee digital invitations, ticketing and RSVP systems.',
        'Manage event registration and digital check-in infrastructure.',
        'Ensure event payments and booking functionalities operate seamlessly.',
        'Provide technical support during signature experiences where necessary.',
        'Develop digital tools that enhance guest engagement and event management.',
        'Generate experience-related data and analytics.'] },
      { area: 'Technology cost management', items: [
        'Monitor cloud hosting, software subscriptions and AI infrastructure costs.',
        'Evaluate technology vendors and service providers.',
        'Identify opportunities to optimise infrastructure expenditure.',
        'Manage external developers and specialist contractors.',
        'Maintain technical documentation and software development standards.',
        'Develop infrastructure capacity plans to support future growth.'] },
    ],
    profile: [
      'Passionate about technology, artificial intelligence and digital innovation.',
      'Strong technical problem-solving and analytical capabilities.',
      'Practical experience in software development or technical product management.',
      'Familiarity with GitHub, cloud infrastructure, databases and API integrations.',
      'Understanding of mobile and web application development.',
      'Knowledge of AI agents, automation and large language model integrations.',
      'Understanding of cybersecurity and data protection principles.',
      'Capable of using AI-assisted development tools such as Claude effectively while independently validating their outputs.',
      'Strong understanding of customer experience and digital product design.',
      'Entrepreneurial, adaptable and committed to continuous learning.',
      'Capable of communicating technical matters clearly to non-technical executives.'],
    kpis: [
      { area: 'Platform reliability', measure: 'System uptime and availability' },
      { area: 'Application performance', measure: 'Loading speeds and crash rates' },
      { area: 'Technical support', measure: 'Incident resolution times' },
      { area: 'Cybersecurity', measure: 'Vulnerability remediation and security incidents' },
      { area: 'Product development', measure: 'Feature delivery against roadmap' },
      { area: 'QÉRA', measure: 'Response quality, reliability and adoption' },
      { area: 'Payment infrastructure', measure: 'Successful transaction rates' },
      { area: 'User experience', measure: 'Application ratings and technical satisfaction' },
      { area: 'Technology expenditure', measure: 'Infrastructure costs against budget' },
      { area: 'Automation', measure: 'Operational hours saved through technology' }],
    dashboard: ['Application health and system monitoring', 'Cloud infrastructure and database performance', 'API and integration status', 'Cybersecurity monitoring and incident management', 'Software release management', 'QÉRA performance and AI expenditure', 'Payment infrastructure performance', 'Technical support tickets', 'Product development roadmap', 'Technology expenditure and vendor management'],
    qera: ['Technical diagnostics', 'Incident summaries', 'Software documentation', 'Infrastructure monitoring', 'Product intelligence'],
    approvals: 'Production deployments, sensitive database changes and financial infrastructure modifications are governed by approval, testing and audit trails: a release is approved by executive management before it goes live.',
    recruiting: 'The ideal candidate combines the qualities of a hands-on software engineer, an AI innovation specialist, a digital product manager and a technology startup founder. At R20,000 a month, target a high-potential early-career or intermediate technical professional rather than an established CTO-level candidate; specialist engineering, advanced cybersecurity and complex infrastructure are supported by external contractors where necessary.',
    principle: 'Technology should never be a limitation to Quintara\'s ambitions; it should be the foundation that enables its growth, innovation and competitive advantage.',
    authority: ['Plan releases, maintenance windows and app-store submissions.', 'Respond to security incidents and run access reviews (staff account changes go to the Super Administrator).', 'Configure QÉRA within approved policies.', 'Technology spend within the delegated limit.'],
    escalates: ['Production releases (approved by executive management).', 'Sensitive database changes and payment infrastructure changes.', 'New vendors and platforms on contract.', 'Changes to the data-protection posture or retention.'],
    spendLimitMinor: 1_000_000,
  },
];

export const opsPosition = (key: string) => OPS_POSITIONS.find((p) => p.key === key);

/* ---------- South African payroll ---------- */

export interface TaxBracket { upTo: number | null; base: number; rate: number }
export interface TaxTable {
  brackets: TaxBracket[];
  rebates: { primary: number; secondary: number; tertiary: number };
  uifRatePct: number;
  uifCeilingMonthlyMinor: number;
  sdlRatePct: number;
  sdlThresholdAnnualMinor: number;
  coidaRatePct: number;
}

/** SARS individual tables for 2025/26 (unchanged from 2024/25). Seeded for 2026/27 and to be confirmed. */
export const SA_TAX_2025: TaxTable = {
  brackets: [
    { upTo: 237_100, base: 0, rate: 18 }, { upTo: 370_500, base: 42_678, rate: 26 }, { upTo: 512_800, base: 77_362, rate: 31 },
    { upTo: 673_000, base: 121_475, rate: 36 }, { upTo: 857_900, base: 179_147, rate: 39 }, { upTo: 1_817_000, base: 251_258, rate: 41 },
    { upTo: null, base: 644_489, rate: 45 }],
  rebates: { primary: 17_235, secondary: 9_444, tertiary: 3_145 },
  uifRatePct: 1, uifCeilingMonthlyMinor: 1_771_200, sdlRatePct: 1, sdlThresholdAnnualMinor: 50_000_000, coidaRatePct: 0,
};

/** Annual income tax on taxable income (rand), after rebates for the age. */
export function annualIncomeTax(taxable: number, table: TaxTable, age = 40): number {
  if (taxable <= 0) return 0;
  let prevTop = 0;
  let tax = 0;
  for (const b of table.brackets) {
    if (b.upTo === null || taxable <= b.upTo) { tax = b.base + ((taxable - prevTop) * b.rate) / 100; break; }
    prevTop = b.upTo;
  }
  let rebate = table.rebates.primary;
  if (age >= 65) rebate += table.rebates.secondary;
  if (age >= 75) rebate += table.rebates.tertiary;
  return Math.max(0, tax - rebate);
}

export interface PayslipFigures {
  grossMinor: number;
  payeMinor: number;
  uifEmployeeMinor: number;
  uifEmployerMinor: number;
  sdlMinor: number;
  coidaMinor: number;
  otherDeductionsMinor: number;
  netMinor: number;
  employerCostMinor: number;
}

/**
 * One month's pay for a regular monthly salary, by the annualisation method: PAYE is a twelfth of the tax on the
 * annualised salary; UIF is 1% each from employee and employer up to the ceiling; SDL is 1% of the payroll when the
 * employer's annual payroll is above the threshold. Gross, deductions, net and employer cost are kept apart.
 */
export function monthlyPay(grossMinor: number, table: TaxTable, opts: { age?: number; sdlLiable?: boolean; otherDeductionsMinor?: number } = {}): PayslipFigures {
  const annual = (grossMinor * 12) / 100;
  const payeMinor = Math.round((annualIncomeTax(annual, table, opts.age) / 12) * 100);
  const uifBase = Math.min(grossMinor, table.uifCeilingMonthlyMinor);
  const uif = Math.round((uifBase * table.uifRatePct) / 100);
  const sdlMinor = opts.sdlLiable === false ? 0 : Math.round((grossMinor * table.sdlRatePct) / 100);
  const coidaMinor = Math.round((grossMinor * table.coidaRatePct) / 100);
  const other = opts.otherDeductionsMinor ?? 0;
  return {
    grossMinor, payeMinor, uifEmployeeMinor: uif, uifEmployerMinor: uif, sdlMinor, coidaMinor, otherDeductionsMinor: other,
    netMinor: grossMinor - payeMinor - uif - other,
    employerCostMinor: grossMinor + uif + sdlMinor + coidaMinor,
  };
}

/** The staffing budget for the team at a given table: monthly and annual, per position and in total. */
export function staffingBudget(table: TaxTable, positions: readonly { title: string; monthlyGrossMinor: number }[] = OPS_POSITIONS) {
  const annualPayroll = positions.reduce((s, p) => s + p.monthlyGrossMinor * 12, 0);
  const sdlLiable = annualPayroll > table.sdlThresholdAnnualMinor;
  const rows = positions.map((p) => ({ title: p.title, ...monthlyPay(p.monthlyGrossMinor, table, { sdlLiable }) }));
  const sum = (k: keyof PayslipFigures) => rows.reduce((s, r) => s + r[k], 0);
  const monthly: PayslipFigures = {
    grossMinor: sum('grossMinor'), payeMinor: sum('payeMinor'), uifEmployeeMinor: sum('uifEmployeeMinor'), uifEmployerMinor: sum('uifEmployerMinor'),
    sdlMinor: sum('sdlMinor'), coidaMinor: sum('coidaMinor'), otherDeductionsMinor: sum('otherDeductionsMinor'), netMinor: sum('netMinor'), employerCostMinor: sum('employerCostMinor'),
  };
  const annual = Object.fromEntries(Object.entries(monthly).map(([k, v]) => [k, v * 12])) as unknown as PayslipFigures;
  return { rows, monthly, annual, sdlLiable };
}

/** The default onboarding and offboarding steps. */
export const ONBOARDING_STEPS: readonly { step: string; owner: string; dayOffset: number }[] = [
  { step: 'Signed contract of employment and Terms of Reference on file', owner: 'hr', dayOffset: -7 },
  { step: 'Tax number, bank details and ID copy captured (EMP501 records)', owner: 'hr', dayOffset: -3 },
  { step: 'Console account created with the position\'s role; two-factor set up', owner: 'technology', dayOffset: 0 },
  { step: 'Welcome by the line manager; introduction to the Founding Operations Team', owner: 'manager', dayOffset: 0 },
  { step: 'POPIA, confidentiality and code of conduct acknowledged', owner: 'employee', dayOffset: 1 },
  { step: 'QÉRA briefing: what it helps with, and what needs human approval', owner: 'technology', dayOffset: 2 },
  { step: 'First-quarter KPIs and 30-60-90 day plan agreed', owner: 'manager', dayOffset: 7 },
  { step: 'Added to payroll from the start date', owner: 'finance', dayOffset: 7 },
  { step: 'Probation review scheduled', owner: 'hr', dayOffset: 14 },
];
export const OFFBOARDING_STEPS: readonly { step: string; owner: string; dayOffset: number }[] = [
  { step: 'Notice acknowledged in writing and last working day confirmed', owner: 'hr', dayOffset: 0 },
  { step: 'Handover plan agreed with the line manager', owner: 'manager', dayOffset: 2 },
  { step: 'Leave balance and final pay calculated', owner: 'finance', dayOffset: 5 },
  { step: 'Company property, devices and documents returned', owner: 'operations', dayOffset: 0 },
  { step: 'Console access, two-factor and integrations revoked on the last day', owner: 'technology', dayOffset: 0 },
  { step: 'Exit interview held', owner: 'hr', dayOffset: 0 },
  { step: 'UI-19 and certificate of service issued', owner: 'hr', dayOffset: 7 },
];

/** Basic Conditions of Employment Act leave entitlements, in working days. */
export const LEAVE_KINDS = ['annual', 'sick', 'family', 'maternity', 'parental', 'study', 'unpaid'] as const;
export const LEAVE_LABELS: Readonly<Record<(typeof LEAVE_KINDS)[number], string>> = {
  annual: 'Annual leave', sick: 'Sick leave', family: 'Family responsibility leave', maternity: 'Maternity leave', parental: 'Parental leave', study: 'Study leave', unpaid: 'Unpaid leave',
};
