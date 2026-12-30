import { KeyOutlined, LogoutOutlined, UserOutlined } from '@ant-design/icons';
import { useNavigate } from '@tanstack/react-router';
import { Dropdown, Tag } from 'antd';
import type { MenuProps } from 'antd';
import { hasDataAccess, useLogout, useMe } from '@/api/auth';
import { PersonAvatar } from '@/components/ui/PersonAvatar';
import { roleLabel } from '@/lib/format';
import { tr } from '@/lib/i18n';

export function UserMenu({ compact }: { compact?: boolean }) {
  const { data: me } = useMe();
  const logout = useLogout();
  const navigate = useNavigate();
  if (!me) return null;
  const isHr = me.role === 'schaffe_hr';

  const items: MenuProps['items'] = [
    {
      key: 'info',
      disabled: true,
      label: (
        <div className="k-usermenu-info">
          <div style={{ fontWeight: 600 }}>{me.name}</div>
          <div className="k-muted">{me.email}</div>
          <Tag color={isHr ? 'purple' : 'default'} variant="filled" style={{ marginTop: 6 }}>
            {roleLabel(me.role)}
          </Tag>
        </div>
      ),
    },
    { type: 'divider' },
    ...(hasDataAccess(me) && me.personId
      ? [{ key: 'profile', icon: <UserOutlined />, label: tr('My profile'), onClick: () => void navigate({ to: '/people/$personId', params: { personId: me.personId! } }) }]
      : []),
    { key: 'tokens', icon: <KeyOutlined />, label: tr('Access tokens'), onClick: () => void navigate({ to: '/access-tokens' }) },
    { key: 'logout', icon: <LogoutOutlined />, danger: true, label: tr('Sign out'), onClick: () => logout.mutate() },
  ];

  return (
    <Dropdown menu={{ items }} trigger={['click']} placement="bottomRight">
      <button type="button" className="k-user-btn" aria-label={tr('User menu')}>
        <PersonAvatar name={me.name} seed={me.personId ?? me.email} size={28} />
        {!compact && (
          <span className="k-user-btn-text">
            <span className="k-user-name">{me.name}</span>
            <Tag color={isHr ? 'purple' : 'default'} variant="filled" className="k-role-tag">
              {roleLabel(me.role)}
            </Tag>
          </span>
        )}
      </button>
    </Dropdown>
  );
}
