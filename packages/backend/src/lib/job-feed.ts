/**
 * XML job feeds that job boards crawl. Fields follow the public specs of LinkedIn (Basic Jobs) and Indeed (Job Sync XML):
 *   https://learn.microsoft.com/en-us/linkedin/talent/job-postings/xml-feeds-development-guide
 *   https://docs.indeed.com/job-sync-xml/xml-feed
 * shortcut: StepStone has no public spec and gets the Indeed format; adapt it once StepStone has sent its own.
 */
import type { JobBoard, Position, WorkerType } from '@schaffe/shared';
import type { Knex } from 'knex';

type Published = Pick<Position, 'id' | 'title' | 'worker_type' | 'location' | 'country_code' | 'description' | 'opened_on' | 'job_url' | 'contact_email'>;
export type FeedJob = { [K in keyof Published]: NonNullable<Published[K]> } & { company: string };

/** Open positions HR selected for this board; the table's check constraint guarantees the published fields. */
export async function loadFeedJobs(db: Knex, board: JobBoard): Promise<FeedJob[]> {
  const { rows } = (await db.raw(
    `select p.id, p.title, p.worker_type::text, btrim(p.location) as location, p.country_code, p.description, p.opened_on::text, p.job_url, p.contact_email,
       coalesce((select u.name from schaffe.org_units u where u.kind = 'company' and schaffe.is_current(u.valid_from, u.valid_to) order by u.created_at, u.id limit 1), '') as company
     from schaffe.positions p
     where p.status = 'open' and ?::schaffe.job_board = any (p.boards)
     order by p.opened_on desc, p.id`,
    [board],
  )) as { rows: FeedJob[] };
  return rows;
}

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' };
/** Escapes markup and drops the control characters XML 1.0 forbids. */
// eslint-disable-next-line no-control-regex
const esc = (value: string) => value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/[&<>"']/g, (c) => ENTITIES[c]!);
const el = (name: string, value: string) => `    <${name}>${esc(value)}</${name}>`;

/** Plain text → HTML paragraphs in CDATA (the escaped text cannot contain `]]>`). */
const description = (text: string) => {
  const html = text.trim().split(/\n\s*\n/).map((p) => `<p>${esc(p).replace(/\r?\n/g, '<br>')}</p>`).join('');
  return `    <description><![CDATA[${html}]]></description>`;
};

const LINKEDIN_JOB_TYPE: Partial<Record<WorkerType, string>> = { contractor: 'CONTRACT', intern: 'INTERNSHIP', working_student: 'PART_TIME' };

function linkedinJob(j: FeedJob, companyId?: string): string[] {
  const remote = j.location.toLowerCase() === 'remote';
  const jobType = LINKEDIN_JOB_TYPE[j.worker_type];
  return [
    el('partnerJobId', j.id),
    el('company', j.company),
    ...(companyId ? [el('companyId', companyId)] : []),
    el('title', j.title),
    description(j.description),
    el('applyUrl', j.job_url),
    el('location', remote ? j.country_code : `${j.location}, ${j.country_code}`),
    ...(remote ? [el('workplaceTypes', 'Remote')] : []),
    ...(jobType ? [el('jobtype', jobType)] : []),
    el('posterEmail', j.contact_email),
  ];
}

function indeedJob(j: FeedJob): string[] {
  return [
    el('title', j.title),
    el('date', `${j.opened_on}T00:00:00Z`),
    el('referencenumber', j.id),
    el('requisitionid', j.id),
    el('url', j.job_url),
    el('company', j.company),
    el('city', j.location),
    '    <state />', // not recorded
    el('country', j.country_code),
    el('email', j.contact_email),
    description(j.description),
    '    <salary />', // required even if empty
    ...(j.location.toLowerCase() === 'remote' ? [el('remotetype', 'Fully remote')] : []),
  ];
}

export function renderJobFeed(board: JobBoard, jobs: FeedJob[], linkedinCompanyId?: string): string {
  const items = jobs.map((j) => ['  <job>', ...(board === 'linkedin' ? linkedinJob(j, linkedinCompanyId) : indeedJob(j)), '  </job>'].join('\n'));
  return ['<?xml version="1.0" encoding="utf-8"?>', '<source>', ...items, '</source>', ''].join('\n');
}
