/** Location of people without a workplace, next to their country (as in the job board feeds). */
export const isRemote = (location: string | null) => location?.trim().toLowerCase() === 'remote';

/** `52.52, 13.405` as map services copy it; null if it is anything else. */
export function parseCoordinates(text: string): { latitude: number; longitude: number } | null {
  const m = /^\s*(-?\d{1,2}(?:\.\d+)?)\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/.exec(text);
  if (!m) return null;
  const [latitude, longitude] = [Number(m[1]), Number(m[2])];
  return Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180 ? { latitude, longitude } : null;
}
