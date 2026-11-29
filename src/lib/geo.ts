/** "127.0276,37.4979" → { lng, lat }, only for points around the Korean peninsula. */
export function parseLngLat(value: string | null): { lng: number; lat: number } | null {
  if (!value) return null;
  const [lng, lat] = value.split(',').map(Number);
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) return null;
  if (lat < 32 || lat > 39.5 || lng < 124 || lng > 132.5) return null;
  return { lng, lat };
}
