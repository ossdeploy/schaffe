import {
  ApartmentOutlined,
  BankOutlined,
  BranchesOutlined,
  ClusterOutlined,
  ExperimentOutlined,
  RocketOutlined,
  TeamOutlined,
} from '@ant-design/icons';
import type { OrgUnitKind } from '@kollege/shared';
import type { CSSProperties } from 'react';

const ICONS: Record<OrgUnitKind, typeof BankOutlined> = {
  company: BankOutlined,
  division: ClusterOutlined,
  department: ApartmentOutlined,
  team: TeamOutlined,
  chapter: BranchesOutlined,
  guild: ExperimentOutlined,
  project: RocketOutlined,
};

export function KindIcon({ kind, style }: { kind: OrgUnitKind; style?: CSSProperties }) {
  const Icon = ICONS[kind];
  return <Icon style={style} />;
}
