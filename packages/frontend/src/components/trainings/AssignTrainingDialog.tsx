import { App, Alert, Button, Checkbox, DatePicker, Form, Modal, Select } from 'antd';
import dayjs from 'dayjs';
import type { TrainingAssignment } from '@schaffe/shared';
import { useSaveAssignment, useTrainings } from '@/api/trainings';
import { OrgUnitTreeSelect } from '@/components/org/OrgUnitTreeSelect';
import { tr } from '@/lib/i18n';

interface Values {
  training_id: string;
  org_unit_id: string;
  include_subunits: boolean;
  due_on: dayjs.Dayjs;
}
/** What to preset; `assignment` = change this one (only the due date and the reach can change). */
export interface AssignTarget {
  trainingId?: string;
  unitId?: string;
  assignment?: TrainingAssignment;
}

/** Assigns a training to an org unit, with or without the units below (HR). */
export function AssignTrainingDialog({ target, onClose }: { target: AssignTarget | null; onClose: () => void }) {
  return (
    <Modal open={Boolean(target)} onCancel={onClose} footer={null} destroyOnHidden width={520} title={target?.assignment ? tr('Edit assignment') : tr('Assign training')}>
      {target && <AssignForm target={target} onClose={onClose} />}
    </Modal>
  );
}

function AssignForm({ target: { trainingId, unitId, assignment: a }, onClose }: { target: AssignTarget; onClose: () => void }) {
  const { message } = App.useApp();
  const trainings = useTrainings();
  const save = useSaveAssignment();
  const [form] = Form.useForm<Values>();
  const submit = (v: Values) => {
    const change = { include_subunits: v.include_subunits, due_on: v.due_on.format('YYYY-MM-DD') };
    save.mutate(
      { id: a?.id, values: a ? change : { ...change, training_id: v.training_id, org_unit_id: v.org_unit_id } },
      {
        onSuccess: () => {
          void message.success(a ? tr('Assignment saved') : tr('Training assigned'));
          onClose();
        },
      },
    );
  };
  return (
    <Form<Values>
      form={form}
      layout="vertical"
      requiredMark={false}
      onFinish={submit}
      initialValues={{ training_id: a?.training_id ?? trainingId, org_unit_id: a?.org_unit_id ?? unitId, include_subunits: a?.include_subunits ?? true, due_on: a ? dayjs(a.due_on) : dayjs().add(30, 'day') }}
    >
      <Form.Item name="training_id" label={tr('Training')} rules={[{ required: true, message: tr('Pick a training') }]}>
        <Select disabled={Boolean(a)} loading={trainings.isPending} placeholder={tr('Training')} options={(trainings.data ?? []).map((t) => ({ value: t.id, label: t.package_name ? t.title : tr('{title} (no course yet)', { title: t.title }) }))} />
      </Form.Item>
      {a ? (
        <Form.Item label={tr('Org unit')}>{a.org_unit_name}</Form.Item>
      ) : (
        <Form.Item name="org_unit_id" label={tr('Org unit')} rules={[{ required: true, message: tr('Pick the unit') }]}>
          <OrgUnitTreeSelect onChange={(id) => form.setFieldValue('org_unit_id', id)} style={{ width: '100%' }} />
        </Form.Item>
      )}
      <Form.Item name="include_subunits" valuePropName="checked">
        <Checkbox>{tr('Also everybody in the units below')}</Checkbox>
      </Form.Item>
      <Form.Item name="due_on" label={tr('Due')} rules={[{ required: true, message: tr('Until when?') }]} extra={tr('People who join later get the same number of days, from the day they join.')}>
        <DatePicker format="YYYY-MM-DD" allowClear={false} minDate={dayjs(a?.assigned_on)} />
      </Form.Item>
      {save.error && <Alert type="error" showIcon title={save.error.message} style={{ marginBottom: 16 }} />}
      <div className="k-modal-foot">
        <span style={{ flex: 1 }} />
        <Button onClick={onClose}>{tr('Cancel')}</Button>
        <Button type="primary" htmlType="submit" loading={save.isPending}>
          {a ? tr('Save') : tr('Assign')}
        </Button>
      </div>
    </Form>
  );
}
