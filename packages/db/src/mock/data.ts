/** Static definition of the fictional "Nordlicht Group" used by the mock seed. */
import type { OrgUnitKind } from '@kollege/shared';

export type Discipline =
  | 'exec' | 'backend' | 'cloud' | 'sre' | 'frontend' | 'mobile' | 'integration' | 'data_eng' | 'ml' | 'analytics'
  | 'secops' | 'appsec' | 'qa' | 'product' | 'design' | 'research' | 'sales' | 'solution' | 'content' | 'pr'
  | 'demand' | 'seo' | 'events' | 'support' | 'csm' | 'onboarding' | 'consulting' | 'accounting' | 'controlling'
  | 'procurement' | 'payroll' | 'hrbp' | 'recruiting' | 'learning' | 'legal' | 'privacy' | 'it' | 'facilities';

export type LocationName = 'Berlin' | 'Munich' | 'Hamburg' | 'Vienna' | 'Zurich' | 'Amsterdam' | 'Lisbon' | 'Remote';

export type UnitDef = {
  code: string;
  name: string;
  kind: OrgUnitKind;
  /** primary parent (null for the company) */
  parent: string | null;
  /** additional (secondary) parents → DAG */
  secondary?: string[];
  description: string;
  /** people in this unit besides the lead (leaf units only) */
  size?: number;
  discipline?: Discipline;
  /** job title of the lead (divisions / departments / teams) */
  leadTitle?: string;
  locations?: Partial<Record<LocationName, number>>;
  /** matrix units (chapter/guild/project): how many members, and whether members get a dotted line to the lead */
  matrix?: { members: number; allocation: [number, number]; dotted: boolean; startedMonthsAgo: number; endsInMonths?: number };
};

const ENG_LOC = { Berlin: 5, Hamburg: 2, Lisbon: 2, Amsterdam: 1, Remote: 2 };
const HQ_LOC = { Berlin: 6, Munich: 2, Hamburg: 1, Remote: 1 };

