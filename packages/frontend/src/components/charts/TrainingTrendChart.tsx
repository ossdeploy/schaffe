import { useMemo } from 'react';
import type { TrainingTrendPoint } from '@schaffe/shared';
import { usePalette, useThemeMode } from '@/components/providers/theme-context';
import { fmtNumber } from '@/lib/format';
import { TRAINING_CHART, TRAINING_STATUS_META } from '@/lib/trainings';
import { EChart, type EChartsCoreOption } from './EChart';
import { tr } from '@/lib/i18n';

const SERIES = ['past_due', 'pending'] as const;

/** Open trainings at the end of each week: past due at the bottom, not yet due on top. */
export function TrainingTrendChart({ data, height = 300 }: { data: TrainingTrendPoint[]; height?: number }) {
  const p = usePalette();
  const { mode } = useThemeMode();
  const option = useMemo<EChartsCoreOption>(() => {
    const colors = TRAINING_CHART[mode];
    const axis = {
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: p.chartAxis, fontSize: 11, hideOverlap: true },
      splitLine: { lineStyle: { color: p.chartGrid } },
    };
    return {
      grid: { left: 44, right: 16, top: 34, bottom: 26 },
      legend: { top: 0, left: 0, icon: 'roundRect', itemWidth: 10, itemHeight: 10, itemGap: 16, textStyle: { color: p.textSecondary, fontSize: 12 } },
      tooltip: {
        trigger: 'axis',
        backgroundColor: p.bgElevated,
        borderColor: p.border,
        textStyle: { color: p.text, fontSize: 12 },
        axisPointer: { type: 'line', lineStyle: { color: p.border } },
        valueFormatter: (v: number) => fmtNumber(v),
      },
      xAxis: { type: 'category', boundaryGap: false, data: data.map((d) => d.day), ...axis, splitLine: { show: false } },
      yAxis: { type: 'value', ...axis, minInterval: 1, splitNumber: 4 },
      series: SERIES.map((key) => ({
        name: TRAINING_STATUS_META[key].label,
        type: 'line',
        stack: 'open',
        symbol: 'circle',
        symbolSize: 8,
        showSymbol: false,
        lineStyle: { width: 2, color: colors[key] },
        itemStyle: { color: colors[key], borderColor: p.bgContainer, borderWidth: 2 },
        areaStyle: { color: colors[key], opacity: 0.18 },
        data: data.map((d) => d[key]),
      })),
    };
  }, [data, p, mode]);
  const last = data.at(-1);
  return <EChart option={option} height={height} ariaLabel={tr('Pending and past due trainings per week. Now: {pending} pending, {past_due} past due.', { pending: last?.pending ?? 0, past_due: last?.past_due ?? 0 })} />;
}
