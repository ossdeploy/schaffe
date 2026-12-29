import { GRANTABLE_ROLES, type GrantableRole, type RoleGrant } from '@schaffe/shared';
import { Alert, App, Button, Card, Form, Input, Popconfirm, Select, Space, Tag } from 'antd';
import { hasDataAccess, useMe } from '@/api/auth';
import { useRoleGrants, useSetRoleGrant } from '@/api/roleGrants';
import { PageHeader } from '@/components/ui/PageHeader';
import { UrlTable } from '@/components/ui/UrlTable';
import { EmptyState, NotFound, QueryError } from '@/components/ui/states';
import { roleLabel } from '@/lib/format';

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
          void message.success(role ? `${email} is now ${roleLabel(role)}` : `Role of ${email} removed`);
          form.resetFields();
        },
        onError: (e) => void message.error(e.message),
      },
    );

  return (
    <div className="k-page">
      <PageHeader title="Access" subtitle="Roles granted in Schaffe, on top of the groups of your organization" />
      {!hasDataAccess(me) && (
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 16 }}
          title="You are an administrator without access to HR data"
          description="You can manage who has which role. To see people, org units or growth talks, grant yourself a role; the change log records it."
          action={
            <Space orientation="vertical">
              {GRANTABLE_ROLES.map((role) => (
                <Popconfirm key={role} title={`Grant yourself the role ${roleLabel(role)}?`} okText="Grant" onConfirm={() => save(me.email, role)}>
                  <Button size="small" block disabled={!me.email} loading={setGrant.isPending}>
                    Become {roleLabel(role)}
                  </Button>
                </Popconfirm>
              ))}
            </Space>
          }
        />
      )}
      <Card title="Grant a role" style={{ marginBottom: 16 }}>
        <Form form={form} layout="inline" initialValues={{ role: 'schaffe_hr' }} onFinish={({ email, role }) => save(email.trim(), role)}>
          <Form.Item name="email" label="E-mail" rules={[{ required: true, type: 'email', transform: (v: string) => v?.trim() }]}>
            <Input type="email" placeholder="name@company.com" style={{ width: 260 }} />
          </Form.Item>
          <Form.Item name="role" label="Role">
            <Select options={ROLE_OPTIONS} style={{ width: 140 }} />
          </Form.Item>
          <Button type="primary" htmlType="submit" loading={setGrant.isPending}>
            Grant
          </Button>
        </Form>
      </Card>
      <Card title="Granted roles">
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
            locale={{ emptyText: <EmptyState title="No roles granted yet" description="Everyone has the role of their group." /> }}
            columns={[
              { title: 'E-mail', dataIndex: 'email' },
              { title: 'Role', dataIndex: 'role', render: (r: string) => <Tag color={r === 'schaffe_hr' ? 'purple' : 'default'} variant="filled">{roleLabel(r)}</Tag> },
              { title: 'Granted by', dataIndex: 'grantedBy' },
              { title: 'Since', dataIndex: 'updatedAt', render: (d: string) => d.slice(0, 10) },
              {
                key: 'actions',
                align: 'right',
                render: (_, g) => (
                  <Popconfirm title={`Remove the role of ${g.email}?`} okText="Remove" okButtonProps={{ danger: true }} onConfirm={() => save(g.email, null)}>
                    <Button size="small" danger type="text">
                      Remove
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
