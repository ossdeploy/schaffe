/**
 * Renders a DAG with the client-side layered layout (lib/dag-layout) as an echarts `graph`
 * series (layout: 'none'). Primary edges: solid polylines through dummy nodes. Secondary edges:
 * dashed curves. The view box equals the layout's bounding box so the initial scale is 1:1
 * (labels and symbols never overlap); roam allows zoom/pan.
 */
import { AimOutlined, MinusOutlined, PlusOutlined } from '@ant-design/icons';
import { Tooltip } from 'antd';
import { useMemo, useRef } from 'react';
import { usePalette } from '@/components/providers/theme-context';
import { layoutDag, type DagLayoutOptions } from '@/lib/dag-layout';
import { fmtNumber } from '@/lib/format';
import { EChart, type EChartsCoreOption, type EChartsInstance } from './EChart';
import { tr } from '@/lib/i18n';

export interface GraphNode {
  id: string;
  label: string;
  color: string;
  size: number;
  /** shown inside the node */
  count?: number;
  sortKey?: string;
  minLayer?: number;
  /** HTML for the tooltip */
  tooltip?: string;
  faded?: boolean;
  bold?: boolean;
  /** ring around the node (e.g. the focused person) */
  ring?: boolean;
}

/** Black or white, whichever is easier to read on `#rrggbb`. */
const textOn = (color: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => (parseInt(color.slice(i, i + 2), 16) / 255) ** 2.2);
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b! > 0.18 ? '#000' : '#fff';
};

export interface GraphEdge {
  source: string;
  target: string;
  primary: boolean;
  /** override colour (e.g. for dotted reporting lines) */
  color?: string;
}

interface Props {
  nodes: GraphNode[];
  edges: GraphEdge[];
  layout?: DagLayoutOptions;
  /** px reserved right of the last layer for labels */
  labelSpace?: number;
  minHeight?: number;
  maxHeight?: number;
  onNodeClick?: (id: string) => void;
  secondaryColor?: string;
  ariaLabel?: string;
}

interface EData {
  id: string;
  dummy?: boolean;
}

