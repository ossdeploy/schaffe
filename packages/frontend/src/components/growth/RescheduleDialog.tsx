/** Move a scheduled talk ("Schedule now" for overdue talks) — host, the person's manager or HR (metadata write). */
import { useQueryClient } from '@tanstack/react-query';
import { Alert, App, DatePicker, Form, InputNumber, Modal, TimePicker } from 'antd';
import dayjs from 'dayjs';
import { useState } from 'react';
import { rest } from '@/api/client';
import { qk } from '@/api/keys';
import { tzLabel } from '@/lib/growth';
import { tr } from '@/lib/i18n';

export interface RescheduleTarget {
  talkId: string;
  personName: string;
  scheduledAt: string | null;
  durationMinutes?: number;
}

interface Values {
  date: dayjs.Dayjs;
  time: dayjs.Dayjs;
  duration: number;
}

/** Next working day 10:00 (or the original time of day). */
function suggestion(from: string | null) {
  let d = dayjs().add(1, 'day');
  while (d.day() === 0 || d.day() === 6) d = d.add(1, 'day');
  const t = from ? dayjs(from) : dayjs().hour(10).minute(0);
  return { date: d, time: d.hour(t.hour()).minute(t.minute()).second(0) };
}

export function RescheduleDialog({ target, onClose }: { target: RescheduleTarget | null; onClose: () => void }) {
  const [form] = Form.useForm<Values>();
  const qc = useQueryClient();
  const { message } = App.useApp();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const overdue = target?.scheduledAt ? dayjs(target.scheduledAt).isBefore(dayjs()) : false;
  const init = suggestion(target?.scheduledAt ?? null);

  const submit = async (v: Values) => {
    if (!target) return;
    setBusy(true);
    setError(null);
    try {
      const at = v.date.hour(v.time.hour()).minute(v.time.minute()).second(0).millisecond(0);
      await rest<unknown>('growth_talks', {
        method: 'PATCH',
        params: { id: `eq.${target.talkId}` },
        body: { scheduled_at: at.toISOString(), duration_minutes: v.duration },
      });
      await qc.invalidateQueries({ queryKey: qk.growth.all });
      message.success(tr('Talk with {personName} scheduled for {x}', { personName: target.personName, x: at.format('YYYY-MM-DD HH:mm') }));
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : tr('Could not reschedule'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={Boolean(target)}
      title={overdue ? tr('Schedule the talk with {personName}', { personName: target?.personName }) : tr('Reschedule the talk with {personName}', { personName: target?.personName })}
      okText={tr('Schedule')}
      onOk={() => form.submit()}
      onCancel={onClose}
      confirmLoading={busy}
      destroyOnHidden
      width={440}
    >
      {target && (
        <Form<Values>
          form={form}
          layout="vertical"
          requiredMark={false}
          onFinish={(v) => void submit(v)}
          initialValues={{ date: init.date, time: init.time, duration: target.durationMinutes ?? 45 }}
        >
          {error && <Alert type="error" showIcon title={error} style={{ marginBottom: 12 }} />}
          {target.scheduledAt && (
            <p className="k-muted" style={{ marginTop: 0 }}>
              {tr('Currently {x}{what} Prep and notes stay with the talk.', { x: dayjs(target.scheduledAt).format('YYYY-MM-DD HH:mm'), what: overdue ? tr(' — overdue.') : '.' })}
            </p>
          )}
          <div className="k-form-row">
            <Form.Item name="date" label={tr('Date')} rules={[{ required: true }]} style={{ flex: 1.3 }}>
              <DatePicker format="YYYY-MM-DD" style={{ width: '100%' }} disabledDate={(d) => d.isBefore(dayjs().startOf('day'))} autoFocus />
            </Form.Item>
            <Form.Item name="time" label={tr('Time ({tzLabel})', { tzLabel: tzLabel() })} rules={[{ required: true }]} style={{ flex: 1 }}>
              <TimePicker format="HH:mm" minuteStep={5} style={{ width: '100%' }} needConfirm={false} />
            </Form.Item>
            <Form.Item name="duration" label={tr('Minutes')} style={{ width: 96 }}>
              <InputNumber min={15} max={240} step={15} style={{ width: '100%' }} />
            </Form.Item>
          </div>
        </Form>
      )}
    </Modal>
  );
}
