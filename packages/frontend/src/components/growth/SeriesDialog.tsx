/** Start a growth talk series / change cadence, host, duration / deactivate (person's solid manager or HR). */
import { PoweroffOutlined } from '@ant-design/icons';
import { App, Alert, Button, DatePicker, Form, InputNumber, Modal, Select, Space } from 'antd';
import dayjs from 'dayjs';
import { useState } from 'react';
import type { GrowthCadence, GrowthTalkSeries } from '@kollege/shared';
import { rest } from '@/api/client';
import { usePatchSeries, useStartSeries, useTemplates } from '@/api/growth';
import { PersonAvatar } from '@/components/ui/PersonAvatar';
import { CADENCE_OPTIONS, firstName } from '@/lib/growth';
import { fmtDate } from '@/lib/format';
import { PersonSelect } from './PersonSelect';

export interface SeriesDialogTarget {
  person?: { id: string; name: string } | null;
  series?: GrowthTalkSeries | null;
  /** suggested host (e.g. the current solid manager) */
  host?: { id: string; name: string } | null;
}

interface Props {
  target: SeriesDialogTarget | null;
  onClose: () => void;
  /** after a successful save — the (re-read) series */
  onDone?: (series: GrowthTalkSeries | null) => void;
}

interface Values {
  person_id?: string;
  host_id?: string;
  cadence: GrowthCadence;
  template_id?: string;
  starts_on?: dayjs.Dayjs | null;
  duration?: number;
}

function nextMonday() {
  const d = dayjs();
  const add = ((8 - d.day()) % 7) || 7;
  return d.add(add, 'day');
}

async function rereadSeries(id: string) {
  const { data } = await rest<GrowthTalkSeries[]>('growth_talk_series', { params: { id: `eq.${id}`, limit: 1 } });
  return data[0] ?? null;
}

export function SeriesDialog({ target, onClose, onDone }: Props) {
  return (
    <Modal open={Boolean(target)} onCancel={onClose} footer={null} destroyOnHidden width={520} title={target?.series ? 'Growth talk series' : 'Start a growth talk series'}>
      {target && <SeriesForm target={target} onClose={onClose} onDone={onDone} />}
    </Modal>
  );
}

