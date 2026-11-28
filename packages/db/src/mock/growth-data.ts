/**
 * Static content for the growth talk mock data: templates and English phrase banks per job family.
 * Placeholders: {first} (the person's given name), {host} (the host's given name), {project}, {skill}, {tool},
 * {stakeholder} (family specific nouns).
 */
import type { GrowthCadence, GrowthTemplateSection } from '@kollege/shared';
import type { Discipline } from './data.js';

export type TemplateKey = 'quarterly' | 'monthly' | 'annual';

export const GROWTH_TEMPLATES: Record<TemplateKey, { name: string; description: string; isDefault: boolean; sections: GrowthTemplateSection[] }> = {
  quarterly: {
    name: 'Quarterly growth conversation',
    description: 'The standard 1:1 development conversation: look back, strengths, development areas, career and wellbeing.',
    isDefault: true,
    sections: [
      { key: 'reflection', title: 'Reflection', prompt: 'How did the last quarter go for you? What went well, what was hard?', owner: 'person' },
      { key: 'wins', title: 'Wins', prompt: 'What are you proud of since our last conversation?', owner: 'person' },
      { key: 'strengths', title: 'Strengths I observed', prompt: 'Concrete situations where the strengths of the person showed.', owner: 'host' },
      { key: 'development', title: 'Development areas', prompt: 'Where do we want to grow next, and how?', owner: 'shared' },
      { key: 'career', title: 'Career aspirations', prompt: 'Where do you want to be in one to three years?', owner: 'person' },
      { key: 'wellbeing', title: 'Wellbeing & workload', prompt: 'How is your energy? Is the workload sustainable?', owner: 'person' },
      { key: 'feedback_for_manager', title: 'Feedback for your manager', prompt: 'What should I start, stop or continue doing?', owner: 'person' },
      { key: 'next_steps', title: 'Agreed next steps', prompt: 'What do we commit to until the next conversation?', owner: 'shared' },
    ],
  },
  monthly: {
    name: 'Monthly check-in',
    description: 'A short monthly check-in: pulse, priorities, blockers and quick feedback.',
    isDefault: false,
    sections: [
      { key: 'pulse', title: 'How are you doing?', prompt: 'Energy, mood, anything on your mind.', owner: 'person' },
      { key: 'priorities', title: 'Priorities for the next weeks', prompt: null, owner: 'shared' },
      { key: 'blockers', title: 'Blockers & support needed', prompt: 'What slows you down? Where can I help?', owner: 'person' },
      { key: 'feedback', title: 'Feedback', prompt: 'One thing that went well, one thing to improve.', owner: 'host' },
      { key: 'next_steps', title: 'Agreed next steps', prompt: null, owner: 'shared' },
    ],
  },
  annual: {
    name: 'Annual development review',
    description: 'The long yearly review: the year in review, strengths, development areas, career aspirations and a compensation-free reflection on goals.',
    isDefault: false,
    sections: [
      { key: 'year_in_review', title: 'The year in review', prompt: 'What were the defining moments of your year?', owner: 'person' },
      { key: 'achievements', title: 'Achievements', prompt: 'Your most important results and contributions.', owner: 'person' },
      { key: 'strengths', title: 'Strengths', prompt: 'What the person is known and valued for.', owner: 'host' },
      { key: 'development_areas', title: 'Development areas', prompt: 'The one or two areas with the biggest leverage.', owner: 'host' },
      { key: 'goals_reflection', title: 'Goals reflection (compensation-free)', prompt: 'How did last year\'s goals work out? This conversation is explicitly not about salary.', owner: 'shared' },
      { key: 'career_aspirations', title: 'Career aspirations', prompt: 'Next role, scope, direction — and what it takes to get there.', owner: 'person' },
      { key: 'learning_plan', title: 'Learning plan', prompt: 'Trainings, conferences, mentoring, stretch assignments.', owner: 'shared' },
      { key: 'wellbeing', title: 'Wellbeing', prompt: 'Workload, energy, work-life balance.', owner: 'person' },
      { key: 'feedback_for_manager', title: 'Feedback for your manager', prompt: null, owner: 'person' },
      { key: 'next_steps', title: 'Agreed next steps', prompt: null, owner: 'shared' },
    ],
  },
};

export const TEMPLATE_CADENCE_DURATION: Record<GrowthCadence, number> = {
  monthly: 30, bimonthly: 45, quarterly: 45, semiannual: 60, annual: 90,
};

