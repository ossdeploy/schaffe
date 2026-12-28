/** Dialogs of the Goals page: create / edit a goal (line manager), maximum achievement per employee (HR). */
import { Alert, App, Button, DatePicker, Form, Input, InputNumber, Modal, Segmented, Select, Space } from 'antd';
import dayjs from 'dayjs';
import { useMemo, useState } from 'react';
import type { BonusGoal, GoalPeriod } from '@schaffe/shared';
import { useMe } from '@/api/auth';
import { useBonusLimit, useSaveBonusGoal, useSaveBonusLimit } from '@/api/bonusGoals';
import { useOkrsInRange } from '@/api/okrs';
import { useReports } from '@/api/reporting';
import { PersonSelect } from '@/components/growth/PersonSelect';
import { periodFrom, type PeriodRef } from '@/lib/okrs';

/** Edit `goal`, or create one with these defaults. */
export type BonusGoalTarget = { goal: BonusGoal } | { goal?: undefined; period: PeriodRef; personId?: string };

interface Values {
  person_id: string;
  title: string;
  description?: string;
  period: GoalPeriod;
  periodDate: dayjs.Dayjs;
  weight: number;
  okr_ids: string[];
  achievement?: number | null;
}

export function BonusGoalDialog({ target, onClose }: { target: BonusGoalTarget | null; onClose: () => void }) {
  return (
    <Modal open={Boolean(target)} onCancel={onClose} footer={null} destroyOnHidden width={560} title={target?.goal ? 'Edit goal' : 'New goal'}>
      {target && <BonusGoalForm target={target} onClose={onClose} />}
    </Modal>
  );
}

function BonusGoalForm({ target, onClose }: { target: BonusGoalTarget; onClose: () => void }) {
  const { message } = App.useApp();
  const me = useMe().data;
  const reports = useReports(me?.personId ?? '');
  const save = useSaveBonusGoal();
  const [form] = Form.useForm<Values>();
  const [error, setError] = useState<string | null>(null);
  const g = target.goal;
  const startRef = target.goal ? periodFrom(target.goal.period, target.goal.period_start) : target.period;

  const period = Form.useWatch('period', form) ?? startRef.period;
  const periodDate = Form.useWatch('periodDate', form);
  const selected = periodFrom(period, (periodDate ?? dayjs(startRef.start)).format('YYYY-MM-DD'));
  const okrs = useOkrsInRange(selected.start, selected.end);
  const okrOptions = useMemo(() => {
    const options = new Map((okrs.data ?? []).map((o) => [o.id, `${o.key} ${o.title} · ${o.owner_name}`]));
    for (const o of g?.okrs ?? []) options.set(o.id, options.get(o.id) ?? `${o.key} ${o.title}`);
    for (const id of g?.okr_ids ?? []) options.set(id, options.get(id) ?? 'Deleted or hidden OKR');
    return [...options].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label));
  }, [okrs.data, g]);

  const submit = async (v: Values) => {
    setError(null);
    const body = {
      title: v.title.trim(),
      description: v.description?.trim() || null,
      period: v.period,
      period_start: periodFrom(v.period, v.periodDate.format('YYYY-MM-DD')).start,
      weight: v.weight,
      okr_ids: v.okr_ids,
    };
    try {
      await save.mutateAsync(g ? { id: g.id, patch: { ...body, achievement: v.achievement ?? null } } : { create: { ...body, person_id: v.person_id } });
      message.success(g ? 'Goal saved' : 'Goal created');
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save');
    }
  };

  return (
    <Form<Values>
      form={form}
      layout="vertical"
      requiredMark={false}
      onFinish={submit}
      initialValues={{
        person_id: g?.person_id ?? (target.goal ? undefined : target.personId),
        title: g?.title,
        description: g?.description ?? undefined,
        period: startRef.period,
        periodDate: dayjs(startRef.start),
        weight: g?.weight,
        okr_ids: g?.okr_ids ?? [],
        achievement: g?.achievement,
      }}
    >
      {g?.acknowledged_at && (
        <Alert type="info" showIcon message={`${g.person_name} has acknowledged this goal. Any change except the achievement must be acknowledged again.`} style={{ marginBottom: 16 }} />
      )}
      {!g && (
        <Form.Item name="person_id" label="Employee" rules={[{ required: true, message: 'Pick the employee' }]}>
          <Select
            showSearch={{ optionFilterProp: 'label' }}
            loading={reports.isPending}
            placeholder="One of your direct reports"
            options={(reports.data ?? []).filter((r) => r.line_type === 'solid').map((r) => ({ value: r.person_id, label: r.person_name }))}
          />
        </Form.Item>
      )}
      <Form.Item name="title" label="Title" rules={[{ required: true, whitespace: true, message: 'What should be achieved?' }]}>
        <Input maxLength={200} />
      </Form.Item>
      <Form.Item name="description" label="Description">
        <Input.TextArea autoSize={{ minRows: 3, maxRows: 10 }} placeholder="What counts as 100 %?" />
      </Form.Item>
      <Space align="start" size={16} wrap>
        <Form.Item name="period" label="Period">
          <Segmented options={[{ value: 'year', label: 'Year' }, { value: 'quarter', label: 'Quarter' }, { value: 'month', label: 'Month' }]} />
        </Form.Item>
        <Form.Item name="periodDate" label=" " rules={[{ required: true }]}>
          <DatePicker picker={period} allowClear={false} />
        </Form.Item>
        <Form.Item name="weight" label="Weight" rules={[{ required: true, message: 'Required' }]}>
          <InputNumber min={1} max={100} suffix="%" style={{ width: 110 }} />
        </Form.Item>
      </Space>
      <Form.Item name="okr_ids" label="OKRs" extra="OKRs this goal refers to (optional).">
        <Select mode="multiple" showSearch={{ optionFilterProp: 'label' }} options={okrOptions} loading={okrs.isPending} placeholder="Search by key or title" />
      </Form.Item>
      {g && (
        <Form.Item name="achievement" label="Achievement" extra={`0 to ${g.max_percent} %, the maximum of this employee. Possible once the weights of all goals in the period add up to 100 %.`}>
          <InputNumber min={0} max={g.max_percent} suffix="%" style={{ width: 130 }} />
        </Form.Item>
      )}
      {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}
      <div className="k-modal-foot">
        <span style={{ flex: 1 }} />
        <Button onClick={onClose}>Cancel</Button>
        <Button type="primary" htmlType="submit" loading={save.isPending}>
          {g ? 'Save' : 'Create goal'}
        </Button>
      </div>
    </Form>
  );
}

