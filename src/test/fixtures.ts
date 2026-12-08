import type { CoursePlace } from '@/lib/types';

/** Naver-style coordinates (WGS84 × 1e7) for a longitude/latitude. */
export const at = (lng: number, lat: number) => ({ mapx: Math.round(lng * 1e7), mapy: Math.round(lat * 1e7) });

/**
 * A course row for tests. Rows share the default spot at(127, 37.5), so unless a test gives
 * coordinates, only the title decides whether two rows are the same place.
 */
export function row(id: string, title: string, day = 0, extra: Partial<CoursePlace> = {}): CoursePlace {
  return {
    id,
    title,
    category: '',
    address: '',
    roadAddress: '',
    ...at(127, 37.5),
    link: '',
    description: '',
    order: 0,
    memo: '',
    day,
    reactions: {},
    ...extra,
  };
}
