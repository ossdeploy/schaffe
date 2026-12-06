import { DeleteOutlined, EditOutlined, PlusOutlined, RightOutlined, UserAddOutlined } from '@ant-design/icons';
import { Link, useNavigate } from '@tanstack/react-router';
import { App, Button, Card, Col, Descriptions, Form, Input, InputNumber, Modal, Popconfirm, Row, Space, Typography } from 'antd';
import { useState } from 'react';
import type { Goal, GoalKeyResult } from '@schaffe/shared';
import { useGoalHistory } from '@/api/changeLog';
import {
  useDeleteGoal,
  useDeleteKeyResult,
  useGoal,
  useGoalChildren,
  useGoalShares,
  useKeyResults,
  useSaveKeyResult,
  useShareGoal,
  type KeyResultInput,
} from '@/api/goals';
import { usePeopleNames } from '@/api/people';
import { GoalOwner, GoalProgress, GoalStatusTag, VisibilityTag } from '@/components/goals/GoalBits';
import { GoalDialog, type GoalDialogTarget } from '@/components/goals/GoalDialog';
import { GoalTable } from '@/components/goals/GoalTable';
import { PersonSelect } from '@/components/growth/PersonSelect';
import { ChangeHistory } from '@/components/history/ChangeHistory';
import { PersonLink } from '@/components/ui/links';
import { PersonAvatar } from '@/components/ui/PersonAvatar';
import { CardSkeleton, EmptyState, NotFound, QueryError } from '@/components/ui/states';
import { fmtNumber } from '@/lib/format';
import { ACCESS_LABEL, periodFrom, periodLabel } from '@/lib/goals';
import { goalRoute } from '@/router';

export default function GoalPage() {
  const { goalId } = goalRoute.useParams();
  const goal = useGoal(goalId);
  if (goal.isPending) return <div className="k-page"><CardSkeleton rows={8} /></div>;
  if (goal.error) return <div className="k-page"><QueryError error={goal.error} onRetry={() => void goal.refetch()} /></div>;
  if (!goal.data) return <NotFound what="Goal" />;
  return <GoalView g={goal.data} />;
}

function GoalView({ g }: { g: Goal }) {
  const { message } = App.useApp();
  const navigate = useNavigate();
  const children = useGoalChildren(g.id);
  const history = useGoalHistory(g.id, { person: g.owner_person_id, unit: g.owner_org_unit_id });
  const del = useDeleteGoal();
  const [dialog, setDialog] = useState<GoalDialogTarget | null>(null);
  const period = periodFrom(g.period, g.period_start);
  const childPeriod = g.period === 'year' ? periodFrom('quarter', g.period_start) : g.period === 'quarter' ? periodFrom('month', g.period_start) : period;

  const remove = async () => {
    await del.mutateAsync(g.id);
    message.success('Goal deleted');
    void navigate({ to: '/goals', search: { period: period.key } });
  };

  return (
    <div className="k-page">
      <div className="k-breadcrumb">
        <Link to="/goals" search={{ period: period.key }} className="k-link-muted">
          Goals · {periodLabel(g.period, g.period_start)}
        </Link>
        {g.parent_id && g.parent_title && (
          <span className="k-breadcrumb-part">
            <RightOutlined className="k-breadcrumb-sep" />
            <Link to="/goals/$goalId" params={{ goalId: g.parent_id }} className="k-link-muted">
              {g.parent_title}
            </Link>
          </span>
        )}
      </div>

      <Card className="k-card">
        <div className="k-goal-head">
          <div style={{ minWidth: 0 }}>
            <Typography.Title level={3} style={{ margin: 0, fontWeight: 650, letterSpacing: -0.3 }}>
              {g.title}
            </Typography.Title>
            <div className="k-goal-meta">
              <GoalOwner goal={g} />
              <span className="k-dot-sep">·</span>
              <span>{periodLabel(g.period, g.period_start)}</span>
              <VisibilityTag visibility={g.visibility} />
              <GoalStatusTag status={g.status} />
            </div>
          </div>
          <div className="k-goal-progress">
            <GoalProgress progress={g.progress} status={g.status} width={220} />
          </div>
        </div>
        {g.can_edit && (
          <Space wrap style={{ marginTop: 16 }}>
            <Button icon={<EditOutlined />} onClick={() => setDialog({ goal: g })}>
              Edit
            </Button>
            <Button icon={<PlusOutlined />} onClick={() => setDialog({ parent: g, period: childPeriod, owner: undefined })}>
              Add aligned goal
            </Button>
            <Popconfirm
              title="Delete this goal?"
              description={children.data?.length ? `${children.data.length} aligned goal(s) keep existing without a parent.` : 'Key results and shares are deleted too.'}
              okText="Delete"
              okButtonProps={{ danger: true, loading: del.isPending }}
              onConfirm={remove}
            >
              <Button danger icon={<DeleteOutlined />}>
                Delete
              </Button>
            </Popconfirm>
          </Space>
        )}
      </Card>

      <Row gutter={[16, 16]}>
        <Col xs={24} xl={16}>
          <Space orientation="vertical" size={16} style={{ width: '100%' }}>
            <KeyResults goal={g} />
            {g.description && (
              <Card className="k-card" title="Why it matters">
                <Typography.Paragraph style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{g.description}</Typography.Paragraph>
              </Card>
            )}
            <Card
              className="k-card"
              title={`Aligned goals${children.data?.length ? ` (${children.data.length})` : ''}`}
              styles={{ body: { padding: children.data?.length ? 0 : undefined } }}
            >
              {children.error ? (
                <QueryError error={children.error} onRetry={() => void children.refetch()} compact />
              ) : children.data?.length === 0 ? (
                <EmptyState title="Nothing aligned to this goal yet" description="Team and personal goals that contribute to it show up here." />
              ) : (
                <GoalTable goals={children.data ?? []} loading={children.isPending} />
              )}
            </Card>
          </Space>
        </Col>
        <Col xs={24} xl={8}>
          <Space orientation="vertical" size={16} style={{ width: '100%' }}>
            <Card className="k-card" title="Details">
              <Descriptions
                column={1}
                size="small"
                colon={false}
                className="k-desc"
                items={[
                  { key: 'owner', label: 'Owner', children: <GoalOwner goal={g} /> },
                  { key: 'period', label: 'Period', children: <span className="k-tabular">{g.period_start} – {g.period_end}</span> },
                  { key: 'access', label: 'Your access', children: ACCESS_LABEL[g.my_access] },
                  ...(g.created_by ? [{ key: 'creator', label: 'Created by', children: <CreatorLink id={g.created_by} /> }] : []),
                ]}
              />
            </Card>
            {g.visibility === 'shared' && <Shares goal={g} />}
            <Card className="k-card" title="History">
              <ChangeHistory
                subjectId={g.owner_person_id ?? g.owner_org_unit_id ?? ''}
                pages={history.data?.pages}
                isPending={history.isPending}
                error={history.error}
                onRetry={() => void history.refetch()}
                hasNextPage={history.hasNextPage}
                fetchNextPage={() => void history.fetchNextPage()}
                isFetchingNextPage={history.isFetchingNextPage}
              />
            </Card>
          </Space>
        </Col>
      </Row>
      <GoalDialog target={dialog} onClose={() => setDialog(null)} />
    </div>
  );
}

