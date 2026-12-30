import { DeleteOutlined, EditOutlined, MoreOutlined, PlusOutlined, RetweetOutlined, StopOutlined, UndoOutlined } from '@ant-design/icons';
import { Link } from '@tanstack/react-router';
import type { InputRef } from 'antd';
import { App, Button, Checkbox, DatePicker, Dropdown, Form, Input, Modal, Select, Tag, Tooltip } from 'antd';
import dayjs from 'dayjs';
import { useMemo, useRef, useState } from 'react';
import type { GrowthActionItem, GrowthTalk } from '@schaffe/shared';
import { useActionItemMutations, useCarriedSources, useTalkActionItems, type ActionItemInput } from '@/api/growth';
import { PersonAvatar } from '@/components/ui/PersonAvatar';
import { CardSkeleton, EmptyState, QueryError } from '@/components/ui/states';
import { fmtDate, isoDate } from '@/lib/format';
import { canEditItem, firstName } from '@/lib/growth';
import { tr } from '@/lib/i18n';

interface Props {
  talk: GrowthTalk;
  me: string | null | undefined;
}

const dueClass = (item: GrowthActionItem) => {
  if (item.status !== 'open' || !item.due_date) return '';
  if (item.due_date < isoDate()) return ' is-late';
  return '';
};

