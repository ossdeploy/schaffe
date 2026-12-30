/** Year / quarter / month switch with previous, next and a date picker. */
import { LeftOutlined, RightOutlined } from '@ant-design/icons';
import { Button, DatePicker, Segmented, Space } from 'antd';
import dayjs from 'dayjs';
import type { GoalPeriod } from '@schaffe/shared';
import { isoDate } from '@/lib/format';
import { periodFrom, shiftPeriod, type PeriodRef } from '@/lib/okrs';
import { tr } from '@/lib/i18n';

const PICKER_FORMAT: Record<GoalPeriod, string> = { year: 'YYYY', quarter: 'YYYY-[Q]Q', month: 'MMM YYYY' };

export function PeriodPicker({ period, onChange }: { period: PeriodRef; onChange: (p: PeriodRef) => void }) {
  const today = isoDate();
  return (
    <div className="k-filterbar-right">
      <Segmented<GoalPeriod>
        value={period.period}
        onChange={(v) => onChange(periodFrom(v, period.start <= today && period.end >= today ? today : period.start))}
        options={[
          { value: 'year', label: tr('Year') },
          { value: 'quarter', label: tr('Quarter') },
          { value: 'month', label: tr('Month') },
        ]}
      />
      <Space.Compact>
        <Button icon={<LeftOutlined />} onClick={() => onChange(shiftPeriod(period, -1))} aria-label={tr('Previous period')} />
        <DatePicker
          picker={period.period}
          value={dayjs(period.start)}
          format={PICKER_FORMAT[period.period]}
          allowClear={false}
          onChange={(d) => d && onChange(periodFrom(period.period, d.format('YYYY-MM-DD')))}
          style={{ width: 120 }}
        />
        <Button icon={<RightOutlined />} onClick={() => onChange(shiftPeriod(period, 1))} aria-label={tr('Next period')} />
      </Space.Compact>
    </div>
  );
}
