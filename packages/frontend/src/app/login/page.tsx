import { ArrowRightOutlined, LoginOutlined, MoonOutlined, SafetyCertificateOutlined, SunOutlined } from '@ant-design/icons';
import { Navigate, useNavigate, useSearch } from '@tanstack/react-router';
import { Alert, Button, Skeleton, Spin, Tag } from 'antd';
import { useEffect, useState } from 'react';
import { MOCK_USERS } from '@schaffe/shared';
import { startOidcLogin, useAuthConfig, useMe, useMockLogin } from '@/api/auth';
import { LanguageSwitch } from '@/components/layout/LanguageSwitch';
import { Logo } from '@/components/layout/Logo';
import { useThemeMode } from '@/components/providers/theme-context';
import { PersonAvatar } from '@/components/ui/PersonAvatar';
import { QueryError } from '@/components/ui/states';
import { roleLabel } from '@/lib/format';
import { tr } from '@/lib/i18n';

const LOGIN_ERRORS: Record<string, string> = {
  login_expired: tr('The sign-in took too long. Please try again.'),
  idp_error: tr('The identity provider reported an error.'),
  login_failed: tr('Sign-in failed. Please try again.'),
  not_allowed: tr('Your account is not allowed to use Schaffe. Ask an administrator of your organization.'),
  not_enabled: tr('This sign-in method is not enabled.'),
};

export default function LoginPage() {
  const search = useSearch({ from: '/login' });
  const { returnTo = '/people', error } = search;
  const config = useAuthConfig();
  const me = useMe();
  const login = useMockLogin();
  const navigate = useNavigate();
  const [pending, setPending] = useState<string | null>(null);
  const { mode, toggle } = useThemeMode();

  // Straight to the identity provider for whoever wanted a page. Not after a logout (no returnTo) or an error, which would loop.
  const autoLogin = config.data?.mode === 'oidc' && me.data === null && Boolean(search.returnTo) && !error;
  useEffect(() => {
    if (autoLogin) startOidcLogin(returnTo);
  }, [autoLogin, returnTo]);

  if (me.data) return <Navigate to={returnTo} replace />;
  if (autoLogin) {
    return (
      <div className="k-fullscreen-center">
        <Spin size="large" />
      </div>
    );
  }

  const signInAs = (email: string) => {
    setPending(email);
    login.mutate(email, {
      onSuccess: () => void navigate({ to: returnTo, replace: true }),
      onSettled: () => setPending(null),
    });
  };

  return (
    <div className="k-login">
      <aside className="k-login-brand">
        <Logo />
        <div className="k-login-pitch">
          <h1>{tr('The people directory your whole company can rely on.')}</h1>
          <p>{tr('People, org units, matrix structures and reporting lines — API-first, with a complete change history.')}</p>
          <ul>
            <li>{tr('Global directory with live headcount')}</li>
            <li>{tr('Org structure as a real graph (DAG), not just a tree')}</li>
            <li>{tr('Solid and dotted reporting lines')}</li>
          </ul>
        </div>
        {config.data?.mode === 'mock' && <div className="k-login-foot">{tr('Black Forest Sensors · demo workspace')}</div>}
      </aside>
      <main className="k-login-main">
        <div className="k-login-theme">
          <LanguageSwitch />
          <button type="button" className="k-icon-btn" onClick={toggle} aria-label={tr('Toggle theme')}>
            {mode === 'dark' ? <SunOutlined /> : <MoonOutlined />}
          </button>
        </div>
        <div className="k-login-card">
          <h2>{tr('Sign in to Schaffe')}</h2>
          {error && <Alert type="warning" showIcon title={LOGIN_ERRORS[error] ?? tr('Sign-in failed. Please try again.')} style={{ margin: '12px 0' }} />}
          {config.isPending && <Skeleton active paragraph={{ rows: 4 }} />}
          {config.isError && <QueryError error={config.error} onRetry={() => void config.refetch()} compact />}
          {config.data?.mode === 'oidc' && (
            <>
              <p className="k-muted">{tr('Use your company account to continue.')}</p>
              <Button type="primary" size="large" block icon={<LoginOutlined />} onClick={() => startOidcLogin(returnTo)}>
                {tr('Sign in with {displayName}', { displayName: config.data.displayName })}
              </Button>
              <div className="k-login-note">
                <SafetyCertificateOutlined />{' '}{tr('Single sign-on via OpenID Connect')}
              </div>
            </>
          )}
          {config.data?.mode === 'mock' && (
            <>
              <p className="k-muted">{tr('Demo mode — pick a user to explore the app with their permissions.')}</p>
              {login.isError && <Alert type="error" showIcon title={login.error.message} style={{ marginBottom: 12 }} />}
              <div className="k-demo-users">
                {(config.data.mockUsers ?? []).map((u) => {
                  const extra = MOCK_USERS.find((m) => m.email === u.email);
                  return (
                    <button key={u.email} type="button" className="k-demo-user" onClick={() => signInAs(u.email)} disabled={pending !== null}>
                      <PersonAvatar name={u.name} size={38} />
                      <span className="k-demo-user-text">
                        <span className="k-demo-user-name">
                          {u.name}
                          <Tag color={u.role === 'schaffe_hr' ? 'purple' : 'default'} variant="filled">
                            {roleLabel(u.role)}
                          </Tag>
                        </span>
                        <span className="k-demo-user-title">{u.jobTitle ?? extra?.jobTitle ?? u.description}</span>
                        <span className="k-demo-user-email">{u.email}</span>
                      </span>
                      <span className="k-demo-user-go">{pending === u.email ? <span className="k-spinner" /> : <ArrowRightOutlined />}</span>
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
