/** Dialogs of the Goals page: create / edit a goal (line manager), achievement range per employee (HR). */
import { Alert, App, Button, Form, Input, InputNumber, Modal, Radio, Select, Space } from 'antd';
import { useMemo, useState } from 'react';
import type { BonusGoal } from '@schaffe/shared';
import { useMe } from '@/api/auth';
import { useBonusLimit, useSaveBonusGoals, useSaveBonusLimit, type BonusLimit } from '@/api/bonusGoals';
import { useFeatures } from '@/api/features';
import { useOkrsInRange } from '@/api/okrs';
import { useReports } from '@/api/reporting';
import { PersonSelect } from '@/components/growth/PersonSelect';
import { periodFrom, periodLabel, type PeriodRef } from '@/lib/okrs';
import { tr } from '@/lib/i18n';

/** Edit `goal` (`copies`: the same goal of other employees), or create one with these defaults. */
export type BonusGoalTarget = { goal: BonusGoal; copies: BonusGoal[] } | { goal?: undefined; period: PeriodRef; personId?: string };

interface Values {
  person_ids: string[];
  title: string;
  description?: string;
  weight: number;
  okr_ids: string[];
  achievement?: number | null;
  scope?: 'all' | 'one';
}

const periodOf = (t: BonusGoalTarget) => (t.goal ? ([t.goal.period, t.goal.period_start] as const) : ([t.period.period, t.period.start] as const));

/** `meeting`: the employee is watching, so nothing about others may appear. */
export function BonusGoalDialog({ target, meeting = false, onClose }: { target: BonusGoalTarget | null; meeting?: boolean; onClose: () => void }) {
  return (
    <Modal open={Boolean(target)} onCancel={onClose} footer={null} destroyOnHidden width={560} title={target && `${target.goal ? tr('Edit goal') : tr('New goal')} · ${periodLabel(...periodOf(target))}`}>
      {target && <BonusGoalForm target={target} meeting={meeting} onClose={onClose} />}
    </Modal>
  );
}

