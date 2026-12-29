import { useQuery } from '@tanstack/react-query';
import { registerMap } from 'echarts/core';
import { useMemo } from 'react';
import { usePeopleByCountry, type PeopleFilters } from '@/api/people';
import worldUrl from '@/assets/world.json?url';
import { EChart, type EChartsCoreOption } from '@/components/charts/EChart';
import { usePalette } from '@/components/providers/theme-context';
import { CardSkeleton, QueryError } from '@/components/ui/states';
import { CHART } from '@/lib/colors';
import { fmtNumber } from '@/lib/format';
import { useWorkplaces } from '@/api/workplaces';
import { isRemote } from '@/lib/coordinates';
import { mapExtent, type GeoBox } from '@/lib/map-extent';

const countryNames = new Intl.DisplayNames(['en'], { type: 'region' });

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Registers the outlines with echarts and returns each country's bounding box. */
async function loadWorld(): Promise<Map<string, GeoBox>> {
  const res = await fetch(worldUrl);
  if (!res.ok) throw new Error('Could not load the map');
  const world = (await res.json()) as { features: Array<{ properties: { name: string; box: GeoBox } }> };
  registerMap('world', world as unknown as Parameters<typeof registerMap>[1]);
  return new Map(world.features.map((f) => [f.properties.name, f.properties.box]));
}

/** People per country, zoomed to the country or continent of the workplaces, with a point per workplace that has coordinates. */
export function PeopleMap({ filters }: { filters: PeopleFilters }) {
  const p = usePalette();
  const world = useQuery({ queryKey: ['world-map'], queryFn: loadWorld, staleTime: Infinity, gcTime: Infinity });
  const people = usePeopleByCountry(filters);
  const workplaces = useWorkplaces();

  const option = useMemo<EChartsCoreOption | null>(() => {
    if (!world.data || !people.data) return null;
    const shown = people.data.countries.filter((c) => world.data.has(c.country));
    const max = Math.max(1, ...shown.map((c) => c.count));
    const located = new Map((workplaces.data ?? []).filter((w) => w.latitude !== null).map((w) => [w.name, w]));
    const points = people.data.locations.flatMap(([name, count]) => {
      const w = located.get(name);
      return w?.latitude != null && w.longitude !== null ? [{ name, value: [w.longitude, w.latitude, count] }] : [];
    });
    const maxPoint = Math.max(1, ...points.map((x) => x.value[2]!));
    // remote people alone do not widen the map
    const offices = shown.filter((c) => c.locations.some(([l]) => located.has(l)));
    const extent = mapExtent((offices.length ? offices : shown).map((c) => world.data.get(c.country)!));
    return {
      tooltip: {
        backgroundColor: p.bgElevated,
        borderColor: p.border,
        textStyle: { color: p.text, fontSize: 12 },
        formatter: ({ name, seriesType, value }: { name: string; seriesType: string; value: number[] }) => {
          if (seriesType === 'scatter') return `<b>${escapeHtml(name)} · ${fmtNumber(value[2])}</b>`;
          const c = shown.find((x) => x.country === name);
          if (!c) return '';
          const rows = c.locations.map(([l, n]) => `<div>${escapeHtml(l)}: ${fmtNumber(n)}</div>`).join('');
          return `<b>${escapeHtml(countryNames.of(name) ?? name)} · ${fmtNumber(c.count)}</b>${rows}`;
        },
      },
      geo: {
        map: 'world',
        left: 0,
        right: 0,
        top: 0,
        bottom: 0,
        preserveAspect: 'contain',
        ...(extent && { boundingCoords: [[extent[0], extent[3]], [extent[2], extent[1]]] }),
        roam: true,
        scaleLimit: { min: 1, max: 40 },
        selectedMode: false,
        label: { show: false },
        itemStyle: { areaColor: p.border, borderColor: p.bgContainer },
        emphasis: { disabled: true },
      },
      series: [
        {
          type: 'map',
          map: 'world',
          geoIndex: 0,
          data: shown.map((c) => {
            // square root, so that small offices stay visible next to the headquarters
            const opacity = 0.3 + 0.7 * Math.sqrt(c.count / max);
            const alpha = Math.round(opacity * 255).toString(16);
            return {
              name: c.country,
              value: c.count,
              itemStyle: { areaColor: `${CHART.employees}${alpha}` },
              // the points show their own numbers
              label: { show: !c.locations.some(([l]) => located.has(l)), formatter: fmtNumber(c.count), color: opacity > 0.6 ? '#fff' : p.text, fontWeight: 600 },
            };
          }),
        },
        {
          type: 'scatter',
          coordinateSystem: 'geo',
          data: points,
          symbolSize: (v: number[]) => 16 + 22 * Math.sqrt(v[2]! / maxPoint),
          itemStyle: { color: CHART.employees, borderColor: p.bgContainer, borderWidth: 1.5 },
          label: { show: true, formatter: ({ value }: { value: number[] }) => fmtNumber(value[2]), color: '#fff', fontSize: 11, fontWeight: 600 },
        },
      ],
    };
  }, [world.data, people.data, workplaces.data, p]);

  if (world.isError) return <QueryError error={world.error} onRetry={() => void world.refetch()} compact />;
  if (people.isError) return <QueryError error={people.error} onRetry={() => void people.refetch()} compact />;
  if (!option || !people.data || !world.data) return <CardSkeleton rows={6} />;

  const shown = people.data.countries.filter((c) => world.data.has(c.country));
  const missing = people.data.total - shown.reduce((sum, c) => sum + c.count, 0);
  const remote = people.data.locations.filter(([l]) => isRemote(l)).reduce((sum, [, n]) => sum + n, 0);
  const summary = shown.map((c) => `${countryNames.of(c.country) ?? c.country} ${c.count}`).join(', ');
  return (
    <>
      <EChart option={option} height={420} ariaLabel={`People per country: ${summary || 'none'}`} />
      <span className="k-muted">
        Points are workplaces, the colour of a country counts everyone there. Scroll to zoom.{remote > 0 && ` Remote: ${fmtNumber(remote)}.`}
        {missing > 0 && ` Not on the map: ${fmtNumber(missing)} without a known country.`}
      </span>
    </>
  );
}
