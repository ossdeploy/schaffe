import { Navigate, useRouterState } from '@tanstack/react-router';
import { Spin } from 'antd';
import { useState, type ReactNode } from 'react';
import { hasDataAccess, useMe } from '@/api/auth';
import { QueryError } from '@/components/ui/states';

/** Pages that show no HR data. */
const WITHOUT_DATA = ['/admin/access', '/admin/rbac', '/access-tokens', '/connect'];

export function RequireAuth({ children }: { children: ReactNode }) {
  const me = useMe();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  // Captured once: while the redirect is pending the router location already points to /login,
  // re-reading it would build an ever-growing returnTo and loop.
  const [returnTo] = useState(() => window.location.pathname + window.location.search);
  if (me.isPending) {
    return (
      <div className="k-fullscreen-center">
        <Spin size="large" />
      </div>
    );
  }
  if (me.isError) {
    return (
      <div className="k-fullscreen-center">
        <QueryError error={me.error} onRetry={() => void me.refetch()} />
      </div>
    );
  }
  if (!me.data) return <Navigate to="/login" search={{ returnTo: returnTo.startsWith('/login') ? '/people' : returnTo }} replace />;
  if (!hasDataAccess(me.data) && !WITHOUT_DATA.includes(pathname)) return <Navigate to="/admin/access" replace />;
  return <>{children}</>;
}
