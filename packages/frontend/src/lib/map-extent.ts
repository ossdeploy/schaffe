/** [west, south, east, north] in degrees */
export type GeoBox = [number, number, number, number];

const PADDING = 2;

/** The map section that shows all boxes; `null` = whole world (nothing to show, or countries on both hemispheres). */
export function mapExtent(boxes: GeoBox[]): GeoBox | null {
  const north = boxes.filter(([, s, , n]) => s + n >= 0).length;
  if (boxes.length === 0 || (north > 0 && north < boxes.length)) return null;
  return [
    Math.max(-180, Math.min(...boxes.map((b) => b[0])) - PADDING),
    Math.max(-90, Math.min(...boxes.map((b) => b[1])) - PADDING),
    Math.min(180, Math.max(...boxes.map((b) => b[2])) + PADDING),
    Math.min(90, Math.max(...boxes.map((b) => b[3])) + PADDING),
  ];
}