function CreatorLink({ id }: { id: string }) {
  const names = usePeopleNames([id]);
  return <PersonLink id={id}>{names.data?.get(id) ?? '…'}</PersonLink>;
}

// ─── key results ─────────────────────────────────────────────────────────

const fmtValue = (v: number, unit: string | null) => `${fmtNumber(v)}${unit ? (unit === '%' ? ' %' : ` ${unit}`) : ''}`;

function KeyResults({ goal }: { goal: Goal }) {
  const krs = useKeyResults(goal.id);
  const save = useSaveKeyResult();
  const del = useDeleteKeyResult();
  const { message } = App.useApp();
  const [editing, setEditing] = useState<GoalKeyResult | 'new' | null>(null);

  const checkIn = async (k: GoalKeyResult, value: number | null) => {
    if (value == null || value === k.current_value) return;
    try {
      await save.mutateAsync({ id: k.id, goalId: goal.id, values: { current_value: value } });
    } catch (e) {
      message.error(e instanceof Error ? e.message : 'Could not save');
    }
  };

  return (
    <Card
      className="k-card"
      title="Key results"
      extra={
        goal.can_edit && (
          <Button size="small" icon={<PlusOutlined />} onClick={() => setEditing('new')}>
            Add
          </Button>
        )
      }
    >
      {krs.error ? (
        <QueryError error={krs.error} onRetry={() => void krs.refetch()} compact />
      ) : krs.isPending ? (
        <CardSkeleton rows={3} />
      ) : krs.data.length === 0 ? (
        <EmptyState title="No key results yet" description="Add measurable outcomes so progress can be tracked." />
      ) : (
        <div className="k-rows">
          {krs.data.map((k) => (
            <div key={k.id} className="k-row-item">
              <div className="k-kr">
                <div className="k-kr-title">{k.title}</div>
                <div className="k-kr-row">
                  <GoalProgress progress={k.progress} width={200} />
                  {goal.can_edit ? (
                    <span className="k-inline-gap">
                      <InputNumber
                        size="small"
                        defaultValue={k.current_value}
                        key={`${k.id}:${k.current_value}`}
                        onBlur={(e) => void checkIn(k, e.target.value === '' ? null : Number(e.target.value))}
                        onPressEnter={(e) => void checkIn(k, Number((e.target as HTMLInputElement).value))}
                        style={{ width: 100 }}
                        aria-label={`Current value of ${k.title}`}
                      />
                      <span className="k-muted k-tabular">
                        of {fmtValue(k.target_value, k.unit)} (from {fmtNumber(k.start_value)})
                      </span>
                    </span>
                  ) : (
                    <span className="k-muted k-tabular">
                      {fmtValue(k.current_value, k.unit)} of {fmtValue(k.target_value, k.unit)} (from {fmtNumber(k.start_value)})
                    </span>
                  )}
                </div>
              </div>
              {goal.can_edit && (
                <span className="k-row-actions">
                  <Button type="text" size="small" icon={<EditOutlined />} onClick={() => setEditing(k)} aria-label="Edit key result" />
                  <Popconfirm title="Delete this key result?" okText="Delete" okButtonProps={{ danger: true }} onConfirm={() => del.mutateAsync(k.id)}>
                    <Button type="text" size="small" danger icon={<DeleteOutlined />} aria-label="Delete key result" />
                  </Popconfirm>
                </span>
              )}
            </div>
          ))}
        </div>
      )}
      <KeyResultDialog
        goalId={goal.id}
        target={editing}
        nextSort={(krs.data?.length ?? 0) + 1}
        onClose={() => setEditing(null)}
      />
    </Card>
  );
}