export const UNITS: UnitDef[] = [
  { code: 'NLG', name: 'Nordlicht Group', kind: 'company', parent: null, description: 'Nordlicht Group SE — B2B software for energy and utilities, headquartered in Berlin.', size: 2, discipline: 'exec', locations: { Berlin: 1 } },

  // ── Engineering ──
  { code: 'ENG', name: 'Engineering', kind: 'division', parent: 'NLG', description: 'Builds and runs the Nordlicht platform and applications.', leadTitle: 'Chief Technology Officer' },
  { code: 'ENG-PLAT', name: 'Platform', kind: 'department', parent: 'ENG', description: 'Shared services, cloud infrastructure and reliability.', leadTitle: 'Head of Platform Engineering' },
  { code: 'ENG-PLAT-CORE', name: 'Core Services', kind: 'team', parent: 'ENG-PLAT', description: 'Identity, billing and messaging services.', size: 16, discipline: 'backend', locations: ENG_LOC },
  { code: 'ENG-PLAT-INFRA', name: 'Cloud Infrastructure', kind: 'team', parent: 'ENG-PLAT', description: 'Kubernetes, networking and infrastructure as code.', size: 13, discipline: 'cloud', locations: ENG_LOC },
  { code: 'ENG-PLAT-SRE', name: 'Site Reliability', kind: 'team', parent: 'ENG-PLAT', description: 'Observability, incident response and on-call.', size: 10, discipline: 'sre', locations: ENG_LOC },
  { code: 'ENG-APP', name: 'Applications', kind: 'department', parent: 'ENG', description: 'Customer-facing web and mobile applications.', leadTitle: 'Head of Application Engineering' },
  { code: 'ENG-APP-WEB', name: 'Web', kind: 'team', parent: 'ENG-APP', description: 'The Nordlicht web portal and design system.', size: 15, discipline: 'frontend', locations: ENG_LOC, leadTitle: 'Engineering Team Lead, Web' },
  { code: 'ENG-APP-MOB', name: 'Mobile', kind: 'team', parent: 'ENG-APP', description: 'iOS and Android field-service apps.', size: 12, discipline: 'mobile', locations: ENG_LOC },
  { code: 'ENG-APP-INT', name: 'Integrations', kind: 'team', parent: 'ENG-APP', description: 'Connectors to SAP, metering and grid systems.', size: 13, discipline: 'integration', locations: ENG_LOC },
  { code: 'ENG-DATA', name: 'Data & AI', kind: 'department', parent: 'ENG', description: 'Data platform, machine learning and analytics.', leadTitle: 'Head of Data & AI' },
  { code: 'ENG-DATA-ENG', name: 'Data Engineering', kind: 'team', parent: 'ENG-DATA', description: 'Pipelines, lakehouse and data quality.', size: 12, discipline: 'data_eng', locations: ENG_LOC },
  { code: 'ENG-DATA-ML', name: 'Machine Learning', kind: 'team', parent: 'ENG-DATA', description: 'Load forecasting and anomaly detection models.', size: 11, discipline: 'ml', locations: ENG_LOC },
  { code: 'ENG-DATA-BI', name: 'Analytics', kind: 'team', parent: 'ENG-DATA', secondary: ['FIN-CTRL'], description: 'Business intelligence and reporting (also serves Controlling).', size: 9, discipline: 'analytics', locations: HQ_LOC },
  { code: 'ENG-SEC', name: 'Security', kind: 'department', parent: 'ENG', description: 'Information and product security.', leadTitle: 'Chief Information Security Officer' },
  { code: 'ENG-SEC-OPS', name: 'Security Operations', kind: 'team', parent: 'ENG-SEC', description: 'SOC, threat detection and vulnerability management.', size: 8, discipline: 'secops', locations: { Berlin: 3, Munich: 1, Remote: 1 } },
  { code: 'ENG-SEC-APP', name: 'Application Security', kind: 'team', parent: 'ENG-SEC', description: 'Secure SDLC, pentests and code reviews.', size: 7, discipline: 'appsec', locations: { Berlin: 2, Hamburg: 1, Remote: 1 } },
  { code: 'ENG-QA', name: 'Quality Engineering', kind: 'department', parent: 'ENG', description: 'Quality strategy and test infrastructure.', leadTitle: 'Head of Quality Engineering' },
  { code: 'ENG-QA-AUTO', name: 'Test Automation', kind: 'team', parent: 'ENG-QA', description: 'End-to-end and performance test automation.', size: 10, discipline: 'qa', locations: { Lisbon: 3, Berlin: 2, Remote: 1 } },

  // ── Product ──
  { code: 'PRD', name: 'Product', kind: 'division', parent: 'NLG', description: 'Product strategy, management and design.', leadTitle: 'Chief Product Officer' },
  { code: 'PRD-MGMT', name: 'Product Management', kind: 'department', parent: 'PRD', description: 'Roadmaps, discovery and delivery.', leadTitle: 'VP Product Management' },
  { code: 'PRD-MGMT-CORE', name: 'Core Product', kind: 'team', parent: 'PRD-MGMT', description: 'Grid operations and asset management products.', size: 9, discipline: 'product', locations: HQ_LOC, leadTitle: 'Group Product Manager, Core' },
  { code: 'PRD-MGMT-GROW', name: 'Growth', kind: 'team', parent: 'PRD-MGMT', description: 'Activation, pricing and self-service.', size: 7, discipline: 'product', locations: HQ_LOC, leadTitle: 'Group Product Manager, Growth' },
  { code: 'PRD-UX', name: 'Design & Research', kind: 'department', parent: 'PRD', description: 'Product design, UX research and the design system.', leadTitle: 'Head of Design' },
  { code: 'PRD-UX-DES', name: 'Product Design', kind: 'team', parent: 'PRD-UX', description: 'Interaction and visual design.', size: 9, discipline: 'design', locations: { Berlin: 3, Amsterdam: 1, Lisbon: 1 }, leadTitle: 'Design Lead' },
  { code: 'PRD-UX-RES', name: 'User Research', kind: 'team', parent: 'PRD-UX', description: 'Qualitative and quantitative user research.', size: 5, discipline: 'research', locations: { Berlin: 2, Hamburg: 1 }, leadTitle: 'Research Lead' },

  // ── Sales ──
  { code: 'SAL', name: 'Sales', kind: 'division', parent: 'NLG', description: 'New business and account management across Europe.', leadTitle: 'Chief Revenue Officer' },
  { code: 'SAL-DACH', name: 'Sales DACH', kind: 'department', parent: 'SAL', description: 'Germany, Austria and Switzerland.', leadTitle: 'VP Sales DACH' },
  { code: 'SAL-DACH-ENT', name: 'Enterprise Accounts', kind: 'team', parent: 'SAL-DACH', description: 'Utilities and grid operators with > 1,000 employees.', size: 14, discipline: 'sales', locations: { Munich: 3, Berlin: 2, Vienna: 1, Zurich: 1, Hamburg: 1 }, leadTitle: 'Sales Director, Enterprise' },
  { code: 'SAL-DACH-MID', name: 'Mid-Market', kind: 'team', parent: 'SAL-DACH', description: 'Municipal utilities (Stadtwerke) and regional suppliers.', size: 15, discipline: 'sales', locations: { Munich: 2, Berlin: 2, Hamburg: 2, Vienna: 1 }, leadTitle: 'Sales Director, Mid-Market' },
  { code: 'SAL-INTL', name: 'Sales International', kind: 'department', parent: 'SAL', description: 'Benelux, Iberia and the Nordics.', leadTitle: 'VP Sales International' },
  { code: 'SAL-INTL-BNL', name: 'Benelux', kind: 'team', parent: 'SAL-INTL', description: 'Netherlands, Belgium and Luxembourg.', size: 9, discipline: 'sales', locations: { Amsterdam: 1 }, leadTitle: 'Country Manager Benelux' },
  { code: 'SAL-INTL-IBR', name: 'Iberia', kind: 'team', parent: 'SAL-INTL', description: 'Portugal and Spain.', size: 8, discipline: 'sales', locations: { Lisbon: 3, Remote: 1 }, leadTitle: 'Country Manager Iberia' },
  { code: 'SAL-INTL-NOR', name: 'Nordics', kind: 'team', parent: 'SAL-INTL', description: 'Denmark, Sweden, Norway and Finland.', size: 7, discipline: 'sales', locations: { Hamburg: 1, Remote: 2 }, leadTitle: 'Country Manager Nordics' },
  { code: 'SAL-OPS', name: 'Sales Operations', kind: 'department', parent: 'SAL', description: 'Revenue operations, deal desk and pre-sales.', leadTitle: 'Head of Sales Operations' },
  { code: 'SAL-OPS-SE', name: 'Solution Engineering', kind: 'team', parent: 'SAL-OPS', secondary: ['CS-PS'], description: 'Pre-sales demos, RFPs and technical deal support.', size: 10, discipline: 'solution', locations: { Munich: 2, Berlin: 2, Amsterdam: 1 } , leadTitle: 'Solution Engineering Lead' },

  // ── Marketing ──
  { code: 'MKT', name: 'Marketing', kind: 'division', parent: 'NLG', description: 'Brand, demand generation and events.', leadTitle: 'Chief Marketing Officer' },
  { code: 'MKT-BRAND', name: 'Brand & Communications', kind: 'department', parent: 'MKT', description: 'Brand, content and public relations.', leadTitle: 'Head of Brand & Communications' },
  { code: 'MKT-BRAND-CNT', name: 'Content', kind: 'team', parent: 'MKT-BRAND', description: 'Editorial, case studies and video.', size: 7, discipline: 'content', locations: { Berlin: 3, Hamburg: 1, Remote: 1 } },
  { code: 'MKT-BRAND-PR', name: 'Public Relations', kind: 'team', parent: 'MKT-BRAND', description: 'Press, analyst relations and internal communications.', size: 5, discipline: 'pr', locations: { Berlin: 2, Munich: 1 } },
  { code: 'MKT-PERF', name: 'Performance Marketing', kind: 'department', parent: 'MKT', description: 'Demand generation, web and SEO.', leadTitle: 'Head of Performance Marketing' },
  { code: 'MKT-PERF-DEM', name: 'Demand Generation', kind: 'team', parent: 'MKT-PERF', description: 'Campaigns, marketing automation and ABM.', size: 8, discipline: 'demand', locations: { Berlin: 2, Amsterdam: 1, Remote: 1 } },
  { code: 'MKT-PERF-WEB', name: 'Web & SEO', kind: 'team', parent: 'MKT-PERF', description: 'nordlicht.example, SEO and conversion optimisation.', size: 6, discipline: 'seo', locations: { Berlin: 2, Lisbon: 1, Remote: 1 } },
  { code: 'MKT-EVT', name: 'Events & Partnerships', kind: 'department', parent: 'MKT', description: 'Trade fairs (E-world, Enlit), partner programme.', size: 7, discipline: 'events', locations: { Berlin: 2, Munich: 1, Vienna: 1 }, leadTitle: 'Head of Events & Partnerships' },

  // ── Customer Success ──
  { code: 'CS', name: 'Customer Success', kind: 'division', parent: 'NLG', description: 'Support, onboarding and professional services.', leadTitle: 'VP Customer Success' },
  { code: 'CS-SUP', name: 'Customer Support', kind: 'department', parent: 'CS', description: '24/7 multilingual customer support.', leadTitle: 'Head of Customer Support' },
  { code: 'CS-SUP-L1', name: 'Support Tier 1', kind: 'team', parent: 'CS-SUP', description: 'First-line support via phone, chat and e-mail.', size: 24, discipline: 'support', locations: { Lisbon: 5, Berlin: 2, Hamburg: 1, Remote: 2 }, leadTitle: 'Support Team Lead, Tier 1' },
  { code: 'CS-SUP-L2', name: 'Support Tier 2', kind: 'team', parent: 'CS-SUP', description: 'Technical second-line support and escalations.', size: 14, discipline: 'support', locations: { Lisbon: 3, Berlin: 2, Remote: 1 }, leadTitle: 'Support Team Lead, Tier 2' },
  { code: 'CS-SUC', name: 'Customer Success Management', kind: 'department', parent: 'CS', description: 'Adoption, renewals and expansion.', leadTitle: 'Head of Customer Success Management' },
  { code: 'CS-SUC-ENT', name: 'Enterprise Success', kind: 'team', parent: 'CS-SUC', description: 'Dedicated CSMs for enterprise accounts.', size: 11, discipline: 'csm', locations: { Munich: 2, Berlin: 2, Vienna: 1, Zurich: 1, Amsterdam: 1 } },
  { code: 'CS-SUC-ONB', name: 'Onboarding', kind: 'team', parent: 'CS-SUC', description: 'Implementation projects for new customers.', size: 10, discipline: 'onboarding', locations: { Berlin: 2, Hamburg: 1, Lisbon: 1 } },
  { code: 'CS-PS', name: 'Professional Services', kind: 'department', parent: 'CS', description: 'Consulting, custom integrations and training.', size: 12, discipline: 'consulting', locations: { Munich: 2, Berlin: 2, Vienna: 1, Remote: 1 }, leadTitle: 'Head of Professional Services' },

  // ── Finance ──
  { code: 'FIN', name: 'Finance', kind: 'division', parent: 'NLG', description: 'Accounting, controlling and procurement.', leadTitle: 'Chief Financial Officer' },
  { code: 'FIN-ACC', name: 'Accounting', kind: 'department', parent: 'FIN', description: 'Group accounting and statutory reporting.', leadTitle: 'Head of Accounting' },
  { code: 'FIN-ACC-AP', name: 'Accounts Payable', kind: 'team', parent: 'FIN-ACC', description: 'Supplier invoices and payments.', size: 6, discipline: 'accounting', locations: { Berlin: 1 } },
  { code: 'FIN-ACC-GL', name: 'General Ledger', kind: 'team', parent: 'FIN-ACC', description: 'Month-end close, consolidation and tax.', size: 6, discipline: 'accounting', locations: { Berlin: 2, Vienna: 1 } },
  { code: 'FIN-CTRL', name: 'Controlling & FP&A', kind: 'department', parent: 'FIN', description: 'Planning, forecasting and business partnering.', size: 8, discipline: 'controlling', locations: { Berlin: 2, Munich: 1 }, leadTitle: 'Head of Controlling' },
  { code: 'FIN-PROC', name: 'Procurement', kind: 'department', parent: 'FIN', description: 'Strategic sourcing and vendor management.', size: 5, discipline: 'procurement', locations: { Berlin: 1, Hamburg: 1 }, leadTitle: 'Head of Procurement' },

  // ── People & Culture ──
  { code: 'PPL', name: 'People & Culture', kind: 'division', parent: 'NLG', description: 'HR operations, talent acquisition and development.', leadTitle: 'Chief People Officer' },
  { code: 'PPL-HR', name: 'HR Operations', kind: 'department', parent: 'PPL', description: 'Payroll, benefits, HR systems and business partnering.', leadTitle: 'Head of HR Operations' },
  { code: 'PPL-HR-PAY', name: 'Payroll & Benefits', kind: 'team', parent: 'PPL-HR', description: 'Payroll in DE/AT/CH/NL/PT, pensions and benefits.', size: 6, discipline: 'payroll', locations: { Berlin: 3, Vienna: 1, Lisbon: 1 } },
  { code: 'PPL-HR-BP', name: 'HR Business Partners', kind: 'team', parent: 'PPL-HR', description: 'HR business partners and HR systems.', size: 7, discipline: 'hrbp', locations: { Berlin: 3, Munich: 1, Amsterdam: 1 } },
  { code: 'PPL-TAL', name: 'Talent Acquisition', kind: 'department', parent: 'PPL', description: 'Recruiting, employer branding and onboarding.', size: 9, discipline: 'recruiting', locations: { Berlin: 3, Lisbon: 1, Remote: 1 }, leadTitle: 'Head of Talent Acquisition' },
  { code: 'PPL-LND', name: 'Learning & Development', kind: 'department', parent: 'PPL', description: 'Leadership programmes, training and coaching.', size: 5, discipline: 'learning', locations: { Berlin: 2, Hamburg: 1 }, leadTitle: 'Head of Learning & Development' },

  // ── Operations & Legal ──
  { code: 'OPS', name: 'Operations & Legal', kind: 'division', parent: 'NLG', description: 'Legal, compliance, corporate IT and facilities.', leadTitle: 'Chief Operating Officer & General Counsel' },
  { code: 'OPS-LEG', name: 'Legal & Compliance', kind: 'department', parent: 'OPS', description: 'Contracts, data protection and compliance.', leadTitle: 'Head of Legal' },
  { code: 'OPS-LEG-CON', name: 'Contracts', kind: 'team', parent: 'OPS-LEG', description: 'Customer and supplier contracts.', size: 5, discipline: 'legal', locations: { Berlin: 2, Munich: 1 } },
  { code: 'OPS-LEG-DP', name: 'Data Protection', kind: 'team', parent: 'OPS-LEG', secondary: ['ENG-SEC'], description: 'GDPR, privacy by design, DPO office.', size: 4, discipline: 'privacy', locations: { Berlin: 2, Vienna: 1 } },
  { code: 'OPS-IT', name: 'Corporate IT', kind: 'department', parent: 'OPS', description: 'Workplace IT, SaaS administration and IT security.', leadTitle: 'Head of Corporate IT' },
  { code: 'OPS-IT-WP', name: 'Workplace Services', kind: 'team', parent: 'OPS-IT', description: 'Laptops, identity and the service desk.', size: 9, discipline: 'it', locations: { Berlin: 3, Munich: 1, Lisbon: 1, Hamburg: 1 } },
  { code: 'OPS-FAC', name: 'Facilities', kind: 'department', parent: 'OPS', description: 'Offices in Berlin, Munich, Hamburg, Vienna, Zurich, Amsterdam and Lisbon.', size: 7, discipline: 'facilities', locations: { Berlin: 2, Munich: 1, Hamburg: 1, Vienna: 1, Zurich: 1, Amsterdam: 1, Lisbon: 1 }, leadTitle: 'Head of Facilities' },

  // ── Matrix units (real DAG: chapters/guilds with several parents, cross-division projects) ──
  { code: 'GLD-FE', name: 'Frontend Guild', kind: 'guild', parent: 'ENG-APP', secondary: ['PRD-UX', 'MKT-PERF-WEB'], description: 'Frontend practices, the design system and web performance.', matrix: { members: 16, allocation: [5, 10], dotted: false, startedMonthsAgo: 48 } },
  { code: 'GLD-API', name: 'API Guild', kind: 'guild', parent: 'ENG-PLAT', secondary: ['ENG-APP-INT', 'CS-PS'], description: 'API design guidelines, versioning and the public developer portal.', matrix: { members: 12, allocation: [5, 10], dotted: false, startedMonthsAgo: 40 } },
  { code: 'GLD-A11Y', name: 'Accessibility Guild', kind: 'guild', parent: 'PRD-UX', secondary: ['ENG-APP', 'MKT-BRAND'], description: 'WCAG 2.2 / BFSG compliance across products and marketing.', matrix: { members: 9, allocation: [5, 10], dotted: false, startedMonthsAgo: 26 } },
  { code: 'GLD-SUS', name: 'Sustainability Guild', kind: 'guild', parent: 'OPS', secondary: ['PPL', 'FIN', 'MKT'], description: 'CSRD reporting, green IT and the company carbon budget.', matrix: { members: 10, allocation: [5, 5], dotted: false, startedMonthsAgo: 30 } },
  { code: 'CHP-SEC', name: 'Security Chapter', kind: 'chapter', parent: 'ENG-SEC', secondary: ['ENG-PLAT', 'OPS-IT', 'OPS-LEG'], description: 'Security champions embedded in every engineering and IT team.', matrix: { members: 12, allocation: [10, 20], dotted: true, startedMonthsAgo: 60 } },
  { code: 'CHP-QA', name: 'QA Chapter', kind: 'chapter', parent: 'ENG-QA', secondary: ['ENG-APP', 'ENG-PLAT'], description: 'Quality engineers embedded in product teams.', matrix: { members: 8, allocation: [20, 40], dotted: true, startedMonthsAgo: 44 } },
  { code: 'CHP-AGILE', name: 'Agile Coaching Chapter', kind: 'chapter', parent: 'PPL-LND', secondary: ['ENG', 'PRD'], description: 'Agile coaches and scrum masters across Engineering and Product.', matrix: { members: 6, allocation: [20, 50], dotted: true, startedMonthsAgo: 36 } },
  { code: 'CNC-DATA', name: 'Data Council', kind: 'guild', parent: 'ENG-DATA', secondary: ['PRD-MGMT', 'FIN-CTRL', 'MKT-PERF'], description: 'Data governance, the metrics catalogue and data ownership.', matrix: { members: 10, allocation: [5, 10], dotted: false, startedMonthsAgo: 20 } },
  { code: 'PRJ-AURORA', name: 'Project Aurora', kind: 'project', parent: 'ENG', secondary: ['PRD'], description: 'AI assistant for grid operators (LLM copilot in the operations console).', matrix: { members: 14, allocation: [30, 60], dotted: true, startedMonthsAgo: 9, endsInMonths: 9 } },
  { code: 'PRJ-POLARIS', name: 'Project Polaris', kind: 'project', parent: 'PRD', secondary: ['ENG', 'SAL'], description: 'New usage-based pricing and packaging.', matrix: { members: 9, allocation: [20, 40], dotted: true, startedMonthsAgo: 6, endsInMonths: 4 } },
  { code: 'PRJ-KOMPASS', name: 'Project Kompass', kind: 'project', parent: 'OPS', secondary: ['FIN', 'PPL'], description: 'Migration of finance and HR processes to a new ERP.', matrix: { members: 8, allocation: [20, 50], dotted: true, startedMonthsAgo: 14, endsInMonths: 3 } },
];

