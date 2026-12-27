import { AimOutlined, ApartmentOutlined, FieldTimeOutlined, HistoryOutlined, MessageOutlined, SafetyCertificateOutlined, SolutionOutlined, TeamOutlined } from '@ant-design/icons';
import type { ReactNode } from 'react';

export interface NavItem {
  key: string;
  label: string;
  icon: ReactNode;
  to: '/people' | '/org-units' | '/growth-talks' | '/changes' | '/goals' | '/positions' | '/point-in-time' | '/access';
  /** shown to HR only */
  hr?: boolean;
  group: 'Directory' | 'Development' | 'Administration';
}

export const NAV_ITEMS: NavItem[] = [
  { key: '/people', label: 'People', icon: <TeamOutlined />, to: '/people', group: 'Directory' },
  { key: '/org-units', label: 'Org units', icon: <ApartmentOutlined />, to: '/org-units', group: 'Directory' },
  { key: '/growth-talks', label: 'Growth talks', icon: <MessageOutlined />, to: '/growth-talks', group: 'Development' },
  { key: '/goals', label: 'Goals & OKRs', icon: <AimOutlined />, to: '/goals', group: 'Development' },
  { key: '/positions', label: 'Open positions', icon: <SolutionOutlined />, to: '/positions', group: 'Directory' },
  { key: '/changes', label: 'Change log', icon: <HistoryOutlined />, to: '/changes', group: 'Directory' },
  { key: '/point-in-time', label: 'Point in time', icon: <FieldTimeOutlined />, to: '/point-in-time', group: 'Directory', hr: true },
  { key: '/access', label: 'Access', icon: <SafetyCertificateOutlined />, to: '/access', group: 'Administration' },
];