export type Family =
  | 'engineering' | 'frontend' | 'infrastructure' | 'data' | 'product' | 'sales' | 'marketing' | 'customer' | 'finance'
  | 'people' | 'operations' | 'exec';

export const FAMILY_OF: Record<Discipline, Family> = {
  exec: 'exec', backend: 'engineering', integration: 'engineering', qa: 'engineering', frontend: 'frontend', mobile: 'frontend',
  cloud: 'infrastructure', sre: 'infrastructure', secops: 'infrastructure', appsec: 'infrastructure',
  data_eng: 'data', ml: 'data', analytics: 'data', product: 'product', design: 'product', research: 'product',
  sales: 'sales', solution: 'sales', content: 'marketing', pr: 'marketing', demand: 'marketing', seo: 'marketing', events: 'marketing',
  support: 'customer', csm: 'customer', onboarding: 'customer', consulting: 'customer',
  accounting: 'finance', controlling: 'finance', procurement: 'finance', payroll: 'finance',
  hrbp: 'people', recruiting: 'people', learning: 'people', legal: 'operations', privacy: 'operations', it: 'operations', facilities: 'operations',
};

type FamilyBank = {
  project: string[];
  skill: string[];
  tool: string[];
  stakeholder: string[];
  /** family specific sentences per section key (mixed with the generic ones) */
  sentences: Partial<Record<string, string[]>>;
  items: string[];
};

