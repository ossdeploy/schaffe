/** Goals as an alignment tree (antd Table tree data): title, owner, period, progress, status. */
import { Link } from '@tanstack/react-router';
import { Table, Tag } from 'antd';
import type { TableProps } from 'antd';
import { useMemo } from 'react';
import type { Goal } from '@schaffe/shared';
import { buildGoalTree, periodLabel, type GoalNode } from '@/lib/goals';
import { GoalOwner, GoalProgress, GoalStatusTag, VisibilityIcon } from './GoalBits';

interface Props {
  goals: Goal[];
  loading?: boolean;
  /** show the parent title for roots whose parent is outside the list */
  showParent?: boolean;
  /** expand every level (default: the first two) */
  expandAll?: boolean;
  pageSize?: number;
}

export function GoalTable({ goals, loading, showParent, expandAll, pageSize = 20 }: Props) {
  const tree = useMemo(() => buildGoalTree(goals), [goals]);
  const defaultExpanded = useMemo(() => {
    const keys: string[] = [];
    const walk = (nodes: GoalNode[], depth: number) => {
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

  const columns: TableProps<GoalNode>['columns'] = [
    {
      key: 'title',
      title: 'Goal',
      render: (_, g) => (
        <span className="k-goal-title">
          <VisibilityIcon visibility={g.visibility} />
          <Link to="/goals/$goalId" params={{ goalId: g.id }} className="k-link">
            {g.title}
          </Link>
          {showParent && g.parent_title && !goals.some((x) => x.id === g.parent_id) && (
            <span className="k-muted k-goal-parent">→ {g.parent_title}</span>
          )}
        </span>
      ),
    },
    { key: 'owner', title: 'Owner', width: 230, render: (_, g) => <GoalOwner goal={g} /> },
    {
      key: 'period',
      title: 'Period',
      width: 110,
      responsive: ['md'],
      render: (_, g) => <Tag variant="filled">{periodLabel(g.period, g.period_start)}</Tag>,
    },
    { key: 'progress', title: 'Progress', width: 170, render: (_, g) => <GoalProgress progress={g.progress} status={g.status} /> },
    { key: 'status', title: 'Status', width: 110, responsive: ['sm'], render: (_, g) => <GoalStatusTag status={g.status} /> },
  ];

  return (
    <Table<GoalNode>
      key={`${goals.length}:${tree[0]?.id ?? ''}`} // re-apply the default expansion when the data changes
      rowKey="id"
      size="middle"
      columns={columns}
      dataSource={tree}
      loading={loading}
      expandable={{ defaultExpandedRowKeys: defaultExpanded, indentSize: 20 }}
      pagination={tree.length > pageSize ? { pageSize, showSizeChanger: false } : false}
      scroll={{ x: 760 }}
    />
  );
}
