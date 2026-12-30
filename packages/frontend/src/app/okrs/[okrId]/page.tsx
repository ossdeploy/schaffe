import { DeleteOutlined, EditOutlined, PlusOutlined, RightOutlined, UserAddOutlined } from '@ant-design/icons';
import { Link, useNavigate } from '@tanstack/react-router';
import { App, Button, Card, Col, Descriptions, Form, Input, InputNumber, Modal, Popconfirm, Row, Select, Space, Typography } from 'antd';
import { useState } from 'react';
import { OKR_CONFIDENCES, type Okr, type OkrKeyResult, type OkrConfidence } from '@schaffe/shared';
import { useOkrHistory } from '@/api/changeLog';
import {
  useDeleteOkr,
  useDeleteKeyResult,
  useOkr,
  useOkrChildren,
  useOkrShares,
  useKeyResults,
  usePatchOkr,
  useSaveKeyResult,
  useShareOkr,
  type KeyResultInput,
} from '@/api/okrs';
import { usePeopleNames } from '@/api/people';
import { ConfidenceTag, OkrOwner, OkrProgress, OkrStatusTag, VisibilityTag } from '@/components/okrs/OkrBits';
import { OkrDialog, type OkrDialogTarget } from '@/components/okrs/OkrDialog';
import { OkrTable } from '@/components/okrs/OkrTable';
import { PersonSelect } from '@/components/growth/PersonSelect';
import { ChangeHistory } from '@/components/history/ChangeHistory';
import { PersonLink } from '@/components/ui/links';
import { PersonAvatar } from '@/components/ui/PersonAvatar';
import { CardSkeleton, EmptyState, NotFound, QueryError } from '@/components/ui/states';
import { fmtNumber } from '@/lib/format';
import { ACCESS_LABEL, periodFrom, periodLabel } from '@/lib/okrs';
import { okrRoute } from '@/router';
import { tr } from '@/lib/i18n';

export default function OkrPage() {
  const { okrId } = okrRoute.useParams();
  const okr = useOkr(okrId);
  if (okr.isPending) return <div className="k-page"><CardSkeleton rows={8} /></div>;
  if (okr.error) return <div className="k-page"><QueryError error={okr.error} onRetry={() => void okr.refetch()} /></div>;
  if (!okr.data) return <NotFound what="OKR" />;
  return <OkrView g={okr.data} />;
}