export function BonusLimitDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} onCancel={onClose} footer={null} destroyOnHidden width={420} title="Maximum achievement">
      <BonusLimitForm onClose={onClose} />
    </Modal>
  );
}

function BonusLimitForm({ onClose }: { onClose: () => void }) {
  const { message } = App.useApp();
  const [personId, setPersonId] = useState<string>();
  const [edited, setEdited] = useState<number | null>(null);
  const limit = useBonusLimit(personId);
  const save = useSaveBonusLimit();
  const value = edited ?? limit.data;
  const submit = async () => {
    try {
      await save.mutateAsync({ person_id: personId!, max_percent: value! });
      message.success('Maximum saved');
      onClose();
    } catch (e) {
      message.error(e instanceof Error ? e.message : 'Could not save');
    }
  };
  return (
    <Form layout="vertical" onFinish={submit}>
      <Form.Item label="Employee" htmlFor="limit-person">
        <PersonSelect
          id="limit-person"
          value={personId}
          onChange={(id) => {
            setPersonId(id);
            setEdited(null);
          }}
        />
      </Form.Item>
      <Form.Item label="Goals can be achieved up to" htmlFor="limit-percent" extra="100 % unless set. Achievements already recorded stay as they are.">
        <InputNumber id="limit-percent" min={1} max={1000} suffix="%" value={value} onChange={setEdited} disabled={!personId || limit.isPending} style={{ width: 130 }} />
      </Form.Item>
      <div className="k-modal-foot">
        <span style={{ flex: 1 }} />
        <Button onClick={onClose}>Cancel</Button>
        <Button type="primary" htmlType="submit" disabled={!personId || value == null} loading={save.isPending}>
          Save
        </Button>
      </div>
    </Form>
  );
}
