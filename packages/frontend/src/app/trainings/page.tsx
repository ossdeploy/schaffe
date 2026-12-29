import { UploadOutlined } from '@ant-design/icons';
import { useNavigate } from '@tanstack/react-router';
import { Button, Tabs } from 'antd';
import { useState } from 'react';
import { useTrainingRights } from '@/api/trainings';
import { TrainingDialog } from '@/components/trainings/TrainingDialog';
import { PageHeader } from '@/components/ui/PageHeader';
import { validateTrainingsSearch, type TrainingsSearch } from '@/lib/search-params';
import { trainingsRoute } from '@/router';
import { ComplianceTab } from './ComplianceTab';
import { CoursesTab } from './CoursesTab';
import { MyTrainingsTab } from './MyTrainingsTab';

export default function TrainingsPage() {
  const search = trainingsRoute.useSearch();
  const navigate = useNavigate();
  const { personId, isHr, hasDashboard, isPending } = useTrainingRights();
  const [uploading, setUploading] = useState(false);
  const update = (patch: Partial<TrainingsSearch>) =>
    void navigate({ to: '/trainings', search: (prev) => validateTrainingsSearch({ ...prev, ...patch }), replace: true });

  const items = [
    { key: 'my', label: 'My trainings' },
    ...(hasDashboard ? [{ key: 'compliance', label: isHr ? 'Compliance' : 'My team' }] : []),
    ...(isHr ? [{ key: 'courses', label: 'Courses and assignments' }] : []),
  ];
  const tab = items.some((i) => i.key === search.tab) ? search.tab : 'my';

  return (
    <div className="k-page">
      <PageHeader
        title="Trainings"
        subtitle="What you have to complete, and until when"
        extra={
          isHr && (
            <Button type="primary" icon={<UploadOutlined />} onClick={() => setUploading(true)}>
              Upload SCORM course
            </Button>
          )
        }
      />
      <TrainingDialog target={uploading ? 'new' : null} onClose={() => setUploading(false)} />
      <Tabs activeKey={tab} onChange={(k) => void navigate({ to: '/trainings', search: validateTrainingsSearch({ tab: k }) })} items={items} className="k-growth-tabs" />
      {tab === 'my' && !(search.tab && isPending) && <MyTrainingsTab personId={personId} />}
      {tab === 'compliance' && <ComplianceTab search={search} update={update} except={isHr ? undefined : (personId ?? undefined)} />}
      {tab === 'courses' && <CoursesTab />}
    </div>
  );
}
