/**
 * The contract templates Legal Affairs starts with. Each is plain text: a line starting with a number ("4. Leave")
 * is a heading, a line starting with "- " is a list item, and {{placeholders}} are filled from the people and
 * partners involved when a contract is generated. They follow South African law (the Basic Conditions of Employment
 * Act, the Labour Relations Act, POPIA and the Companies Act) and are starting points: Legal Counsel reviews each
 * template, and each contract, before it is signed.
 */

const EMPLOYMENT_COMMON = `5. Hours of work
The Employee's ordinary hours of work are {{employee.hours_per_week}} hours a week, Monday to Friday, within the limits of the Basic Conditions of Employment Act 75 of 1997 ("BCEA"). Quintara's members keep evenings and weekends, so the Employee may be asked to work at events outside ordinary hours; overtime is by agreement and is paid or given as time off as the BCEA requires, unless the Employee earns above the threshold set under section 6(3) of the BCEA.

6. Remuneration
The Employee will be paid {{salary.amount}} {{salary.period}} (gross), by electronic transfer on or before the last working day of each month. The Company deducts PAYE, UIF and any other deduction required by law, and any deduction the Employee agrees to in writing. Remuneration is reviewed annually; an increase is not guaranteed.

7. Leave
- Annual leave: {{employee.leave_days}} working days in each annual leave cycle, on full pay, taken at times agreed with the Company.
- Sick leave: as section 22 of the BCEA provides, in each sick leave cycle of 36 months. A medical certificate is required for more than two consecutive days, or more than twice in eight weeks.
- Family responsibility leave and maternity, parental, adoption and commissioning parental leave as the BCEA provides.

8. Duties
The Employee will carry out the duties of the position set out in Schedule A and any reasonable instruction of the Company that fits the Employee's skills, and will act in good faith and in the Company's interests. While employed, the Employee will not take on other paid work that conflicts with these duties without the Company's written consent.

9. Confidentiality and members' information
The Employee will keep confidential, during employment and after it ends, all information about the Company's members, guests, partners, business and finances. Members' personal information is processed only for the purpose for which it was given and in line with the Protection of Personal Information Act 4 of 2013 ("POPIA") and the Company's privacy policies. The Employee consents to the Company processing the Employee's own personal information for employment, payroll, tax and legal purposes.

10. Intellectual property
Everything the Employee creates in the course of employment (including content, designs, software and know-how) belongs to the Company. The Employee will do what is reasonably needed to confirm this.

11. Conduct and discipline
The Employee will comply with the Company's policies, code of conduct and disciplinary code, as amended from time to time. Discipline will be procedurally and substantively fair, as the Labour Relations Act 66 of 1995 ("LRA") and its Code of Good Practice require.

12. Termination
After probation, either party may end this agreement by giving written notice of at least one calendar month (or the period required by section 37 of the BCEA, if longer). The Company may end it summarily for serious misconduct, after a fair process. On termination the Employee returns all Company property and information.

13. Disputes
Any dispute about this agreement or its ending is referred to the Commission for Conciliation, Mediation and Arbitration (CCMA) or the appropriate forum under the LRA.

14. General
This agreement, with its schedule, is the whole agreement between the parties and replaces earlier arrangements. A change is valid only in writing signed by both parties. South African law applies.

Schedule A: the position
Title: {{job.title}}
Department: {{job.department}}
Reports to: {{job.reports_to}}
Purpose: {{job.purpose}}
Key responsibilities:
{{job.responsibilities}}
Measures of success:
{{job.kpis}}`;

