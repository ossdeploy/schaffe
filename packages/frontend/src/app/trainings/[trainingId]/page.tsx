import { useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Skeleton, Tag } from 'antd';
import { useEffect } from 'react';
import { useMe } from '@/api/auth';
import { qk } from '@/api/keys';
import { useLaunchTraining, useMyTrainings, useTraining } from '@/api/trainings';
import { PageHeader } from '@/components/ui/PageHeader';
import { QueryError } from '@/components/ui/states';
import { ATTEMPT_STATUS_META } from '@/lib/trainings';
import { trainingRoute } from '@/router';
import { tr } from '@/lib/i18n';

/** Runs a course. It comes from its own host (SCORM_BASE_URL) and cannot reach the app around it. */
export default function TrainingPage() {
  const { trainingId } = trainingRoute.useParams();
  const qc = useQueryClient();
  const training = useTraining(trainingId);
  const launch = useLaunchTraining(trainingId);
  const personId = useMe().data?.personId ?? null;
  const record = useMyTrainings(personId).data?.find((r) => r.training_id === trainingId);
  const url = launch.data?.url;

  useEffect(() => {
    if (!url) return;
    const onMessage = (e: MessageEvent) => {
      if (e.origin === new URL(url).origin && e.data === 'scorm-saved') void qc.invalidateQueries({ queryKey: qk.trainings.all });
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [url, qc]);

  return (
    <div className="k-page">
      <PageHeader
        breadcrumb={<Link to="/trainings">{tr('Trainings')}</Link>}
        title={training.data?.title ?? tr('Training')}
        subtitle={training.data?.description}
        extra={record?.attempt_status && <Tag color={ATTEMPT_STATUS_META[record.attempt_status].color}>{ATTEMPT_STATUS_META[record.attempt_status].label}{record.score === null ? '' : ` · ${record.score} %`}</Tag>}
      />
      {launch.isError ? (
        <QueryError error={launch.error} />
      ) : url ? (
        <iframe
          key={url}
          src={url}
          title={training.data?.title ?? tr('Training')}
          sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-downloads"
          allow="fullscreen; autoplay"
          className="k-course"
        />
      ) : (
        <Skeleton active />
      )}
    </div>
  );
}
