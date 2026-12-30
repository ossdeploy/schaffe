import { ClearOutlined, DownloadOutlined, SearchOutlined } from '@ant-design/icons';
import { Button, Checkbox, Input, Select, Tooltip, TreeSelect } from 'antd';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { WORKER_TYPES } from '@schaffe/shared';
import { useLocations } from '@/api/people';
import { useOrgUnits } from '@/api/orgUnits';
import { KindIcon } from '@/components/ui/KindIcon';
import { KIND_META, WORKER_TYPE_META } from '@/lib/colors';
import { buildPrimaryTree, hasEnded, type OrgTreeNode } from '@/lib/org-tree';
import { splitList, type PeopleSearch } from '@/lib/search-params';
import { useDebounced } from '@/lib/useDebounced';
import { tr } from '@/lib/i18n';

interface Props {
  search: PeopleSearch;
  onChange: (patch: Partial<PeopleSearch>) => void;
  onReset: () => void;
  onExport: () => void;
  exporting: boolean;
  summary: ReactNode;
}

const STATUS_OPTIONS = [
  { value: 'current', label: tr('Current (excl. alumni)') },
  { value: 'active', label: tr('Active') },
  { value: 'preboarding', label: tr('Preboarding') },
  { value: 'leaving', label: tr('Leaving') },
  { value: 'left', label: tr('Alumni (left)') },
  { value: 'all', label: tr('Everyone') },
];

interface TreeOption {
  value: string;
  title: ReactNode;
  label: string;
  search: string;
  children: TreeOption[];
}

export function PeopleFilters({ search, onChange, onReset, onExport, exporting, summary }: Props) {
  const [q, setQ] = useState(search.q ?? '');
  const debounced = useDebounced(q, 250);
  const units = useOrgUnits();
  const locations = useLocations();

  // URL → input (back/forward), input → URL (debounced)
  useEffect(() => setQ(search.q ?? ''), [search.q]);
  useEffect(() => {
    if ((debounced || undefined) !== search.q) onChange({ q: debounced || undefined });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced]);

  const treeData = useMemo(() => {
    const map = (n: OrgTreeNode): TreeOption => ({
      value: n.unit.id,
      label: n.unit.name,
      search: `${n.unit.name} ${n.unit.code}`.toLowerCase(),
      title: (
        <span className="k-tree-opt">
          <KindIcon kind={n.unit.kind} style={{ color: KIND_META[n.unit.kind].color }} />
          {n.unit.name}
          <span className="k-muted k-mono">{n.unit.code}</span>
        </span>
      ),
      children: n.children.map(map),
    });
    return buildPrimaryTree((units.data ?? []).filter((u) => !hasEnded(u))).map(map);
  }, [units.data]);

  const active = Boolean(search.q || search.status || search.type || search.unit || search.loc);

  return (
    <div className="k-filterbar">
      <Input
        allowClear
        prefix={<SearchOutlined className="k-muted" />}
        placeholder={tr('Name, e-mail, title, employee no.…')}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        className="k-filter-q"
        aria-label={tr('Search people')}
      />
      <Select
        value={search.status ?? 'current'}
        onChange={(v) => onChange({ status: v === 'current' ? undefined : (v as PeopleSearch['status']) })}
        options={STATUS_OPTIONS}
        className="k-filter-status"
        popupMatchSelectWidth={false}
        aria-label={tr('Status')}
      />
      <Select
        mode="multiple"
        allowClear
        placeholder={tr('Worker type')}
        value={splitList(search.type)}
        onChange={(v: string[]) => onChange({ type: v.length ? v.join(',') : undefined })}
        options={WORKER_TYPES.map((t) => ({ value: t, label: WORKER_TYPE_META[t].label }))}
        maxTagCount="responsive"
        className="k-filter-type"
        aria-label={tr('Worker type')}
      />
      <TreeSelect
        allowClear
        showSearch={{ filterTreeNode: (input, node) => String((node as unknown as TreeOption).search).includes(input.toLowerCase()) }}
        placeholder={tr('Org unit')}
        value={search.unit}
        onChange={(v?: string) => onChange({ unit: v || undefined, sub: undefined })}
        treeData={treeData}
        treeDefaultExpandedKeys={treeData.map((t) => t.value)}
        treeNodeLabelProp="label"
        loading={units.isPending}
        className="k-filter-unit"
        popupMatchSelectWidth={360}
        aria-label={tr('Org unit')}
      />
      {search.unit && (
        <Tooltip title={tr('Include people of all sub-units (via org_unit_descendants)')}>
          <Checkbox checked={search.sub !== 0} onChange={(e) => onChange({ sub: e.target.checked ? undefined : 0 })}>
            {tr('incl. sub-units')}
          </Checkbox>
        </Tooltip>
      )}
      <Select
        mode="multiple"
        allowClear
        placeholder={tr('Location')}
        value={splitList(search.loc)}
        onChange={(v: string[]) => onChange({ loc: v.length ? v.join(',') : undefined })}
        options={(locations.data ?? []).map((l) => ({ value: l.location, label: `${l.location}`, count: l.count }))}
        optionRender={(o) => (
          <span style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
            {o.label}
            <span className="k-muted">{(o.data as { count: number }).count}</span>
          </span>
        )}
        maxTagCount="responsive"
        className="k-filter-loc"
        aria-label={tr('Location')}
      />
      {active && (
        <Button type="text" icon={<ClearOutlined />} onClick={onReset}>
          {tr('Reset')}
        </Button>
      )}
      <div className="k-filterbar-right">
        <span className="k-muted">{summary}</span>
        <Tooltip title={tr('Export the current filter as CSV')}>
          <Button icon={<DownloadOutlined />} onClick={onExport} loading={exporting}>
            {tr('CSV')}
          </Button>
        </Tooltip>
      </div>
    </div>
  );
}
