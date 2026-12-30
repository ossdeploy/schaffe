import { renderMarkdown, type CareerJob } from '@schaffe/shared';
import { lang } from './i18n.ts';

const countryName = (code: string) => new Intl.DisplayNames([lang], { type: 'region' }).of(code) ?? code;

export const isRemote = (job: CareerJob) => job.location.toLowerCase() === 'remote';
export const jobPlace = (job: CareerJob) => (job.country_code ? `${job.location}, ${countryName(job.country_code)}` : job.location);

const EMPLOYMENT_TYPE: Record<CareerJob['worker_type'], string | undefined> = { employee: undefined, contractor: 'CONTRACTOR', intern: 'INTERN', working_student: 'PART_TIME' };

/** What search engines read: https://schema.org/JobPosting. Safe inside a `<script>`: `<` is escaped. */
export function jobPostingJson(job: CareerJob, company: string): string {
  const country = job.country_code ?? undefined;
  return JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'JobPosting',
    title: job.title,
    description: renderMarkdown(job.description),
    datePosted: job.opened_on,
    employmentType: EMPLOYMENT_TYPE[job.worker_type],
    jobStartDate: job.start_date ?? undefined,
    hiringOrganization: { '@type': 'Organization', name: company },
    identifier: { '@type': 'PropertyValue', name: company, value: job.id },
    ...(isRemote(job)
      ? { jobLocationType: 'TELECOMMUTE', applicantLocationRequirements: country && { '@type': 'Country', name: country } }
      : { jobLocation: { '@type': 'Place', address: { '@type': 'PostalAddress', addressLocality: job.location, addressCountry: country } } }),
  }).replace(/</g, '\\u003c');
}
