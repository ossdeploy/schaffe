import { AimOutlined, ApartmentOutlined, HistoryOutlined, MessageOutlined, SolutionOutlined, TeamOutlined } from '@ant-design/icons';
import type { ReactNode } from 'react';

export interface NavItem {
  key: string;
  label: string;
  icon: ReactNode;
  to?: '/people' | '/org-units' | '/growth-talks' | '/changes' | '/goals';
  group: 'Directory' | 'Development' | 'Coming soon';
  soon?: boolean;
}

export const NAV_ITEMS: NavItem[] = [
  { key: '/people', label: 'People', icon: <TeamOutlined />, to: '/people', group: 'Directory' },
  { key: '/org-units', label: 'Org units', icon: <ApartmentOutlined />, to: '/org-units', group: 'Directory' },
  { key: '/growth-talks', label: 'Growth talks', icon: <MessageOutlined />, to: '/growth-talks', group: 'Development' },
  { key: '/goals', label: 'Goals & OKRs', icon: <AimOutlined />, to: '/goals', group: 'Development' },
  { key: '/changes', label: 'Change log', icon: <HistoryOutlined />, to: '/changes', group: 'Directory' },
  { key: 'positions', label: 'Open positions', icon: <SolutionOutlined />, group: 'Coming soon', soon: true },
];
