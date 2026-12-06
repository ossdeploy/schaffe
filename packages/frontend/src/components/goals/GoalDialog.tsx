/** Create / edit a goal: title, description, period, owner (person or unit), alignment, visibility, status, key results. */
import { DeleteOutlined, PlusOutlined } from '@ant-design/icons';
import { useNavigate } from '@tanstack/react-router';
import { Alert, App, Button, DatePicker, Form, Input, InputNumber, Modal, Radio, Segmented, Select, Space } from 'antd';
import dayjs from 'dayjs';
import { useMemo, useState } from 'react';
import { GOAL_STATUSES, GOAL_VISIBILITIES, type Goal, type GoalPeriod, type GoalStatus, type GoalVisibility } from '@schaffe/shared';
import { useMe } from '@/api/auth';
import { useCreateGoal, useGoalsInRange, usePatchGoal, type KeyResultInput } from '@/api/goals';
import { PersonSelect } from '@/components/growth/PersonSelect';
import { OrgUnitTreeSelect } from '@/components/org/OrgUnitTreeSelect';
import { containsPeriod, GOAL_STATUS_META, periodFrom, periodLabel, VISIBILITY_META, type PeriodRef } from '@/lib/goals';

export interface GoalDialogTarget {
  /** edit this goal; omit to create */
  goal?: Goal;
  /** defaults for a new goal */
  period?: PeriodRef;
  parent?: Goal;
  owner?: { kind: 'person' | 'org_unit'; id: string; name: string };
}

interface Values {
  title: string;
  description?: string;
  period: GoalPeriod;
  periodDate: dayjs.Dayjs;
  ownerKind: 'person' | 'org_unit';
  owner_person_id?: string;
  owner_org_unit_id?: string;
  parent_id?: string | null;
  visibility: GoalVisibility;
  status: GoalStatus;
  keyResults?: Array<Partial<KeyResultInput>>;
}

const PICKER: Record<GoalPeriod, 'year' | 'quarter' | 'month'> = { year: 'year', quarter: 'quarter', month: 'month' };
const FORMAT: Record<GoalPeriod, string> = { year: 'YYYY', quarter: 'YYYY-[Q]Q', month: 'MMM YYYY' };

export function GoalDialog({ target, onClose }: { target: GoalDialogTarget | null; onClose: () => void }) {
  return (
    <Modal open={Boolean(target)} onCancel={onClose} footer={null} destroyOnHidden width={620} title={target?.goal ? 'Edit goal' : 'New goal'}>
      {target && <GoalForm target={target} onClose={onClose} />}
    </Modal>
  );
}