export const FAMILIES: Record<Family, FamilyBank> = {
  engineering: {
    project: ['the tariff calculation engine', 'the billing service migration', 'the SAP integration layer', 'the metering API v3', 'the contract import pipeline', 'the test automation framework'],
    skill: ['system design', 'writing RFCs', 'code review depth', 'estimating larger pieces of work', 'testing strategy', 'API design'],
    tool: ['Kotlin', 'PostgreSQL', 'Kafka', 'OpenAPI', 'Gradle', 'Playwright'],
    stakeholder: ['the product team', 'customer success', 'the platform team', 'the integration partners'],
    sentences: {
      wins: ['Shipping {project} without a single rollback was a real highlight for me.', 'I finally untangled the legacy retry logic in {project}; the error rate dropped noticeably.', 'My RFC on idempotent imports was accepted and two other teams adopted the pattern.'],
      reflection: ['The on-call weeks were heavier than expected, mostly because of flaky alerts around {project}.', 'We spent a lot of time on unplanned work for {stakeholder}, which made it hard to focus on {project}.'],
      strengths: ['{first} writes clear, well-tested code and the reviews are thorough without being nitpicky.', 'When the import job failed in production, {first} stayed calm, communicated well and had a fix out within the hour.'],
      development: ['Next step is to drive the design of a larger component end to end, including the {skill} part.', 'I would like to see {first} speak up earlier in planning when estimates look unrealistic.'],
      career: ['I am aiming for the senior level and want to own a service end to end.', 'Long term I am curious about the staff path rather than people management.'],
      priorities: ['Finish the remaining migration steps of {project} and remove the feature flag.', 'Reduce the open bug backlog for {project} below twenty tickets.'],
      blockers: ['The staging environment is often broken, which costs me a day per sprint.', 'Waiting for API access from {stakeholder} is blocking the integration tests.'],
      achievements: ['Led the technical delivery of {project} from design to production.', 'Cut the CI pipeline time by forty percent by parallelising the {tool} test suites.'],
    },
    items: ['Write an RFC for the next phase of {project}', 'Pair with a senior engineer on the {project} design review', 'Take over the release coordination for one sprint', 'Clean up the flaky integration tests', 'Prepare a short tech talk about {tool}', 'Document the on-call runbook for {project}'],
  },
  frontend: {
    project: ['the customer portal redesign', 'the design system migration', 'the self-service onboarding flow', 'the mobile app checkout', 'the accessibility audit fixes', 'the new dashboard for energy traders'],
    skill: ['accessibility', 'frontend performance', 'state management', 'component API design', 'writing end-to-end tests', 'design collaboration'],
    tool: ['React', 'TypeScript', 'Storybook', 'Playwright', 'Vite', 'Figma'],
    stakeholder: ['the design team', 'the product owner', 'the backend team', 'the Frontend Guild'],
    sentences: {
      wins: ['I shipped {project} and the first customer feedback was very positive.', 'Our Lighthouse score for the portal went from the sixties to above ninety after my performance work.', 'I presented the new {tool} patterns in the Frontend Guild and several teams are using them now.'],
      reflection: ['The design changes came in quite late, which made the last sprint of {project} stressful.', 'I spent more time than planned on browser quirks and less on the component library.'],
      strengths: ['{first} has a great eye for detail and catches UX problems before they reach the customer.', '{first} is the go-to person for {skill} in the team and shares knowledge generously.'],
      development: ['Take more ownership of technical decisions across team boundaries, for example in the Frontend Guild.', 'Work on breaking big topics like {project} into smaller, shippable increments.'],
      career: ['I want to grow towards a staff frontend role with influence on the architecture of all our web apps.', 'I could imagine leading the design system as a product in the future.'],
      priorities: ['Finish the remaining screens of {project} and run a usability test with {stakeholder}.', 'Get the accessibility issues from the audit below ten open tickets.'],
      blockers: ['The API for {project} is not stable yet, so I keep rebuilding mocks.', 'Design reviews are hard to schedule with {stakeholder} right now.'],
      achievements: ['Drove {project} from the first prototype to general availability.', 'Introduced visual regression tests with {tool}, which caught several bugs before release.'],
    },
    items: ['Write an ADR for the state management approach in {project}', 'Run an accessibility review with the design team', 'Prepare a Frontend Guild session on {tool}', 'Mentor the new working student on the component library', 'Measure and document the bundle size budget', 'Sync with the product owner on the {project} roadmap'],
  },
  infrastructure: {
    project: ['the Kubernetes cluster upgrade', 'the zero-trust network rollout', 'the observability stack migration', 'the disaster recovery drill', 'the secrets management rollout', 'the ISO 27001 surveillance audit'],
    skill: ['capacity planning', 'incident command', 'threat modelling', 'infrastructure as code', 'cost optimisation', 'writing postmortems'],
    tool: ['Terraform', 'Grafana', 'Kubernetes', 'Vault', 'Prometheus', 'ArgoCD'],
    stakeholder: ['the product teams', 'the security chapter', 'IT', 'the auditors'],
    sentences: {
      wins: ['We completed {project} without customer-facing downtime.', 'I reduced our cloud bill by roughly fifteen percent with rightsizing and reserved instances.', 'The last postmortem I facilitated led to three concrete fixes that are already live.'],
      reflection: ['There were two major incidents this quarter and the pager load was tough for the whole team.', 'Too much of my time went into ticket work for {stakeholder} instead of automation.'],
      strengths: ['{first} is excellent under pressure; the incident communication during the last outage was exemplary.', '{first} automates relentlessly and thinks about operability from the very beginning.'],
      development: ['Share knowledge more actively so that the team is less dependent on {first} for {project}.', 'Practise explaining risk trade-offs to non-technical stakeholders.'],
      career: ['I would like to become the technical owner for our platform reliability.', 'I am interested in a security architecture role in the medium term.'],
      priorities: ['Finish {project} for the remaining environments.', 'Reduce noisy alerts by half and define SLOs with {stakeholder}.'],
      blockers: ['We need a decision on the budget for {tool} licences.', 'Change windows with {stakeholder} are hard to agree on.'],
      achievements: ['Owned {project} from planning to completion.', 'Introduced SLO-based alerting, which cut pages outside working hours significantly.'],
    },
    items: ['Write the postmortem for the last incident and share it in the security chapter', 'Automate the certificate rotation with {tool}', 'Run a game day for {project}', 'Document the escalation path for {stakeholder}', 'Present the cost report in the engineering all-hands', 'Pair with a product team on their dashboards'],
  },
  data: {
    project: ['the load forecasting model', 'the customer churn dashboard', 'the data warehouse migration', 'the metering data pipeline', 'the self-service BI rollout', 'the data quality monitoring'],
    skill: ['stakeholder communication', 'experiment design', 'data modelling', 'storytelling with data', 'MLOps', 'SQL performance'],
    tool: ['dbt', 'Airflow', 'Snowflake', 'Python', 'Power BI', 'MLflow'],
    stakeholder: ['controlling', 'the sales leadership', 'the product managers', 'the Data Council'],
    sentences: {
      wins: ['The new version of {project} improved accuracy by several points and is now used in planning.', 'I migrated the remaining legacy reports to {tool} and we switched off the old server.', 'The Data Council adopted my proposal for shared metric definitions.'],
      reflection: ['A lot of ad-hoc requests from {stakeholder} came in, and prioritising them was difficult.', 'Data quality issues upstream cost us more time than the actual modelling.'],
      strengths: ['{first} turns vague questions from {stakeholder} into precise, answerable analyses.', 'The documentation {first} wrote for {project} is now the reference for the whole team.'],
      development: ['Present results more often directly to {stakeholder} instead of through the product manager.', 'Grow in {skill} so that models move to production faster.'],
      career: ['I want to specialise further in machine learning and work on forecasting at scale.', 'I could see myself leading a small analytics team one day.'],
      priorities: ['Ship the next iteration of {project} and agree on acceptance metrics.', 'Set up monitoring for the critical pipelines in {tool}.'],
      blockers: ['Access to the CRM data is still pending with the data protection team.', 'The requirements from {stakeholder} keep changing.'],
      achievements: ['Built {project}, which is now part of the monthly business review.', 'Established a review process for SQL models in {tool}.'],
    },
    items: ['Define the acceptance metrics for {project} with controlling', 'Write a data contract for the metering source', 'Present the {project} results in the Data Council', 'Clean up unused dashboards', 'Take the online course on {skill}', 'Pair with a data engineer on the {tool} deployment'],
  },
  product: {
    project: ['the self-service onboarding', 'the pricing page experiment', 'the B2B portal roadmap', 'the user research programme', 'the design system', 'Project Aurora'],
    skill: ['prioritisation', 'roadmap communication', 'facilitating workshops', 'discovery interviews', 'saying no', 'writing crisp problem statements'],
    tool: ['Figma', 'Productboard', 'Amplitude', 'Miro', 'Jira'],
    stakeholder: ['the sales team', 'engineering', 'customer success', 'the leadership team'],
    sentences: {
      wins: ['The discovery work for {project} changed our roadmap in a meaningful way.', 'Our onboarding conversion went up after the last iteration I drove.', 'The research synthesis I shared got a lot of positive feedback from {stakeholder}.'],
      reflection: ['Aligning {stakeholder} on priorities took a lot of energy this quarter.', 'I felt pulled into too many meetings and had little time for actual discovery.'],
      strengths: ['{first} builds strong relationships with {stakeholder} and is trusted by engineering.', '{first} brings customer insight into every discussion and keeps the team focused on outcomes.'],
      development: ['Make roadmap trade-offs more explicit and communicate them earlier.', 'Delegate more of the delivery details to the team and focus on {skill}.'],
      career: ['I want to take over a broader product area within the next year.', 'I am interested in growing into a lead role for the design team.'],
      priorities: ['Finalise the scope of {project} and run two customer interviews per week.', 'Prepare the quarterly roadmap review with {stakeholder}.'],
      blockers: ['There is no clear decision owner for {project} on the leadership side.', 'Engineering capacity for experiments is very limited.'],
      achievements: ['Launched {project} and defined the success metrics with the team.', 'Set up a regular research cadence with {tool}.'],
    },
    items: ['Write the one-pager for {project}', 'Schedule five customer interviews', 'Share the roadmap trade-offs with {stakeholder}', 'Run a retrospective on the last launch', 'Create the opportunity tree in {tool}', 'Pair with an engineer on the technical discovery'],
  },
  sales: {
    project: ['the Stadtwerke key account', 'the DACH enterprise pipeline', 'the renewal campaign', 'the partner channel in Austria', 'the RFP for a regional utility', 'the new pricing model rollout'],
    skill: ['negotiation', 'forecast accuracy', 'multi-threading in large accounts', 'discovery calls', 'executive presence', 'qualifying early'],
    tool: ['Salesforce', 'Gong', 'LinkedIn Sales Navigator', 'the CPQ tool'],
    stakeholder: ['presales', 'legal', 'customer success', 'the regional sales leads'],
    sentences: {
      wins: ['Closing {project} was the biggest deal of my career so far.', 'I exceeded my quarterly target and the pipeline for next quarter looks healthy.', 'The joint workshop with {stakeholder} helped us win the technical evaluation.'],
      reflection: ['Two large deals slipped into the next quarter, which was frustrating.', 'Contract negotiations with {stakeholder} took much longer than planned.'],
      strengths: ['{first} builds trust with customers quickly and handles objections very professionally.', 'The forecast from {first} has been consistently reliable, which makes planning much easier.'],
      development: ['Work on {skill} so that deals do not depend on a single champion.', 'Prepare executive meetings more strategically, with a clear ask.'],
      career: ['I want to move into key account management for our largest customers.', 'In the long run I would like to lead a sales team.'],
      priorities: ['Move {project} to the negotiation stage.', 'Clean up the pipeline in {tool} before the forecast call.'],
      blockers: ['Pricing approvals take too long.', 'Presales capacity is limited for the next weeks.'],
      achievements: ['Won {project} against two strong competitors.', 'Built a reliable pipeline in a new region from scratch.'],
    },
    items: ['Prepare the account plan for {project}', 'Shadow a senior account executive in a negotiation', 'Update the opportunity stages in {tool}', 'Book the joint workshop with presales', 'Collect two reference customers for the next RFP', 'Complete the negotiation training'],
  },
  marketing: {
    project: ['the E-world trade fair', 'the customer story series', 'the website relaunch', 'the lead nurturing campaign', 'the employer branding campaign', 'the energy transition webinar series'],
    skill: ['campaign measurement', 'copywriting', 'budget planning', 'working with agencies', 'storytelling', 'marketing automation'],
    tool: ['HubSpot', 'Google Analytics', 'Canva', 'the CMS', 'LinkedIn Ads'],
    stakeholder: ['sales', 'the product marketing team', 'our agency', 'the communications team'],
    sentences: {
      wins: ['{project} generated more qualified leads than any campaign last year.', 'The customer story I produced was shared widely by the customer themselves.', 'We delivered {project} on budget despite the tight timeline.'],
      reflection: ['Coordinating with {stakeholder} on short notice made planning difficult.', 'The attribution of leads is still unclear, so it is hard to show our impact.'],
      strengths: ['{first} is creative and reliable — campaigns are always delivered on time.', '{first} writes clear, engaging copy that resonates with our audience.'],
      development: ['Get more confident with {skill} and present results to sales leadership.', 'Plan campaigns further ahead and involve {stakeholder} earlier.'],
      career: ['I would like to own a full channel strategy.', 'I am interested in moving towards product marketing.'],
      priorities: ['Finalise the content plan for {project}.', 'Set up proper tracking in {tool} for all running campaigns.'],
      blockers: ['Approvals from {stakeholder} take a long time.', 'The budget for the next quarter is not confirmed yet.'],
      achievements: ['Delivered {project} with a record number of registrations.', 'Rebuilt the newsletter in {tool} and doubled the click rate.'],
    },
    items: ['Prepare the debrief for {project}', 'Define the campaign KPIs with sales', 'Brief the agency on the next campaign', 'Take the {tool} certification', 'Draft two customer stories', 'Review the content calendar with the team'],
  },
  customer: {
    project: ['the onboarding of a large municipal utility', 'the support knowledge base', 'the renewal of our biggest customer', 'the new training curriculum', 'the ticket backlog reduction', 'the customer health score'],
    skill: ['de-escalation', 'expectation management', 'technical depth in the product', 'running trainings', 'prioritising tickets', 'executive business reviews'],
    tool: ['Zendesk', 'Gainsight', 'Confluence', 'Jira Service Management'],
    stakeholder: ['engineering', 'the account executives', 'product management', 'the customer'],
    sentences: {
      wins: ['The go-live of {project} went smoothly and the customer sent a thank-you note to the team.', 'Our first-response time improved clearly after the process changes I proposed.', 'The customer satisfaction score of my accounts went up this quarter.'],
      reflection: ['Several escalations with one customer drained a lot of energy.', 'Handovers from sales to onboarding are still bumpy and cost us time.'],
      strengths: ['{first} stays calm and friendly even in very tense customer situations.', 'Customers trust {first} — the feedback in the last business review was excellent.'],
      development: ['Build more technical depth so that fewer tickets have to be escalated to {stakeholder}.', 'Proactively flag churn risks earlier.'],
      career: ['I want to grow into a senior customer success role with strategic accounts.', 'I could imagine moving into a solution architect role.'],
      priorities: ['Finish the training material for {project}.', 'Reduce the backlog of tickets older than two weeks.'],
      blockers: ['Bug fixes from {stakeholder} take very long for my accounts.', 'Information from sales about contract details is often missing.'],
      achievements: ['Led {project} to a successful go-live.', 'Wrote twenty new articles for the knowledge base in {tool}.'],
    },
    items: ['Prepare the quarterly business review for the key account', 'Write knowledge base articles for the top five ticket topics', 'Shadow a solution architect for a week', 'Align the handover checklist with sales', 'Set up a health score alert in {tool}', 'Run the internal training on the new release'],
  },
  finance: {
    project: ['the year-end closing', 'the new ERP rollout', 'the budget planning for next year', 'the e-invoicing project', 'the supplier consolidation', 'the payroll provider switch'],
    skill: ['business partnering', 'process automation', 'presenting numbers to non-finance people', 'Excel modelling', 'negotiation with suppliers'],
    tool: ['SAP', 'DATEV', 'Excel', 'Power BI', 'the procurement portal'],
    stakeholder: ['the division heads', 'the auditors', 'the tax advisor', 'the department leads'],
    sentences: {
      wins: ['We finished {project} two days earlier than last year.', 'The automation I built in {tool} saves the team several hours every month.', 'The auditors had no major findings in my area.'],
      reflection: ['The closing period was intense and overtime piled up again.', 'Late inputs from {stakeholder} made the planning cycle stressful.'],
      strengths: ['{first} is extremely reliable and accurate, even under deadline pressure.', '{first} explains complex numbers in a way that {stakeholder} understand.'],
      development: ['Take a more active advisory role towards {stakeholder}.', 'Improve {skill} so that recurring tasks become less manual.'],
      career: ['I would like to take on more responsibility in controlling and business partnering.', 'In a few years I see myself as a team lead in finance.'],
      priorities: ['Prepare the timeline for {project}.', 'Document the monthly closing checklist.'],
      blockers: ['The data from {tool} is not always reliable.', 'Approvals from {stakeholder} are often late.'],
      achievements: ['Delivered {project} on time and with clean results.', 'Introduced a new reporting format that the management board now uses.'],
    },
    items: ['Document the closing steps for {project}', 'Automate the cost center report in {tool}', 'Schedule a business partnering session with one division head', 'Prepare the audit checklist', 'Take the advanced Excel modelling course', 'Review the supplier contracts that expire next quarter'],
  },
  people: {
    project: ['the leadership training programme', 'the onboarding redesign', 'the engagement survey', 'the hiring push for engineering', 'the new career framework', 'the HR system migration'],
    skill: ['coaching managers', 'employment law basics', 'facilitation', 'data-driven HR', 'stakeholder management', 'employer branding'],
    tool: ['Personio', 'the applicant tracking system', 'Culture Amp', 'LinkedIn Recruiter'],
    stakeholder: ['the engineering managers', 'the works council', 'the leadership team', 'the hiring managers'],
    sentences: {
      wins: ['The pilot of {project} received very good feedback from the participants.', 'We filled all critical engineering roles this quarter.', 'The works council agreement on hybrid work was signed after constructive talks.'],
      reflection: ['Several difficult employee relations cases took a lot of time and emotional energy.', 'The hiring targets from {stakeholder} changed twice, which caused rework.'],
      strengths: ['{first} has great empathy and is a trusted partner for {stakeholder}.', '{first} brings structure to messy topics and follows through reliably.'],
      development: ['Use more data in conversations with {stakeholder}.', 'Grow in {skill} to support managers in difficult conversations.'],
      career: ['I want to become a senior HR business partner for a whole division.', 'I am interested in specialising in learning and development.'],
      priorities: ['Prepare the next cohort of {project}.', 'Clean up the open positions in {tool}.'],
      blockers: ['Decisions from {stakeholder} on headcount are pending.', 'The tooling for {project} is not ready yet.'],
      achievements: ['Designed and launched {project}.', 'Reduced time-to-hire for engineering roles noticeably.'],
    },
    items: ['Prepare the agenda for the next {project} session', 'Analyse the exit interview data from last half-year', 'Run a coaching session with two new managers', 'Align the job architecture with the career framework', 'Attend the employment law update training', 'Update the onboarding checklist in {tool}'],
  },
  operations: {
    project: ['the contract management system', 'the GDPR records of processing', 'the office move in Hamburg', 'the laptop refresh', 'the supplier compliance checks', 'the new access badge system'],
    skill: ['risk assessment', 'clear written guidance', 'vendor management', 'prioritising requests', 'project planning', 'saying no constructively'],
    tool: ['the contract database', 'OneTrust', 'Jamf', 'the ticket system', 'Intune'],
    stakeholder: ['the business units', 'external counsel', 'facility management', 'the data protection officer'],
    sentences: {
      wins: ['We completed {project} with very few complaints.', 'The new templates I wrote reduced contract review time considerably.', 'The audit of {project} went through without findings.'],
      reflection: ['There were many urgent requests from {stakeholder} and little time for structural work.', 'The vendor for {project} missed several deadlines, which created extra work.'],
      strengths: ['{first} is pragmatic and gives clear, actionable advice to {stakeholder}.', '{first} keeps an overview even when many requests come in at once.'],
      development: ['Build more self-service guidance so that {stakeholder} need us less for routine questions.', 'Work on {skill} for larger, cross-departmental projects.'],
      career: ['I want to take over responsibility for a bigger compliance area.', 'I could imagine leading the IT service team in the future.'],
      priorities: ['Close the remaining tasks of {project}.', 'Update the guidance for {stakeholder} on the intranet.'],
      blockers: ['Budget approval for {project} is still open.', 'Responses from {stakeholder} take too long.'],
      achievements: ['Delivered {project} on time.', 'Introduced a request intake process in {tool}.'],
    },
    items: ['Write the FAQ for {project}', 'Review the open vendor contracts', 'Prepare the risk assessment for {project}', 'Align with the data protection officer on the next audit', 'Clean up the request queue in {tool}', 'Present the status in the operations jour fixe'],
  },
  exec: {
    project: ['the strategy offsite', 'the reorganisation of the division', 'the annual planning', 'the board reporting', 'the leadership development programme', 'the growth strategy for the DACH market'],
    skill: ['delegation', 'strategic communication', 'building leadership benches', 'decision making with incomplete information', 'giving direct feedback'],
    tool: ['the OKR tool', 'the board deck', 'the leadership dashboard'],
    stakeholder: ['the board', 'the leadership team', 'the works council', 'the investors'],
    sentences: {
      wins: ['{project} landed well and the leadership team is aligned on the priorities.', 'We hit the revenue and margin targets for the division.', 'Two internal promotions into leadership roles worked out very well.'],
      reflection: ['The quarter was dominated by firefighting and too little time for strategy.', 'Alignment with {stakeholder} took more time than expected.'],
      strengths: ['{first} sets a clear direction and the teams know what matters.', '{first} handles difficult conversations with {stakeholder} with a lot of composure.'],
      development: ['Delegate more operational topics to the department heads.', 'Invest in succession planning for the key roles.'],
      career: ['I want to broaden my scope across divisions over the next years.', 'I see my role in building the next generation of leaders.'],
      priorities: ['Prepare {project}.', 'Finalise the headcount plan with {stakeholder}.'],
      blockers: ['Some decisions are waiting on {stakeholder}.', 'The calendar leaves almost no room for deep work.'],
      achievements: ['Led {project} successfully.', 'Built a strong leadership team with low attrition.'],
    },
    items: ['Draft the succession plan for the key roles', 'Prepare the narrative for {project}', 'Block two hours of focus time per week', 'Run skip-level meetings with every team', 'Share the priorities with {stakeholder}', 'Delegate the weekly operations review'],
  },
};