export function LayeredGraph({
  nodes,
  edges,
  layout: layoutOpts,
  labelSpace = 190,
  minHeight = 360,
  maxHeight = 1200,
  onNodeClick,
  secondaryColor = '#8b5cf6',
  ariaLabel = 'Graph',
}: Props) {
  const p = usePalette();
  const chartRef = useRef<EChartsInstance | null>(null);
  const zoomRef = useRef(1);

  const layout = useMemo(
    () =>
      layoutDag(
        nodes.map((n) => ({ id: n.id, size: n.size, sortKey: n.sortKey, minLayer: n.minLayer })),
        edges.map((e) => ({ source: e.source, target: e.target, primary: e.primary })),
        { direction: 'LR', layerGap: 230, nodeGap: 7, ...layoutOpts },
      ),
    [nodes, edges, layoutOpts],
  );

  const pad = { top: 28, bottom: 28, left: 36 };
  const height = Math.max(minHeight, Math.min(maxHeight, layout.height + pad.top + pad.bottom));

  const option = useMemo<EChartsCoreOption>(() => {
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const index = new Map<string, number>();
    const data = layout.nodes.map((ln, i) => {
      index.set(ln.id, i);
      if (ln.dummy) {
        return { id: ln.id, name: ln.id, x: ln.x, y: ln.y, symbolSize: 0, dummy: true, label: { show: false }, tooltip: { show: false }, silent: true };
      }
      const n = byId.get(ln.id)!;
      const opacity = n.faded ? 0.18 : 1;
      return {
        id: n.id,
        name: n.label,
        x: ln.x,
        y: ln.y,
        symbolSize: n.size,
        itemStyle: {
          color: n.color,
          opacity,
          borderColor: n.ring ? p.text : p.bgContainer,
          borderWidth: n.ring ? 2.5 : 1.5,
          shadowBlur: n.ring ? 10 : 0,
          shadowColor: n.color,
        },
        label: {
          show: true,
          position: 'right',
          distance: 6,
          fontSize: 11.5,
          fontWeight: n.bold || n.ring ? 650 : 450,
          color: n.faded ? p.textTertiary : p.text,
          opacity: n.faded ? 0.5 : 1,
          textBorderColor: p.bgContainer,
          textBorderWidth: 4,
          // a node has one label (labelLayout would drop the offset): it starts in the node with the number, centred, and goes on with the name
          ...(n.count !== undefined && {
            position: ['50%', '50%'],
            offset: [-n.size / 2, 0],
            align: 'left',
            verticalAlign: 'middle',
            formatter: () => `{count|${fmtNumber(n.count)}}${n.label}`,
            rich: { count: { width: n.size, align: 'center', padding: [0, 6, 0, 0], color: textOn(n.color), fontSize: 11, fontWeight: 650, textBorderWidth: 0 } },
          }),
        },
        tooltipHtml: n.tooltip,
      };
    });

    const links: object[] = [];
    const fadedNode = (id: string) => byId.get(id)?.faded ?? false;
    for (const e of layout.edges) {
      const src = edges.find((x) => x.source === e.source && x.target === e.target);
      const faded = fadedNode(e.source) || fadedNode(e.target);
      if (e.primary) {
        for (let i = 0; i < e.path.length - 1; i++) {
          links.push({
            source: index.get(e.path[i]!),
            target: index.get(e.path[i + 1]!),
            lineStyle: { color: src?.color ?? p.chartAxis, width: 1.2, opacity: faded ? 0.12 : 0.55, curveness: 0, type: 'solid' },
          });
        }
      } else {
        links.push({
          source: index.get(e.source),
          target: index.get(e.target),
          lineStyle: { color: src?.color ?? secondaryColor, width: 1.1, opacity: faded ? 0.08 : 0.5, curveness: 0.16, type: [4, 4] },
        });
      }
    }

    return {
      animationDurationUpdate: 300,
      tooltip: {
        trigger: 'item',
        confine: true,
        backgroundColor: p.bgElevated,
        borderColor: p.border,
        textStyle: { color: p.text, fontSize: 12 },
        formatter: (params: { dataType: string; data: { tooltipHtml?: string; dummy?: boolean } }) =>
          params.dataType === 'node' && !params.data.dummy ? (params.data.tooltipHtml ?? '') : '',
      },
      series: [
        {
          type: 'graph',
          layout: 'none',
          coordinateSystem: undefined,
          roam: true,
          scaleLimit: { min: 0.2, max: 4 },
          // text keeps its size when zooming, so nodes with a number in them do too (echarts reads 0 as 1)
          nodeScaleRatio: nodes.some((n) => n.count !== undefined) ? 1e-6 : 0.6,
          left: pad.left,
          top: pad.top,
          // echarts pads a zero-extent axis to 2 units; match it or symbols get squashed
          width: layout.width || 2,
          height: layout.height || 2,
          symbol: 'circle',
          data,
          links,
          edgeSymbol: ['none', 'none'],
          emphasis: { focus: 'adjacency', label: { fontWeight: 700 }, lineStyle: { width: 2, opacity: 1 } },
          blur: { itemStyle: { opacity: 0.15 }, lineStyle: { opacity: 0.06 }, label: { opacity: 0.25 } },
          z: 2,
        },
      ],
    };
  }, [layout, nodes, edges, p, secondaryColor, pad.left, pad.top]);

  const zoom = (factor: number) => {
    const chart = chartRef.current;
    if (!chart) return;
    zoomRef.current = Math.max(0.2, Math.min(4, zoomRef.current * factor));
    chart.setOption({ series: [{ zoom: zoomRef.current }] });
  };
  const reset = () => {
    const chart = chartRef.current;
    if (!chart) return;
    zoomRef.current = 1;
    chart.setOption({ ...option, backgroundColor: 'transparent' }, { notMerge: true });
  };

  const contentWidth = layout.width + pad.left + labelSpace;

  return (
    <div className="k-graph-wrap">
      <div className="k-graph-scroll">
        <div style={{ minWidth: Math.min(contentWidth, 2400) }}>
          <EChart
            option={option}
            height={height}
            ariaLabel={ariaLabel}
            onReady={(c) => (chartRef.current = c)}
            onClick={(e) => {
              const d = e.data as EData | undefined;
              if (e.dataType === 'node' && d && !d.dummy) onNodeClick?.(d.id);
            }}
          />
        </div>
      </div>
      <div className="k-graph-controls">
        <Tooltip title={tr('Zoom in')} placement="left">
          <button type="button" className="k-icon-btn" onClick={() => zoom(1.25)} aria-label={tr('Zoom in')}>
            <PlusOutlined />
          </button>
        </Tooltip>
        <Tooltip title={tr('Zoom out')} placement="left">
          <button type="button" className="k-icon-btn" onClick={() => zoom(0.8)} aria-label={tr('Zoom out')}>
            <MinusOutlined />
          </button>
        </Tooltip>
        <Tooltip title={tr('Reset view')} placement="left">
          <button type="button" className="k-icon-btn" onClick={reset} aria-label={tr('Reset view')}>
            <AimOutlined />
          </button>
        </Tooltip>
      </div>
    </div>
  );
}
