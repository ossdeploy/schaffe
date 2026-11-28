import { AimOutlined, ApartmentOutlined, HistoryOutlined, MessageOutlined, SolutionOutlined, TeamOutlined } from '@ant-design/icons';
import type { ReactNode } from 'react';

export interface NavItem {
  key: string;
  label: string;
  icon: ReactNode;
  to?: '/people' | '/org-units';
  soon?: boolean;
}

export const NAV_ITEMS: NavItem[] = [
  { key: '/people', label: 'People', icon: <TeamOutlined />, to: '/people' },
  { key: '/org-units', label: 'Org units', icon: <ApartmentOutlined />, to: '/org-units' },
  { key: 'growth', label: 'Growth talks', icon: <MessageOutlined />, soon: true },
  { key: 'positions', label: 'Open positions', icon: <SolutionOutlined />, soon: true },
  { key: 'goals', label: 'Goals & OKRs', icon: <AimOutlined />, soon: true },
  { key: 'changes', label: 'Change log', icon: <HistoryOutlined />, soon: true },
];
