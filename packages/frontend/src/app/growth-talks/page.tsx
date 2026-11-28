import { useNavigate } from '@tanstack/react-router';
import { Tabs } from 'antd';
import { useMemo } from 'react';
import { useMe } from '@/api/auth';
import { useCoverage } from '@/api/growth';
import { PageHeader } from '@/components/ui/PageHeader';
import { validateGrowthSearch, type GrowthSearch, type GrowthTab } from '@/lib/search-params';
import { growthTalksRoute } from '@/router';
import { MyTalksTab } from './MyTalksTab';
import { OrgTab } from './OrgTab';
import { TeamTab } from './TeamTab';

export default function GrowthTalksPage() {
  const search = growthTalksRoute.useSearch();
  const navigate = useNavigate();
  const { data: me } = useMe();
  const isHr = me?.role === 'kollege_hr';
  const coverage = useCoverage(null, Boolean(me));
  // "My team": my solid reports at any depth (for HR the RPC returns everyone; depth is set only inside my own tree)
  const teamRows = useMemo(() => (coverage.data ?? []).filter((r) => r.depth != null), [coverage.data]);
  const hasTeam = teamRows.length > 0;

  const update = (patch: Partial<GrowthSearch>) =>
    void navigate({ to: '/growth-talks', search: (prev) => validateGrowthSearch({ ...prev, ...patch }), replace: true });

  const requested = search.tab ?? 'my';
  const tab: GrowthTab = requested === 'team' && !hasTeam && !coverage.isPending ? 'my' : requested === 'org' && !isHr ? 'my' : requested;

  const items = [
    { key: 'my', label: 'My talks' },
    ...(hasTeam || (requested === 'team' && coverage.isPending) ? [{ key: 'team', label: `My team${hasTeam ? ` · ${teamRows.length}` : ''}` }] : []),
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
        onChange={(k) => navigate({ to: '/growth-talks', search: k === 'my' ? {} : { tab: k as GrowthTab } })}
        items={items}
        className="k-growth-tabs"
      />
      {tab === 'my' && <MyTalksTab personId={me?.personId ?? null} />}
      {tab === 'team' && <TeamTab rows={teamRows} loading={coverage.isPending} error={coverage.error} search={search} update={update} />}
      {tab === 'org' && isHr && <OrgTab search={search} update={update} />}
    </div>
  );
}
