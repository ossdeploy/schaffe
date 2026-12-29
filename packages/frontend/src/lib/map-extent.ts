/** [west, south, east, north] in degrees */
export type GeoBox = [number, number, number, number];

const PADDING = 1;

/** Rough boxes; a country belongs to the first one that contains the centre of its own box. */
const CONTINENTS: GeoBox[] = [
  [-25, 34, 45, 72], // Europe
  [-20, -36, 52, 38], // Africa
  [-82, -56, -34, 13], // South America
  [-170, 7, -50, 84], // North America
  [110, -48, 180, 0], // Oceania
  [25, -11, 180, 78], // Asia
];
const continentOf = ([west, south, east, north]: GeoBox) => {
  const [x, y] = [(west + east) / 2, (south + north) / 2];
  return CONTINENTS.find(([w, s, e, n]) => x >= w && x <= e && y >= s && y <= n);
};

/** The map section for some countries: a single one fills the map, several show their continent; `null` = whole world. */
export function mapExtent(countries: GeoBox[]): GeoBox | null {
  const [first] = countries;
  if (!first) return null;
  if (countries.length === 1) {
    const [west, south, east, north] = first;
    return [Math.max(-180, west - PADDING), Math.max(-90, south - PADDING), Math.min(180, east + PADDING), Math.min(90, north + PADDING)];
  }
  const continent = continentOf(first);
  return continent && countries.every((c) => continentOf(c) === continent) ? continent : null;
}
