import { TreeSelect } from 'antd';
import { useMemo, type ReactNode } from 'react';
import { useOrgUnits } from '@/api/orgUnits';
import { KindIcon } from '@/components/ui/KindIcon';
import { KIND_META } from '@/lib/colors';
import { buildPrimaryTree, hasEnded, type OrgTreeNode } from '@/lib/org-tree';
import { tr } from '@/lib/i18n';

interface TreeOption {
  value: string;
  label: string;
  search: string;
  title: ReactNode;
  children: TreeOption[];
}

/** Org unit picker over the primary tree (searchable by name / code). */
export function OrgUnitTreeSelect({
  value,
  onChange,
  placeholder = tr('Org unit'),
  className,
  style,
}: {
  value?: string;
  onChange?: (id: string | undefined) => void;
  placeholder?: string;
  className?: string;
  style?: React.CSSProperties;
}) {
  const units = useOrgUnits();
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
  return (
    <TreeSelect
      allowClear
      showSearch={{ filterTreeNode: (input, node) => String((node as unknown as TreeOption).search).includes(input.toLowerCase()) }}
      placeholder={placeholder}
      value={value}
      onChange={(v?: string) => onChange?.(v || undefined)}
      treeData={treeData}
      treeDefaultExpandedKeys={treeData.map((t) => t.value)}
      treeNodeLabelProp="label"
      loading={units.isPending}
      className={className}
      style={style}
      popupMatchSelectWidth={360}
      aria-label={tr('Org unit')}
    />
  );
}
