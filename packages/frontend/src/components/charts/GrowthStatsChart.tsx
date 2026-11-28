import { useMemo } from 'react';
import type { GrowthTalkStatsPoint } from '@schaffe/shared';
import { usePalette, useThemeMode } from '@/components/providers/theme-context';
import { fmtMonth } from '@/lib/format';
import { GROWTH_CHART } from '@/lib/growth';
import { EChart, type EChartsCoreOption } from './EChart';

interface TooltipParam {
  seriesName: string;
  value: number | null;
  marker: string;
  dataIndex: number;
}

const SERIES = [
  { key: 'completed', name: 'Completed' },
  { key: 'missed', name: 'Missed' },
  { key: 'cancelled', name: 'Cancelled' },
  { key: 'scheduled', name: 'Scheduled' },
] as const;

/**
 * Monthly talk outcomes as stacked bars (top grid) and the average mood of completed talks (own 1–5 axis in a
 * separate grid below, shared x axis — no dual y axis).
 */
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
      grid: [
        { left: 36, right: 12, top: 34, bottom: 108 },
        { left: 36, right: 12, height: 56, bottom: 26 },
      ],
      axisPointer: { link: [{ xAxisIndex: 'all' }] },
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
            .map((s) => {
              const v = s.seriesName === 'Avg mood' ? (s.value == null ? '—' : `${Number(s.value).toFixed(1)} / 5`) : String(s.value ?? 0);
              return `<div style="display:flex;justify-content:space-between;gap:24px">${s.marker}<span style="flex:1">${s.seriesName}</span><b>${v}</b></div>`;
            })
            .join('');
          return `<div style="font-weight:600;margin-bottom:4px">${d.month.slice(0, 7)} · ${total} talks</div>${rows}`;
        },
      },
      xAxis: [
        { type: 'category', gridIndex: 0, data: months, ...axis, splitLine: { show: false }, axisLabel: { show: false } },
        { type: 'category', gridIndex: 1, data: months, ...axis, splitLine: { show: false }, axisLabel: { ...axis.axisLabel, hideOverlap: true } },
      ],
      yAxis: [
        { type: 'value', gridIndex: 0, ...axis, minInterval: 1, splitNumber: 4 },
        {
          type: 'value',
          gridIndex: 1,
          ...axis,
          min: 1,
          max: 5,
          interval: 2,
          name: 'Mood',
          nameLocation: 'middle',
          nameGap: 26,
          nameTextStyle: { color: p.chartAxis, fontSize: 11 },
        },
      ],
      series: [
        ...SERIES.map((s, i) => ({
          name: s.name,
          type: 'bar',
          stack: 'talks',
          barMaxWidth: 22,
          xAxisIndex: 0,
          yAxisIndex: 0,
          itemStyle: {
            color: c[s.key],
            borderColor: p.bgContainer,
            borderWidth: 1,
            borderRadius: i === SERIES.length - 1 ? [4, 4, 0, 0] : 0,
          },
          emphasis: { focus: 'series' },
          data: data.map((d) => d[s.key]),
        })),
        {
          name: 'Avg mood',
          type: 'line',
          xAxisIndex: 1,
          yAxisIndex: 1,
          smooth: 0.25,
          connectNulls: true,
          symbol: 'circle',
          symbolSize: 7,
          lineStyle: { width: 2, color: c.mood },
          itemStyle: { color: c.mood, borderColor: p.bgContainer, borderWidth: 2 },
          data: data.map((d) => (d.avg_mood == null ? null : Number(d.avg_mood))),
        },
      ],
    };
  }, [data, p, c, mode]);
  return <EChart option={option} height={height} ariaLabel="Growth talks per month by outcome, and average mood" />;
}
