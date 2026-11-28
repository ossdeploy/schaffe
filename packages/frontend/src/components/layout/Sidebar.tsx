import { DoubleLeftOutlined, DoubleRightOutlined } from '@ant-design/icons';
import { useNavigate, useRouterState } from '@tanstack/react-router';
import { Menu, Tag, Tooltip } from 'antd';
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

  const main = NAV_ITEMS.filter((i) => !i.soon);
  const soon = NAV_ITEMS.filter((i) => i.soon);
  const items: MenuProps['items'] = [
    { type: 'group', label: collapsed ? null : 'Directory', children: main.map((i) => ({ key: i.key, icon: i.icon, label: i.label })) },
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
          {!collapsed && <span className="k-sider-org">Nordlicht Group</span>}
        </div>
      )}
    </div>
  );
}
