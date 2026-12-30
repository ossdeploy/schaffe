import { Link } from '@tanstack/react-router';
import { Button } from 'antd';
import { useEffect } from 'react';
import { useCareerJob } from '@/api/careers';
import { Markdown } from '@/components/ui/Markdown';
import { jobPlace, jobPostingJson } from '@/lib/careers';
import { WORKER_TYPE_META } from '@/lib/colors';
import { fmtDate } from '@/lib/format';
import { careerJobRoute } from '@/router';
import { CareersLayout, CareersState } from '../CareersLayout';
import { tr } from '@/lib/i18n';

export default function CareerJobPage() {
  const query = useCareerJob(careerJobRoute.useParams().jobId);
  const title = query.data && tr('{title} at {company}', { title: query.data.job.title, company: query.data.company });
  useEffect(() => {
    if (title) document.title = title;
    return () => void (document.title = 'Schaffe');
  }, [title]);
  if (!query.data) return <CareersState query={query} what="Position" />;
  const { company, job } = query.data;

  return (
    <CareersLayout company={company}>
      <Link to="/careers" className="k-link-muted">
        {tr('All open positions')}
      </Link>
      <h1>{job.title}</h1>
      <p className="k-muted">
        {[job.department, jobPlace(job), WORKER_TYPE_META[job.worker_type].label, job.start_date && tr('starting {start_date}', { start_date: fmtDate(job.start_date) })].filter(Boolean).join(' · ')}
      </p>
      <Markdown>{job.description}</Markdown>
      <div className="k-careers-apply">
        {job.job_url && (
          <Button type="primary" size="large" href={job.job_url} rel="noreferrer">
            {tr('Apply')}
          </Button>
        )}
        {job.contact_email && (
          <span>
            {job.job_url ? tr('Questions? ') : tr('Send your application to ')}
            <a href={`mailto:${job.contact_email}?subject=${encodeURIComponent(job.title)}`}>{job.contact_email}</a>
          </span>
        )}
      </div>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jobPostingJson(job, company) }} />
    </CareersLayout>
  );
}