export function ActionItems({ talk, me }: Props) {
  const { message, modal } = App.useApp();
  const items = useTalkActionItems(talk.id);
  const { create, patch, remove } = useActionItemMutations(talk.id);
  const sources = useCarriedSources((items.data ?? []).map((i) => i.carried_over_from_id).filter(Boolean) as string[]);
  const [editing, setEditing] = useState<GrowthActionItem | null>(null);

  const relation = talk.my_relation;
  const canAdd = relation === 'host' || relation === 'person';
  const ownerOptions = useMemo(() => {
    const opts = [
      { value: talk.person_id, label: talk.person_name },
      { value: talk.host_id, label: talk.host_name },
    ];
    return relation === 'host' ? opts : opts.filter((o) => o.value === me);
  }, [talk, relation, me]);

  const onError = (e: unknown) => {
    void message.error(e instanceof Error ? e.message : tr('Could not save the action item'));
  };

  const sorted = useMemo(() => {
    const rank = { open: 0, done: 1, dropped: 2 } as const;
    return [...(items.data ?? [])].sort((a, b) => rank[a.status] - rank[b.status]);
  }, [items.data]);
  const openCount = sorted.filter((i) => i.status === 'open').length;

  return (
    <div className="k-items">
      {items.isPending ? (
        <CardSkeleton rows={3} />
      ) : items.isError ? (
        <QueryError error={items.error} compact onRetry={() => void items.refetch()} />
      ) : sorted.length === 0 ? (
        <EmptyState title={tr('No action items yet')} description={canAdd ? tr('Capture what you agree on — it carries over to the next talk.') : undefined} />
      ) : (
        <ul className="k-item-list">
          {sorted.map((item) => {
            const editable = canEditItem(relation, item.owner_id, me);
            const src = item.carried_over_from_id ? sources.data?.get(item.carried_over_from_id) : undefined;
            return (
              <li key={item.id} className={`k-item is-${item.status}`}>
                <Checkbox
                  checked={item.status === 'done'}
                  disabled={!editable || item.status === 'dropped'}
                  onChange={(e) => patch.mutate({ id: item.id, patch: { status: e.target.checked ? 'done' : 'open' } }, { onError })}
                  aria-label={item.status === 'done' ? tr('Mark “{title}” as open', { title: item.title }) : tr('Mark “{title}” as done', { title: item.title })}
                />
                <div className="k-item-main">
                  <div className="k-item-title">{item.title}</div>
                  {item.details && <div className="k-item-details">{item.details}</div>}
                  <div className="k-item-meta">
                    <span className="k-item-owner">
                      <PersonAvatar name={item.owner_name} size={16} /> {firstName(item.owner_name)}
                    </span>
                    {item.due_date && <span className={`k-item-due${dueClass(item)}`}>{tr('Due {due_date}', { due_date: fmtDate(item.due_date) })}</span>}
                    {item.status === 'dropped' && (
                      <Tag variant="filled" style={{ marginInlineEnd: 0 }}>
                        {tr('Dropped')}
                      </Tag>
                    )}
                    {item.carried_over_from_id && (
                      <Tooltip title={tr('Still open from an earlier talk — changes apply to every copy')}>
                        <Tag color="purple" variant="filled" icon={<RetweetOutlined />} style={{ marginInlineEnd: 0 }}>
                          {src ? (
                            <Link to="/growth-talks/$talkId" params={{ talkId: src.talk_id }} className="k-tag-link">
                              {tr('Carried over · {talk_scheduled_at}', { talk_scheduled_at: fmtDate(src.talk_scheduled_at) })}
                            </Link>
                          ) : (
                            tr('Carried over')
                          )}
                        </Tag>
                      </Tooltip>
                    )}
                  </div>
                </div>
                {editable && (
                  <Dropdown
                    trigger={['click']}
                    menu={{
                      items: [
                        { key: 'edit', icon: <EditOutlined />, label: tr('Edit') },
                        item.status === 'dropped'
                          ? { key: 'reopen', icon: <UndoOutlined />, label: tr('Reopen') }
                          : { key: 'drop', icon: <StopOutlined />, label: tr('Drop') },
                        { type: 'divider' },
                        { key: 'delete', icon: <DeleteOutlined />, label: tr('Delete'), danger: true },
                      ],
                      onClick: ({ key }) => {
                        if (key === 'edit') setEditing(item);
                        else if (key === 'drop') patch.mutate({ id: item.id, patch: { status: 'dropped' } }, { onError });
                        else if (key === 'reopen') patch.mutate({ id: item.id, patch: { status: 'open' } }, { onError });
                        else if (key === 'delete')
                          modal.confirm({
                            title: tr('Delete this action item?'),
                            content: item.carried_over_from_id ? tr('The copy in the earlier talk stays.') : tr('This cannot be undone.'),
                            okText: tr('Delete'),
                            okButtonProps: { danger: true },
                            onOk: () => remove.mutateAsync(item.id).catch(onError),
                          });
                      },
                    }}
                  >
                    <Button type="text" size="small" icon={<MoreOutlined />} aria-label={tr('Action item options')} />
                  </Dropdown>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {canAdd && <AddItem ownerOptions={ownerOptions} defaultOwner={me ?? talk.person_id} busy={create.isPending} onAdd={(v) => create.mutateAsync(v).then(() => undefined, onError)} />}
      {!canAdd && <div className="k-readonly-note">{tr('Only {person_name} and {host_name} can change action items.', { person_name: firstName(talk.person_name), host_name: firstName(talk.host_name) })}</div>}
      {openCount > 0 && talk.status === 'scheduled' && <div className="k-items-foot">{tr('{openCount} open · open items carry over to the next talk', { openCount })}</div>}
      <EditItemModal
        item={editing}
        ownerOptions={relation === 'host' ? ownerOptions : ownerOptions.filter((o) => o.value === editing?.owner_id)}
        onClose={() => setEditing(null)}
        onSave={async (v) => {
          if (!editing) return;
          await patch.mutateAsync({ id: editing.id, patch: v }).then(() => setEditing(null), onError);
        }}
      />
    </div>
  );
}

function AddItem({
  ownerOptions,
  defaultOwner,
  onAdd,
  busy,
}: {
  ownerOptions: Array<{ value: string; label: string }>;
  defaultOwner: string;
  onAdd: (v: ActionItemInput) => Promise<void>;
  busy: boolean;
}) {
  const [title, setTitle] = useState('');
  const [owner, setOwner] = useState(ownerOptions.some((o) => o.value === defaultOwner) ? defaultOwner : ownerOptions[0]?.value);
  const [due, setDue] = useState<string | null>(null);
  const inputRef = useRef<InputRef | null>(null);
  const submit = async () => {
    const t = title.trim();
    if (!t || !owner) return;
    await onAdd({ title: t, owner_id: owner, due_date: due, details: null });
    setTitle('');
    setDue(null);
    inputRef.current?.focus();
  };
  return (
    <div className="k-item-add">
      <Input
        ref={inputRef}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onPressEnter={() => void submit()}
        placeholder={tr('Add an action item…')}
        prefix={<PlusOutlined className="k-muted" />}
        aria-label={tr('New action item')}
        maxLength={300}
      />
      <div className="k-item-add-row">
        {ownerOptions.length > 1 ? (
          <Select size="small" value={owner} onChange={setOwner} options={ownerOptions} aria-label={tr('Owner')} style={{ flex: 1, minWidth: 0 }} popupMatchSelectWidth={false} />
        ) : (
          <span className="k-muted" style={{ fontSize: 12 }}>
            {tr('for')}{' '}{ownerOptions[0]?.label.split(' ')[0]}
          </span>
        )}
        <DatePicker
          size="small"
          placeholder={tr('Due date')}
          value={due ? dayjs(due) : null}
          onChange={(d) => setDue(d ? d.format('YYYY-MM-DD') : null)}
          format="YYYY-MM-DD"
          aria-label={tr('Due date')}
        />
        {ownerOptions.length < 2 && <span style={{ flex: 1 }} />}
        <Button size="small" type="primary" onClick={() => void submit()} disabled={!title.trim()} loading={busy}>
          {tr('Add')}
        </Button>
      </div>
    </div>
  );
}

interface EditValues {
  title: string;
  details?: string;
  owner_id: string;
  due?: dayjs.Dayjs | null;
}

function EditItemModal({
  item,
  ownerOptions,
  onClose,
  onSave,
}: {
  item: GrowthActionItem | null;
  ownerOptions: Array<{ value: string; label: string }>;
  onClose: () => void;
  onSave: (v: ActionItemInput) => Promise<void>;
}) {
  const [form] = Form.useForm<EditValues>();
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      open={Boolean(item)}
      title={tr('Edit action item')}
      onCancel={onClose}
      okText={tr('Save')}
      confirmLoading={busy}
      destroyOnHidden
      onOk={() => form.submit()}
    >
      {item && (
        <Form
          form={form}
          layout="vertical"
          requiredMark={false}
          initialValues={{ title: item.title, details: item.details ?? '', owner_id: item.owner_id, due: item.due_date ? dayjs(item.due_date) : null }}
          onFinish={async (v) => {
            setBusy(true);
            try {
              await onSave({ title: v.title.trim(), details: v.details?.trim() || null, owner_id: v.owner_id, due_date: v.due ? v.due.format('YYYY-MM-DD') : null });
            } finally {
              setBusy(false);
            }
          }}
        >
          <Form.Item name="title" label={tr('Title')} rules={[{ required: true, whitespace: true, message: tr('Give the action item a title') }]}>
            <Input maxLength={300} autoFocus />
          </Form.Item>
          <Form.Item name="details" label={tr('Details')}>
            <Input.TextArea autoSize={{ minRows: 2, maxRows: 6 }} />
          </Form.Item>
          <div style={{ display: 'flex', gap: 12 }}>
            <Form.Item name="owner_id" label={tr('Owner')} style={{ flex: 1 }}>
              <Select options={ownerOptions} disabled={ownerOptions.length < 2} />
            </Form.Item>
            <Form.Item name="due" label={tr('Due date')} style={{ flex: 1 }}>
              <DatePicker format="YYYY-MM-DD" style={{ width: '100%' }} />
            </Form.Item>
          </div>
          {item.carried_over_from_id && <div className="k-muted">{tr('This item was carried over — your changes apply to every copy.')}</div>}
        </Form>
      )}
    </Modal>
  );
}
