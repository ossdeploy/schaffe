/** OKRs as an alignment tree (antd Table tree data): key, title, owner, period, progress, confidence, status. */
import { Link } from '@tanstack/react-router';
import { Tag } from 'antd';
import type { TableProps } from 'antd';
import { useMemo } from 'react';
import type { Okr } from '@schaffe/shared';
import { buildOkrTree, periodLabel, type OkrNode } from '@/lib/okrs';
import { ConfidenceTag, OkrOwner, OkrProgress, OkrStatusTag, VisibilityIcon } from './OkrBits';
import { UrlTable } from '@/components/ui/UrlTable';
import { tr } from '@/lib/i18n';

interface Props {
  okrs: Okr[];
  loading?: boolean;
  /** show the parent title for roots whose parent is outside the list */
  showParent?: boolean;
  /** expand every level (default: the first two) */
  expandAll?: boolean;
  pageSize?: number;
}

export function OkrTable({ okrs, loading, showParent, expandAll, pageSize = 20 }: Props) {
  const tree = useMemo(() => buildOkrTree(okrs), [okrs]);
  const defaultExpanded = useMemo(() => {
    const keys: string[] = [];
    const walk = (nodes: OkrNode[], depth: number) => {
      for (const n of nodes) {
        if (n.children && (expandAll || depth < 1)) {
          keys.push(n.id);
          walk(n.children, depth + 1);
        }
      }
    };
    walk(tree, 0);
    return keys;
  }, [tree, expandAll]);

  const columns: TableProps<OkrNode>['columns'] = [
    {
      key: 'title',
      title: tr('OKR'),
      render: (_, g) => (
        <span className="k-goal-title">
          <VisibilityIcon visibility={g.visibility} />
          <span className="k-muted k-mono">{g.key}</span>
          <Link to="/okrs/$okrId" params={{ okrId: g.id }} className="k-link">
            {g.title}
          </Link>
          {showParent && g.parent_title && !okrs.some((x) => x.id === g.parent_id) && (
            <span className="k-muted k-goal-parent">→ {g.parent_title}</span>
          )}
        </span>
      ),
    },
    { key: 'owner', title: tr('Owner'), width: 230, render: (_, g) => <OkrOwner okr={g} /> },
    {
      key: 'period',
      title: tr('Period'),
      width: 110,
      responsive: ['md'],
      render: (_, g) => <Tag variant="filled">{periodLabel(g.period, g.period_start)}</Tag>,
    },
    { key: 'progress', title: tr('Progress'), width: 170, render: (_, g) => <OkrProgress progress={g.progress} status={g.status} /> },
    { key: 'confidence', title: tr('Confidence'), width: 110, render: (_, g) => <ConfidenceTag confidence={g.confidence} /> },
    { key: 'status', title: tr('Status'), width: 110, responsive: ['sm'], render: (_, g) => <OkrStatusTag status={g.status} /> },
  ];

  return (
    <UrlTable<OkrNode>
      key={`${okrs.length}:${tree[0]?.id ?? ''}`} // re-apply the default expansion when the data changes
      rowKey="id"
      size="middle"
      columns={columns}
      dataSource={tree}
      loading={loading}
      expandable={{ defaultExpandedRowKeys: defaultExpanded, indentSize: 20 }}
      pagination={tree.length > pageSize ? { pageSize } : false}
      scroll={{ x: 900 }}
    />
  );
}
