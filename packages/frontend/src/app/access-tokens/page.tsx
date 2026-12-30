import { Alert, App, Button, Card, Form, Input, Popconfirm, Select, Tag, Typography } from 'antd';
import { type AccessToken, useAccessTokens, useCreateAccessToken, useRevokeAccessToken } from '@/api/tokens';
import { PageHeader } from '@/components/ui/PageHeader';
import { UrlTable } from '@/components/ui/UrlTable';
import { EmptyState, QueryError } from '@/components/ui/states';
import { fmtDate } from '@/lib/format';

const KINDS: Record<AccessToken['kind'], string> = { personal: 'Created here', cli: 'Command line', mcp: 'AI assistant' };
const DAYS = [30, 90, 180, 365].map((value) => ({ value, label: `${value} days` }));

/** What acts in the name of the person who is signed in, and how to connect more. */
export default function AccessTokensPage() {
  const tokens = useAccessTokens();
  const create = useCreateAccessToken();
  const revoke = useRevokeAccessToken();
  const { message } = App.useApp();
  const [form] = Form.useForm<{ name: string; days: number }>();
  const origin = window.location.origin;

  return (
    <div className="k-page">
      <PageHeader title="Access tokens" subtitle="Programs that may use Schaffe in your name" />
      <div className="k-stack">
        <Card className="k-card" title="Create a token">
          <Form
            form={form}
            layout="inline"
            initialValues={{ days: 90 }}
            onFinish={(v) => create.mutate(v, { onSuccess: () => form.resetFields(), onError: (e) => void message.error(e.message) })}
          >
            <Form.Item name="name" label="Name" rules={[{ required: true, whitespace: true, max: 100 }]}>
              <Input placeholder="Nightly export" style={{ width: 240 }} />
            </Form.Item>
            <Form.Item name="days" label="Valid for">
              <Select options={DAYS} style={{ width: 120 }} />
            </Form.Item>
            <Button type="primary" htmlType="submit" loading={create.isPending}>
              Create
            </Button>
          </Form>
          {create.data && (
            <Alert
              type="success"
              style={{ marginTop: 16 }}
              title="Copy the token now, it is not shown again."
              description={
                <Typography.Text code copyable>
                  {create.data.token}
                </Typography.Text>
              }
            />
          )}
          <p className="k-muted" style={{ margin: '16px 0 0' }}>
            A token may do everything you may do in Schaffe, except manage tokens. What the API offers: <a href="/api/docs">API description</a>.
          </p>
        </Card>
        <Card className="k-card" title="Active tokens">
          {tokens.isError ? (
            <QueryError error={tokens.error} onRetry={() => void tokens.refetch()} compact />
          ) : (
            <UrlTable<AccessToken>
              rowKey="id"
              size="middle"
              loading={tokens.isPending}
              dataSource={tokens.data}
              pagination={{ hideOnSinglePage: true }}
              scroll={{ x: 'max-content' }}
              locale={{ emptyText: <EmptyState title="No access tokens" description="No program uses Schaffe in your name." /> }}
              columns={[
                { title: 'Name', dataIndex: 'name' },
                { title: 'Kind', dataIndex: 'kind', render: (k: AccessToken['kind']) => <Tag variant="filled">{KINDS[k]}</Tag> },
                { title: 'Created', dataIndex: 'createdAt', render: (d: string) => fmtDate(d) },
                { title: 'Last used', dataIndex: 'lastUsedAt', render: (d: string | null) => (d ? fmtDate(d) : 'Never') },
                { title: 'Valid until', dataIndex: 'expiresAt', render: (d: string) => fmtDate(d) },
                {
                  key: 'actions',
                  align: 'right',
                  render: (_, t) => (
                    <Popconfirm title={`Revoke “${t.name}”?`} description="It stops working at once." okText="Revoke" okButtonProps={{ danger: true }} onConfirm={() => revoke.mutate(t.id, { onError: (e) => void message.error(e.message) })}>
                      <Button size="small" danger type="text">
                        Revoke
                      </Button>
                    </Popconfirm>
                  ),
                },
              ]}
            />
          )}
        </Card>
        <Card className="k-card" title="Connect a program">
          <p>AI assistant, for example Claude Code. It may only read:</p>
          <Typography.Text code copyable>{`claude mcp add --transport http schaffe ${origin}/mcp`}</Typography.Text>
          <p style={{ marginTop: 16 }}>Command line:</p>
          <Typography.Text code copyable>{`npx @ossdeploy/schaffe login ${origin}`}</Typography.Text>
        </Card>
      </div>
    </div>
  );
}
