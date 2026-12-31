/** One horizontal line of time with dates annotated above and below it. */
import type { CSSProperties, ReactNode } from 'react';
import { placeAnnotations } from '@/lib/timeline';
import { tr } from '@/lib/i18n';

export interface AxisDay {
  date: string;
  /** percent of the axis */
  x: number;
  color: string;
  /** entries of that day, to reserve the height */
  entries: number;
  text: ReactNode;
  /** pointing at the dot, and clicking it; the text handles its own */
  onHover?: (on: boolean) => void;
  onClick?: () => void;
}

interface Props {
  ariaLabel: string;
  /** ascending */
  days: AxisDay[];
  ticks: { date: string; x: number; label: string }[];
  today: string;
  /** percent of the axis, null: not on it */
  todayX: number | null;
  /** further marks on the line */
  children?: ReactNode;
}

/** Share of the axis one annotation needs at the smallest chart width; matches `.k-ptl` in globals.css. */
const ANNOTATION_WIDTH = 28;

export function TimeAxis({ ariaLabel, days, ticks, today, todayX, children }: Props) {
  const places = placeAnnotations(days.map((d) => d.x), ANNOTATION_WIDTH);
  const rowHeight = (n: number) => 28 + 51 * n;
  /** distance from the line to the outer end of a level */
  const reach = (side: 'top' | 'bottom', level: number) => {
    let height = 0;
    for (let l = 0; l <= level; l++) height += Math.max(0, ...days.filter((_, i) => places[i]!.side === side && places[i]!.level === l).map((d) => rowHeight(d.entries)));
    return height;
  };
  const maxReach = (side: 'top' | 'bottom') => reach(side, Math.max(-1, ...places.filter((p) => p.side === side).map((p) => p.level)));

  return (
    <div className="k-ptl-scroll">
      <div className="k-ptl" role="group" aria-label={ariaLabel} style={{ paddingTop: maxReach('top') + 12, paddingBottom: maxReach('bottom') + 48 }}>
        <div className="k-ptl-axis">
          {todayX !== null && days.some((d) => d.date > today) && <span className="k-ptl-axis-future" style={{ left: `${todayX}%` }} />}
          {ticks.map((t) => (
            <span key={t.date} className="k-ptl-tick" style={{ left: `${t.x}%` }} />
          ))}
          {days.map((d, i) => {
            const { side, level } = places[i]!;
            return (
              <div key={d.date} className={`k-ptl-event is-${side}${d.date > today ? ' is-future' : ''}`} style={{ left: `${d.x}%`, height: reach(side, level), '--c': d.color } as CSSProperties}>
                {d.onClick && <span className="k-ptl-dot" onMouseEnter={() => d.onHover?.(true)} onMouseLeave={() => d.onHover?.(false)} onClick={d.onClick} />}
                <div className="k-ptl-text">{d.text}</div>
              </div>
            );
          })}
          {children}
          {todayX !== null && <span className="k-ptl-today" style={{ left: `${todayX}%` }} />}
        </div>
        <div className="k-ptl-labels" aria-hidden>
          {ticks.map((t) => (
            <span key={t.date} style={{ left: `${t.x}%` }}>
              {t.label}
            </span>
          ))}
          {todayX !== null && (
            <span className="is-today" style={{ left: `${todayX}%` }}>
              {tr('Today')}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