function KeyResultDialog({ goalId, target, nextSort, onClose }: { goalId: string; target: GoalKeyResult | 'new' | null; nextSort: number; onClose: () => void }) {
  const save = useSaveKeyResult();
  const [form] = Form.useForm<KeyResultInput>();
  const k = target && target !== 'new' ? target : null;
  const submit = async (v: KeyResultInput) => {
    await save.mutateAsync({
      id: k?.id,
      goalId,
      sortOrder: nextSort,
      values: { ...v, title: v.title.trim(), unit: v.unit?.trim() || null, ...(k ? {} : { current_value: v.current_value ?? v.start_value }) },
    });
    onClose();
  };
  return (
    <Modal open={Boolean(target)} onCancel={onClose} destroyOnHidden title={k ? 'Edit key result' : 'New key result'} okText="Save" confirmLoading={save.isPending} onOk={() => form.submit()}>
      <Form<KeyResultInput>
        form={form}
        layout="vertical"
        requiredMark={false}
        onFinish={submit}
        initialValues={k ?? { start_value: 0 }}
        preserve={false}
      >
        <Form.Item name="title" label="Key result" rules={[{ required: true, whitespace: true }]}>
          <Input autoFocus maxLength={200} />
        </Form.Item>
        <Space wrap>
          <Form.Item name="start_value" label="Start" rules={[{ required: true }]}>
            <InputNumber style={{ width: 110 }} />
          </Form.Item>
          <Form.Item
            name="target_value"
            label="Target"
            dependencies={['start_value']}
            rules={[
              { required: true },
              ({ getFieldValue }) => ({ validator: (_, v) => (v !== getFieldValue('start_value') ? Promise.resolve() : Promise.reject(new Error('Must differ from start'))) }),
            ]}
          >
            <InputNumber style={{ width: 110 }} />
          </Form.Item>
          {k && (
            <Form.Item name="current_value" label="Current">
              <InputNumber style={{ width: 110 }} />
            </Form.Item>
          )}
          <Form.Item name="unit" label="Unit">
            <Input placeholder="%, EUR, …" style={{ width: 110 }} />
          </Form.Item>
        </Space>
        {save.error && <Typography.Text type="danger">{save.error.message}</Typography.Text>}
      </Form>
    </Modal>
  );
}

// ─── shares ──────────────────────────────────────────────────────────────

function Shares({ goal }: { goal: Goal }) {
  const shares = useGoalShares(goal.id);
  const share = useShareGoal();
  const { message } = App.useApp();
  const [adding, setAdding] = useState<string | undefined>();
  const add = async () => {
    if (!adding) return;
    try {
      await share.mutateAsync({ goalId: goal.id, personId: adding, share: true });
      setAdding(undefined);
    } catch (e) {
      message.error(e instanceof Error ? e.message : 'Could not share');
    }
  };
  return (
    <Card className="k-card" title="Shared with">
      <p className="k-muted" style={{ marginTop: 0 }}>
        Besides the owner, their manager and HR.
      </p>
      {shares.data?.length ? (
        <div className="k-rows">
          {shares.data.map((s) => (
            <div key={s.person_id} className="k-row-item">
              <span className="k-inline-gap">
                <PersonAvatar name={s.person_name} size={20} />
                <PersonLink id={s.person_id}>{s.person_name}</PersonLink>
              </span>
              {goal.can_edit && (
                <Button type="text" size="small" onClick={() => share.mutate({ goalId: goal.id, personId: s.person_id, share: false })}>
                  Remove
                </Button>
              )}
            </div>
          ))}
        </div>
      ) : (
        !shares.isPending && <span className="k-muted">Nobody else yet.</span>
      )}
      {goal.can_edit && (
        <Space.Compact block style={{ marginTop: 12 }}>
          <PersonSelect value={adding} onChange={setAdding} placeholder="Share with…" />
          <Button icon={<UserAddOutlined />} onClick={add} disabled={!adding} loading={share.isPending}>
            Share
          </Button>
        </Space.Compact>
      )}
    </Card>
  );
}
