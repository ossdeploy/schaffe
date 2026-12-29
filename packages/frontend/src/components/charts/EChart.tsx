/**
 * Thin echarts wrapper: tree-shaken core, re-inits on theme change, resizes with its container
 * (ResizeObserver), forwards click events. Options are applied with `notMerge` by default.
 */
import { useEffect, useRef, type CSSProperties } from 'react';
import * as echarts from 'echarts/core';
import { BarChart, GraphChart, LineChart, MapChart, ScatterChart } from 'echarts/charts';
import { AxisPointerComponent, DataZoomComponent, GeoComponent, GridComponent, LegendComponent, TooltipComponent } from 'echarts/components';
import { LabelLayout } from 'echarts/features';
import { CanvasRenderer } from 'echarts/renderers';
import type { EChartsCoreOption } from 'echarts/core';
import { useThemeMode } from '@/components/providers/theme-context';

echarts.use([LineChart, BarChart, GraphChart, MapChart, ScatterChart, GeoComponent, GridComponent, LegendComponent, TooltipComponent, AxisPointerComponent, DataZoomComponent, LabelLayout, CanvasRenderer]);

export type { EChartsCoreOption };
export type EChartsInstance = echarts.ECharts;

export interface EChartClickParams {
  dataType?: string;
  data?: unknown;
  name?: string;
  seriesIndex?: number;
  dataIndex?: number;
}

interface Props {
  option: EChartsCoreOption;
  height?: number | string;
  style?: CSSProperties;
  className?: string;
  notMerge?: boolean;
  onClick?: (p: EChartClickParams) => void;
  onReady?: (chart: echarts.ECharts) => void;
  ariaLabel?: string;
}

export function EChart({ option, height = 280, style, className, notMerge = true, onClick, onReady, ariaLabel }: Props) {
  const ref = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<echarts.ECharts | null>(null);
  const { mode } = useThemeMode();
  const clickRef = useRef(onClick);
  const readyRef = useRef(onReady);
  useEffect(() => {
    clickRef.current = onClick;
    readyRef.current = onReady;
  });

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const chart = echarts.init(el, mode === 'dark' ? 'dark' : undefined, { renderer: 'canvas' });
    chartRef.current = chart;
    chart.on('click', (p) => clickRef.current?.(p as EChartClickParams));
    const ro = new ResizeObserver(() => chart.resize());
    ro.observe(el);
    readyRef.current?.(chart);
    return () => {
      ro.disconnect();
      chart.dispose();
      chartRef.current = null;
    };
  }, [mode]);

  useEffect(() => {
    chartRef.current?.setOption({ backgroundColor: 'transparent', ...option }, { notMerge });
  }, [option, notMerge, mode]);

  return <div ref={ref} role="img" aria-label={ariaLabel} className={className} style={{ width: '100%', height, ...style }} />;
}
