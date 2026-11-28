import { useMemo } from 'react';
import { usePalette, useThemeMode } from '@/components/providers/theme-context';
import { GROWTH_CHART, moodMeta } from '@/lib/growth';
import { EChart, type EChartsCoreOption } from './EChart';

interface TooltipParam {
  value: number;
  dataIndex: number;
}

/** Self-rated mood per completed talk (single series, 1–5). */
export function MoodTrendChart({ points, height = 150 }: { points: Array<{ date: string; mood: number }>; height?: number }) {
  const p = usePalette();
  const { mode } = useThemeMode();
  const color = GROWTH_CHART[mode].mood;
  const option = useMemo<EChartsCoreOption>(
    () => ({
      grid: { left: 24, right: 10, top: 10, bottom: 22 },
      tooltip: {
        trigger: 'axis',
        backgroundColor: p.bgElevated,
        borderColor: p.border,
        textStyle: { color: p.text, fontSize: 12 },
        axisPointer: { type: 'line', lineStyle: { color: p.border } },
        formatter: (ps: TooltipParam[]) => {
          const x = ps[0];
          const d = x ? points[x.dataIndex] : undefined;
          return d ? `<b>${d.date}</b><br/>Mood ${d.mood}/5 · ${moodMeta(d.mood)?.label ?? ''}` : '';
        },
      },
      xAxis: {
        type: 'category',
        data: points.map((d) => d.date.slice(0, 7)),
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: p.chartAxis, fontSize: 10, hideOverlap: true },
      },
      yAxis: {
        type: 'value',
        min: 1,
        max: 5,
        interval: 1,
        axisLabel: { color: p.chartAxis, fontSize: 10 },
        splitLine: { lineStyle: { color: p.chartGrid } },
      },
      series: [
        {
          type: 'line',
          smooth: 0.2,
          symbol: 'circle',
          symbolSize: 8,
          lineStyle: { width: 2, color },
          itemStyle: { color, borderColor: p.bgContainer, borderWidth: 2 },
          areaStyle: { color, opacity: 0.08 },
          data: points.map((d) => d.mood),
        },
      ],
    }),
    [points, p, color],
  );
  return <EChart option={option} height={height} ariaLabel="Mood per talk over time" />;
}
