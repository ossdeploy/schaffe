/** Static definition of the fictional "Black Forest Sensors" used by the mock seed. */
import type { OrgUnitKind } from '@schaffe/shared';

export type Discipline =
  | 'exec' | 'ml' | 'robotics_research' | 'software' | 'robotics' | 'mechanical' | 'electronics' | 'workshop' | 'sales' | 'marketing' | 'accounting' | 'people';

export type LocationName = 'Freiburg' | 'Munich' | 'Zurich' | 'Remote';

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

const HQ_LOC = { Freiburg: 6, Munich: 3, Zurich: 1, Remote: 1 };

export const UNITS: UnitDef[] = [
  { code: 'BFS', name: 'Black Forest Sensors', kind: 'company', parent: null, description: 'Black Forest Sensors GmbH builds sensors for robots: they feel, see and measure distance. Headquartered in Freiburg.', size: 2, discipline: 'exec', locations: { Freiburg: 1 } },

  { code: 'RES', name: 'Research', kind: 'division', parent: 'BFS', description: 'New ways for robots to feel and see.', leadTitle: 'Head of Research' },
  { code: 'RES-ML', name: 'Machine Learning', kind: 'team', parent: 'RES', description: 'Models that turn sensor data into objects, people and distances.', size: 7, discipline: 'ml', locations: { Freiburg: 2, Zurich: 2 } },
  { code: 'RES-LAB', name: 'Sensor Lab', kind: 'team', parent: 'RES', description: 'Experiments and prototypes for new sensors.', size: 6, discipline: 'robotics_research', locations: { Zurich: 3, Freiburg: 1 } },

  { code: 'ENG', name: 'Engineering', kind: 'division', parent: 'BFS', description: 'Designs, builds and maintains our sensors and their software.', leadTitle: 'Chief Technology Officer' },
  { code: 'ENG-SW', name: 'Software Engineering', kind: 'team', parent: 'ENG', description: 'Sensor dashboard, interfaces and measurement data.', size: 10, discipline: 'software', locations: HQ_LOC },
  { code: 'ENG-ROB', name: 'Robotics Engineering', kind: 'team', parent: 'ENG', description: 'Fits our sensors to the robots of our customers: drivers, calibration and commissioning.', size: 8, discipline: 'robotics', locations: { Munich: 3, Freiburg: 2 } },
  { code: 'ENG-MEC', name: 'Mechanical Design', kind: 'team', parent: 'ENG', description: 'Construction of housings and mounts, from CAD to series production.', size: 6, discipline: 'mechanical', locations: { Munich: 1 } },
  { code: 'ENG-ELE', name: 'Electronics', kind: 'team', parent: 'ENG', description: 'Circuit boards and the firmware of our sensors.', size: 8, discipline: 'electronics', locations: { Freiburg: 3, Munich: 1 } },
  { code: 'ENG-WRK', name: 'Workshop', kind: 'team', parent: 'ENG', description: 'Milling, 3D printing, assembly and testing: prototypes and small series.', size: 10, discipline: 'workshop', locations: { Freiburg: 1 } },

  { code: 'SAL', name: 'Sales', kind: 'division', parent: 'BFS', description: 'Robot manufacturers and factories, from the first demo to the contract and support.', size: 12, discipline: 'sales', locations: HQ_LOC, leadTitle: 'Head of Sales' },
  { code: 'MKT', name: 'Marketing', kind: 'division', parent: 'BFS', description: 'Website, trade fairs, press and campaigns.', size: 6, discipline: 'marketing', locations: { Freiburg: 3, Remote: 1 }, leadTitle: 'Head of Marketing' },

  { code: 'FIN', name: 'Finance', kind: 'division', parent: 'BFS', description: 'Money, contracts and people administration.', leadTitle: 'Chief Financial Officer' },
  { code: 'FIN-ACC', name: 'Accounting', kind: 'team', parent: 'FIN', description: 'Invoices, payments, taxes, purchasing and budgets.', size: 5, discipline: 'accounting', locations: { Freiburg: 1 } },
  { code: 'FIN-PPL', name: 'People', kind: 'team', parent: 'FIN', description: 'Hiring, payroll, contracts of employment and HR questions.', size: 5, discipline: 'people', locations: { Freiburg: 1 } },

  // ── Matrix units (several parents) ──
  { code: 'GLD-SAFE', name: 'Robot Safety Guild', kind: 'guild', parent: 'ENG', secondary: ['RES', 'SAL'], description: 'Safe work with robots: norms, risk assessments and lessons from incidents.', matrix: { members: 8, allocation: [5, 10], dotted: false, startedMonthsAgo: 30 } },
  { code: 'PRJ-ATLAS', name: 'Project Atlas', kind: 'project', parent: 'ENG', secondary: ['RES'], description: 'Our next sensor: a skin that lets grippers feel what they hold.', matrix: { members: 9, allocation: [30, 60], dotted: true, startedMonthsAgo: 9, endsInMonths: 9 } },
];