/** Base job titles per discipline; `ladder` = prefix Junior/Senior/Staff/Principal by seniority. */
export const DISCIPLINES: Record<Discipline, { titles: string[]; ladder: 'tech' | 'business' | 'none'; contractorShare: number; clearance?: boolean }> = {
  exec: { titles: ['Chief of Staff', 'Executive Assistant to the CEO'], ladder: 'none', contractorShare: 0 },
  backend: { titles: ['Backend Engineer', 'Software Engineer'], ladder: 'tech', contractorShare: 0.2 },
  cloud: { titles: ['Cloud Engineer', 'DevOps Engineer', 'Platform Engineer'], ladder: 'tech', contractorShare: 0.25 },
  sre: { titles: ['Site Reliability Engineer'], ladder: 'tech', contractorShare: 0.15, clearance: true },
  frontend: { titles: ['Frontend Engineer', 'Software Engineer'], ladder: 'tech', contractorShare: 0.2 },
  mobile: { titles: ['iOS Developer', 'Android Developer', 'Mobile Engineer'], ladder: 'tech', contractorShare: 0.3 },
  integration: { titles: ['Integration Engineer', 'Software Engineer', 'SAP Developer'], ladder: 'tech', contractorShare: 0.3 },
  data_eng: { titles: ['Data Engineer', 'Analytics Engineer'], ladder: 'tech', contractorShare: 0.25 },
  ml: { titles: ['Machine Learning Engineer', 'Data Scientist'], ladder: 'tech', contractorShare: 0.15 },
  analytics: { titles: ['Data Analyst', 'BI Developer'], ladder: 'business', contractorShare: 0.15 },
  secops: { titles: ['Security Analyst', 'Security Engineer'], ladder: 'tech', contractorShare: 0.1, clearance: true },
  appsec: { titles: ['Application Security Engineer', 'Penetration Tester'], ladder: 'tech', contractorShare: 0.2, clearance: true },
  qa: { titles: ['QA Engineer', 'Test Automation Engineer'], ladder: 'tech', contractorShare: 0.35 },
  product: { titles: ['Product Manager', 'Product Owner'], ladder: 'business', contractorShare: 0.05 },
  design: { titles: ['Product Designer', 'UX Designer', 'UI Designer'], ladder: 'business', contractorShare: 0.15 },
  research: { titles: ['UX Researcher'], ladder: 'business', contractorShare: 0.1 },
  sales: { titles: ['Account Executive', 'Key Account Manager', 'Sales Development Representative'], ladder: 'business', contractorShare: 0.03 },
  solution: { titles: ['Solution Engineer', 'Presales Consultant'], ladder: 'business', contractorShare: 0.1 },
  content: { titles: ['Content Marketing Manager', 'Copywriter', 'Video Producer'], ladder: 'business', contractorShare: 0.25 },
  pr: { titles: ['PR Manager', 'Communications Manager'], ladder: 'business', contractorShare: 0.1 },
  demand: { titles: ['Demand Generation Manager', 'Marketing Automation Specialist', 'Campaign Manager'], ladder: 'business', contractorShare: 0.15 },
  seo: { titles: ['SEO Specialist', 'Web Developer', 'Conversion Rate Manager'], ladder: 'business', contractorShare: 0.25 },
  events: { titles: ['Event Manager', 'Partner Manager'], ladder: 'business', contractorShare: 0.1 },
  support: { titles: ['Customer Support Specialist', 'Technical Support Engineer'], ladder: 'business', contractorShare: 0.2 },
  csm: { titles: ['Customer Success Manager'], ladder: 'business', contractorShare: 0.05 },
  onboarding: { titles: ['Implementation Consultant', 'Onboarding Specialist'], ladder: 'business', contractorShare: 0.15 },
  consulting: { titles: ['Technical Consultant', 'Solution Architect', 'Trainer'], ladder: 'business', contractorShare: 0.3 },
  accounting: { titles: ['Accountant', 'Accounts Payable Specialist', 'Tax Specialist'], ladder: 'business', contractorShare: 0.05 },
  controlling: { titles: ['Financial Controller', 'FP&A Analyst'], ladder: 'business', contractorShare: 0.05 },
  procurement: { titles: ['Buyer', 'Procurement Manager'], ladder: 'business', contractorShare: 0.05 },
  payroll: { titles: ['Payroll Specialist', 'Benefits Specialist'], ladder: 'business', contractorShare: 0.05 },
  hrbp: { titles: ['HR Business Partner', 'HR Generalist'], ladder: 'business', contractorShare: 0.05 },
  recruiting: { titles: ['Recruiter', 'Talent Sourcer', 'Employer Branding Manager'], ladder: 'business', contractorShare: 0.2 },
  learning: { titles: ['Learning & Development Specialist', 'Agile Coach'], ladder: 'business', contractorShare: 0.2 },
  legal: { titles: ['Legal Counsel', 'Paralegal', 'Contract Manager'], ladder: 'business', contractorShare: 0.05, clearance: true },
  privacy: { titles: ['Data Protection Specialist', 'Compliance Manager'], ladder: 'business', contractorShare: 0.05, clearance: true },
  it: { titles: ['IT Support Specialist', 'System Administrator', 'IT Service Manager'], ladder: 'business', contractorShare: 0.2, clearance: true },
  facilities: { titles: ['Facility Manager', 'Office Manager', 'Workplace Coordinator'], ladder: 'none', contractorShare: 0.1 },
};

