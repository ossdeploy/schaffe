/** Create / edit a position. Leads edit drafts; status and job boards are HR's. */
import { useNavigate } from '@tanstack/react-router';
import { Alert, App, Button, Checkbox, DatePicker, Form, Input, Modal, Select } from 'antd';
import dayjs from 'dayjs';
import { useState } from 'react';
import { JOB_BOARDS, MIN_POSTING_DESCRIPTION, POSITION_STATUSES, WORKER_TYPES, type JobBoard, type Position, type PositionStatus, type WorkerType } from '@schaffe/shared';
import { useMe } from '@/api/auth';
import { usePositionRights, useSavePosition } from '@/api/positions';
import { PersonSelect } from '@/components/growth/PersonSelect';
import { OrgUnitTreeSelect } from '@/components/org/OrgUnitTreeSelect';
import { WORKER_TYPE_META } from '@/lib/colors';
import { JOB_BOARD_LABEL, POSITION_STATUS_META } from '@/lib/positions';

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
  boards: JobBoard[];
  job_url?: string;
  contact_email?: string;
}

/** `target`: a position to edit, `'new'`, or null (closed). */
export function PositionDialog({ target, onClose }: { target: Position | 'new' | null; onClose: () => void }) {
  return (
    <Modal open={Boolean(target)} onCancel={onClose} footer={null} destroyOnHidden width={620} title={target === 'new' ? 'New position' : 'Edit position'}>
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
  const publishing = (Form.useWatch('boards', form) ?? p?.boards ?? []).length > 0;
  const forBoards = { required: publishing, whitespace: true, message: 'Job boards require this' };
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
                boards: v.boards,
                job_url: text(v.job_url),
                contact_email: text(v.contact_email),
              }
            : {}),
        },
      });
      message.success(p ? 'Position saved' : 'Position created');
      onClose();
      if (!p) void navigate({ to: '/positions/$positionId', params: { positionId: saved.id } });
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
        boards: p?.boards ?? [],
        job_url: p?.job_url ?? undefined,
        contact_email: p?.contact_email ?? undefined,
      }}
    >
      {!isHr && <Alert type="info" showIcon style={{ marginBottom: 16 }} title="You propose a draft for a unit you lead. HR opens it and publishes it on job boards." />}
      <Form.Item name="title" label="Job title" rules={[{ required: true, whitespace: true, message: 'Which job?' }]}>
        <Input maxLength={200} autoFocus />
      </Form.Item>
      <Form.Item name="org_unit_id" label="Org unit" rules={[{ required: true, message: 'Pick the unit' }]}>
        <OrgUnitTreeSelect onChange={(id) => form.setFieldValue('org_unit_id', id)} style={{ width: '100%' }} />
      </Form.Item>
      <Form.Item name="hiring_manager_id" label="Hiring manager">
        <PersonSelect initial={manager} />
      </Form.Item>
      <div className="k-form-row">
        <Form.Item name="worker_type" label="Type">
          <Select style={{ width: 160 }} options={WORKER_TYPES.map((t) => ({ value: t, label: WORKER_TYPE_META[t].label }))} />
        </Form.Item>
        <Form.Item name="location" label="Location" rules={[forBoards]}>
          <Input placeholder="City or Remote" maxLength={100} style={{ width: 150 }} />
        </Form.Item>
        <Form.Item name="country_code" label="Country" rules={[forBoards, { pattern: /^[A-Za-z]{2}$/, message: 'Two letters, e.g. DE' }]}>
          <Input placeholder="DE" maxLength={2} style={{ width: 80 }} />
        </Form.Item>
        <Form.Item name="target_start_date" label="Target start">
          <DatePicker format="YYYY-MM-DD" />
        </Form.Item>
      </div>
      <Form.Item
        name="description"
        label="Description"
        rules={[
          {
            validator: (_, v?: string) =>
              !publishing || (v?.trim().length ?? 0) >= MIN_POSTING_DESCRIPTION
                ? Promise.resolve()
                : Promise.reject(new Error(`Job boards require at least ${MIN_POSTING_DESCRIPTION} characters`)),
          },
        ]}
      >
        <Input.TextArea autoSize={{ minRows: 4, maxRows: 12 }} placeholder="Tasks, requirements, what you offer (Markdown)" />
      </Form.Item>

      {isHr && (
        <>
          <div className="k-form-row">
            <Form.Item name="status" label="Status">
              <Select style={{ width: 160 }} options={POSITION_STATUSES.map((s) => ({ value: s, label: POSITION_STATUS_META[s].label }))} />
            </Form.Item>
            {status === 'filled' && (
              <Form.Item name="filled_by_person_id" label="Filled by" style={{ flex: 1, minWidth: 220 }}>
                <PersonSelect initial={p?.filled_by_person_id ? { id: p.filled_by_person_id, name: p.filled_by_name ?? '' } : null} />
              </Form.Item>
            )}
          </div>
          <Form.Item name="boards" label="Publish on" extra="Listed in the public feed of the board while the position is open.">
            <Checkbox.Group options={JOB_BOARDS.map((b) => ({ value: b, label: JOB_BOARD_LABEL[b] }))} />
          </Form.Item>
          <Form.Item name="job_url" label="Public job page" rules={[forBoards, { pattern: /^https:\/\/\S+$/, message: 'Must start with https://' }]} extra="Where candidates read about the job and apply. LinkedIn asks for https://www.">
            <Input placeholder="https://www.company.com/jobs/…" />
          </Form.Item>
          <Form.Item name="contact_email" label="Contact e-mail" rules={[forBoards, { type: 'email' }]} extra="Published in the feed; the boards verify the employer with it.">
            <Input type="email" placeholder="jobs@company.com" />
          </Form.Item>
        </>
      )}

      {error && <Alert type="error" showIcon title={error} style={{ marginBottom: 16 }} />}
      <div className="k-modal-foot">
        <span style={{ flex: 1 }} />
        <Button onClick={onClose}>Cancel</Button>
        <Button type="primary" htmlType="submit" loading={save.isPending}>
          {p ? 'Save' : 'Create position'}
        </Button>
      </div>
    </Form>
  );
}
