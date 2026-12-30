import { Link } from '@tanstack/react-router';
import { useEffect } from 'react';
import { useCareers } from '@/api/careers';
import { EmptyState } from '@/components/ui/states';
import { jobPlace } from '@/lib/careers';
import { WORKER_TYPE_META } from '@/lib/colors';
import { CareersLayout, CareersState } from './CareersLayout';
import { tr } from '@/lib/i18n';

/** Public: the open positions that HR announces externally. */
export default function CareersPage() {
  const careers = useCareers();
  const company = careers.data?.company;
  useEffect(() => {
    if (company) document.title = tr('Jobs at {company}', { company });
    return () => void (document.title = 'Schaffe');
  }, [company]);
  if (!careers.data) return <CareersState query={careers} what="Page" />;
  const { jobs } = careers.data;

  return (
    <CareersLayout company={company}>
      <h1>{tr('Open positions')}</h1>
      {jobs.length === 0 && <EmptyState title={tr('No open positions at the moment')} />}
      <ul className="k-careers-list">
        {jobs.map((job) => (
          <li key={job.id}>
            <Link to="/careers/$jobId" params={{ jobId: job.id }}>
              <strong>{job.title}</strong>
              <span>{[job.department, jobPlace(job), WORKER_TYPE_META[job.worker_type].label].join(' · ')}</span>
            </Link>
          </li>
        ))}
      </ul>
    </CareersLayout>
  );
}
