import { DeleteOutlined } from '@ant-design/icons';
import { App, Button, Card, DatePicker, Form, Input, Modal, Popconfirm } from 'antd';
import dayjs from 'dayjs';
import { DEADLINE_PROCESSES, type CustomDeadline } from '@schaffe/shared';
import { useDeleteCustomDeadline, useSaveCustomDeadline } from '@/api/deadlines';
import { EmptyState } from '@/components/ui/states';
import { UrlTable } from '@/components/ui/UrlTable';
import { fmtDate } from '@/lib/format';
import { tr } from '@/lib/i18n';
import type { CompanyDate } from '@/lib/my-deadlines';
import { colorOf } from './DeadlineChart';

export interface DeadlineRow extends CompanyDate {
  whose: 'employee' | 'manager' | 'everyone';
  /** set: HR gave it a title of its own and can change it */
  custom?: CustomDeadline;
}
const WHOSE = { employee: tr('As an employee'), manager: tr('As a manager'), everyone: tr('Everyone') };

/** Every deadline on the page, with the time there is for it. `onEdit`: HR only. */
export function DeadlineTable({ rows, year, onEdit }: { rows: DeadlineRow[]; year: string; onEdit?: (d: CustomDeadline) => void }) {
  const remove = useDeleteCustomDeadline();
  const { message } = App.useApp();
  const both = rows.some((r) => r.whose === 'manager');
  return (
    <Card className="k-card" title={tr('All deadlines')} styles={{ body: { padding: 0 } }}>
      <UrlTable<DeadlineRow>
        rowKey={(r) => `${r.whose}:${r.key}`}
        size="middle"
        dataSource={rows}
        pagination={{ pageSize: 25, hideOnSinglePage: true }}
        scroll={{ x: 800 }}
        locale={{ emptyText: <EmptyState title={tr('No deadlines in {year}.', { year })} /> }}
        columns={[
          { title: tr('Start'), key: 'from', width: 130, sorter: (a, b) => (a.from ?? a.day).localeCompare(b.from ?? b.day), render: (_, r) => (r.from ? <span className="k-tabular">{fmtDate(r.from)}</span> : <span className="k-muted">—</span>) },
          { title: tr('Due'), key: 'day', width: 130, sorter: (a, b) => a.day.localeCompare(b.day), defaultSortOrder: 'ascend', render: (_, r) => <span className="k-tabular">{fmtDate(r.day)}</span> },
          {
            title: tr('Deadline'),
            key: 'title',
            render: (_, r) => (
              <>
                <b style={{ color: colorOf(r) }}>{r.process ? `${tr(DEADLINE_PROCESSES[r.process].label)} ${r.period}` : r.label}</b>
                <div style={{ whiteSpace: 'pre-line' }}>{r.process ? r.label : r.custom?.description}</div>
              </>
            ),
          },
          ...(both || rows.some((r) => r.whose === 'everyone') ? [{ title: tr('For whom'), key: 'whose', width: 180, render: (_: unknown, r: DeadlineRow) => WHOSE[r.whose] }] : []),
          ...(onEdit
            ? [
                {
                  key: 'actions',
                  width: 140,
                  render: (_: unknown, { custom: d }: DeadlineRow) =>
                    d && (
                      <div className="k-inline-gap">
                        <Button size="small" aria-label={tr('Edit {title}', { title: d.title })} onClick={() => onEdit(d)}>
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
                    ),
                },
              ]
            : []),
        ]}
      />
    </Card>
  );
}

interface Values {
  title: string;
  description?: string;
  dates: [dayjs.Dayjs | null, dayjs.Dayjs];
}

/** `deadline: null`: a new one. */
export function CustomDeadlineDialog({ deadline: d, onClose }: { deadline: CustomDeadline | null; onClose: () => void }) {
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
