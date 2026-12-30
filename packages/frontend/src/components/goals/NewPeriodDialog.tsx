import { Button, DatePicker, Form, Modal, Segmented, Space } from 'antd';
import dayjs from 'dayjs';
import { useState } from 'react';
import type { GoalPeriod } from '@schaffe/shared';
import { periodFrom, periodLabel, type PeriodRef } from '@/lib/okrs';
import { tr } from '@/lib/i18n';

/** The line manager picks the year, quarter or month to set goals for. */
export function NewPeriodDialog({ open, saving, onClose, onCreate }: { open: boolean; saving: boolean; onClose: () => void; onCreate: (p: PeriodRef) => void }) {
  const [kind, setKind] = useState<GoalPeriod>('year');
  const [date, setDate] = useState(() => dayjs());
  const period = periodFrom(kind, date.format('YYYY-MM-DD'));
  return (
    <Modal open={open} onCancel={onClose} footer={null} destroyOnHidden width={420} title={tr('New reporting period')}>
      <Form layout="vertical" onFinish={() => onCreate(period)}>
        <Form.Item label={tr('Set goals for')} htmlFor="period-date" extra={tr('You then add the goals of each of your reports.')}>
          <Space wrap>
            <Segmented<GoalPeriod>
              value={kind}
              onChange={setKind}
              options={[
                { value: 'year', label: tr('Year') },
                { value: 'quarter', label: tr('Quarter') },
                { value: 'month', label: tr('Month') },
              ]}
            />
            <DatePicker id="period-date" picker={kind} value={date} allowClear={false} onChange={(d) => d && setDate(d)} />
          </Space>
        </Form.Item>
        <div className="k-modal-foot">
          <span style={{ flex: 1 }} />
          <Button onClick={onClose}>{tr('Cancel')}</Button>
          <Button type="primary" htmlType="submit" loading={saving}>
            {tr('Create {period}', { period: periodLabel(period.period, period.start) })}
          </Button>
        </div>
      </Form>
    </Modal>
  );
}
