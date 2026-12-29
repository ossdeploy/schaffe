import { AimOutlined, ApartmentOutlined, DeleteOutlined, FieldTimeOutlined, HistoryOutlined, KeyOutlined, MessageOutlined, ReadOutlined, SafetyCertificateOutlined, SolutionOutlined, TeamOutlined, TrophyOutlined } from '@ant-design/icons';
import type { ReactNode } from 'react';

export interface NavItem {
  key: string;
  label: string;
  icon: ReactNode;
  to: '/people' | '/org-units' | '/growth-talks' | '/changes' | '/okrs' | '/goals' | '/positions' | '/trainings' | '/point-in-time' | '/retention' | '/access' | '/rbac';
  /** shown to HR only */
  hr?: boolean;
  /** shown to admins only, also without access to data */
  admin?: boolean;
  group: 'Directory' | 'Development' | 'Administration';
}

export const NAV_ITEMS: NavItem[] = [
  { key: '/people', label: 'People', icon: <TeamOutlined />, to: '/people', group: 'Directory' },
  { key: '/org-units', label: 'Org units', icon: <ApartmentOutlined />, to: '/org-units', group: 'Directory' },
  { key: '/growth-talks', label: 'Growth talks', icon: <MessageOutlined />, to: '/growth-talks', group: 'Development' },
  { key: '/okrs', label: 'OKRs', icon: <AimOutlined />, to: '/okrs', group: 'Development' },
  { key: '/goals', label: 'Goals', icon: <TrophyOutlined />, to: '/goals', group: 'Development' },
  { key: '/trainings', label: 'Trainings', icon: <ReadOutlined />, to: '/trainings', group: 'Development' },
  { key: '/positions', label: 'Open positions', icon: <SolutionOutlined />, to: '/positions', group: 'Directory' },
  { key: '/changes', label: 'Change log', icon: <HistoryOutlined />, to: '/changes', group: 'Administration' },
  { key: '/point-in-time', label: 'Point in time', icon: <FieldTimeOutlined />, to: '/point-in-time', group: 'Administration', hr: true },
  { key: '/retention', label: 'Retention', icon: <DeleteOutlined />, to: '/retention', group: 'Administration', hr: true },
  { key: '/access', label: 'Access', icon: <SafetyCertificateOutlined />, to: '/access', group: 'Administration', admin: true },
  { key: '/rbac', label: 'RBAC', icon: <KeyOutlined />, to: '/rbac', group: 'Administration', admin: true },
];
