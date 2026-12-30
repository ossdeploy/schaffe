import { DeleteOutlined, EditOutlined, LockFilled } from '@ant-design/icons';
import { App, Button, Input, Tooltip } from 'antd';
import { useState } from 'react';
import { usePrivateNoteMutations, usePrivateNotes } from '@/api/growth';
import { CardSkeleton, QueryError } from '@/components/ui/states';
import { fmtDateTime } from '@/lib/format';
import { tr } from '@/lib/i18n';

/** Notes only their author ever sees (not the other participant, not HR, not the change log). */
export function PrivateNotes({ talkId }: { talkId: string }) {
  const { message, modal } = App.useApp();
  const notes = usePrivateNotes(talkId);
  const { create, update, remove } = usePrivateNoteMutations(talkId);
  const [draft, setDraft] = useState('');
  const [editId, setEditId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const onError = (e: unknown) => message.error(e instanceof Error ? e.message : tr('Could not save the note'));

  const add = () => {
    const body = draft.trim();
    if (!body) return;
    create.mutate(body, { onSuccess: () => setDraft(''), onError });
  };

  return (
    <div className="k-private">
      <div className="k-private-banner">
        <LockFilled />{' '}{tr('Only you can see this — not the other participant, not HR.')}
      </div>
      {notes.isPending ? (
        <CardSkeleton rows={2} />
      ) : notes.isError ? (
        <QueryError error={notes.error} compact />
      ) : (
        notes.data.map((n) =>
          editId === n.id ? (
            <div key={n.id} className="k-private-note is-editing">
              <Input.TextArea value={editText} onChange={(e) => setEditText(e.target.value)} autoSize={{ minRows: 2, maxRows: 10 }} autoFocus />
              <div className="k-private-actions">
                <Button size="small" onClick={() => setEditId(null)}>
                  {tr('Cancel')}
                </Button>
                <Button
                  size="small"
                  type="primary"
                  loading={update.isPending}
                  disabled={!editText.trim()}
                  onClick={() => update.mutate({ id: n.id, body: editText.trim() }, { onSuccess: () => setEditId(null), onError })}
                >
                  {tr('Save')}
                </Button>
              </div>
            </div>
          ) : (
            <div key={n.id} className="k-private-note">
              <div className="k-private-body">{n.body}</div>
              <div className="k-private-meta">
                <span>{fmtDateTime(n.updated_at)}</span>
                <span style={{ flex: 1 }} />
                <Tooltip title={tr('Edit')}>
                  <Button
                    type="text"
                    size="small"
                    icon={<EditOutlined />}
                    aria-label={tr('Edit note')}
                    onClick={() => {
                      setEditId(n.id);
                      setEditText(n.body);
                    }}
                  />
                </Tooltip>
                <Tooltip title={tr('Delete')}>
                  <Button
                    type="text"
                    size="small"
                    icon={<DeleteOutlined />}
                    aria-label={tr('Delete note')}
                    onClick={() =>
                      modal.confirm({
                        title: tr('Delete this private note?'),
                        okText: tr('Delete'),
                        okButtonProps: { danger: true },
                        onOk: () => remove.mutateAsync(n.id).catch(onError),
                      })
                    }
                  />
                </Tooltip>
              </div>
            </div>
          ),
        )
      )}
      <Input.TextArea
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        placeholder={tr('A private note for yourself…')}
        autoSize={{ minRows: 2, maxRows: 8 }}
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
            e.preventDefault();
            add();
          }
        }}
        aria-label={tr('New private note')}
      />
      <div className="k-private-actions">
        <span className="k-muted" style={{ fontSize: 12 }}>
          {tr('Ctrl + Enter to add')}
        </span>
        <Button size="small" onClick={add} disabled={!draft.trim()} loading={create.isPending}>
          {tr('Add note')}
        </Button>
      </div>
    </div>
  );
}
