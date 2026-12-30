import { AimOutlined, CheckCircleOutlined, PlusOutlined, RiseOutlined } from '@ant-design/icons';
import { useNavigate } from '@tanstack/react-router';
import { Button, Card, Segmented } from 'antd';
import { useMemo, useState } from 'react';
import type { Okr } from '@schaffe/shared';
import { useOkrsInRange } from '@/api/okrs';
import { useOrgUnits } from '@/api/orgUnits';
import { OkrDialog, type OkrDialogTarget } from '@/components/okrs/OkrDialog';
import { OkrTable } from '@/components/okrs/OkrTable';
import { PeriodPicker } from '@/components/goals/PeriodPicker';
import { OrgUnitTreeSelect } from '@/components/org/OrgUnitTreeSelect';
import { KpiTile } from '@/components/ui/KpiTile';
import { PageHeader } from '@/components/ui/PageHeader';
import { EmptyState, QueryError } from '@/components/ui/states';
import { currentPeriod, parsePeriodKey, periodLabel, withAligned, type PeriodRef } from '@/lib/okrs';
import { validateOkrsSearch, type OkrsSearch } from '@/lib/search-params';
import { okrsRoute } from '@/router';
import { tr } from '@/lib/i18n';

type Owner = 'all' | NonNullable<OkrsSearch['owner']>;

const isMine = (g: Okr) => g.my_access === 'owner'; // my own, or of a unit I lead (decided by the database)

export default function OkrsPage() {
  const search = okrsRoute.useSearch();
  const navigate = useNavigate();
  const period = parsePeriodKey(search.period) ?? currentPeriod();
  const owner: Owner = search.owner ?? 'all';
  const okrs = useOkrsInRange(period.start, period.end);
  const units = useOrgUnits();
  const [dialog, setDialog] = useState<OkrDialogTarget | null>(null);
  // without a choice: the company at a glance — or, for my own OKRs, every unit
  const unitId = search.unit ?? (owner === 'all' ? units.data?.find((u) => u.kind === 'company')?.id : undefined);

  const update = (patch: Partial<OkrsSearch>) =>
    void navigate({ to: '/okrs', search: (prev) => validateOkrsSearch({ ...prev, ...patch }), replace: true });
  const setPeriod = (p: PeriodRef) => update({ period: p.key === currentPeriod().key ? undefined : p.key });

  /** rows: what the filters select; tree: plus the OKRs aligned below, to drill down */
  const { rows, tree } = useMemo(() => {
    const all = okrs.data ?? [];
    const owned = owner === 'all' ? all : owner === 'me' ? all.filter(isMine) : withAligned(all, (g) => isMine(g) || g.my_access === 'manager');
    if (!unitId) return { rows: owned, tree: owned };
    // the unit and the units directly below it; people of the unit too, but not at the company: that is the overview of the units
    const isCompany = units.data?.find((u) => u.id === unitId)?.kind === 'company';
    const below = new Set((units.data ?? []).filter((u) => u.parent_ids.includes(unitId)).map((u) => u.id));
    const inUnit = (o: Okr) => (o.unit_id === unitId && !(isCompany && o.owner_person_id)) || (o.owner_org_unit_id != null && below.has(o.owner_org_unit_id));
    return { rows: owned.filter(inUnit), tree: withAligned(owned, inUnit) };
  }, [okrs.data, units.data, owner, unitId]);

  const kpi = useMemo(() => {
    const active = rows.filter((g) => g.status !== 'cancelled');
    const withProgress = active.filter((g) => g.progress != null);
    const rated = active.filter((g) => g.confidence);
    return {
      progress: withProgress.length ? Math.round((withProgress.reduce((s, g) => s + g.progress!, 0) / withProgress.length) * 100) : 0,
      onTrack: rated.length ? Math.round((rated.filter((g) => g.confidence === 'on_track').length / rated.length) * 100) : undefined,
      rated: rated.length,
    };
  }, [rows]);
  const loading = okrs.isPending || units.isPending;
  const error = okrs.error ?? units.error;
  const newButton = (
    <Button type="primary" icon={<PlusOutlined />} onClick={() => setDialog({ period })}>
      {tr('New OKR')}
    </Button>
  );

  return (
    <div className="k-page">
      <PageHeader title={tr('OKRs')} subtitle={tr('Objectives with measurable key results — aligned from the company down to each person')} extra={newButton} />
      <div className="k-filterbar k-goal-bar">
        <OrgUnitTreeSelect value={unitId} onChange={(unit) => update({ unit })} placeholder={tr('All org units')} style={{ width: 240 }} />
        <Segmented<Owner>
          value={owner}
          onChange={(v) => update({ owner: v === 'all' ? undefined : v })}
          options={[
            { value: 'all', label: tr('All owners') },
            { value: 'me', label: tr('Owned by me') },
            { value: 'below', label: tr('Owned by me or below me') },
          ]}
        />
        <PeriodPicker period={period} onChange={setPeriod} />
      </div>

      <div className="k-kpis">
        <KpiTile label={tr('OKRs')} value={rows.length} icon={<AimOutlined />} accent="#4f46e5" loading={loading} hint={periodLabel(period.period, period.start)} />
        <KpiTile label={tr('Average progress')} value={kpi.progress} suffix="%" icon={<RiseOutlined />} accent="#16a34a" loading={loading} hint={tr('of OKRs with key results')} />
        <KpiTile label={tr('On track')} value={kpi.onTrack} suffix="%" icon={<CheckCircleOutlined />} accent="#0891b2" loading={loading} hint={tr('of {rated} rated OKRs', { rated: kpi.rated })} />
      </div>

      <Card className="k-card" styles={{ body: { padding: 0 } }}>
        {error ? (
          <QueryError error={error} onRetry={() => void (okrs.error ? okrs : units).refetch()} />
        ) : !loading && rows.length === 0 ? (
          <EmptyState
            title={owner === 'all' ? tr('No OKRs here in this period') : tr('You own no OKRs here in this period')}
            description={tr('Set an objective and a few measurable key results — and align it to an OKR above.')}
            action={newButton}
          />
        ) : (
          <OkrTable okrs={tree} loading={loading} showParent expandAll={owner !== 'all'} />
        )}
      </Card>
      <OkrDialog target={dialog} onClose={() => setDialog(null)} />
    </div>
  );
}
