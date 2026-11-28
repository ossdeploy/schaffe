import { Typography } from 'antd';
import type { ReactNode } from 'react';

interface Props {
  title: ReactNode;
  subtitle?: ReactNode;
  extra?: ReactNode;
  breadcrumb?: ReactNode;
}

export function PageHeader({ title, subtitle, extra, breadcrumb }: Props) {
  return (
    <div className="k-page-header">
      <div style={{ minWidth: 0 }}>
        {breadcrumb && <div className="k-breadcrumb">{breadcrumb}</div>}
        <Typography.Title level={3} style={{ margin: 0, fontWeight: 650, letterSpacing: -0.3 }}>
          {title}
        </Typography.Title>
        {subtitle && <div className="k-page-subtitle">{subtitle}</div>}
      </div>
      {extra && <div className="k-page-header-extra">{extra}</div>}
    </div>
  );
}
