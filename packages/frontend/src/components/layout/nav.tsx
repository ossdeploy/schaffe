import { AimOutlined, ApartmentOutlined, EnvironmentOutlined, FieldTimeOutlined, HistoryOutlined, IdcardOutlined, KeyOutlined, MessageOutlined, QuestionCircleOutlined, ReadOutlined, SafetyCertificateOutlined, SettingOutlined, SolutionOutlined, TeamOutlined, TrophyOutlined } from '@ant-design/icons';
import type { FeatureKey } from '@schaffe/shared';
import type { ReactNode } from 'react';

export interface NavItem {
  key: string;
  label: string;
  icon: ReactNode;
  to: '/people' | '/who-does-what' | '/org-units' | '/locations' | '/job-titles' | '/growth-talks' | '/admin/changes' | '/okrs' | '/goals' | '/positions' | '/trainings' | '/admin/point-in-time' | '/admin/access' | '/admin/rbac' | '/admin/settings';
  /** shown only while this feature is switched on */
  feature?: FeatureKey;
  /** shown to HR only */
  hr?: boolean;
  /** shown to admins only, also without access to data */
  admin?: boolean;
  group: 'Directory' | 'Development' | 'Administration';
}

export const NAV_ITEMS: NavItem[] = [
  { key: '/people', label: 'People', icon: <TeamOutlined />, to: '/people', group: 'Directory' },
  { key: '/who-does-what', label: 'Who does what', icon: <QuestionCircleOutlined />, to: '/who-does-what', group: 'Directory' },
  { key: '/org-units', label: 'Org units', icon: <ApartmentOutlined />, to: '/org-units', group: 'Directory' },
  { key: '/locations', label: 'Locations', icon: <EnvironmentOutlined />, to: '/locations', group: 'Directory' },
  { key: '/job-titles', label: 'Job titles', icon: <IdcardOutlined />, to: '/job-titles', group: 'Directory', feature: 'job_titles' },
  { key: '/growth-talks', label: 'Growth talks', icon: <MessageOutlined />, to: '/growth-talks', group: 'Development', feature: 'growth_talks' },
  { key: '/okrs', label: 'OKRs', icon: <AimOutlined />, to: '/okrs', group: 'Development', feature: 'okrs' },
  { key: '/goals', label: 'Goals', icon: <TrophyOutlined />, to: '/goals', group: 'Development', feature: 'goals' },
  { key: '/trainings', label: 'Trainings', icon: <ReadOutlined />, to: '/trainings', group: 'Development', feature: 'trainings' },
  { key: '/positions', label: 'Open positions', icon: <SolutionOutlined />, to: '/positions', group: 'Directory', feature: 'positions' },
  { key: '/admin/changes', label: 'Change log', icon: <HistoryOutlined />, to: '/admin/changes', group: 'Administration' },
  { key: '/admin/point-in-time', label: 'Point in time', icon: <FieldTimeOutlined />, to: '/admin/point-in-time', group: 'Administration', hr: true },
  { key: '/admin/settings', label: 'Settings', icon: <SettingOutlined />, to: '/admin/settings', group: 'Administration', hr: true },
  { key: '/admin/access', label: 'Access', icon: <SafetyCertificateOutlined />, to: '/admin/access', group: 'Administration', admin: true },
  { key: '/admin/rbac', label: 'RBAC', icon: <KeyOutlined />, to: '/admin/rbac', group: 'Administration', admin: true },
];
