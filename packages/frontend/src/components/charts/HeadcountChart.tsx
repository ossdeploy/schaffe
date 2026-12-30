import { useMemo } from 'react';
import type { HeadcountPoint } from '@schaffe/shared';
import { usePalette } from '@/components/providers/theme-context';
import { CHART } from '@/lib/colors';
import { fmtMonth, fmtNumber } from '@/lib/format';
import { EChart, type EChartsCoreOption } from './EChart';
import { tr } from '@/lib/i18n';

interface TooltipParam {
  seriesName: string;
  value: number;
  marker: string;
  axisValue: string;
}

/** Stacked employees/contractors area (left axis) + joiners/leavers bars (right axis, leavers downwards). */
export function HeadcountChart({ data, height = 260 }: { data: HeadcountPoint[]; height?: number }) {
  const p = usePalette();
  const option = useMemo<EChartsCoreOption>(() => {
    const months = data.map((d) => fmtMonth(d.month));
    const maxFlow = Math.max(1, ...data.map((d) => Math.max(d.joiners, d.leavers)));
    const maxHc = Math.max(1, ...data.map((d) => d.headcount));
    const axisCommon = {
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: p.chartAxis, fontSize: 11 },
      splitLine: { lineStyle: { color: p.chartGrid } },
    };
    const area = (name: string, key: 'employees' | 'contractors', color: string) => ({
      name,
      type: 'line',
      stack: 'hc',
      smooth: 0.3,
      symbol: 'none',
      lineStyle: { width: 1.5, color },
      itemStyle: { color },
      areaStyle: { color, opacity: 0.18 },
      emphasis: { focus: 'series' },
      data: data.map((d) => d[key]),
      z: 2,
    });
    return {
      grid: [
        { left: 44, right: 12, top: 34, bottom: '40%' },
        { left: 44, right: 12, height: '17%', bottom: 26 },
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
        axisPointer: { type: 'line', lineStyle: { color: p.border } },
        formatter: (params: TooltipParam[]) => {
          const first = params[0];
          if (!first) return '';
          const idx = months.indexOf(first.axisValue);
          const d = data[idx];
          const rows = params
            .map((s) => `<div style="display:flex;justify-content:space-between;gap:24px">${s.marker}<span style="flex:1">${s.seriesName}</span><b>${fmtNumber(Math.abs(s.value))}</b></div>`)
            .join('');
          return `<div style="font-weight:600;margin-bottom:4px">${d?.month.slice(0, 7) ?? first.axisValue} · ${tr('{count} people', { count: fmtNumber(d?.headcount) })}</div>${rows}`;
        },
      },
      xAxis: [
        { type: 'category', gridIndex: 0, data: months, ...axisCommon, splitLine: { show: false }, axisLabel: { show: false } },
        { type: 'category', gridIndex: 1, data: months, ...axisCommon, splitLine: { show: false }, axisLabel: { ...axisCommon.axisLabel, hideOverlap: true } },
      ],
      yAxis: [
        { type: 'value', gridIndex: 0, ...axisCommon, max: Math.ceil((maxHc * 1.08) / 50) * 50, splitNumber: 4 },
        {
          type: 'value',
          gridIndex: 1,
          ...axisCommon,
          min: -maxFlow,
          max: maxFlow,
          interval: maxFlow,
          axisLabel: { ...axisCommon.axisLabel, formatter: (v: number) => (v === 0 ? '0' : String(Math.abs(v))) },
        },
      ],
      series: [
        area(tr('Employees'), 'employees', CHART.employees),
        area(tr('Contractors'), 'contractors', CHART.contractors),
        {
          name: tr('Joiners'),
          type: 'bar',
          xAxisIndex: 1,
          yAxisIndex: 1,
          stack: 'flow',
          barMaxWidth: 10,
          itemStyle: { color: CHART.joiners, borderRadius: [3, 3, 0, 0] },
          data: data.map((d) => d.joiners),
          z: 3,
        },
        {
          name: tr('Leavers'),
          type: 'bar',
          xAxisIndex: 1,
          yAxisIndex: 1,
          stack: 'flow',
          barMaxWidth: 10,
          itemStyle: { color: CHART.leavers, borderRadius: [0, 0, 3, 3] },
          data: data.map((d) => -d.leavers),
          z: 3,
        },
      ],
    };
  }, [data, p]);
  return <EChart option={option} height={height} ariaLabel={tr('Headcount timeline')} />;
}