export const STARTING_TEMPLATES: { kind: string; title: string; body: string }[] = [
  {
    kind: 'employment_permanent',
    title: 'Contract of employment (permanent)',
    body: `This contract of employment is entered into between {{company.legal_name}} (registration number {{company.registration}}), of {{company.address}} ("the Company"), and {{employee.full_name}}, identity or passport number {{employee.id_number}}, of {{employee.address}} ("the Employee").

1. Appointment
The Company appoints the Employee as {{job.title}} in the {{job.department}} department, and the Employee accepts. Employment is permanent and starts on {{employee.start_date}}.

2. Probation
The first {{employee.probation_months}} months are a probationary period, during which the Company will assess the Employee's performance and suitability, give guidance and training, and may extend probation or end employment on one week's notice after a fair process, as Schedule 8 of the LRA requires.

3. Place of work
The Employee will work at {{employee.work_location}}, and at Quintara's experiences and partners' venues as the role requires.

4. Reporting
The Employee reports to {{job.reports_to}}, or to another person the Company names.

${EMPLOYMENT_COMMON}`,
  },
  {
    kind: 'employment_fixed_term',
    title: 'Contract of employment (fixed term)',
    body: `This fixed-term contract of employment is entered into between {{company.legal_name}} (registration number {{company.registration}}), of {{company.address}} ("the Company"), and {{employee.full_name}}, identity or passport number {{employee.id_number}}, of {{employee.address}} ("the Employee").

1. Appointment and term
The Company appoints the Employee as {{job.title}} in the {{job.department}} department for a fixed term from {{employee.start_date}} to {{employee.end_date}}, when employment ends automatically without notice. The fixed term is justified because the work is of limited or defined duration, as section 198B of the LRA requires; the Employee has no expectation of renewal or of permanent employment unless agreed in writing.

2. Probation
The first {{employee.probation_months}} months are a probationary period, assessed fairly as Schedule 8 of the LRA requires.

3. Place of work
The Employee will work at {{employee.work_location}}, and at Quintara's experiences and partners' venues as the role requires.

4. Reporting
The Employee reports to {{job.reports_to}}, or to another person the Company names.

${EMPLOYMENT_COMMON}`,
  },
  {
    kind: 'internship',
    title: 'Internship agreement',
    body: `This internship agreement is entered into between {{company.legal_name}} (registration number {{company.registration}}) ("the Company") and {{employee.full_name}}, identity or passport number {{employee.id_number}} ("the Intern").

1. The internship
The Intern joins the {{job.department}} department as {{job.title}} from {{employee.start_date}} to {{employee.end_date}}, to gain practical experience under the guidance of {{job.reports_to}}.

2. Stipend
The Company pays the Intern a monthly stipend of {{salary.amount}} {{salary.period}}, less deductions required by law.

3. Hours and leave
The Intern works {{employee.hours_per_week}} hours a week and has leave as the BCEA provides for the length of the internship.

4. Learning
The Company will give the Intern meaningful work, regular feedback and a written reference at the end, and the Intern will take part fully and keep a record of the work done.

5. Confidentiality, members' information and intellectual property
The Intern keeps all information about members, guests, partners and the Company confidential, processes personal information only as POPIA allows, and assigns to the Company everything created during the internship.

6. Ending early
Either party may end the internship on one week's written notice.

7. General
This is the whole agreement; changes must be in writing. South African law applies.`,
  },
  {
    kind: 'contractor',
    title: 'Independent contractor agreement',
    body: `This agreement is entered into between {{company.legal_name}} (registration number {{company.registration}}) ("Quintara") and {{counterparty.name}} ("the Contractor").

1. Services
The Contractor will provide the services described in Schedule A from {{contract.start_date}}{{contract.until}}, using its own skill, judgement, tools and methods.

2. Independent contractor
The Contractor is not an employee of Quintara, is responsible for its own tax, VAT and statutory registrations, and is not entitled to employee benefits. Nothing here creates employment, partnership or agency.

3. Fees
Quintara pays the fees in Schedule A ({{contract.value}}) within 30 days of a valid tax invoice. Expenses are reimbursed only if approved in writing beforehand.

4. Confidentiality and members' information
The Contractor keeps all information about Quintara's members, guests, partners and business confidential, and processes personal information only on Quintara's instructions and as POPIA requires, with appropriate security safeguards.

5. Intellectual property
Work product created for Quintara belongs to Quintara on payment. The Contractor warrants that it does not infringe anyone's rights.

6. Termination
Either party may end this agreement on 30 days' written notice, or at once if the other materially breaches it and does not remedy the breach within 7 days of notice.

7. General
This is the whole agreement; changes must be in writing signed by both. South African law applies.

Schedule A: services and fees
{{contract.notes}}`,
  },
  {
    kind: 'nda',
    title: 'Mutual non-disclosure agreement',
    body: `This mutual non-disclosure agreement is entered into between {{company.legal_name}} (registration number {{company.registration}}) ("Quintara") and {{counterparty.name}} ("the Counterparty").

1. Purpose
The parties will share confidential information to explore {{contract.notes}} ("the Purpose").

2. Confidential information
Confidential information is any information disclosed by one party to the other that is marked confidential or would reasonably be understood to be confidential, including information about Quintara's members, guests, partners, prices and plans.

3. Obligations
Each party will use the other's confidential information only for the Purpose, protect it with at least reasonable care, and share it only with people who need it for the Purpose and are bound to keep it confidential. Personal information is processed only as POPIA allows.

4. Exceptions
These obligations do not apply to information that is public through no fault of the recipient, already lawfully known to it, independently developed, or required to be disclosed by law (after prompt notice to the other party where allowed).

5. Term
This agreement starts on {{contract.start_date}} and the obligations last for three years after the last disclosure.

6. Return
On request, each party returns or destroys the other's confidential information.

7. General
No licence or obligation to do business is created. South African law applies.`,
  },
  {
    kind: 'partner',
    title: 'Lifestyle partner agreement',
    body: `This agreement is entered into between {{company.legal_name}} (registration number {{company.registration}}) ("Quintara") and {{counterparty.name}}, of {{partner.address}} ("the Partner").

1. Purpose
The Partner joins Quintara's lifestyle partner directory, where Quintara's members can learn about and book the Partner's offering, and offers members the privileges set out below.

2. Members' privileges
The Partner offers Quintara members: {{partner.offer}}
Privileges apply to members who identify themselves through the Quintara app, subject to availability and the terms published with each privilege.

3. Bookings
Quintara, its concierge and QÉRA, Quintara's assistant, may make bookings on members' behalf. The Partner confirms or declines each booking promptly through the private link it receives, and contracts directly with the member for the service it provides.

4. Term
This agreement starts on {{contract.start_date}}{{contract.until}} and continues until either party ends it on 30 days' written notice.

5. Brand and listing
Each party may use the other's name and logo only to describe the partnership, in the form approved by the other. Quintara decides how the Partner is presented in its apps.

6. Members' personal information
The Partner uses members' personal information only to provide the booked service, keeps it secure, and does not market to members without their consent, as POPIA requires.

7. Quality and conduct
The Partner provides its services with care and skill, in line with the law and its own licences, and treats members with discretion.

8. Liability
Each party is responsible for its own services and staff. The Partner indemnifies Quintara against claims arising from the Partner's services.

9. Focal point
{{partner.contact}}

10. General
This is the whole agreement; changes must be in writing. South African law applies.`,
  },
  {
    kind: 'service_provider',
    title: 'Service provider agreement',
    body: `This agreement is entered into between {{company.legal_name}} (registration number {{company.registration}}) ("Quintara") and {{counterparty.name}} ("the Provider").

1. Services
The Provider's services are listed in Quintara's Lifestyle directory, where guests and members may ask to book them. Quintara's concierge arranges each request with the Provider. Services: {{service.description}}

2. Prices and packages
The Provider sets the packages and indicative prices shown to members, and confirms the final price before each booking. {{contract.value_sentence}}

3. Standards
The Provider delivers its services with professional skill and care, holds every licence, permit and insurance its services require, and keeps them in force.

4. Members' personal information
The Provider uses personal information received through Quintara only to provide the booked service, keeps it secure, and does not use it for marketing, as POPIA requires.

5. Term
This agreement starts on {{contract.start_date}}{{contract.until}} and continues until either party ends it on 30 days' written notice.

6. Liability and insurance
The Provider is responsible for its services, staff and equipment, and indemnifies Quintara against claims arising from them.

7. Focal point
{{service.contact}}

8. General
This is the whole agreement; changes must be in writing. South African law applies.`,
  },
  {
    kind: 'sponsorship',
    title: 'Sponsorship agreement',
    body: `This agreement is entered into between {{company.legal_name}} (registration number {{company.registration}}) ("Quintara") and {{counterparty.name}} ("the Sponsor").

1. Sponsorship
The Sponsor sponsors {{contract.notes}} for {{contract.value}}, from {{contract.start_date}}{{contract.until}}.

2. What the Sponsor receives
Recognition at the sponsored experiences and in Quintara's communications as agreed in writing. Quintara keeps editorial control and never shares members' personal information with the Sponsor without their consent.

3. Payment
The Sponsor pays within 30 days of Quintara's tax invoice.

4. Brand use
Each party uses the other's marks only as approved in writing.

5. Termination
Either party may end this agreement if the other materially breaches it and does not remedy the breach within 14 days of written notice.

6. General
This is the whole agreement; changes must be in writing. South African law applies.`,
  },
];
