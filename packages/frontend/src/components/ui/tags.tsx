import { Tag, Tooltip } from 'antd';
import type { MembershipRole, OrgUnitKind, PersonStatus, WorkerType } from '@schaffe/shared';
import { KIND_META, STATUS_META, WORKER_TYPE_META } from '@/lib/colors';
import { fmtDate, relativeDays } from '@/lib/format';
import { KindIcon } from './KindIcon';
import { tr } from '@/lib/i18n';

export function StatusTag({ status, startDate, endDate }: { status: PersonStatus; startDate?: string; endDate?: string | null }) {
  const meta = STATUS_META[status];
  let label = meta.label;
  let tip: string | undefined;
  if (status === 'preboarding' && startDate) {
    label = tr('Starts {startDate}', { startDate: fmtDate(startDate) });
    tip = relativeDays(startDate);
  } else if (status === 'leaving' && endDate) {
    label = tr('Leaves {endDate}', { endDate: fmtDate(endDate) });
    tip = relativeDays(endDate);
  } else if (status === 'left' && endDate) {
    label = tr('Left {endDate}', { endDate: fmtDate(endDate) });
  }
  const tag = (
    <Tag color={meta.color} variant="filled" style={{ marginInlineEnd: 0 }}>
      {label}
    </Tag>
  );
  return tip ? <Tooltip title={tip}>{tag}</Tooltip> : tag;
}

export const OutOfOfficeTag = () => (
  <Tag variant="filled" style={{ marginInlineEnd: 0 }}>
    {tr('Out of office')}
  </Tag>
);

export function WorkerTypeTag({ type, company }: { type: WorkerType; company?: string | null }) {
  const meta = WORKER_TYPE_META[type];
  const tag = (
    <Tag color={meta.color} variant="filled" style={{ marginInlineEnd: 0 }}>
      {meta.label}
    </Tag>
  );
  return company ? <Tooltip title={company}>{tag}</Tooltip> : tag;
}

export function KindTag({ kind }: { kind: OrgUnitKind }) {
  const meta = KIND_META[kind];
  return (
    <Tag color={meta.tag} variant="filled" icon={<KindIcon kind={kind} />} style={{ marginInlineEnd: 0 }}>
      {meta.label}
    </Tag>
  );
}

const ROLE_COLOR: Record<MembershipRole, string> = { lead: 'gold', deputy: 'lime', member: 'default' };
export function MembershipRoleTag({ role }: { role: MembershipRole }) {
  return (
    <Tag color={ROLE_COLOR[role]} variant="filled" style={{ marginInlineEnd: 0, textTransform: 'capitalize' }}>
      {tr(role)}
    </Tag>
  );
}
