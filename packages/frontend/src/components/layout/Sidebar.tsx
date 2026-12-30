import { DoubleLeftOutlined, DoubleRightOutlined } from '@ant-design/icons';
import { useNavigate, useRouterState } from '@tanstack/react-router';
import { Badge, Menu, Tooltip } from 'antd';
import { hasDataAccess, useAuthConfig, useMe } from '@/api/auth';
import { useFeatures } from '@/api/features';
import { useGrowthBadge } from '@/api/growth';
import type { MenuProps } from 'antd';
import { Logo } from './Logo';
import { NAV_ITEMS } from './nav';
import { VersionButton } from './VersionButton';
import { tr } from '@/lib/i18n';

interface Props {
  collapsed: boolean;
  onToggle?: () => void;
  onNavigate?: () => void;
}

export function SidebarContent({ collapsed, onToggle, onNavigate }: Props) {
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const selected = NAV_ITEMS.find((i) => pathname.startsWith(i.to))?.key;

  const { data: me } = useMe();
  const demo = useAuthConfig().data?.mode === 'mock';
  const data = hasDataAccess(me);
  const isOn = useFeatures();
  const badge = useGrowthBadge(data && isOn('growth_talks') ? me?.personId : null).data ?? 0;
  const badgeTip = badge === 1 ? tr('1 growth talk overdue or within 7 days') : tr('{badge} growth talks overdue or within 7 days', { badge });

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
    NAV_ITEMS.filter((i) => i.group === g && (!i.feature || isOn(i.feature)) && (i.admin ? me?.isAdmin : data && (!i.hr || me?.role === 'schaffe_hr'))).map((i) => ({
      key: i.key,
      icon: collapsed && i.key === '/growth-talks' && badge > 0 ? <Badge dot offset={[2, 2]}>{i.icon}</Badge> : i.icon,
      label: label(i),
    }));
  const administration = groupItems('Administration');
  const items: MenuProps['items'] = [
    ...(data
      ? [
          { type: 'group' as const, label: collapsed ? null : tr('Directory'), children: groupItems('Directory') },
          { type: 'group' as const, label: collapsed ? null : tr('Development'), children: groupItems('Development') },
        ]
      : []),
    ...(administration.length > 0 ? [{ type: 'group' as const, label: collapsed ? null : tr('Administration'), children: administration }] : []),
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
          if (item) {
            void navigate({ to: item.to });
            onNavigate?.();
          }
        }}
        style={{ borderInlineEnd: 0, flex: 1 }}
      />
      {(onToggle || !collapsed) && (
        <div className="k-sider-foot">
          {onToggle && (
            <Tooltip title={collapsed ? tr('Expand sidebar') : tr('Collapse sidebar')} placement="right">
              <button type="button" className="k-icon-btn" onClick={onToggle} aria-label={tr('Toggle sidebar')}>
                {collapsed ? <DoubleRightOutlined /> : <DoubleLeftOutlined />}
              </button>
            </Tooltip>
          )}
          {!collapsed && demo && <span className="k-sider-org">Black Forest Sensors</span>}
          {!collapsed && <VersionButton />}
        </div>
      )}
    </div>
  );
}