/** Generic sentences per section key (all families). */
export const GENERIC: Record<string, string[]> = {
  reflection: [
    'Overall it was a good quarter, although the second half was quite busy.',
    'I learned a lot, especially from the things that did not go as planned.',
    'The team collaboration felt better than in the quarter before.',
    'I had to switch context a lot, which made it hard to go deep on anything.',
    'Looking back, I underestimated how much coordination the work would need.',
  ],
  wins: [
    'I got positive feedback from colleagues outside the team, which meant a lot to me.',
    'I onboarded a new colleague and they were productive very quickly.',
    'I managed to keep my focus time and still be available for the team.',
  ],
  strengths: [
    '{first} is reliable and follows through on commitments.',
    '{first} gives honest feedback in a respectful way, and the team appreciates it.',
    '{first} picks up new topics very quickly.',
    'Colleagues regularly mention how helpful {first} is when they are stuck.',
  ],
  development: [
    'We agreed to focus on {skill} over the next months.',
    'A stretch assignment around {project} would be a good opportunity to practise this.',
    'Asking for help earlier would make some situations easier.',
    'Visibility beyond the team is still an area to grow in.',
  ],
  career: [
    'I would like to understand what the next level concretely requires.',
    'Mentoring others is something I would like to do more of.',
  ],
  wellbeing: [
    'My energy is good at the moment, and the workload feels manageable. The hybrid setup with two office days works well for me.',
    'The last weeks were a bit too much and I worked late several times. I am looking forward to my vacation and want to plan the next weeks more carefully.',
    'Overall I feel fine, but I sometimes struggle to switch off in the evening. I want to try blocking focus time and keeping Fridays free of meetings.',
    'Things are a bit stressful at home right now, so I appreciate the flexibility. Work itself feels stable and the team is very supportive.',
    'Energy is high — the new topic is motivating. I just need to watch that I do not take on too many things in parallel.',
  ],
  feedback_for_manager: [
    'I appreciate that {host} protects the team from too many ad-hoc requests.',
    'It would help me if {host} shared the context of decisions a bit earlier.',
    'Our 1:1s are useful; I would like a bit more feedback on my work in between.',
    'Please continue the transparent updates in the team meeting.',
  ],
  next_steps: [
    'We will check progress on the action items in our next conversation.',
    '{first} will draft a short plan and share it before the next check-in.',
    '{host} will look into the options and come back within two weeks.',
  ],
  pulse: [
    'Doing well overall, energy is good. The last sprint was intense but satisfying.',
    'A bit tired after the release, but motivated. Looking forward to some calmer weeks.',
    'Busy weeks, but in a good way. I like the current topic a lot.',
    'Feeling somewhat stretched, mostly because of many parallel topics. I would like to agree on what can wait.',
  ],
  priorities: ['Keep the focus on the most important topic and say no to the rest.', 'Wrap up the open items before the holidays.'],
  blockers: ['Nothing major right now.', 'Too many meetings this month.', 'Some decisions are pending and I am waiting for input.'],
  feedback: [
    'Great work on the last delivery, the communication with stakeholders was very clear.',
    'Keep an eye on the scope — the last topic grew quite a bit.',
    'The way {first} supported the new colleague was really good to see.',
  ],
  year_in_review: [
    'It was an eventful year with a lot of change in the team.',
    'The year started slowly but the second half was very productive.',
    'I grew a lot this year, especially in how I handle ambiguity.',
  ],
  achievements: ['I took on more responsibility than the year before.', 'I contributed to hiring and onboarding new colleagues.'],
  development_areas: [
    'The biggest lever for {first} is {skill}.',
    'Taking on more visible ownership would help {first} reach the next level.',
  ],
  goals_reflection: [
    'Most goals from last year were reached; the one around {project} turned out less relevant than expected.',
    'We agreed that the goals were too many — next year we focus on three.',
    'We explicitly kept this conversation separate from compensation, which made it more open.',
  ],
  career_aspirations: [
    'I want to grow towards the next level within the next eighteen months.',
    'I am still exploring whether the expert or the leadership path suits me better.',
  ],
  learning_plan: [
    'One external training on {skill} and one conference next year.',
    'Find a mentor outside the department.',
    'A stretch assignment in {project} as the main learning opportunity.',
  ],
};

