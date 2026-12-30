/** Create / edit a position. Leads edit drafts; status, ads and the career page are HR's. */
import { useNavigate } from '@tanstack/react-router';
import { DeleteOutlined, PlusOutlined } from '@ant-design/icons';
import { Alert, App, AutoComplete, Button, DatePicker, Form, Input, Modal, Radio, Select } from 'antd';
import dayjs from 'dayjs';
import { useState } from 'react';
import { POSITION_STATUSES, WORKER_TYPES, type Position, type PositionStatus, type WorkerType } from '@schaffe/shared';
import { useMe } from '@/api/auth';
import { usePositionRights, useSavePosition } from '@/api/positions';
import { PersonSelect } from '@/components/growth/PersonSelect';
import { OrgUnitTreeSelect } from '@/components/org/OrgUnitTreeSelect';
import { WORKER_TYPE_META } from '@/lib/colors';
import { ANNOUNCED, JOB_BOARDS, POSITION_STATUS_META } from '@/lib/positions';
import { tr } from '@/lib/i18n';

interface Values {
  title: string;
  org_unit_id: string;
  hiring_manager_id?: string;
  worker_type: WorkerType;
  location?: string;
  country_code?: string;
  target_start_date?: dayjs.Dayjs | null;
  description?: string;
  status: PositionStatus;
  filled_by_person_id?: string;
  external: boolean;
  ads: { board: string; url?: string }[];
  job_url?: string;
  contact_email?: string;
}

/** `target`: a position to edit, `'new'`, or null (closed). */
export function PositionDialog({ target, onClose }: { target: Position | 'new' | null; onClose: () => void }) {
  return (
    <Modal open={Boolean(target)} onCancel={onClose} footer={null} destroyOnHidden width={620} title={target === 'new' ? tr('New position') : tr('Edit position')}>
      {target && <PositionForm position={target === 'new' ? null : target} onClose={onClose} />}
    </Modal>
  );
}

const text = (v: string | undefined) => v?.trim() || null;

