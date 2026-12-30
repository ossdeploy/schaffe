import { useNavigate } from '@tanstack/react-router';
import { Card, Segmented } from 'antd';
import { useChangeLogFeed, type ChangeLogArea } from '@/api/changeLog';
import { ChangeHistory } from '@/components/history/ChangeHistory';
import { PageHeader } from '@/components/ui/PageHeader';
import { validateChangesSearch } from '@/lib/search-params';
import { changesRoute } from '@/router';
import { tr } from '@/lib/i18n';

const AREAS: Array<{ value: ChangeLogArea; label: string }> = [
  { value: 'directory', label: tr('Directory') },
  { value: 'people', label: tr('People') },
  { value: 'org', label: tr('Org units') },
  { value: 'growth', label: tr('Growth talks') },
  { value: 'okrs', label: tr('OKRs') },
  { value: 'goals', label: tr('Goals') },
  { value: 'positions', label: tr('Positions') },
  { value: 'trainings', label: tr('Trainings') },
];

/** Global change log — what the database lets the caller see (growth rows: HR and own changes only). */
export default function ChangesPage() {
  const search = changesRoute.useSearch();
  const navigate = useNavigate();
  const area = search.area ?? 'directory';
  const feed = useChangeLogFeed(area);

  return (
    <div className="k-page">
      <PageHeader title={tr('Change log')} subtitle={tr('Every recorded change, newest first')} />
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