/** Base job titles per discipline; `ladder` = prefix Junior/Senior/Principal by seniority. */
export const DISCIPLINES: Record<Discipline, { titles: string[]; ladder: 'tech' | 'business' | 'none'; contractorShare: number; clearance?: boolean }> = {
  exec: { titles: ['Chief of Staff', 'Executive Assistant'], ladder: 'none', contractorShare: 0 },
  ml: { titles: ['Machine Learning Engineer'], ladder: 'tech', contractorShare: 0.05 },
  robotics_research: { titles: ['Research Scientist'], ladder: 'tech', contractorShare: 0.05 },
  software: { titles: ['Backend Engineer', 'Frontend Engineer'], ladder: 'tech', contractorShare: 0.2, clearance: true },
  robotics: { titles: ['Robotics Engineer'], ladder: 'tech', contractorShare: 0.15 },
  mechanical: { titles: ['Mechanical Engineer'], ladder: 'tech', contractorShare: 0.15 },
  electronics: { titles: ['Electronics Engineer', 'Firmware Engineer'], ladder: 'tech', contractorShare: 0.1 },
  workshop: { titles: ['CNC Machinist', '3D Printing Technician', 'Electronics Technician', 'Quality Inspector'], ladder: 'business', contractorShare: 0.05 },
  sales: { titles: ['Account Manager', 'Sales Engineer'], ladder: 'business', contractorShare: 0.05 },
  marketing: { titles: ['Marketing Manager'], ladder: 'business', contractorShare: 0.2 },
  accounting: { titles: ['Accountant'], ladder: 'business', contractorShare: 0.05 },
  people: { titles: ['HR Manager', 'Recruiter'], ladder: 'none', contractorShare: 0.05 },
};

/** Where the offices are, and which company runs them. */
export const WORKPLACES: Record<Exclude<LocationName, 'Remote'>, [latitude: number, longitude: number, legalEntity: string, address: string, tags: string[]]> = {
  Freiburg: [47.9959, 7.85222, 'Black Forest Sensors GmbH', 'Sensorweg 1\n79098 Freiburg', ['Head office', 'Production plant']],
  Munich: [48.13743, 11.57549, 'Black Forest Sensors GmbH', 'Lidarstraße 12\n80331 München', ['Business line LiDAR']],
  Zurich: [47.37689, 8.54169, 'Black Forest Sensors Schweiz AG', 'Robotergasse 5\n8001 Zürich', ['Business line Robotics']],
};

export const UNIT_PURPOSES: Record<string, string> = {
  BFS: 'We give robots a sense of touch and sight, so that people can work next to them safely.',
  RES: 'We find out today what robots will be able to sense in three years.',
  'RES-ML': 'We teach robots to understand what they sense.',
  'RES-LAB': 'We try out new sensors on real robots, and pass on what works to Engineering.',
  ENG: 'We build sensors that robots can rely on in every shift.',
  'ENG-SW': 'We own all software that customers use, from the sensor dashboard to firmware updates.',
  'ENG-ROB': 'We make our sensors work on every robot, precisely and safely, also next to people.',
  'ENG-MEC': 'We design hardware that is robust, easy to repair and affordable to produce.',
  'ENG-ELE': 'We build the heart of every sensor: small, precise and frugal with power.',
  'ENG-WRK': 'We turn drawings into parts and parts into tested sensors, prototypes within a day.',
  SAL: 'We find customers whose problems our sensors solve, and stay their contact after the sale.',
  MKT: 'We make sure that the right companies know us and understand what we offer.',
  FIN: 'We keep the company solvent, compliant and well staffed.',
  'FIN-ACC': 'We pay and bill correctly and on time, and always know where we stand.',
  'FIN-PPL': 'We find the people we need, and treat all of them fairly.',
};

/** Markdown, by email of the demo users */
export const JOB_DESCRIPTIONS: Record<string, string> = {
  'manager@blackforest-sensors.example':
    '## Tasks\n- Leads the team: goals, priorities and growth talks\n- Decides together with research and sales what is built next\n\n## Responsible for\n- Hiring and onboarding in the team\n- Escalations from customers about the sensor dashboard',
  'employee@blackforest-sensors.example': '## Tasks\n- Develops the sensor dashboard\n- Maintains the design system and its documentation\n\n## Responsible for\n- **Accessibility** of the web app\n- Login page and password reset',
};