function BonusGoalForm({ target, meeting, onClose }: { target: BonusGoalTarget; meeting: boolean; onClose: () => void }) {
  const { message } = App.useApp();
  const isOn = useFeatures();
  const save = useSaveBonusGoals();
  const [form] = Form.useForm<Values>();
  const [error, setError] = useState<string | null>(null);
  const g = target.goal;
  const copies = target.goal ? target.copies : [];
  const period = periodFrom(...periodOf(target));
  const okrs = useOkrsInRange(period.start, period.end);
  const personId = target.goal ? target.goal.person_id : target.personId;
  const okrOptions = useMemo(() => {
    const shown = (okrs.data ?? []).filter((o) => !meeting || o.owner_person_id === personId || (o.owner_person_id == null && o.visibility === 'public'));
    const options = new Map(shown.map((o) => [o.id, `${o.key} ${o.title} · ${o.owner_name}`]));
    for (const o of g?.okrs ?? []) options.set(o.id, options.get(o.id) ?? (meeting ? o.key : `${o.key} ${o.title}`));
    for (const id of g?.okr_ids ?? []) options.set(id, options.get(id) ?? tr('Deleted or hidden OKR'));
    return [...options].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label));
  }, [okrs.data, g, meeting, personId]);

  const bodyOf = (v: Values) => ({
    title: v.title?.trim() ?? '',
    description: v.description?.trim() || null,
    weight: v.weight,
    okr_ids: v.okr_ids,
  });
  /** only what changed: the copies may differ in the rest */
  const changesOf = (v: Values) =>
    Object.fromEntries(Object.entries(bodyOf(v)).filter(([k, x]) => JSON.stringify(x) !== JSON.stringify(g?.[k as keyof ReturnType<typeof bodyOf>])));
  const values = Form.useWatch([], form) as Values | undefined;
  const askFor = copies.length > 0 && values?.okr_ids != null && Object.keys(changesOf(values)).length > 0;

  const submit = async (v: Values) => {
    setError(null);
    try {
      if (g) {
        const changed = changesOf(v);
        const achievement = v.achievement ?? null;
        if (askFor && v.scope === 'all') {
          await save.mutateAsync({ ids: [g.id, ...copies.map((c) => c.id)], patch: changed });
          if (achievement !== g.achievement) await save.mutateAsync({ ids: [g.id], patch: { achievement } });
        } else {
          const fork = askFor ? { shared_id: crypto.randomUUID(), forked_from: g.shared_id } : {};
          await save.mutateAsync({ ids: [g.id], patch: { ...changed, ...fork, achievement } });
        }
      } else {
        const shared_id = crypto.randomUUID();
        await save.mutateAsync({ create: (meeting ? [personId!] : v.person_ids).map((person_id) => ({ ...bodyOf(v), period: period.period, period_start: period.start, person_id, shared_id, forked_from: null })) });
      }
      message.success(g ? tr('Goal saved') : tr('Goal created'));
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : tr('Could not save'));
    }
  };

  return (
    <Form<Values>
      form={form}
      layout="vertical"
      requiredMark={false}
      onFinish={submit}
      initialValues={{
        person_ids: !target.goal && target.personId ? [target.personId] : [],
        title: g?.title,
        description: g?.description ?? undefined,
        weight: g?.weight,
        okr_ids: g?.okr_ids ?? [],
        achievement: g?.achievement,
      }}
    >
      {g?.acknowledged_at && (
        <Alert type="info" showIcon message={tr('{person_name} has acknowledged this goal. Any change except the achievement must be acknowledged again.', { person_name: g.person_name })} style={{ marginBottom: 16 }} />
      )}
      {!g && !meeting && (
        <Form.Item name="person_ids" label={tr('Employees')} rules={[{ required: true, message: tr('Pick at least one employee') }]}>
          <ReportsSelect />
        </Form.Item>
      )}
      <Form.Item name="title" label={tr('Title')} rules={[{ required: true, whitespace: true, message: tr('What should be achieved?') }]}>
        <Input maxLength={200} />
      </Form.Item>
      <Form.Item name="description" label={tr('Description')}>
        <Input.TextArea autoSize={{ minRows: 3, maxRows: 10 }} placeholder={tr('What counts as 100 %?')} />
      </Form.Item>
      <Form.Item name="weight" label={tr('Weight')} rules={[{ required: true, message: tr('Required') }]}>
        <InputNumber min={1} max={100} suffix="%" style={{ width: 110 }} />
      </Form.Item>
      <Form.Item name="okr_ids" label={tr('OKRs')} hidden={!isOn('okrs')} extra={tr('OKRs this goal refers to (optional).')}>
        <Select mode="multiple" showSearch={{ optionFilterProp: 'label' }} options={okrOptions} loading={okrs.isPending} placeholder={tr('Search by key or title')} />
      </Form.Item>
      {g && (
        <Form.Item name="achievement" label={tr('Achievement')} extra={tr('{min_percent} to {max_percent} %, the range of this employee. Possible once the weights of all goals in the period add up to 100 %.', { min_percent: g.min_percent, max_percent: g.max_percent })}>
          <InputNumber min={g.min_percent} max={g.max_percent} suffix="%" style={{ width: 130 }} />
        </Form.Item>
      )}
      {g && askFor && (
        <Form.Item
          name="scope"
          label={tr('This goal is shared. Change it for')}
          rules={[{ required: true, message: tr('Decide who the change is for') }]}
          extra={tr('Whoever gets the change must acknowledge the goal again.')}
        >
          <Radio.Group>
            <Space direction="vertical">
              <Radio value="all">{meeting ? tr('Everybody who has it') : tr('Everybody: {x}', { x: [g, ...copies].map((c) => c.person_name).join(', ') })}</Radio>
              <Radio value="one">{tr('Only {person_name}, as a changed version of the shared goal', { person_name: g.person_name })}</Radio>
            </Space>
          </Radio.Group>
        </Form.Item>
      )}
      {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}
      <div className="k-modal-foot">
        <span style={{ flex: 1 }} />
        <Button onClick={onClose}>{tr('Cancel')}</Button>
        <Button type="primary" htmlType="submit" loading={save.isPending}>
          {g ? tr('Save') : tr('Create goal')}
        </Button>
      </div>
    </Form>
  );
}

/** Several of the caller's direct reports. */
function ReportsSelect({ id, value = [], onChange, exclude = [] }: { id?: string; value?: string[]; onChange?: (ids: string[]) => void; exclude?: string[] }) {
  const me = useMe().data;
  const reports = useReports(me?.personId ?? '');
  const options = (reports.data ?? [])
    .filter((r) => r.line_type === 'solid' && !exclude.includes(r.person_id))
    .map((r) => ({ value: r.person_id, label: r.person_name }));
  return (
    <Space.Compact block>
      <Select
        id={id}
        mode="multiple"
        showSearch={{ optionFilterProp: 'label' }}
        loading={reports.isPending}
        placeholder={tr('Your direct reports')}
        options={options}
        value={value}
        onChange={onChange}
        style={{ flex: 1, minWidth: 0 }}
      />
      <Button disabled={options.length === 0} onClick={() => onChange?.(options.map((o) => o.value))}>
        {tr('All')}
      </Button>
    </Space.Compact>
  );
}

export interface AssignGoalTarget {
  goal: BonusGoal;
  copies: BonusGoal[];
}