function SeriesForm({ target, onClose, onDone }: { target: SeriesDialogTarget; onClose: () => void; onDone?: Props['onDone'] }) {
  const { message, modal } = App.useApp();
  const [form] = Form.useForm<Values>();
  const templates = useTemplates();
  const start = useStartSeries();
  const patch = usePatchSeries();
  const [error, setError] = useState<string | null>(null);
  const s = target.series ?? null;
  const editing = Boolean(s);
  const person = target.person ?? (s ? { id: s.person_id, name: s.person_name } : null);
  const host = s ? { id: s.host_id, name: s.host_name } : (target.host ?? null);
  const busy = start.isPending || patch.isPending;

  const submit = async (v: Values) => {
    setError(null);
    try {
      let result: GrowthTalkSeries | null;
      if (s) {
        result = await patch.mutateAsync({
          id: s.id,
          patch: {
            cadence: v.cadence,
            ...(v.host_id && v.host_id !== s.host_id ? { host_id: v.host_id } : {}),
            ...(v.duration && v.duration !== s.preferred_duration_minutes ? { preferred_duration_minutes: v.duration } : {}),
          },
        });
        message.success('Series updated');
      } else {
        const personId = person?.id ?? v.person_id;
        if (!personId) return;
        const created = await start.mutateAsync({
          person_id: personId,
          cadence: v.cadence,
          template_id: v.template_id ?? null,
          starts_on: v.starts_on ? v.starts_on.format('YYYY-MM-DD') : null,
          host_id: v.host_id ?? null,
        });
        result = await rereadSeries(created.id);
        message.success('Series started — the first talk is scheduled');
      }
      onDone?.(result);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save');
    }
  };

  const toggleActive = () => {
    if (!s) return;
    const deactivate = s.active;
    modal.confirm({
      title: deactivate ? 'Deactivate this series?' : 'Reactivate this series?',
      content: deactivate
        ? 'Future scheduled talks of this series are cancelled. Past talks, notes and action items stay.'
        : 'The next talk is scheduled according to the cadence.',
      okText: deactivate ? 'Deactivate' : 'Reactivate',
      okButtonProps: { danger: deactivate },
      onOk: async () => {
        try {
          const r = await patch.mutateAsync({ id: s.id, patch: { active: !deactivate } });
          message.success(deactivate ? 'Series deactivated' : 'Series reactivated');
          onDone?.(r);
          onClose();
        } catch (e) {
          setError(e instanceof Error ? e.message : 'Could not save');
        }
      },
    });
  };

  const defaultTemplate = templates.data?.find((t) => t.is_default)?.id;

  return (
    <Form<Values>
      form={form}
      layout="vertical"
      requiredMark={false}
      onFinish={(v) => void submit(v)}
      initialValues={{
        cadence: s?.cadence ?? 'quarterly',
        host_id: host?.id,
        template_id: s?.template_id,
        starts_on: s ? dayjs(s.starts_on) : nextMonday(),
        duration: s?.preferred_duration_minutes ?? 45,
      }}
    >
      {error && <Alert type="error" showIcon title={error} style={{ marginBottom: 12 }} />}
      {person ? (
        <div className="k-series-person">
          <PersonAvatar name={person.name} size={36} />
          <div>
            <div style={{ fontWeight: 600 }}>{person.name}</div>
            {s && (
              <div className="k-muted">
                {s.template_name} · since {fmtDate(s.starts_on)}
                {!s.active && ' · inactive'}
              </div>
            )}
          </div>
        </div>
      ) : (
        <Form.Item name="person_id" label="Person" rules={[{ required: true, message: 'Choose a person' }]}>
          <PersonSelect />
        </Form.Item>
      )}
      <Form.Item name="host_id" label="Host" extra={editing ? 'Scheduled talks move to the new host.' : 'Leave empty to use the current solid manager.'}>
        <PersonSelect initial={host} placeholder="Current solid manager" />
      </Form.Item>
      <div className="k-form-row">
        <Form.Item name="cadence" label="Cadence" rules={[{ required: true }]} style={{ flex: 1 }}>
          <Select options={CADENCE_OPTIONS} />
        </Form.Item>
        {editing ? (
          <Form.Item name="duration" label="Duration (minutes)" style={{ flex: 1 }}>
            <InputNumber min={15} max={240} step={15} style={{ width: '100%' }} />
          </Form.Item>
        ) : (
          <Form.Item name="starts_on" label="First talk on" style={{ flex: 1 }} extra="10:00 Berlin time">
            <DatePicker format="YYYY-MM-DD" style={{ width: '100%' }} disabledDate={(d) => d.isBefore(dayjs().startOf('day'))} />
          </Form.Item>
        )}
      </div>
      {!editing && (
        <Form.Item name="template_id" label="Template">
          <Select
            loading={templates.isPending}
            placeholder={templates.data?.find((t) => t.id === defaultTemplate)?.name ?? 'Default template'}
            allowClear
            options={(templates.data ?? [])
              .filter((t) => !t.archived)
              .map((t) => ({ value: t.id, label: `${t.name}${t.is_default ? ' (default)' : ''}`, title: t.description ?? undefined }))}
          />
        </Form.Item>
      )}
      <div className="k-modal-foot">
        {s && (
          <Button icon={<PoweroffOutlined />} danger={s.active} onClick={toggleActive} disabled={busy}>
            {s.active ? 'Deactivate' : 'Reactivate'}
          </Button>
        )}
        <span style={{ flex: 1 }} />
        <Space>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="primary" htmlType="submit" loading={busy}>
            {editing ? 'Save changes' : `Start series${person ? ` for ${firstName(person.name)}` : ''}`}
          </Button>
        </Space>
      </div>
    </Form>
  );
}
