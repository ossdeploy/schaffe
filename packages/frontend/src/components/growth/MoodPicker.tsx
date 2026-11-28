import { Tooltip } from 'antd';
import { MOODS } from '@/lib/growth';

interface Props {
  value: number | null;
  onChange?: (v: number | null) => void;
  readOnly?: boolean;
}

/** 1..5 energy / mood scale. Clicking the selected value clears it. */
export function MoodPicker({ value, onChange, readOnly }: Props) {
  return (
    <div className={`k-mood${readOnly ? ' is-readonly' : ''}`} role="radiogroup" aria-label="Mood">
      {MOODS.map((m) => {
        const active = value === m.value;
        return (
          <Tooltip key={m.value} title={readOnly ? undefined : `${m.value} · ${m.label}`}>
            <button
              type="button"
              role="radio"
              aria-checked={active}
              aria-label={`${m.value} ${m.label}`}
              disabled={readOnly}
              className={`k-mood-opt${active ? ' is-active' : ''}`}
              style={{ ['--mood' as string]: m.color }}
              onClick={() => onChange?.(active ? null : m.value)}
            >
              <span className="k-mood-num">{m.value}</span>
              <span className="k-mood-label">{m.label}</span>
            </button>
          </Tooltip>
        );
      })}
    </div>
  );
}