function GoalForm({ target, onClose }: { target: GoalDialogTarget; onClose: () => void }) {
  const { message } = App.useApp();
  const navigate = useNavigate();
  const me = useMe().data;
  const create = useCreateGoal();
  const patch = usePatchGoal();
  const [form] = Form.useForm<Values>();
  const [error, setError] = useState<string | null>(null);
  const g = target.goal;
  const parentDefault = g ? g.parent_id : (target.parent?.id ?? null);
  const ownerDefault = g
    ? g.owner_person_id
      ? { kind: 'person' as const, id: g.owner_person_id, name: g.owner_name }
      : { kind: 'org_unit' as const, id: g.owner_org_unit_id!, name: g.owner_name }
    : (target.owner ?? (me?.personId ? { kind: 'person' as const, id: me.personId, name: me.name } : null));
  const startRef = g ? periodFrom(g.period, g.period_start) : (target.period ?? periodFrom('quarter', dayjs().format('YYYY-MM-DD')));

  const period = Form.useWatch('period', form) ?? startRef.period;
  const periodDate = Form.useWatch('periodDate', form);
  const ownerKind = Form.useWatch('ownerKind', form) ?? ownerDefault?.kind ?? 'person';
  const selected = periodFrom(period, (periodDate ?? dayjs(startRef.start)).format('YYYY-MM-DD'));

  // parent candidates: visible goals whose period contains the selected one
  const candidates = useGoalsInRange(selected.start, selected.end);
  const parentOptions = useMemo(
    () =>
      (candidates.data ?? [])
        .filter((c) => c.id !== g?.id && containsPeriod(c, selected))
        .sort((a, b) => a.period_start.localeCompare(b.period_start) || a.owner_name.localeCompare(b.owner_name))
        .map((c) => ({ value: c.id, label: `${c.title} · ${c.owner_name} · ${periodLabel(c.period, c.period_start)}` })),
    [candidates.data, g?.id, selected.start, selected.end], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const submit = async (v: Values) => {
    setError(null);
    const p = periodFrom(v.period, v.periodDate.format('YYYY-MM-DD'));
    const body = {
      title: v.title.trim(),
      description: v.description?.trim() || null,
      period: v.period,
      period_start: p.start,
      owner_person_id: v.ownerKind === 'person' ? (v.owner_person_id ?? null) : null,
      owner_org_unit_id: v.ownerKind === 'org_unit' ? (v.owner_org_unit_id ?? null) : null,
      parent_id: v.parent_id ?? null,
      visibility: v.visibility,
      status: v.status,
    };
    try {
      if (g) {
        await patch.mutateAsync({ id: g.id, patch: body });
        message.success('Goal saved');
        onClose();
      } else {
        const keyResults = (v.keyResults ?? [])
          .filter((k) => k.title?.trim() && k.target_value != null)
          .map((k) => ({ title: k.title!.trim(), start_value: k.start_value ?? 0, target_value: k.target_value!, current_value: k.start_value ?? 0, unit: k.unit?.trim() || null }));
        const created = await create.mutateAsync({ goal: body, keyResults });
        message.success('Goal created');
        onClose();
        void navigate({ to: '/goals/$goalId', params: { goalId: created.id } });
      }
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
        title: g?.title,
        description: g?.description ?? undefined,
        period: startRef.period,
        periodDate: dayjs(startRef.start),
        ownerKind: ownerDefault?.kind ?? 'person',
        owner_person_id: ownerDefault?.kind === 'person' ? ownerDefault.id : undefined,
        owner_org_unit_id: ownerDefault?.kind === 'org_unit' ? ownerDefault.id : undefined,
        parent_id: parentDefault,
        visibility: g?.visibility ?? (ownerDefault?.kind === 'org_unit' ? 'public' : 'shared'),
        status: g?.status ?? 'active',
        keyResults: g ? undefined : [{ start_value: 0 }],
      }}
    >
      <Form.Item name="title" label="Objective" rules={[{ required: true, whitespace: true, message: 'What do you want to achieve?' }]}>
        <Input placeholder="e.g. Make onboarding self-service" maxLength={200} autoFocus />
      </Form.Item>
      <Form.Item name="description" label="Why it matters">
        <Input.TextArea autoSize={{ minRows: 2, maxRows: 6 }} placeholder="Context, scope, how it connects to the bigger picture" />
      </Form.Item>

      <Space.Compact block style={{ marginBottom: 0 }}>
        <Form.Item name="period" label="Period" style={{ marginRight: 8 }}>
          <Segmented options={[{ value: 'year', label: 'Year' }, { value: 'quarter', label: 'Quarter' }, { value: 'month', label: 'Month' }]} />
        </Form.Item>
        <Form.Item name="periodDate" label=" " rules={[{ required: true }]}>
          <DatePicker picker={PICKER[period]} format={FORMAT[period]} allowClear={false} />
        </Form.Item>
      </Space.Compact>

      <Form.Item label="Owner" required>
        <Space.Compact block>
          <Form.Item name="ownerKind" noStyle>
            <Select style={{ width: 130 }} options={[{ value: 'person', label: 'Person' }, { value: 'org_unit', label: 'Org unit' }]} />
          </Form.Item>
          {ownerKind === 'person' ? (
            <Form.Item name="owner_person_id" noStyle rules={[{ required: true, message: 'Pick the owner' }]}>
              <PersonSelect initial={ownerDefault?.kind === 'person' ? ownerDefault : null} />
            </Form.Item>
          ) : (
            <Form.Item name="owner_org_unit_id" noStyle rules={[{ required: true, message: 'Pick the unit' }]}>
              <OrgUnitTreeSelect onChange={(id) => form.setFieldValue('owner_org_unit_id', id)} style={{ flex: 1 }} />
            </Form.Item>
          )}
        </Space.Compact>
      </Form.Item>

      <Form.Item name="parent_id" label="Aligned to" extra="The goal this one contributes to — its period must contain this one.">
        <Select
          allowClear
          showSearch={{ optionFilterProp: 'label' }}
          placeholder="No parent goal"
          options={parentOptions}
          loading={candidates.isPending}
        />
      </Form.Item>

      <Form.Item name="visibility" label="Visibility">
        <Radio.Group>
          <Space orientation="vertical" size={2}>
            {GOAL_VISIBILITIES.map((v) => (
              <Radio key={v} value={v}>
                {VISIBILITY_META[v].label} <span className="k-muted">— {VISIBILITY_META[v].hint}</span>
              </Radio>
            ))}
          </Space>
        </Radio.Group>
      </Form.Item>

      {g && (
        <Form.Item name="status" label="Status">
          <Segmented options={GOAL_STATUSES.map((s) => ({ value: s, label: GOAL_STATUS_META[s].label }))} />
        </Form.Item>
      )}

      {!g && (
        <Form.List name="keyResults">
          {(fields, { add, remove }) => (
            <Form.Item label="Key results" extra="Measurable outcomes: from a start value to a target (decreasing targets work too).">
              {fields.map((f) => (
                <Space.Compact key={f.key} block style={{ marginBottom: 8 }}>
                  <Form.Item name={[f.name, 'title']} noStyle>
                    <Input placeholder="Key result" style={{ flex: 1 }} />
                  </Form.Item>
                  <Form.Item name={[f.name, 'start_value']} noStyle>
                    <InputNumber placeholder="Start" style={{ width: 90 }} />
                  </Form.Item>
                  <Form.Item name={[f.name, 'target_value']} noStyle>
                    <InputNumber placeholder="Target" style={{ width: 90 }} />
                  </Form.Item>
                  <Form.Item name={[f.name, 'unit']} noStyle>
                    <Input placeholder="Unit" style={{ width: 90 }} />
                  </Form.Item>
                  <Button icon={<DeleteOutlined />} onClick={() => remove(f.name)} aria-label="Remove key result" />
                </Space.Compact>
              ))}
              <Button type="dashed" icon={<PlusOutlined />} onClick={() => add({ start_value: 0 })} block>
                Add key result
              </Button>
            </Form.Item>
          )}
        </Form.List>
      )}

      {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}
      <div className="k-modal-foot">
        <span style={{ flex: 1 }} />
        <Button onClick={onClose}>Cancel</Button>
        <Button type="primary" htmlType="submit" loading={create.isPending || patch.isPending}>
          {g ? 'Save' : 'Create goal'}
        </Button>
      </div>
    </Form>
  );
}