/** Give an existing goal to more employees. */
export function AssignGoalDialog({ target, onClose }: { target: AssignGoalTarget | null; onClose: () => void }) {
  return (
    <Modal open={Boolean(target)} onCancel={onClose} footer={null} destroyOnHidden width={480} title={tr('Give this goal to others')}>
      {target && <AssignGoalForm target={target} onClose={onClose} />}
    </Modal>
  );
}

function AssignGoalForm({ target: { goal, copies }, onClose }: { target: AssignGoalTarget; onClose: () => void }) {
  const { message } = App.useApp();
  const save = useSaveBonusGoals();
  const [personIds, setPersonIds] = useState<string[]>([]);
  const submit = async () => {
    const { title, description, period, period_start, weight, okr_ids, shared_id, forked_from } = goal;
    try {
      await save.mutateAsync({ create: personIds.map((person_id) => ({ person_id, title, description, period, period_start, weight, okr_ids, shared_id, forked_from })) });
      message.success(tr('Goal given to {count} more', { count: personIds.length }));
      onClose();
    } catch (e) {
      message.error(e instanceof Error ? e.message : tr('Could not save'));
    }
  };
  return (
    <Form layout="vertical" onFinish={submit}>
      <p>
        <b>{goal.title}</b> <span className="k-muted">{tr('· Weight {weight} %', { weight: goal.weight })}</span>
      </p>
      <Form.Item label={tr('Employees')} htmlFor="assign-goal" extra={tr('They get the same goal with the same weight. When you edit it later, you can change it for everybody.')}>
        <ReportsSelect id="assign-goal" value={personIds} onChange={setPersonIds} exclude={[goal, ...copies].map((c) => c.person_id)} />
      </Form.Item>
      <div className="k-modal-foot">
        <span style={{ flex: 1 }} />
        <Button onClick={onClose}>{tr('Cancel')}</Button>
        <Button type="primary" htmlType="submit" disabled={personIds.length === 0} loading={save.isPending}>
          {tr('Give goal')}
        </Button>
      </div>
    </Form>
  );
}

export function BonusLimitDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} onCancel={onClose} footer={null} destroyOnHidden width={420} title={tr('Achievement range')}>
      <BonusLimitForm onClose={onClose} />
    </Modal>
  );
}

function BonusLimitForm({ onClose }: { onClose: () => void }) {
  const { message } = App.useApp();
  const [personId, setPersonId] = useState<string>();
  const [edited, setEdited] = useState<Partial<Record<keyof BonusLimit, number | null>>>({});
  const limit = useBonusLimit(personId);
  const save = useSaveBonusLimit();
  const { min_percent: min, max_percent: max } = { ...limit.data, ...edited };
  const valid = min != null && max != null && min < max;
  const submit = async () => {
    try {
      await save.mutateAsync({ person_id: personId!, min_percent: min!, max_percent: max! });
      message.success(tr('Range saved'));
      onClose();
    } catch (e) {
      message.error(e instanceof Error ? e.message : tr('Could not save'));
    }
  };
  return (
    <Form layout="vertical" onFinish={submit}>
      <Form.Item label={tr('Employee')} htmlFor="limit-person">
        <PersonSelect
          id="limit-person"
          value={personId}
          onChange={(id) => {
            setPersonId(id);
            setEdited({});
          }}
        />
      </Form.Item>
      <Form.Item
        label={tr('Achievement of a goal')}
        htmlFor="limit-min"
        validateStatus={min != null && max != null && min >= max ? 'error' : undefined}
        help={min != null && max != null && min >= max ? tr('The minimum must be below the maximum.') : undefined}
        extra={tr('0 to 100 % unless set. Achievements already recorded stay as they are.')}
      >
        <Space>
          <InputNumber id="limit-min" aria-label={tr('Minimum')} prefix={tr('from')} min={0} max={999} suffix="%" value={min} onChange={(v) => setEdited((e) => ({ ...e, min_percent: v }))} disabled={!personId || limit.isPending} style={{ width: 150 }} />
          <InputNumber aria-label={tr('Maximum')} prefix={tr('to')} min={1} max={1000} suffix="%" value={max} onChange={(v) => setEdited((e) => ({ ...e, max_percent: v }))} disabled={!personId || limit.isPending} style={{ width: 150 }} />
        </Space>
      </Form.Item>
      <div className="k-modal-foot">
        <span style={{ flex: 1 }} />
        <Button onClick={onClose}>{tr('Cancel')}</Button>
        <Button type="primary" htmlType="submit" disabled={!personId || !valid} loading={save.isPending}>
          {tr('Save')}
        </Button>
      </div>
    </Form>
  );
}
