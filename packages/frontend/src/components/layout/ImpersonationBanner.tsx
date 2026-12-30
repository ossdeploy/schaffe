import { Alert, Button } from 'antd';
import { useMe, useStopImpersonation } from '@/api/auth';

/** On every page while HR looks at Schaffe as somebody else. */
export function ImpersonationBanner() {
  const { data: me } = useMe();
  const stop = useStopImpersonation();
  if (!me?.impersonator) return null;
  const until = new Date(me.impersonator.endsAt).toTimeString().slice(0, 5);
  return (
    <Alert
      banner
      type="warning"
      title={`You are viewing Schaffe as ${me.name} until ${until}. Nothing can be changed.`}
      action={
        <Button size="small" loading={stop.isPending} onClick={() => stop.mutate(me.personId)}>
          Stop
        </Button>
      }
    />
  );
}