function OkrView({ g }: { g: Okr }) {
  const { message } = App.useApp();
  const navigate = useNavigate();
  const children = useOkrChildren(g.id);
  const history = useOkrHistory(g.id, { person: g.owner_person_id, unit: g.owner_org_unit_id });
  const del = useDeleteOkr();
  const [dialog, setDialog] = useState<OkrDialogTarget | null>(null);
  const period = periodFrom(g.period, g.period_start);
  const childPeriod = g.period === 'year' ? periodFrom('quarter', g.period_start) : g.period === 'quarter' ? periodFrom('month', g.period_start) : period;

  const remove = async () => {
    await del.mutateAsync(g.id);
    message.success(tr('OKR deleted'));
    void navigate({ to: '/okrs', search: { period: period.key } });
  };

  return (
    <div className="k-page">
      <div className="k-breadcrumb">
        <Link to="/okrs" search={{ period: period.key }} className="k-link-muted">
          {tr('OKRs · {period}', { period: periodLabel(g.period, g.period_start) })}
        </Link>
        {g.parent_id && g.parent_title && (
          <span className="k-breadcrumb-part">
            <RightOutlined className="k-breadcrumb-sep" />
            <Link to="/okrs/$okrId" params={{ okrId: g.parent_id }} className="k-link-muted">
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
              <span className="k-mono">{g.key}</span>
              <span className="k-dot-sep">·</span>
              <OkrOwner okr={g} />
              <span className="k-dot-sep">·</span>
              <span>{periodLabel(g.period, g.period_start)}</span>
              <VisibilityTag visibility={g.visibility} />
              <OkrStatusTag status={g.status} />
            </div>
          </div>
          <div className="k-goal-progress">
            <OkrProgress progress={g.progress} status={g.status} width={220} />
            <div style={{ marginTop: 10 }}>
              <Confidence okr={g} />
            </div>
          </div>
        </div>
        {g.can_edit && (
          <Space wrap style={{ marginTop: 16 }}>
            <Button icon={<EditOutlined />} onClick={() => setDialog({ okr: g })}>
              {tr('Edit')}
            </Button>
            <Button icon={<PlusOutlined />} onClick={() => setDialog({ parent: g, period: childPeriod, owner: undefined })}>
              {tr('Add aligned OKR')}
            </Button>
            <Popconfirm
              title={tr('Delete this OKR?')}
              description={children.data?.length ? tr('{count} aligned OKR(s) keep existing without a parent.', { count: children.data.length }) : tr('Key results and shares are deleted too.')}
              okText={tr('Delete')}
              okButtonProps={{ danger: true, loading: del.isPending }}
              onConfirm={remove}
            >
              <Button danger icon={<DeleteOutlined />}>
                {tr('Delete')}
              </Button>
            </Popconfirm>
          </Space>
        )}
      </Card>

      <Row gutter={[16, 16]}>
        <Col xs={24} xl={16}>
          <Space orientation="vertical" size={16} style={{ width: '100%' }}>
            <KeyResults okr={g} />
            {g.description && (
              <Card className="k-card" title={tr('Why it matters')}>
                <Typography.Paragraph style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{g.description}</Typography.Paragraph>
              </Card>
            )}
            <Card
              className="k-card"
              title={tr('Aligned OKRs{what}', { what: children.data?.length ? ` (${children.data.length})` : '' })}
              styles={{ body: { padding: children.data?.length ? 0 : undefined } }}
            >
              {children.error ? (
                <QueryError error={children.error} onRetry={() => void children.refetch()} compact />
              ) : children.data?.length === 0 ? (
                <EmptyState title={tr('Nothing aligned to this OKR yet')} description={tr('Team and personal OKRs that contribute to it show up here.')} />
              ) : (
                <OkrTable okrs={children.data ?? []} loading={children.isPending} />
              )}
            </Card>
          </Space>
        </Col>
        <Col xs={24} xl={8}>
          <Space orientation="vertical" size={16} style={{ width: '100%' }}>
            <Card className="k-card" title={tr('Details')}>
              <Descriptions
                column={1}
                size="small"
                colon={false}
                className="k-desc"
                items={[
                  { key: 'owner', label: tr('Owner'), children: <OkrOwner okr={g} /> },
                  { key: 'period', label: tr('Period'), children: <span className="k-tabular">{g.period_start} – {g.period_end}</span> },
                  { key: 'access', label: tr('Your access'), children: ACCESS_LABEL[g.my_access] },
                  ...(g.created_by ? [{ key: 'creator', label: tr('Created by'), children: <CreatorLink id={g.created_by} /> }] : []),
                ]}
              />
            </Card>
            {g.visibility === 'shared' && <Shares okr={g} />}
            <Card className="k-card" title={tr('History')}>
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
      <OkrDialog target={dialog} onClose={() => setDialog(null)} />
    </div>
  );
}

function Confidence({ okr }: { okr: Okr }) {
  const patch = usePatchOkr();
  const { message } = App.useApp();
  if (!okr.can_edit) return <ConfidenceTag confidence={okr.confidence} />;
  return (
    <Select<OkrConfidence>
      allowClear
      aria-label={tr('Confidence')}
      placeholder={tr('Rate your confidence')}
      value={okr.confidence ?? undefined}
      loading={patch.isPending}
      onChange={(v?: OkrConfidence) => patch.mutate({ id: okr.id, patch: { confidence: v ?? null } }, { onError: (e) => message.error(e.message) })}
      options={OKR_CONFIDENCES.map((c) => ({ value: c, label: <ConfidenceTag confidence={c} /> }))}
      style={{ width: 220 }}
    />
  );
}

function CreatorLink({ id }: { id: string }) {
  const names = usePeopleNames([id]);
  return <PersonLink id={id}>{names.data?.get(id) ?? '…'}</PersonLink>;
}

// ─── key results ─────────────────────────────────────────────────────────

const fmtValue = (v: number, unit: string | null) => `${fmtNumber(v)}${unit ? (unit === '%' ? ' %' : ` ${unit}`) : ''}`;

function KeyResults({ okr }: { okr: Okr }) {
  const krs = useKeyResults(okr.id);
  const save = useSaveKeyResult();
  const del = useDeleteKeyResult();
  const { message } = App.useApp();
  const [editing, setEditing] = useState<OkrKeyResult | 'new' | null>(null);

  const checkIn = async (k: OkrKeyResult, value: number | null) => {
    if (value == null || value === k.current_value) return;
    try {
      await save.mutateAsync({ id: k.id, okrId: okr.id, values: { current_value: value } });
    } catch (e) {
      message.error(e instanceof Error ? e.message : tr('Could not save'));
    }
  };

  return (
    <Card
      className="k-card"
      title={tr('Key results')}
      extra={
        okr.can_edit && (
          <Button size="small" icon={<PlusOutlined />} onClick={() => setEditing('new')}>
            {tr('Add')}
          </Button>
        )
      }
    >
      {krs.error ? (
        <QueryError error={krs.error} onRetry={() => void krs.refetch()} compact />
      ) : krs.isPending ? (
        <CardSkeleton rows={3} />
      ) : krs.data.length === 0 ? (
        <EmptyState title={tr('No key results yet')} description={tr('Add measurable outcomes so progress can be tracked.')} />
      ) : (
        <div className="k-rows">
          {krs.data.map((k) => (
            <div key={k.id} className="k-row-item">
              <div className="k-kr">
                <div className="k-kr-title">{k.title}</div>
                <div className="k-kr-row">
                  <OkrProgress progress={k.progress} width={200} />
                  {okr.can_edit ? (
                    <span className="k-inline-gap">
                      <InputNumber
                        size="small"
                        defaultValue={k.current_value}
                        key={`${k.id}:${k.current_value}`}
                        onBlur={(e) => void checkIn(k, e.target.value === '' ? null : Number(e.target.value))}
                        onPressEnter={(e) => void checkIn(k, Number((e.target as HTMLInputElement).value))}
                        style={{ width: 100 }}
                        aria-label={tr('Current value of {title}', { title: k.title })}
                      />
                      <span className="k-muted k-tabular">
                        {tr('of {target_value} (from {start_value})', { target_value: fmtValue(k.target_value, k.unit), start_value: fmtNumber(k.start_value) })}
                      </span>
                    </span>
                  ) : (
                    <span className="k-muted k-tabular">
                      {tr('{current_value} of {target_value} (from {start_value})', { current_value: fmtValue(k.current_value, k.unit), target_value: fmtValue(k.target_value, k.unit), start_value: fmtNumber(k.start_value) })}
                    </span>
                  )}
                </div>
              </div>
              {okr.can_edit && (
                <span className="k-row-actions">
                  <Button type="text" size="small" icon={<EditOutlined />} onClick={() => setEditing(k)} aria-label={tr('Edit key result')} />
                  <Popconfirm title={tr('Delete this key result?')} okText={tr('Delete')} okButtonProps={{ danger: true }} onConfirm={() => del.mutateAsync(k.id)}>
                    <Button type="text" size="small" danger icon={<DeleteOutlined />} aria-label={tr('Delete key result')} />
                  </Popconfirm>
                </span>
              )}
            </div>
          ))}
        </div>
      )}
      <KeyResultDialog
        okrId={okr.id}
        target={editing}
        nextSort={(krs.data?.length ?? 0) + 1}
        onClose={() => setEditing(null)}
      />
    </Card>
  );
}

function KeyResultDialog({ okrId, target, nextSort, onClose }: { okrId: string; target: OkrKeyResult | 'new' | null; nextSort: number; onClose: () => void }) {
  const save = useSaveKeyResult();
  const [form] = Form.useForm<KeyResultInput>();
  const k = target && target !== 'new' ? target : null;
  const submit = async (v: KeyResultInput) => {
    await save.mutateAsync({
      id: k?.id,
      okrId,
      sortOrder: nextSort,
      values: { ...v, title: v.title.trim(), unit: v.unit?.trim() || null, ...(k ? {} : { current_value: v.current_value ?? v.start_value }) },
    });
    onClose();
  };
  return (
    <Modal open={Boolean(target)} onCancel={onClose} destroyOnHidden title={k ? tr('Edit key result') : tr('New key result')} okText={tr('Save')} confirmLoading={save.isPending} onOk={() => form.submit()}>
      <Form<KeyResultInput>
        form={form}
        layout="vertical"
        requiredMark={false}
        onFinish={submit}
        initialValues={k ?? { start_value: 0 }}
        preserve={false}
      >
        <Form.Item name="title" label={tr('Key result')} rules={[{ required: true, whitespace: true }]}>
          <Input autoFocus maxLength={200} />
        </Form.Item>
        <Space wrap>
          <Form.Item name="start_value" label={tr('Start')} rules={[{ required: true }]}>
            <InputNumber style={{ width: 110 }} />
          </Form.Item>
          <Form.Item
            name="target_value"
            label={tr('Target')}
            dependencies={['start_value']}
            rules={[
              { required: true },
              ({ getFieldValue }) => ({ validator: (_, v) => (v !== getFieldValue('start_value') ? Promise.resolve() : Promise.reject(new Error(tr('Must differ from start')))) }),
            ]}
          >
            <InputNumber style={{ width: 110 }} />
          </Form.Item>
          {k && (
            <Form.Item name="current_value" label={tr('Current')}>
              <InputNumber style={{ width: 110 }} />
            </Form.Item>
          )}
          <Form.Item name="unit" label={tr('Unit')}>
            <Input placeholder={tr('%, EUR, …')} style={{ width: 110 }} />
          </Form.Item>
        </Space>
        {save.error && <Typography.Text type="danger">{save.error.message}</Typography.Text>}
      </Form>
    </Modal>
  );
}

// ─── shares ──────────────────────────────────────────────────────────────

function Shares({ okr }: { okr: Okr }) {
  const shares = useOkrShares(okr.id);
  const share = useShareOkr();
  const { message } = App.useApp();
  const [adding, setAdding] = useState<string | undefined>();
  const add = async () => {
    if (!adding) return;
    try {
      await share.mutateAsync({ okrId: okr.id, personId: adding, share: true });
      setAdding(undefined);
    } catch (e) {
      message.error(e instanceof Error ? e.message : tr('Could not share'));
    }
  };
  return (
    <Card className="k-card" title={tr('Shared with')}>
      <p className="k-muted" style={{ marginTop: 0 }}>
        {tr('Besides the owner, their manager and HR.')}
      </p>
      {shares.data?.length ? (
        <div className="k-rows">
          {shares.data.map((s) => (
            <div key={s.person_id} className="k-row-item">
              <span className="k-inline-gap">
                <PersonAvatar name={s.person_name} size={20} />
                <PersonLink id={s.person_id}>{s.person_name}</PersonLink>
              </span>
              {okr.can_edit && (
                <Button type="text" size="small" onClick={() => share.mutate({ okrId: okr.id, personId: s.person_id, share: false })}>
                  {tr('Remove')}
                </Button>
              )}
            </div>
          ))}
        </div>
      ) : (
        !shares.isPending && <span className="k-muted">{tr('Nobody else yet.')}</span>
      )}
      {okr.can_edit && (
        <Space.Compact block style={{ marginTop: 12 }}>
          <PersonSelect value={adding} onChange={setAdding} placeholder={tr('Share with…')} />
          <Button icon={<UserAddOutlined />} onClick={add} disabled={!adding} loading={share.isPending}>
            {tr('Share')}
          </Button>
        </Space.Compact>
      )}
    </Card>
  );
}
