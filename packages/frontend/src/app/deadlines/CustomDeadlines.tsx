import { DeleteOutlined, PlusOutlined } from '@ant-design/icons';
import { App, Button, Card, DatePicker, Form, Input, Modal, Popconfirm } from 'antd';
import dayjs from 'dayjs';
import { useState } from 'react';
import type { CustomDeadline } from '@schaffe/shared';
import { useDeleteCustomDeadline, useSaveCustomDeadline } from '@/api/deadlines';
import { fmtDate } from '@/lib/format';
import { tr } from '@/lib/i18n';

/** Deadlines HR added with a title of its own, with their descriptions. Nothing for others while there are none. */
export function CustomDeadlines({ rows, year, isHr }: { rows: CustomDeadline[]; year: string; isHr: boolean }) {
  const [editing, setEditing] = useState<CustomDeadline | 'new' | null>(null);
  const remove = useDeleteCustomDeadline();
  const { message } = App.useApp();
  if (rows.length === 0 && !isHr) return null;
  return (
    <Card
      className="k-card"
      title={tr('More deadlines')}
      extra={
        isHr && (
          <Button size="small" icon={<PlusOutlined />} onClick={() => setEditing('new')}>
            {tr('New deadline')}
          </Button>
        )
      }
    >
      {rows.length === 0 && <div className="k-muted">{tr('No further deadlines in {year}.', { year })}</div>}
      <ul className="k-custom-deadlines">
        {rows.map((d) => (
          <li key={d.id}>
            <div className="k-muted k-tabular">{d.starts_on ? tr('{from} to {day}', { from: fmtDate(d.starts_on), day: fmtDate(d.due_on) }) : fmtDate(d.due_on)}</div>
            <div>
              <strong>{d.title}</strong>
              {d.description && <div style={{ whiteSpace: 'pre-line' }}>{d.description}</div>}
            </div>
            {isHr && (
              <div className="k-inline-gap">
                <Button size="small" aria-label={tr('Edit {title}', { title: d.title })} onClick={() => setEditing(d)}>
                  {tr('Edit')}
                </Button>
                <Popconfirm
                  title={tr('Delete the deadline “{title}”?', { title: d.title })}
                  okText={tr('Delete')}
                  okButtonProps={{ danger: true }}
                  onConfirm={() => remove.mutate(d.id, { onError: (e) => void message.error(e.message) })}
                >
                  <Button size="small" type="text" danger icon={<DeleteOutlined />} aria-label={tr('Delete {name}', { name: d.title })} />
                </Popconfirm>
              </div>
            )}
          </li>
        ))}
      </ul>
      {editing && <CustomDeadlineDialog deadline={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </Card>
  );
}

interface Values {
  title: string;
  description?: string;
  dates: [dayjs.Dayjs | null, dayjs.Dayjs];
}

function CustomDeadlineDialog({ deadline: d, onClose }: { deadline: CustomDeadline | null; onClose: () => void }) {
  const [form] = Form.useForm<Values>();
  const save = useSaveCustomDeadline();
  const { message } = App.useApp();
  return (
    <Modal open title={d ? tr('Edit deadline') : tr('New deadline')} okText={tr('Save')} onCancel={onClose} onOk={form.submit} okButtonProps={{ loading: save.isPending }}>
      <Form<Values>
        form={form}
        layout="vertical"
        initialValues={d ? { title: d.title, description: d.description ?? '', dates: [d.starts_on ? dayjs(d.starts_on) : null, dayjs(d.due_on)] } : {}}
        onFinish={({ title, description, dates: [from, due] }) =>
          save.mutate(
            { id: d?.id, title: title.trim(), description: description?.trim() || null, starts_on: from?.format('YYYY-MM-DD') ?? null, due_on: due.format('YYYY-MM-DD') },
            { onSuccess: onClose, onError: (e) => void message.error(e.message) },
          )
        }
      >
        <Form.Item name="title" label={tr('Title')} rules={[{ required: true, whitespace: true, message: tr('Enter a title') }]}>
          <Input maxLength={200} />
        </Form.Item>
        <Form.Item name="description" label={tr('Short description (optional)')}>
          <Input.TextArea autoSize={{ minRows: 2, maxRows: 6 }} maxLength={1000} />
        </Form.Item>
        <Form.Item
          name="dates"
          label={tr('Date')}
          extra={tr('Everybody in the company sees this deadline.')}
          rules={[{ validator: (_, v?: Values['dates']) => (v?.[1] ? Promise.resolve() : Promise.reject(new Error(tr('Choose the due date')))) }]}
        >
          <DatePicker.RangePicker allowEmpty={[true, false]} placeholder={[tr('Start (optional)'), tr('Due')]} style={{ width: '100%' }} />
        </Form.Item>
      </Form>
    </Modal>
  );
}
