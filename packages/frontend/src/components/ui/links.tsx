import { Link } from '@tanstack/react-router';
import type { CSSProperties, ReactNode } from 'react';

export function PersonLink({ id, children, style }: { id: string; children: ReactNode; style?: CSSProperties }) {
  return (
    <Link to="/people/$personId" params={{ personId: id }} className="k-link" style={style} onClick={(e) => e.stopPropagation()}>
      {children}
    </Link>
  );
}

export function OrgUnitLink({ id, children, style }: { id: string; children: ReactNode; style?: CSSProperties }) {
  return (
    <Link to="/org-units/$orgUnitId" params={{ orgUnitId: id }} className="k-link" style={style} onClick={(e) => e.stopPropagation()}>
      {children}
    </Link>
  );
}