/** What a job entails; all levels share it unless a level has a text of its own. */
export const JOB_TITLES: Record<string, string> = {
  'Chief Executive Officer': 'Leads the company: sets the strategy and answers for its results.',
  'Chief Technology Officer': 'Answers for how we design, build and maintain our sensors and their software.',
  'Chief Financial Officer': 'Answers for finance, taxes, contracts and people administration.',
  'Head of Research': 'Decides what we research, and with which universities and partners.',
  'Head of Sales': 'Answers for revenue, prices and the relationship with our customers.',
  'Head of Marketing': 'Answers for brand, website, press and trade fairs.',
  'Team Lead': 'Leads a team: sets priorities, develops its people and answers for the results.',
  'Chief of Staff': 'Prepares decisions of the management and follows up on them.',
  'Executive Assistant': 'Manages calendar, travel and correspondence of the management.',
  'Machine Learning Engineer': 'Trains and evaluates models with which robots recognise objects and people, and brings them onto the sensor.',
  'Research Scientist': 'Investigates new ways to sense touch, light and distance, builds prototypes and publishes the results.',
  'Backend Engineer': 'Builds and operates the services behind our products: interfaces, measurement data and firmware updates.',
  'Frontend Engineer': 'Builds the web app with which customers set up and monitor their sensors.',
  'Robotics Engineer': 'Develops drivers and calibration, and puts sensors into operation on robots of the customer.',
  'Mechanical Engineer': 'Designs housings and mounts in CAD, builds prototypes and prepares series production.',
  'Electronics Engineer': 'Designs circuits and circuit boards, chooses components and tests them against heat, vibration and interference.',
  'Firmware Engineer': 'Writes the software that runs on the sensor: reads out the hardware, filters the signal and sends measurements.',
  'CNC Machinist': 'Programs and runs the CNC mills and lathes, makes housings and fixtures from metal, and maintains the machines.',
  '3D Printing Technician': 'Prints prototypes, fixtures and small series from plastic and metal, and advises on designs that print well.',
  'Electronics Technician': 'Solders and assembles circuit boards, builds the sensors and repairs returned devices.',
  'Quality Inspector': 'Measures parts, calibrates and tests finished sensors, and stops deliveries that do not meet the specification.',
  'Account Manager': 'Contact for customers: offers, contracts, complaints and extensions.',
  'Sales Engineer': 'Answers technical questions of customers, runs demos and plans how sensors fit onto their robots.',
  'Marketing Manager': 'Plans campaigns, trade fairs, website and press work.',
  Accountant: 'Books and pays invoices, checks travel expenses, and prepares taxes and the annual closing.',
  'HR Manager': 'Contact for HR questions: contracts, payroll, parental leave, holidays and conflicts.',
  Recruiter: 'Runs hiring from the job posting to the signed contract.',
};

/** Where a level is more than a more experienced version of the job. */
export const LEVEL_DESCRIPTIONS: Record<string, string> = {
  'Senior Backend Engineer': 'Also designs services on their own, guides juniors and takes the lead during outages.',
  'Principal Backend Engineer': 'Also sets the technical direction across teams, and decides on architecture.',
};

export const LOCATIONS: Record<LocationName, { country: string; timezone: string; phone: string }> = {
  Freiburg: { country: 'DE', timezone: 'Europe/Berlin', phone: '+49 761' },
  Munich: { country: 'DE', timezone: 'Europe/Berlin', phone: '+49 89' },
  Zurich: { country: 'CH', timezone: 'Europe/Zurich', phone: '+41 44' },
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

export const END_REASONS = ['Resignation', 'Resignation', 'Resignation', 'Relocation', 'Career change', 'Mutual agreement', 'Retirement', 'Personal reasons'];

export const SENIORITIES = ['junior', 'mid', 'senior', 'staff', 'principal', 'lead', 'head', 'executive'] as const;
export type Seniority = (typeof SENIORITIES)[number];

/** Besides employment_level, parental_leave, out_of_office and retirement_date, which migrations define. */
export const ATTRIBUTE_DEFINITIONS = [
  { key: 'seniority', label: 'Seniority', value_type: 'enum', enum_values: [...SENIORITIES], description: 'Career level of the current role.' },
  { key: 'cost_center', label: 'Cost center', value_type: 'text', enum_values: null, description: 'Cost center the person is booked on.' },
  { key: 'work_model', label: 'Work model', value_type: 'enum', enum_values: ['remote', 'hybrid', 'office'], description: 'Agreed work model.' },
  { key: 'languages', label: 'Languages', value_type: 'text', enum_values: null, description: 'Working languages, comma-separated.' },
  { key: 'security_clearance', label: 'Security clearance', value_type: 'boolean', enum_values: null, description: 'Has access to restricted customer/grid data (background check passed).' },
] as const;
