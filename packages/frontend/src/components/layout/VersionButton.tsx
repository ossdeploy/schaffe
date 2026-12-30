import { useQuery } from '@tanstack/react-query';
import { Modal } from 'antd';
import { useState } from 'react';
import { Markdown } from '@/components/ui/Markdown';
import { CardSkeleton, QueryError } from '@/components/ui/states';
import { version } from '../../../package.json';
import { tr } from '@/lib/i18n';

/** The version of the app; a click shows what changed. */
export function VersionButton() {
  const [open, setOpen] = useState(false);
  const log = useQuery({
    queryKey: ['changelog'],
    // the entries only, without the title and the note for developers
    queryFn: async () => (await import('../../../../../CHANGELOG.md?raw')).default.replace(/^[^]*?(?=^## )/m, ''),
    staleTime: Infinity,
    enabled: open,
  });
  return (
    <>
      <button type="button" className="k-version" onClick={() => setOpen(true)} aria-label={tr('Version {version}, show what changed', { version })}>
        v{version}
      </button>
      <Modal title={tr('What changed')} open={open} onCancel={() => setOpen(false)} footer={null} styles={{ body: { maxHeight: '65vh', overflowY: 'auto' } }}>
        {log.isError ? <QueryError error={log.error} onRetry={() => void log.refetch()} compact /> : log.data ? <Markdown>{log.data}</Markdown> : <CardSkeleton rows={6} />}
      </Modal>
    </>
  );
}
