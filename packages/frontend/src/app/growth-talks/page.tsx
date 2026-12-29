import { useNavigate } from '@tanstack/react-router';
import { Tabs } from 'antd';
import { useMemo } from 'react';
import { useMe } from '@/api/auth';
import { useCoverage, useMyTalks } from '@/api/growth';
import { PageHeader } from '@/components/ui/PageHeader';
import { validateGrowthSearch, type GrowthSearch, type GrowthTab } from '@/lib/search-params';
import { growthTalksRoute } from '@/router';
import { MyTalksTab } from './MyTalksTab';
import { OrgTab } from './OrgTab';
import { TeamTab } from './TeamTab';
import { TimelineTab } from './TimelineTab';

export default function GrowthTalksPage() {
  const search = growthTalksRoute.useSearch();
  const navigate = useNavigate();
  const { data: me } = useMe();
  const isHr = me?.role === 'schaffe_hr';
  const coverage = useCoverage(null, Boolean(me));
  // "My team": my solid reports; the tab counts the direct ones, the list can show any depth (for HR the RPC returns everyone; depth is set only inside my own tree)
  const teamRows = useMemo(() => (coverage.data ?? []).filter((r) => r.depth != null), [coverage.data]);
  const hasTeam = teamRows.length > 0;
  // whoever only leads talks (e.g. the CEO) has nothing under "My talks"
  const myTalks = useMyTalks(me?.personId);
  const hideMy = hasTeam && (!me?.personId || myTalks.data?.length === 0);

  const update = (patch: Partial<GrowthSearch>) =>
    void navigate({ to: '/growth-talks', search: (prev) => validateGrowthSearch({ ...prev, ...patch }), replace: true });

  // an HR account without a person has no due dates
  const requested = search.tab ?? (isHr && !me.personId ? 'org' : 'timeline');
  const hidden = (requested === 'my' && hideMy) || (requested === 'team' && !hasTeam && !coverage.isPending) || (requested === 'org' && !isHr);
  const tab: GrowthTab = hidden ? 'timeline' : requested;

  const items = [
    { key: 'timeline', label: 'Timeline' },
    ...(hideMy ? [] : [{ key: 'my', label: 'My talks' }]),
    ...(hasTeam || (requested === 'team' && coverage.isPending) ? [{ key: 'team', label: `My team${hasTeam ? ` · ${teamRows.filter((r) => r.depth === 1).length}` : ''}` }] : []),
    ...(isHr ? [{ key: 'org', label: 'Organisation' }] : []),
  ];

  return (
    <div className="k-page">
      <PageHeader
        title="Growth talks"
        subtitle="Recurring development conversations — prepared by both sides, documented together, private where it matters."
      />
      <Tabs
        activeKey={tab}
        onChange={(k) => navigate({ to: '/growth-talks', search: { tab: k as GrowthTab } })}
        items={items}
        className="k-growth-tabs"
      />
      {tab === 'my' && <MyTalksTab personId={me?.personId ?? null} />}
      {tab === 'timeline' && <TimelineTab personId={me?.personId ?? null} />}
      {tab === 'team' && <TeamTab rows={teamRows} loading={coverage.isPending} error={coverage.error} search={search} update={update} />}
      {tab === 'org' && isHr && <OrgTab search={search} update={update} />}
    </div>
  );
}
