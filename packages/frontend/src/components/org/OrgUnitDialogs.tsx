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
import { tr } from '@/lib/i18n';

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
          void message.success(v.valid_from.isAfter(dayjs(), 'day') ? tr('{name} is planned from {x}', { name: v.name, x: fmtDate(v.valid_from.format('YYYY-MM-DD')) }) : tr('{name} added', { name: v.name }));
          onClose();
        },
        onError: (e) => void message.error(e instanceof ApiError && e.status === 409 ? tr('The code {code} is already in use', { code: v.code }) : e.message),
      },
    );
  return (
    <Modal open={open} title={tr('New org unit')} okText={tr('Add')} onCancel={onClose} onOk={form.submit} okButtonProps={{ loading: add.isPending }} destroyOnHidden>
      <Form form={form} layout="vertical" requiredMark="optional" preserve={false} onFinish={save} initialValues={{ kind: 'team', valid_from: dayjs() }}>
        <Form.Item name="name" label={tr('Name')} rules={[{ required: true, whitespace: true, message: tr('Enter a name') }]}>
          <Input maxLength={200} />
        </Form.Item>
        <Form.Item name="kind" label={tr('Kind')} rules={[{ required: true }]}>
          <Select options={ORG_UNIT_KINDS.map((k) => ({ value: k, label: KIND_META[k].label }))} />
        </Form.Item>
        <Form.Item name="parent_id" label={tr('Belongs to')} extra={tr('Leave empty for a top-level unit.')}>
          <OrgUnitTreeSelect />
        </Form.Item>
        <Form.Item
          name="code"
          label={tr('Code')}
          normalize={(v: string) => v.toUpperCase()}
          rules={[{ required: true, pattern: /^[A-Z0-9][A-Z0-9-]*$/, message: tr('Letters, digits and hyphens, e.g. ENG-WEB') }]}
        >
          <Input maxLength={50} />
        </Form.Item>
        <Form.Item name="valid_from" label={tr('Exists from')} rules={[{ required: true, message: tr('Pick a day') }]} extra={tr('Until then, only HR sees the unit.')}>
          <DatePicker allowClear={false} minDate={dayjs()} />
        </Form.Item>
        <Form.Item name="purpose" label={tr('Purpose')}>
          <Input.TextArea autoSize={{ minRows: 2, maxRows: 8 }} placeholder={tr('Why does the unit exist? What is it responsible for?')} />
        </Form.Item>
        <Form.Item name="cost_center" label={tr('Cost center')}>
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
          void message.success(planned ? tr('{name} ends after {lastDay}', { name: unit.name, lastDay: fmtDate(lastDay) }) : tr('{name} removed', { name: unit.name }));
          onClose();
          if (!planned) onRemoved?.();
        },
      },
    );
  return (
    <Modal open title={tr('Remove {name}?', { name: unit.name })} okText={tr('Remove')} okButtonProps={{ danger: true, loading: remove.isPending }} onOk={save} onCancel={onClose}>
      <Form layout="vertical">
        <Form.Item label={tr('Gone from')} htmlFor="remove-unit-on">
          <DatePicker id="remove-unit-on" allowClear={false} minDate={dayjs()} value={on} onChange={(d) => d && setOn(d)} />
        </Form.Item>
      </Form>
      <p className="k-muted">{tr('Past members, OKRs and trainings of the unit are kept. Its sub-units, members and positions to fill must be moved first.')}</p>
      {remove.error && <Alert type="error" showIcon title={remove.error.message} />}
    </Modal>
  );
}
