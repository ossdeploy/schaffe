import { useNavigate } from '@tanstack/react-router';
import { Card, Segmented } from 'antd';
import { useChangeLogFeed, type ChangeLogArea } from '@/api/changeLog';
import { ChangeHistory } from '@/components/history/ChangeHistory';
import { PageHeader } from '@/components/ui/PageHeader';
import { validateChangesSearch } from '@/lib/search-params';
import { changesRoute } from '@/router';

const AREAS: Array<{ value: ChangeLogArea; label: string }> = [
  { value: 'directory', label: 'Directory' },
  { value: 'people', label: 'People' },
  { value: 'org', label: 'Org units' },
  { value: 'growth', label: 'Growth talks' },
  { value: 'okrs', label: 'OKRs' },
  { value: 'goals', label: 'Goals' },
  { value: 'positions', label: 'Positions' },
  { value: 'trainings', label: 'Trainings' },
];

/** Global change log — what the database lets the caller see (growth rows: HR and own changes only). */
export default function ChangesPage() {
  const search = changesRoute.useSearch();
  const navigate = useNavigate();
  const area = search.area ?? 'directory';
  const feed = useChangeLogFeed(area);

  return (
    <div className="k-page">
      <PageHeader title="Change log" subtitle="Every recorded change, newest first" />
      <Card
        title={
          <Segmented
            value={area}
            options={AREAS}
            onChange={(v) => void navigate({ to: '/admin/changes', search: validateChangesSearch({ area: v }), replace: true })}
          />
        }
      >
        <ChangeHistory
          subjectId=""
          showSubject
          pages={feed.data?.pages}
          isPending={feed.isPending}
          error={feed.error}
          onRetry={() => void feed.refetch()}
          hasNextPage={feed.hasNextPage}
          fetchNextPage={() => void feed.fetchNextPage()}
          isFetchingNextPage={feed.isFetchingNextPage}
        />
      </Card>
    </div>
  );
}
