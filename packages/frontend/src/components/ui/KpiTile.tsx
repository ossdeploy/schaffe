import { Skeleton } from 'antd';
import type { ReactNode } from 'react';
import { fmtNumber } from '@/lib/format';

interface Props {
  label: string;
  value: number | undefined;
  hint?: ReactNode;
  icon?: ReactNode;
  accent: string;
  loading?: boolean;
  onClick?: () => void;
  active?: boolean;
  /** small unit after the value, e.g. "%" */
  suffix?: ReactNode;
  /** fraction digits (default 0) */
  decimals?: number;
}

export function KpiTile({ label, value, hint, icon, accent, loading, onClick, active, suffix, decimals }: Props) {
  return (
    <button type="button" className={`k-kpi${active ? ' is-active' : ''}`} onClick={onClick} disabled={!onClick} style={{ ['--accent' as string]: accent }}>
      <div className="k-kpi-top">
        <span className="k-kpi-label">{label}</span>
        <span className="k-kpi-icon">{icon}</span>
      </div>
      <div className="k-kpi-value">{loading ? (
          <Skeleton.Input active size="small" style={{ width: 64 }} />
        ) : (
          <>
            {decimals && value != null ? value.toLocaleString('de-DE', { minimumFractionDigits: decimals, maximumFractionDigits: decimals }) : fmtNumber(value)}
            {suffix && value != null && <span className="k-kpi-suffix">{suffix}</span>}
          </>
        )}</div>
      {hint && <div className="k-kpi-hint">{hint}</div>}
    </button>
  );
}
