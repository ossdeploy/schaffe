import { useMemo } from 'react';
import { usePalette, useThemeMode } from '@/components/providers/theme-context';
import { GROWTH_CHART } from '@/lib/growth';
import { EChart, type EChartClickParams, type EChartsCoreOption } from './EChart';
import { tr } from '@/lib/i18n';

export interface DivisionCoverage {
  id: string | null;
  name: string;
  onTrack: number;
  overdue: number;
  noSeries: number;
}

interface TooltipParam {
  seriesName: string;
  value: number;
  marker: string;
  dataIndex: number;
}

/** Horizontal stacked bars per division: on track / overdue / without series; label = coverage %. */
export function CoverageByDivisionChart({ data, onSelect }: { data: DivisionCoverage[]; onSelect?: (id: string | null) => void }) {
  const p = usePalette();
  const { mode } = useThemeMode();
  const c = GROWTH_CHART[mode];
  const rows = useMemo(() => [...data].sort((a, b) => total(a) - total(b)), [data]);
  const option = useMemo<EChartsCoreOption>(() => {
    const pct = (d: DivisionCoverage) => (total(d) ? Math.round(((d.onTrack + d.overdue) / total(d)) * 100) : 0);
    const bar = (name: string, key: 'onTrack' | 'overdue' | 'noSeries', color: string, last: boolean) => ({
      name,
      type: 'bar',
      stack: 'cov',
      barMaxWidth: 16,
      itemStyle: { color, borderColor: p.bgContainer, borderWidth: 1, borderRadius: last ? [0, 4, 4, 0] : 0 },
      emphasis: { focus: 'series' },
      label: last
        ? {
            show: true,
            position: 'right',
            color: p.textSecondary,
            fontSize: 11,
            formatter: (x: { dataIndex: number }) => `${pct(rows[x.dataIndex]!)} %`,
          }
        : undefined,
      data: rows.map((d) => d[key]),
    });
    return {
      grid: { left: 8, right: 44, top: 30, bottom: 8, containLabel: true },
      legend: { top: 0, left: 0, icon: 'roundRect', itemWidth: 10, itemHeight: 10, itemGap: 16, textStyle: { color: p.textSecondary, fontSize: 12 } },
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow', shadowStyle: { color: mode === 'dark' ? 'rgba(255,255,255,.04)' : 'rgba(16,24,40,.04)' } },
        backgroundColor: p.bgElevated,
        borderColor: p.border,
        textStyle: { color: p.text, fontSize: 12 },
        formatter: (params: TooltipParam[]) => {
          const d = rows[params[0]?.dataIndex ?? -1];
          if (!d) return '';
          const lines = params
            .map((s) => `<div style="display:flex;justify-content:space-between;gap:24px">${s.marker}<span style="flex:1">${s.seriesName}</span><b>${s.value}</b></div>`)
            .join('');
          return `<div style="font-weight:600;margin-bottom:4px">${d.name} · ${tr('{x} % covered', { x: pct(d) })}</div>${lines}`;
        },
      },
      xAxis: { type: 'value', axisLabel: { color: p.chartAxis, fontSize: 11 }, splitLine: { lineStyle: { color: p.chartGrid } } },
      yAxis: {
        type: 'category',
        data: rows.map((d) => d.name),
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: p.textSecondary, fontSize: 12, width: 150, overflow: 'truncate' },
      },
      series: [bar(tr('On track'), 'onTrack', c.completed, false), bar(tr('Overdue'), 'overdue', c.overdue, false), bar(tr('No series'), 'noSeries', c.none, true)],
    };
  }, [rows, p, c, mode]);
  return (
    <EChart
      option={option}
      height={Math.max(180, rows.length * 30 + 50)}
      ariaLabel={tr('Growth talk coverage by division')}
      onClick={(e: EChartClickParams) => e.dataIndex != null && onSelect?.(rows[e.dataIndex]?.id ?? null)}
    />
  );
}

const total = (d: DivisionCoverage) => d.onTrack + d.overdue + d.noSeries;
