import { useMemo } from 'react';
import type { GrowthTalkStatsPoint } from '@schaffe/shared';
import { usePalette, useThemeMode } from '@/components/providers/theme-context';
import { fmtMonth } from '@/lib/format';
import { GROWTH_CHART } from '@/lib/growth';
import { EChart, type EChartsCoreOption } from './EChart';
import { tr } from '@/lib/i18n';

interface TooltipParam {
  seriesName: string;
  value: number | null;
  marker: string;
  dataIndex: number;
}

const SERIES = [
  { key: 'completed', name: tr('Completed') },
  { key: 'missed', name: tr('Missed') },
  { key: 'cancelled', name: tr('Cancelled') },
  { key: 'scheduled', name: tr('Scheduled') },
] as const;

/** Monthly talk outcomes as stacked bars. */
export function GrowthStatsChart({ data, height = 300 }: { data: GrowthTalkStatsPoint[]; height?: number }) {
  const p = usePalette();
  const { mode } = useThemeMode();
  const c = GROWTH_CHART[mode];
  const option = useMemo<EChartsCoreOption>(() => {
    const months = data.map((d) => fmtMonth(d.month));
    const axis = {
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: p.chartAxis, fontSize: 11 },
      splitLine: { lineStyle: { color: p.chartGrid } },
    };
    return {
      grid: { left: 36, right: 12, top: 34, bottom: 26 },
      legend: {
        top: 0,
        left: 0,
        icon: 'roundRect',
        itemWidth: 10,
        itemHeight: 10,
        itemGap: 16,
        textStyle: { color: p.textSecondary, fontSize: 12 },
      },
      tooltip: {
        trigger: 'axis',
        backgroundColor: p.bgElevated,
        borderColor: p.border,
        textStyle: { color: p.text, fontSize: 12 },
        axisPointer: { type: 'shadow', shadowStyle: { color: mode === 'dark' ? 'rgba(255,255,255,.04)' : 'rgba(16,24,40,.04)' } },
        formatter: (params: TooltipParam[]) => {
          const first = params[0];
          if (!first) return '';
          const d = data[first.dataIndex];
          if (!d) return '';
          const total = d.completed + d.missed + d.cancelled + d.scheduled;
          const rows = params
            .map(
              (s) =>
                `<div style="display:flex;justify-content:space-between;gap:24px">${s.marker}<span style="flex:1">${s.seriesName}</span><b>${s.value ?? 0}</b></div>`,
            )
            .join('');
          return `<div style="font-weight:600;margin-bottom:4px">${d.month.slice(0, 7)} · ${tr('{total} talks', { total })}</div>${rows}`;
        },
      },
      xAxis: { type: 'category', data: months, ...axis, splitLine: { show: false }, axisLabel: { ...axis.axisLabel, hideOverlap: true } },
      yAxis: { type: 'value', ...axis, minInterval: 1, splitNumber: 4 },
      series: [
        ...SERIES.map((s, i) => ({
          name: s.name,
          type: 'bar',
          stack: 'talks',
          barMaxWidth: 22,
          itemStyle: {
            color: c[s.key],
            borderColor: p.bgContainer,
            borderWidth: 1,
            borderRadius: i === SERIES.length - 1 ? [4, 4, 0, 0] : 0,
          },
          emphasis: { focus: 'series' },
          data: data.map((d) => d[s.key]),
        })),
      ],
    };
  }, [data, p, c, mode]);
  return <EChart option={option} height={height} ariaLabel={tr('Growth talks per month by outcome')} />;
}
