import { Alert, Button, Card, Form, Input, Space } from 'antd';
import { useMe } from '@/api/auth';
import { useAuthRequest, useDecideAuthRequest } from '@/api/tokens';
import { PageHeader } from '@/components/ui/PageHeader';
import { CardSkeleton } from '@/components/ui/states';
import { useUrlParams } from '@/lib/url-state';

/** Allows the command line or an AI assistant to use Schaffe in the name of the person who is signed in. */
export default function ConnectPage() {
  const { data: me } = useMe();
  const [params, setParams] = useUrlParams();
  const code = String(params.code ?? '');
  const request = useAuthRequest(code);
  const decide = useDecideAuthRequest(code);
  const answer = (allow: boolean) => decide.mutate(allow, { onSuccess: ({ redirectUrl }) => redirectUrl && window.location.assign(redirectUrl) });
  const r = request.data;

  return (
    <div className="k-page">
      <PageHeader title="Connect a program" />
      {!code || request.isError ? (
        <Card className="k-card">
          {request.isError && <Alert type="warning" showIcon title={request.error.message} style={{ marginBottom: 16 }} />}
          <Form layout="inline" onFinish={({ code: typed }: { code: string }) => setParams({ code: typed.trim().toUpperCase() })}>
            <Form.Item name="code" label="Code" rules={[{ required: true }]}>
              <Input placeholder="BCDF-GHJK" autoFocus />
            </Form.Item>
            <Button type="primary" htmlType="submit">
              Continue
            </Button>
          </Form>
        </Card>
      ) : !r ? (
        <CardSkeleton rows={3} />
      ) : decide.data ? (
        <Alert
          type={decide.variables ? 'success' : 'info'}
          showIcon
          title={decide.variables ? 'Connected' : 'Denied'}
          description={r.kind === 'cli' ? 'Go back to the command line. You can close this page.' : 'You are taken back to the program.'}
        />
      ) : (
        <Card className="k-card">
          <h3 style={{ marginTop: 0 }}>Allow “{r.name}” to use Schaffe as {me?.name ?? me?.email}?</h3>
          <p>
            {r.kind === 'mcp' ? 'It may read everything you may see in Schaffe, for 90 days.' : 'It may see and change everything you may see and change in Schaffe, for 90 days.'} You can revoke
            this at any time under “Access tokens”.
          </p>
          {r.kind === 'cli' && (
            <p>
              Only continue if you have just started this sign-in yourself, and your command line shows the code <b className="k-tabular">{code}</b>.
            </p>
          )}
          {r.goesTo && (
            <p>
              Only continue if you have just started this in the program yourself. The access goes to <b>{r.goesTo}</b>.
            </p>
          )}
          {decide.isError && <Alert type="error" showIcon title={decide.error.message} style={{ marginBottom: 16 }} />}
          <Space>
            <Button type="primary" loading={decide.isPending} onClick={() => answer(true)}>
              Allow
            </Button>
            <Button disabled={decide.isPending} onClick={() => answer(false)}>
              Deny
            </Button>
          </Space>
        </Card>
      )}
    </div>
  );
}
