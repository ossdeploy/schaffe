/** HR: add and remove org units, today or ahead of time. */
import { ORG_UNIT_KINDS, type OrgUnit, type OrgUnitKind } from '@schaffe/shared';
import { Alert, App, DatePicker, Form, Input, Modal, Select } from 'antd';
import dayjs from 'dayjs';
import { useState } from 'react';
import { ApiError } from '@/api/client';
import { useAddOrgUnit, useRemoveOrgUnit } from '@/api/orgUnits';
import { KIND_META } from '@/lib/colors';
import { fmtDate, isoDate } from '@/lib/format';
import { OrgUnitTreeSelect } from './OrgUnitTreeSelect';

interface AddValues {
  name: string;
  kind: OrgUnitKind;
  parent_id?: string;
  code: string;
  valid_from: dayjs.Dayjs;
  purpose?: string;
  cost_center?: string;
}

export function AddOrgUnitDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [form] = Form.useForm<AddValues>();
  const add = useAddOrgUnit();
  const { message } = App.useApp();
  const save = (v: AddValues) =>
    add.mutate(
      { ...v, valid_from: v.valid_from.format('YYYY-MM-DD') },
      {
        onSuccess: () => {
          void message.success(v.valid_from.isAfter(dayjs(), 'day') ? `${v.name} is planned from ${fmtDate(v.valid_from.format('YYYY-MM-DD'))}` : `${v.name} added`);
          onClose();
        },
        onError: (e) => void message.error(e instanceof ApiError && e.status === 409 ? `The code ${v.code} is already in use` : e.message),
      },
    );
  return (
    <Modal open={open} title="New org unit" okText="Add" onCancel={onClose} onOk={form.submit} okButtonProps={{ loading: add.isPending }} destroyOnHidden>
      <Form form={form} layout="vertical" requiredMark="optional" preserve={false} onFinish={save} initialValues={{ kind: 'team', valid_from: dayjs() }}>
        <Form.Item name="name" label="Name" rules={[{ required: true, whitespace: true, message: 'Enter a name' }]}>
          <Input maxLength={200} />
        </Form.Item>
        <Form.Item name="kind" label="Kind" rules={[{ required: true }]}>
          <Select options={ORG_UNIT_KINDS.map((k) => ({ value: k, label: KIND_META[k].label }))} />
        </Form.Item>
        <Form.Item name="parent_id" label="Belongs to" extra="Leave empty for a top-level unit.">
          <OrgUnitTreeSelect />
        </Form.Item>
        <Form.Item
          name="code"
          label="Code"
          normalize={(v: string) => v.toUpperCase()}
          rules={[{ required: true, pattern: /^[A-Z0-9][A-Z0-9-]*$/, message: 'Letters, digits and hyphens, e.g. ENG-WEB' }]}
        >
          <Input maxLength={50} />
        </Form.Item>
        <Form.Item name="valid_from" label="Exists from" rules={[{ required: true, message: 'Pick a day' }]} extra="Until then, only HR sees the unit.">
          <DatePicker allowClear={false} minDate={dayjs()} />
        </Form.Item>
        <Form.Item name="purpose" label="Purpose">
          <Input.TextArea autoSize={{ minRows: 2, maxRows: 8 }} placeholder="Why does the unit exist? What is it responsible for?" />
        </Form.Item>
        <Form.Item name="cost_center" label="Cost center">
          <Input />
        </Form.Item>
      </Form>
    </Modal>
  );
}

/** Mount it with the unit to remove. */
export function RemoveOrgUnitDialog({ unit, onClose, onRemoved }: { unit: OrgUnit; onClose: () => void; onRemoved?: () => void }) {
  const [on, setOn] = useState(dayjs());
  const remove = useRemoveOrgUnit();
  const { message } = App.useApp();
  const save = () =>
    remove.mutate(
      { unit_id: unit.id, effective_on: on.format('YYYY-MM-DD') },
      {
        onSuccess: (lastDay) => {
          const planned = lastDay !== null && lastDay >= isoDate();
          void message.success(planned ? `${unit.name} ends after ${fmtDate(lastDay)}` : `${unit.name} removed`);
          onClose();
          if (!planned) onRemoved?.();
        },
      },
    );
  return (
    <Modal open title={`Remove ${unit.name}?`} okText="Remove" okButtonProps={{ danger: true, loading: remove.isPending }} onOk={save} onCancel={onClose}>
      <Form layout="vertical">
        <Form.Item label="Gone from" htmlFor="remove-unit-on">
          <DatePicker id="remove-unit-on" allowClear={false} minDate={dayjs()} value={on} onChange={(d) => d && setOn(d)} />
        </Form.Item>
      </Form>
      <p className="k-muted">Past members, OKRs and trainings of the unit are kept. Its sub-units, members and positions to fill must be moved first.</p>
      {remove.error && <Alert type="error" showIcon title={remove.error.message} />}
    </Modal>
  );
}