export const SUMMARY_OPENERS = [
  'Good and open conversation.',
  'Constructive talk with a clear focus.',
  'A relaxed conversation, {first} is in a good place.',
  'We covered a lot of ground today.',
  'Shorter conversation than planned, but productive.',
];
export const SUMMARY_MIDDLES = [
  'We talked mostly about {project} and how {first} can take more ownership there.',
  'The main topic was {skill} and what concrete steps make sense.',
  'We reflected on the workload and agreed on what to deprioritise.',
  'We discussed the next career step and what it requires.',
  '{first} shared some frustration about the collaboration with {stakeholder}; we agreed on how to address it.',
];
export const SUMMARY_CLOSINGS = [
  'Action items are captured below.',
  'We will follow up in the next conversation.',
  'Overall {first} is doing very well.',
  'Next check-in as planned.',
];

export const ITEM_DETAILS = [
  'Short written summary is enough, no slides needed.',
  'Check with {host} if this needs budget.',
  'Timebox to two hours.',
  'Share the result in the team channel.',
  null, null, null,
];

export const PRIVATE_NOTES = [
  'Seemed tired today — keep an eye on the workload over the next weeks.',
  'Strong candidate for the next promotion round; collect concrete examples.',
  'Mentioned interest in another team. Not urgent, but keep it in mind.',
  'Tension with a colleague in the team came up again. Consider a mediated conversation if it continues.',
  'Asked about part-time options. Check the policy with HR before the next talk.',
  'Very motivated after the last release. Good moment to offer the stretch assignment.',
  'I was too directive in this conversation — ask more questions next time.',
  'Personal situation at home is difficult right now; be flexible with deadlines.',
  'Underestimates own impact. Give more explicit positive feedback.',
  'Wants more visibility with leadership — find an opportunity to present.',
];

export const UPCOMING_PERSON_PREP = [
  'I would like to talk about my next steps and where I can take more ownership.',
  'Main topic for me: the workload in the last weeks and how to make it more sustainable.',
  'I want to get feedback on how I handled the last project.',
  'I have a few ideas for improving our team process that I would like to discuss.',
];
export const UPCOMING_HOST_PREP = [
  'Give feedback on the last delivery — concrete examples ready.',
  'Discuss the stretch assignment and check interest.',
  'Ask about workload; there were a few late evenings recently.',
  'Bring up the career framework and the expectations for the next level.',
];
