import { DoubleLeftOutlined, DoubleRightOutlined } from '@ant-design/icons';
import { useNavigate, useRouterState } from '@tanstack/react-router';
import { Badge, Menu, Tag, Tooltip } from 'antd';
import { hasDataAccess, useAuthConfig, useMe } from '@/api/auth';
import { useGrowthBadge } from '@/api/growth';
import type { MenuProps } from 'antd';
import { Logo } from './Logo';
import { NAV_ITEMS } from './nav';

interface Props {
  collapsed: boolean;
  onToggle?: () => void;
  onNavigate?: () => void;
}

export function SidebarContent({ collapsed, onToggle, onNavigate }: Props) {
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const selected = NAV_ITEMS.find((i) => i.to && pathname.startsWith(i.to))?.key;

  const { data: me } = useMe();
  const demo = useAuthConfig().data?.mode === 'mock';
  const data = hasDataAccess(me);
  const badge = useGrowthBadge(data ? me?.personId : null).data ?? 0;
  const badgeTip = `${badge} growth talk${badge === 1 ? '' : 's'} overdue or within 7 days`;

  const label = (i: (typeof NAV_ITEMS)[number]) =>
    i.key === '/growth-talks' && badge > 0 ? (
      <span className="k-nav-soon" title={badgeTip}>
        {i.label}
        <Badge count={badge} size="small" className="k-nav-badge" aria-label={badgeTip} />
      </span>
    ) : (
      i.label
    );
  const groupItems = (g: 'Directory' | 'Development' | 'Administration') =>
    NAV_ITEMS.filter((i) => i.group === g).map((i) => ({
      key: i.key,
      icon: collapsed && i.key === '/growth-talks' && badge > 0 ? <Badge dot offset={[2, 2]}>{i.icon}</Badge> : i.icon,
      label: label(i),
    }));
  const soon = NAV_ITEMS.filter((i) => i.soon);
  const items: MenuProps['items'] = [
    ...(data
      ? [
          { type: 'group' as const, label: collapsed ? null : 'Directory', children: groupItems('Directory') },
          { type: 'group' as const, label: collapsed ? null : 'Development', children: groupItems('Development') },
        ]
      : []),
    ...(me?.isAdmin ? [{ type: 'group' as const, label: collapsed ? null : 'Administration', children: groupItems('Administration') }] : []),
    {
      type: 'group',
      label: collapsed ? null : 'Coming soon',
      children: soon.map((i) => ({
        key: i.key,
        icon: i.icon,
        disabled: true,
        label: (
          <span className="k-nav-soon">
            {i.label}
            <Tag variant="filled" className="k-soon-tag">
              Soon
            </Tag>
          </span>
        ),
      })),
    },
  ];

  return (
    <div className="k-sider-inner">
      <div className="k-sider-head">
        <Logo collapsed={collapsed} />
      </div>
      <Menu
        mode="inline"
        inlineCollapsed={collapsed}
        selectedKeys={selected ? [selected] : []}
        items={items}
        onClick={({ key }) => {
          const item = NAV_ITEMS.find((i) => i.key === key);
          if (item?.to) {
            void navigate({ to: item.to });
            onNavigate?.();
          }
        }}
        style={{ borderInlineEnd: 0, flex: 1 }}
      />
      {onToggle && (
        <div className="k-sider-foot">
          <Tooltip title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} placement="right">
            <button type="button" className="k-icon-btn" onClick={onToggle} aria-label="Toggle sidebar">
              {collapsed ? <DoubleRightOutlined /> : <DoubleLeftOutlined />}
            </button>
          </Tooltip>
          {!collapsed && demo && <span className="k-sider-org">Nordlicht Group</span>}
        </div>
      )}
    </div>
  );
}
