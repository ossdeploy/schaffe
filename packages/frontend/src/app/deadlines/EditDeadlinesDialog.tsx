import { App, Button, Checkbox, DatePicker, Form, InputNumber, Modal, Segmented, Space } from 'antd';
import dayjs from 'dayjs';
import { useState } from 'react';
import { DEADLINE_PROCESSES, DEADLINE_STEPS, type DeadlineProcess } from '@schaffe/shared';
import { useDeadlinePlan, useSaveDeadlines } from '@/api/deadlines';
import { CardSkeleton, QueryError } from '@/components/ui/states';
import { changes, setStep, STEPS, stepWarnings, toDraft, type DraftLevels } from '@/lib/deadlines';
import { tr } from '@/lib/i18n';

const iso = (d: dayjs.Dayjs | null | undefined) => d?.format('YYYY-MM-DD') ?? null;
const levelName = (level: number, people?: number) => tr('Level {level}{what}', { level, what: people === undefined ? '' : ` · ${people}` });

/** HR sets the deadlines of a period, one level of the hierarchy at a time. Warnings never keep anybody from saving. */
export function EditDeadlinesDialog({ year, onClose }: { year: number; onClose: () => void }) {
  const [period, setPeriod] = useState(year);
  const plan = useDeadlinePlan(period);
  return (
    <Modal open onCancel={onClose} footer={null} width={760} title={tr('Edit deadlines')} destroyOnHidden>
      {plan.isError ? (
        <QueryError error={plan.error} onRetry={() => void plan.refetch()} compact />
      ) : plan.data ? (
        <Editor key={period} period={period} onPeriod={setPeriod} plan={plan.data} onClose={onClose} />
      ) : (
        <CardSkeleton rows={10} />
      )}
    </Modal>
  );
}

type Plan = NonNullable<ReturnType<typeof useDeadlinePlan>['data']>;

function Editor({ period, onPeriod, plan, onClose }: { period: number; onPeriod: (p: number) => void; plan: Plan; onClose: () => void }) {
  const { message, modal } = App.useApp();
  const save = useSaveDeadlines();
  const [draft, setDraft] = useState<DraftLevels>(() => toDraft(plan.rows));
  const [buffer, setBuffer] = useState(plan.buffer);
  const [below, setBelow] = useState(false);
  // levels without people any more are listed while they have dates
  const levels = [...new Set([...plan.levels.map((l) => l.level), ...plan.rows.map((r) => r.level)])].sort((a, b) => a - b);
  const [level, setLevel] = useState(levels.includes(1) ? 1 : (levels[0] ?? 0));
  const diff = changes(plan.rows, draft, period);
  const changed = diff.write.length > 0 || diff.remove.length > 0 || buffer !== plan.buffer;
  const warned = (l: number) => STEPS.some((s) => stepWarnings(draft, l, s, buffer).length > 0);

  const switchPeriod = (p: number) => {
    if (!changed) return onPeriod(p);
    modal.confirm({ title: tr('Leave {period} without saving?', { period }), okText: tr('Discard changes'), onOk: () => onPeriod(p) });
  };
  const submit = async () => {
    try {
      await save.mutateAsync({ ...diff, buffer: buffer === plan.buffer ? undefined : buffer });
      message.success(tr('Deadlines saved'));
      onClose();
    } catch (e) {
      message.error(e instanceof Error ? e.message : tr('Could not save'));
    }
  };

  return (
    <Form layout="vertical">
      <Space wrap size="large">
        <Form.Item label={tr('About the year')} htmlFor="deadline-period" extra={tr('The evaluation of a year may be due in the next one.')}>
          <DatePicker id="deadline-period" picker="year" allowClear={false} value={dayjs(`${period}-01-01`)} onChange={(d) => d && switchPeriod(d.year())} />
        </Form.Item>
        <Form.Item label={tr('Days between two levels')} htmlFor="deadline-buffer" extra={tr('Less gives a warning.')}>
          <InputNumber id="deadline-buffer" min={0} max={365} precision={0} value={buffer} onChange={(v) => setBuffer(v ?? 0)} />
        </Form.Item>
      </Space>
      <Form.Item label={tr('Level')} extra={tr('Reporting lines up to the top: level 0 has no manager, level 1 reports to level 0.')}>
        <Segmented
          value={level}
          onChange={setLevel}
          options={levels.map((l) => ({ value: l, label: `${levelName(l, plan.levels.find((x) => x.level === l)?.people)}${warned(l) ? ' ⚠' : ''}` }))}
        />
      </Form.Item>
      {(Object.keys(DEADLINE_PROCESSES) as DeadlineProcess[]).map((process) => (
        <fieldset key={process} className="k-deadline-process">
          <legend>{tr(DEADLINE_PROCESSES[process].label)}</legend>
          {STEPS.filter((s) => DEADLINE_STEPS[s].process === process).map((step) => {
            const dates = draft[level]?.[step];
            const warnings = stepWarnings(draft, level, step, buffer);
            return (
              <div key={step} className="k-deadline-step">
                <label htmlFor={`deadline-${step}`}>{tr(DEADLINE_STEPS[step].label)}</label>
                <div>
                  <DatePicker.RangePicker
                    id={{ start: `deadline-${step}`, end: `deadline-${step}-end` }}
                    placeholder={[tr('Start (optional)'), tr('Due')]}
                    allowEmpty={[true, false]}
                    value={dates ? [dates.starts_on ? dayjs(dates.starts_on) : null, dayjs(dates.due_on)] : null}
                    onChange={(v) => setDraft((d) => setStep(d, level, step, v?.[1] ? { starts_on: iso(v[0]), due_on: iso(v[1])! } : null, below))}
                  />
                  {warnings.map((w) => (
                    <div key={w} className="k-deadline-warning">
                      {w}
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </fieldset>
      ))}
      <Checkbox checked={below} onChange={(e) => setBelow(e.target.checked)}>
        {tr('Move the lower levels by the same number of days when I change a date')}
      </Checkbox>
      <div className="k-modal-foot">
        <span style={{ flex: 1 }} />
        <Button onClick={onClose}>{tr('Cancel')}</Button>
        {/* not a submit button: Enter in a date field would save */}
        <Button type="primary" onClick={() => void submit()} loading={save.isPending} disabled={!changed}>
          {tr('Save')}
        </Button>
      </div>
    </Form>
  );
}