export const LOCATIONS: Record<LocationName, { country: string; timezone: string; phone: string }> = {
  Berlin: { country: 'DE', timezone: 'Europe/Berlin', phone: '+49 30' },
  Munich: { country: 'DE', timezone: 'Europe/Berlin', phone: '+49 89' },
  Hamburg: { country: 'DE', timezone: 'Europe/Berlin', phone: '+49 40' },
  Vienna: { country: 'AT', timezone: 'Europe/Vienna', phone: '+43 1' },
  Zurich: { country: 'CH', timezone: 'Europe/Zurich', phone: '+41 44' },
  Amsterdam: { country: 'NL', timezone: 'Europe/Amsterdam', phone: '+31 20' },
  Lisbon: { country: 'PT', timezone: 'Europe/Lisbon', phone: '+351 21' },
  Remote: { country: 'DE', timezone: 'Europe/Berlin', phone: '+49 151' },
};

/** Countries of remote workers. */
export const REMOTE_COUNTRIES: { country: string; timezone: string; phone: string; weight: number }[] = [
  { country: 'DE', timezone: 'Europe/Berlin', phone: '+49 152', weight: 5 },
  { country: 'AT', timezone: 'Europe/Vienna', phone: '+43 664', weight: 1 },
  { country: 'PL', timezone: 'Europe/Warsaw', phone: '+48 501', weight: 2 },
  { country: 'ES', timezone: 'Europe/Madrid', phone: '+34 612', weight: 2 },
  { country: 'IT', timezone: 'Europe/Rome', phone: '+39 320', weight: 1 },
  { country: 'FR', timezone: 'Europe/Paris', phone: '+33 6', weight: 1 },
  { country: 'SE', timezone: 'Europe/Stockholm', phone: '+46 70', weight: 1 },
  { country: 'DK', timezone: 'Europe/Copenhagen', phone: '+45 20', weight: 1 },
  { country: 'NL', timezone: 'Europe/Amsterdam', phone: '+31 6', weight: 1 },
  { country: 'PT', timezone: 'Europe/Lisbon', phone: '+351 91', weight: 1 },
];

