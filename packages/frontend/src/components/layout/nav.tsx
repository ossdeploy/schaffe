import { AimOutlined, ApartmentOutlined, CalendarOutlined, EnvironmentOutlined, FieldTimeOutlined, HistoryOutlined, IdcardOutlined, KeyOutlined, MessageOutlined, ReadOutlined, SafetyCertificateOutlined, SettingOutlined, SolutionOutlined, TeamOutlined, TrophyOutlined } from '@ant-design/icons';
import type { FeatureKey } from '@schaffe/shared';
import type { ReactNode } from 'react';
import { tr } from '@/lib/i18n';

export interface NavItem {
  key: string;
  label: string;
  icon: ReactNode;
  to: '/people' | '/org-units' | '/locations' | '/job-titles' | '/deadlines' | '/growth-talks' | '/admin/changes' | '/okrs' | '/goals' | '/positions' | '/trainings' | '/admin/point-in-time' | '/admin/access' | '/admin/rbac' | '/admin/settings';
  /** shown only while this feature is switched on */
  feature?: FeatureKey;
  /** shown to HR only */
  hr?: boolean;
  /** shown to admins only, also without access to data */
  admin?: boolean;
  group: 'Directory' | 'Development' | 'Administration';
}

export const NAV_ITEMS: NavItem[] = [
  { key: '/people', label: tr('People'), icon: <TeamOutlined />, to: '/people', group: 'Directory' },
  { key: '/org-units', label: tr('Org units'), icon: <ApartmentOutlined />, to: '/org-units', group: 'Directory' },
  { key: '/locations', label: tr('Locations'), icon: <EnvironmentOutlined />, to: '/locations', group: 'Directory' },
  { key: '/job-titles', label: tr('Job titles'), icon: <IdcardOutlined />, to: '/job-titles', group: 'Directory', feature: 'job_titles' },
  { key: '/deadlines', label: tr('Deadlines'), icon: <CalendarOutlined />, to: '/deadlines', group: 'Development' },
  { key: '/growth-talks', label: tr('Growth talks'), icon: <MessageOutlined />, to: '/growth-talks', group: 'Development', feature: 'growth_talks' },
  { key: '/okrs', label: tr('OKRs'), icon: <AimOutlined />, to: '/okrs', group: 'Development', feature: 'okrs' },
  { key: '/goals', label: tr('Goals'), icon: <TrophyOutlined />, to: '/goals', group: 'Development', feature: 'goals' },
  { key: '/trainings', label: tr('Trainings'), icon: <ReadOutlined />, to: '/trainings', group: 'Development', feature: 'trainings' },
  { key: '/positions', label: tr('Open positions'), icon: <SolutionOutlined />, to: '/positions', group: 'Directory', feature: 'positions' },
  { key: '/admin/changes', label: tr('Change log'), icon: <HistoryOutlined />, to: '/admin/changes', group: 'Administration' },
  { key: '/admin/point-in-time', label: tr('Point in time'), icon: <FieldTimeOutlined />, to: '/admin/point-in-time', group: 'Administration', hr: true },
  { key: '/admin/settings', label: tr('Settings'), icon: <SettingOutlined />, to: '/admin/settings', group: 'Administration', hr: true },
  { key: '/admin/access', label: tr('Access'), icon: <SafetyCertificateOutlined />, to: '/admin/access', group: 'Administration', admin: true },
  { key: '/admin/rbac', label: tr('RBAC'), icon: <KeyOutlined />, to: '/admin/rbac', group: 'Administration', admin: true },
];
