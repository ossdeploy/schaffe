import { GRANTABLE_ROLES, type GrantableRole, type RoleGrant } from '@schaffe/shared';
import { Alert, App, Button, Card, Form, Input, Popconfirm, Select, Space, Tag } from 'antd';
import { hasDataAccess, useMe } from '@/api/auth';
import { useRoleGrants, useSetRoleGrant } from '@/api/roleGrants';
import { PageHeader } from '@/components/ui/PageHeader';
import { UrlTable } from '@/components/ui/UrlTable';
import { EmptyState, NotFound, QueryError } from '@/components/ui/states';
import { roleLabel } from '@/lib/format';
import { tr } from '@/lib/i18n';

const ROLE_OPTIONS = GRANTABLE_ROLES.map((role) => ({ value: role, label: roleLabel(role) }));

/** Admins give roles to e-mail addresses, their own included. */
export default function AccessPage() {
  const { data: me } = useMe();
  const grants = useRoleGrants(Boolean(me?.isAdmin));
  const setGrant = useSetRoleGrant();
  const { message } = App.useApp();
  const [form] = Form.useForm<{ email: string; role: GrantableRole }>();
  if (!me?.isAdmin) return <NotFound what="Page" />;

  const save = (email: string, role: GrantableRole | null) =>
    setGrant.mutate(
      { email, role },
      {
        onSuccess: () => {
          void message.success(role ? tr('{email} is now {role}', { email, role: roleLabel(role) }) : tr('Role of {email} removed', { email }));
          form.resetFields();
        },
        onError: (e) => void message.error(e.message),
      },
    );

  return (
    <div className="k-page">
      <PageHeader title={tr('Access')} subtitle={tr('Roles granted in Schaffe, on top of the groups of your organization')} />
      {!hasDataAccess(me) && (
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 16 }}
          title={tr('You are an administrator without access to HR data')}
          description={tr('You can manage who has which role. To see people, org units or growth talks, grant yourself a role; the change log records it.')}
          action={
            <Space orientation="vertical">
              {GRANTABLE_ROLES.map((role) => (
                <Popconfirm key={role} title={tr('Grant yourself the role {role}?', { role: roleLabel(role) })} okText={tr('Grant')} onConfirm={() => save(me.email, role)}>
                  <Button size="small" block disabled={!me.email} loading={setGrant.isPending}>
                    {tr('Become {role}', { role: roleLabel(role) })}
                  </Button>
                </Popconfirm>
              ))}
            </Space>
          }
        />
      )}
      <Card title={tr('Grant a role')} style={{ marginBottom: 16 }}>
        <Form form={form} layout="inline" initialValues={{ role: 'schaffe_hr' }} onFinish={({ email, role }) => save(email.trim(), role)}>
          <Form.Item name="email" label={tr('E-mail')} rules={[{ required: true, type: 'email', transform: (v: string) => v?.trim() }]}>
            <Input type="email" placeholder={tr('name@company.com')} style={{ width: 260 }} />
          </Form.Item>
          <Form.Item name="role" label={tr('Role')}>
            <Select options={ROLE_OPTIONS} style={{ width: 140 }} />
          </Form.Item>
          <Button type="primary" htmlType="submit" loading={setGrant.isPending}>
            {tr('Grant')}
          </Button>
        </Form>
      </Card>
      <Card title={tr('Granted roles')}>
        {grants.isError ? (
          <QueryError error={grants.error} onRetry={() => void grants.refetch()} compact />
        ) : (
          <UrlTable<RoleGrant>
            rowKey="email"
            size="middle"
            loading={grants.isPending}
            dataSource={grants.data}
            pagination={{ hideOnSinglePage: true }}
            scroll={{ x: 'max-content' }}
            locale={{ emptyText: <EmptyState title={tr('No roles granted yet')} description={tr('Everyone has the role of their group.')} /> }}
            columns={[
              { title: tr('E-mail'), dataIndex: 'email' },
              { title: tr('Role'), dataIndex: 'role', render: (r: string) => <Tag color={r === 'schaffe_hr' ? 'purple' : 'default'} variant="filled">{roleLabel(r)}</Tag> },
              { title: tr('Granted by'), dataIndex: 'grantedBy' },
              { title: tr('Since'), dataIndex: 'updatedAt', render: (d: string) => d.slice(0, 10) },
              {
                key: 'actions',
                align: 'right',
                render: (_, g) => (
                  <Popconfirm title={tr('Remove the role of {email}?', { email: g.email })} okText={tr('Remove')} okButtonProps={{ danger: true }} onConfirm={() => save(g.email, null)}>
                    <Button size="small" danger type="text">
                      {tr('Remove')}
                    </Button>
                  </Popconfirm>
                ),
              },
            ]}
          />
        )}
      </Card>
    </div>
  );
}
