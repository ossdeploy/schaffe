/** HR: add a person with their unit and manager. */
import { WORKER_TYPES, type WorkerType } from '@schaffe/shared';
import { App, AutoComplete, DatePicker, Form, Input, Modal, Segmented, Select, Space } from 'antd';
import dayjs from 'dayjs';
import { useNavigate } from '@tanstack/react-router';
import { useJobTitles } from '@/api/jobTitles';
import { useAddPerson, useLocations } from '@/api/people';
import { useWorkplaces } from '@/api/workplaces';
import { PersonSelect } from '@/components/growth/PersonSelect';
import { OrgUnitTreeSelect } from '@/components/org/OrgUnitTreeSelect';
import { WORKER_TYPE_META } from '@/lib/colors';
import { isRemote } from '@/lib/coordinates';
import { tr } from '@/lib/i18n';

interface Values {
  given_name: string;
  family_name: string;
  email: string;
  employee_number: string;
  worker_type: WorkerType;
  contractor_company?: string;
  start_date: dayjs.Dayjs;
  job_title?: string;
  org_unit_id?: string;
  manager_id?: string;
  place: 'office' | 'remote';
  location?: string;
  country_code: string;
}

const required = (message: string) => [{ required: true, whitespace: true, message }];

/** What the user typed twice, by the name of the violated constraint. */
function saveError(e: Error): string {
  if (e.message.includes('people_email_key')) return tr('Somebody already has this e-mail address');
  return e.message.includes('people_employee_number_key') ? tr('Somebody already has this employee number') : e.message;
}

export function NewPersonDialog({ onClose }: { onClose: () => void }) {
  const [form] = Form.useForm<Values>();
  const add = useAddPerson();
  const navigate = useNavigate();
  const { message } = App.useApp();
  const titles = useJobTitles();
  const locations = useLocations();
  const workplaces = useWorkplaces();
  // the ones with the most people first, then those where nobody is yet
  const offices = [...new Set([...(locations.data ?? []).map((l) => l.location), ...(workplaces.data ?? []).map((w) => w.name)])].filter((l) => !isRemote(l));
  const workerType = Form.useWatch('worker_type', form);
  const remote = Form.useWatch('place', form) === 'remote';

  const save = ({ org_unit_id, manager_id, place, location, start_date, ...person }: Values) =>
    add.mutate(
      {
        person: {
          ...person,
          country_code: person.country_code.toUpperCase(),
          start_date: start_date.format('YYYY-MM-DD'),
          location: place === 'remote' ? 'Remote' : location,
        },
        org_unit_id,
        manager_id,
      },
      {
        onSuccess: (personId) => {
          void message.success(tr('{given_name} {family_name} added', { given_name: person.given_name, family_name: person.family_name }));
          onClose();
          void navigate({ to: '/people/$personId', params: { personId } });
        },
        onError: (e) => void message.error(saveError(e)),
      },
    );

  return (
    <Modal open title={tr('New person')} okText={tr('Add')} width={640} onCancel={onClose} onOk={form.submit} okButtonProps={{ loading: add.isPending }}>
      <Form form={form} layout="vertical" requiredMark="optional" onFinish={save} initialValues={{ worker_type: 'employee', start_date: dayjs(), place: 'office' }}>
        <Space align="start" wrap size={16}>
          <Form.Item name="given_name" label={tr('First name')} rules={required(tr('Enter the first name'))}>
            <Input autoFocus style={{ width: 280 }} />
          </Form.Item>
          <Form.Item name="family_name" label={tr('Last name')} rules={required(tr('Enter the last name'))}>
            <Input style={{ width: 280 }} />
          </Form.Item>
          <Form.Item name="email" label={tr('E-mail')} rules={[{ required: true, type: 'email', message: tr('Enter an e-mail address') }]}>
            <Input type="email" style={{ width: 280 }} />
          </Form.Item>
          <Form.Item name="employee_number" label={tr('Employee number')} rules={required(tr('Enter the employee number'))}>
            <Input style={{ width: 280 }} />
          </Form.Item>
          <Form.Item name="worker_type" label={tr('Employed as')} rules={[{ required: true }]}>
            <Select options={WORKER_TYPES.map((t) => ({ value: t, label: WORKER_TYPE_META[t].label }))} style={{ width: 280 }} />
          </Form.Item>
          <Form.Item name="start_date" label={tr('First day')} rules={[{ required: true, message: tr('Pick the first day') }]}>
            <DatePicker allowClear={false} style={{ width: 280 }} />
          </Form.Item>
          {workerType === 'contractor' && (
            <Form.Item name="contractor_company" label={tr('Contractor company')}>
              <Input style={{ width: 280 }} />
            </Form.Item>
          )}
        </Space>
        <Form.Item name="job_title" label={tr('Job title')}>
          <AutoComplete options={titles.data?.map((t) => ({ value: t.name }))} showSearch={{ filterOption: (q, o) => String(o?.value).toLowerCase().includes(q.toLowerCase()) }} />
        </Form.Item>
        <Form.Item name="org_unit_id" label={tr('Org unit')}>
          <OrgUnitTreeSelect />
        </Form.Item>
        <Form.Item name="manager_id" label={tr('Reports to')}>
          <PersonSelect />
        </Form.Item>
        <Space align="start" wrap size={16}>
          <Form.Item name="place" label={tr('Works')}>
            <Segmented
              options={[
                { value: 'office', label: tr('At a workplace') },
                { value: 'remote', label: tr('Remote') },
              ]}
            />
          </Form.Item>
          {!remote && (
            <Form.Item name="location" label={tr('Workplace')} rules={required(tr('Enter the workplace'))}>
              <AutoComplete
                options={offices.map((value) => ({ value }))}
                showSearch={{ filterOption: (q, o) => String(o?.value).toLowerCase().includes(q.toLowerCase()) }}
                placeholder={tr('City or office')}
                style={{ width: 220 }}
              />
            </Form.Item>
          )}
          <Form.Item name="country_code" label={tr('Country')} rules={[{ required: true, pattern: /^[A-Za-z]{2}$/, message: tr('Two letters, e.g. DE') }]}>
            <Input placeholder={tr('DE')} maxLength={2} style={{ width: 80 }} />
          </Form.Item>
        </Space>
      </Form>
    </Modal>
  );
}