function PositionForm({ position: p, onClose }: { position: Position | null; onClose: () => void }) {
  const { message } = App.useApp();
  const navigate = useNavigate();
  const me = useMe().data;
  const { isHr } = usePositionRights();
  const save = useSavePosition();
  const [form] = Form.useForm<Values>();
  const [error, setError] = useState<string | null>(null);
  const status = Form.useWatch('status', form) ?? p?.status ?? 'draft';
  const external = Form.useWatch('external', form) ?? p?.external ?? false;
  const forOutsiders = { required: external, whitespace: true, message: tr('The career page needs this') };
  const manager = p?.hiring_manager_id ? { id: p.hiring_manager_id, name: p.hiring_manager_name ?? '' } : !p && !isHr && me?.personId ? { id: me.personId, name: me.name } : null;

  const submit = async (v: Values) => {
    setError(null);
    try {
      const saved = await save.mutateAsync({
        id: p?.id,
        values: {
          title: v.title.trim(),
          org_unit_id: v.org_unit_id,
          hiring_manager_id: v.hiring_manager_id ?? null,
          worker_type: v.worker_type,
          location: text(v.location),
          country_code: text(v.country_code)?.toUpperCase() ?? null,
          target_start_date: v.target_start_date?.format('YYYY-MM-DD') ?? null,
          description: text(v.description),
          ...(isHr
            ? {
                status: v.status,
                filled_by_person_id: v.status === 'filled' ? (v.filled_by_person_id ?? null) : null,
                external: v.external,
                ads: v.ads.map((a) => ({ board: a.board.trim(), url: text(a.url) })),
                job_url: text(v.job_url),
                contact_email: text(v.contact_email),
              }
            : {}),
        },
      });
      message.success(p ? tr('Position saved') : tr('Position created'));
      onClose();
      if (!p) void navigate({ to: '/positions/$positionId', params: { positionId: saved.id } });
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
        title: p?.title,
        org_unit_id: p?.org_unit_id,
        hiring_manager_id: manager?.id,
        worker_type: p?.worker_type ?? 'employee',
        location: p?.location ?? undefined,
        country_code: p?.country_code ?? undefined,
        target_start_date: p?.target_start_date ? dayjs(p.target_start_date) : null,
        description: p?.description ?? undefined,
        status: p?.status ?? 'draft',
        filled_by_person_id: p?.filled_by_person_id ?? undefined,
        external: p?.external ?? false,
        ads: p?.ads.map((a) => ({ board: a.board, url: a.url ?? undefined })) ?? [],
        job_url: p?.job_url ?? undefined,
        contact_email: p?.contact_email ?? undefined,
      }}
    >
      {!isHr && <Alert type="info" showIcon style={{ marginBottom: 16 }} title={tr('You propose a draft for a unit you lead. HR opens and announces it.')} />}
      <Form.Item name="title" label={tr('Job title')} rules={[{ required: true, whitespace: true, message: tr('Which job?') }]}>
        <Input maxLength={200} autoFocus />
      </Form.Item>
      <Form.Item name="org_unit_id" label={tr('Org unit')} rules={[{ required: true, message: tr('Pick the unit') }]}>
        <OrgUnitTreeSelect onChange={(id) => form.setFieldValue('org_unit_id', id)} style={{ width: '100%' }} />
      </Form.Item>
      <Form.Item name="hiring_manager_id" label={tr('Hiring manager')}>
        <PersonSelect initial={manager} />
      </Form.Item>
      <div className="k-form-row">
        <Form.Item name="worker_type" label={tr('Type')}>
          <Select style={{ width: 160 }} options={WORKER_TYPES.map((t) => ({ value: t, label: WORKER_TYPE_META[t].label }))} />
        </Form.Item>
        <Form.Item name="location" label={tr('Location')} rules={[forOutsiders]}>
          <Input placeholder={tr('City or Remote')} maxLength={100} style={{ width: 150 }} />
        </Form.Item>
        <Form.Item name="country_code" label={tr('Country')} rules={[{ pattern: /^[A-Za-z]{2}$/, message: tr('Two letters, e.g. DE') }]}>
          <Input placeholder={tr('DE')} maxLength={2} style={{ width: 80 }} />
        </Form.Item>
        <Form.Item name="target_start_date" label={tr('Target start')}>
          <DatePicker format="YYYY-MM-DD" />
        </Form.Item>
      </div>
      <Form.Item
        name="description"
        label={tr('Description')}
        rules={[forOutsiders]}
      >
        <Input.TextArea autoSize={{ minRows: 4, maxRows: 12 }} placeholder={tr('Tasks, requirements, what you offer (Markdown)')} />
      </Form.Item>

      {isHr && (
        <>
          <div className="k-form-row">
            <Form.Item name="status" label={tr('Status')}>
              <Select style={{ width: 160 }} options={POSITION_STATUSES.map((s) => ({ value: s, label: POSITION_STATUS_META[s].label }))} />
            </Form.Item>
            {status === 'filled' && (
              <Form.Item name="filled_by_person_id" label={tr('Filled by')} style={{ flex: 1, minWidth: 220 }}>
                <PersonSelect initial={p?.filled_by_person_id ? { id: p.filled_by_person_id, name: p.filled_by_name ?? '' } : null} />
              </Form.Item>
            )}
          </div>
          <Form.Item name="external" label={tr('Announced')} extra={external ? tr('Everyone on the internet sees it on the career page while it is open, if the career page is switched on.') : tr('Only colleagues see it.')}>
            <Radio.Group options={[{ value: false, label: ANNOUNCED.internal }, { value: true, label: ANNOUNCED.external }]} />
          </Form.Item>
          <Form.Item name="job_url" label={tr('Link to apply')} rules={[{ pattern: /^https:\/\/\S+$/, message: tr('Must start with https://') }]}>
            <Input placeholder={tr('https://…')} />
          </Form.Item>
          <Form.Item
            name="contact_email"
            label={tr('E-mail for applications')}
            dependencies={['external', 'job_url']}
            rules={[
              { type: 'email', message: tr('Not an e-mail address') },
              ({ getFieldValue }) => ({ required: external && !text(getFieldValue('job_url') as string | undefined), message: tr('The career page needs a link or an e-mail address to apply') }),
            ]}
          >
            <Input type="email" placeholder={tr('jobs@company.com')} />
          </Form.Item>
          <Form.Item label={tr('Published on')} extra={tr('Job boards where you have placed an ad. You can add the link later.')}>
            <Form.List name="ads">
              {(fields, { add, remove }) => (
                <>
                  {fields.map(({ key, name }) => (
                    <div key={key} className="k-form-row" style={{ flexWrap: 'nowrap' }}>
                      <Form.Item
                        name={[name, 'board']}
                        style={{ width: 160 }}
                        rules={[
                          { required: true, whitespace: true, message: tr('Which board?') },
                          {
                            validator: (_, v?: string) =>
                              (form.getFieldValue('ads') as Partial<Values['ads'][number]>[]).filter((a) => v && a?.board?.trim().toLowerCase() === v.trim().toLowerCase()).length > 1
                                ? Promise.reject(new Error(tr('Already in the list')))
                                : Promise.resolve(),
                          },
                        ]}
                      >
                        <AutoComplete options={JOB_BOARDS.map((value) => ({ value }))} placeholder={tr('Job board')} aria-label={tr('Job board')} maxLength={60} />
                      </Form.Item>
                      <Form.Item name={[name, 'url']} style={{ flex: 1 }} rules={[{ pattern: /^https:\/\/\S+$/, message: tr('Must start with https://') }]}>
                        <Input placeholder={tr('Link to the ad, https://…')} aria-label={tr('Link to the ad')} />
                      </Form.Item>
                      <Button icon={<DeleteOutlined />} aria-label={tr('Remove ad')} onClick={() => remove(name)} />
                    </div>
                  ))}
                  <Button icon={<PlusOutlined />} onClick={() => add({})}>
                    {tr('Add job board')}
                  </Button>
                </>
              )}
            </Form.List>
          </Form.Item>
        </>
      )}

      {error && <Alert type="error" showIcon title={error} style={{ marginBottom: 16 }} />}
      <div className="k-modal-foot">
        <span style={{ flex: 1 }} />
        <Button onClick={onClose}>{tr('Cancel')}</Button>
        <Button type="primary" htmlType="submit" loading={save.isPending}>
          {p ? tr('Save') : tr('Create position')}
        </Button>
      </div>
    </Form>
  );
}