export const LANGUAGES_BY_COUNTRY: Record<string, string> = {
  DE: 'German', AT: 'German', CH: 'German', NL: 'Dutch', PT: 'Portuguese', PL: 'Polish', ES: 'Spanish',
  IT: 'Italian', FR: 'French', SE: 'Swedish', DK: 'Danish',
};

export const CONTRACTOR_COMPANIES = [
  'Brightlane Consulting GmbH', 'Alpenwerk IT Services GmbH', 'Kanaalstad Digital B.V.', 'Tejo Software Lda.',
  'Elbcode Freelancer Netzwerk', 'Isarlabs GmbH', 'Nordwind Interim Management', 'Donau Solutions GmbH',
  'Atlantico Tech Partners Lda.', 'Self-employed (Freelancer)',
];

export const END_REASONS = ['Resignation', 'Resignation', 'Resignation', 'Relocation', 'Career change', 'Mutual agreement', 'Retirement', 'Parental leave (extended)'];

export const SENIORITIES = ['junior', 'mid', 'senior', 'staff', 'principal', 'lead', 'head', 'executive'] as const;
export type Seniority = (typeof SENIORITIES)[number];

export const ATTRIBUTE_DEFINITIONS = [
  { key: 'seniority', label: 'Seniority', value_type: 'enum', enum_values: [...SENIORITIES], description: 'Career level of the current role.' },
  { key: 'employment_level', label: 'Employment level (%)', value_type: 'number', enum_values: null, description: 'Contracted working time in percent of full time.' },
  { key: 'cost_center', label: 'Cost center', value_type: 'text', enum_values: null, description: 'Cost center the person is booked on.' },
  { key: 'work_model', label: 'Work model', value_type: 'enum', enum_values: ['remote', 'hybrid', 'office'], description: 'Agreed work model.' },
  { key: 'languages', label: 'Languages', value_type: 'text', enum_values: null, description: 'Working languages, comma-separated.' },
  { key: 'security_clearance', label: 'Security clearance', value_type: 'boolean', enum_values: null, description: 'Has access to restricted customer/grid data (background check passed).' },
] as const;
