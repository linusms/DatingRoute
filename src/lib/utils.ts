import type { CoursePlace, TransitMode } from '@/lib/types';

/**
 * Format meters to a human-readable distance string.
 */
export function formatDistance(meters: number): string {
  if (meters < 1000) return `${Math.round(meters)}m`;
  return `${(meters / 1000).toFixed(1)}km`;
}

/**
 * Format milliseconds to a human-readable duration string.
 */
export function formatDuration(ms: number): string {
  const totalMinutes = Math.round(ms / 60000);
  if (totalMinutes < 60) return `${totalMinutes}분`;
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  return mins > 0 ? `${hours}시간 ${mins}분` : `${hours}시간`;
}

/**
 * Get straight line distance in meters between two WGS84 coordinates using Haversine formula
 */
export function getStraightLineDistance(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371e3; // metres
  const φ1 = lat1 * Math.PI/180; // φ, λ in radians
  const φ2 = lat2 * Math.PI/180;
  const Δφ = (lat2-lat1) * Math.PI/180;
  const Δλ = (lon2-lon1) * Math.PI/180;

  const a = Math.sin(Δφ/2) * Math.sin(Δφ/2) +
            Math.cos(φ1) * Math.cos(φ2) *
            Math.sin(Δλ/2) * Math.sin(Δλ/2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
  return R * c; // in metres
}

/**
 * Calculate walking time in milliseconds based on distance in meters.
 * Assumes average walking speed of 4 km/h (1.11 meters/second).
 * Adds 20% penalty for city routing detours since it's based on straight line.
 */
export function getWalkingTimeMs(distanceMeters: number): number {
  const speedMetersPerSecond = 1.11;
  const penaltyFactor = 1.2;
  const seconds = (distanceMeters * penaltyFactor) / speedMetersPerSecond;
  return Math.round(seconds * 1000);
}

/**
 * Korean "to" particle for a place name: "호텔로", "서울숲으로", "서울로" (ㄹ takes 로).
 * Names that do not end in Hangul get "(으)로".
 */
export function josaRo(word: string): string {
  const text = word.trimEnd();
  const last = text.charCodeAt(text.length - 1);
  if (last >= 0xac00 && last <= 0xd7a3) {
    const finalConsonant = (last - 0xac00) % 28;
    return `${text}${finalConsonant === 0 || finalConsonant === 8 ? '로' : '으로'}`;
  }
  return `${text}(으)로`;
}

/**
 * Strip HTML tags from a string (for Naver search results).
 */
export function stripHtml(html: string): string {
  return html.replace(/<[^>]*>/g, '');
}

/**
 * Convert Naver KATECH coordinates (mapx/mapy as integers from local search)
 * to WGS84 longitude/latitude.
 *
 * Naver local search API returns mapx/mapy values that are already
 * WGS84 coordinates but multiplied by 10,000,000.
 */
export function katechToWgs84(mapx: unknown, mapy: unknown): { lng: number; lat: number } {
  const x = typeof mapx === 'number' ? mapx : parseFloat(String(mapx));
  const y = typeof mapy === 'number' ? mapy : parseFloat(String(mapy));
  if (!x || !y || isNaN(x) || isNaN(y)) {
    return { lng: 126.978, lat: 37.5665 };
  }
  const lng = x > 1000 ? x / 10_000_000 : x;
  const lat = y > 1000 ? y / 10_000_000 : y;
  return { lng, lat };
}

/**
 * Parse Naver local search category string into a FacilityType.
 * e.g. "한식>갈비" → 'restaurant', "카페,디저트" → 'cafe'
 */
export function parseCategoryToFacility(category: string): import('@/lib/types').FacilityType {
  if (!category) return 'other';
  const c = category.toLowerCase();

  if (/(카페|커피|디저트|베이커리|제과)/.test(c)) return 'cafe';
  if (/(바|펍|주점|술집|와인|이자카야|호프)/.test(c)) return 'bar';
  if (/(음식|식당|한식|중식|일식|양식|분식|치킨|피자|패스트|뷔페|맛집|고기|해물|국밥|라멘|파스타|레스토랑|갈비|삼겹|초밥|스시|브런치)/.test(c)) return 'restaurant';
  if (/(미술|박물관|갤러리|전시|공연|극장|영화|문화|도서관|역사|기념관|시네마|cgv|롯데시네마|메가박스)/.test(c)) return 'culture';
  if (/(공원|산책|정원|수목원|산|해변|호수|강|자연|유원지|테마파크|놀이공원)/.test(c)) return 'park';
  if (/(쇼핑|마트|백화점|시장|아울렛|편의점|의류|잡화|뷰티|화장품)/.test(c)) return 'shopping';
  if (/(오락|볼링|노래|방탈출|스포츠|게임|pc방|찜질|사우나|스파|요가|헬스|클라이밍|레저)/.test(c)) return 'entertainment';
  if (/(호텔|모텔|숙박|펜션|리조트|게스트)/.test(c)) return 'accommodation';

  return 'other';
}

/** Naver's top-level groups, matched against the first level of a category path (order matters) */
const MAJOR_CATEGORIES: [string, RegExp][] = [
  ['카페', /카페|디저트|베이커리|제과|커피|빙수|아이스크림|찻집|전통차/],
  ['술집', /술집|주점|호프|이자카야|포장마차/],
  ['음식점', /음식|한식|중식|일식|양식|분식|뷔페|치킨|패스트푸드|햄버거|피자|고기|해물|생선|국수|냉면|레스토랑|브런치|샌드위치|샐러드|도시락/],
  ['여행·명소', /여행|명소|관광|공원|유원지|테마파크|해수욕장|해변/],
  ['문화·예술', /문화|예술|영화|공연|전시|미술|박물|갤러리|기념관|과학관/],
  ['쇼핑', /쇼핑|유통|패션|의류|잡화|가구|인테리어|서점|백화점|시장|아울렛|화장품|소품|문구|꽃/],
  ['숙박', /숙박|호텔|모텔|펜션|리조트|게스트하우스|캠핑|글램핑/],
  ['스포츠·오락', /스포츠|오락|레저|게임|방탈출|볼링|노래|당구|클라이밍|골프/],
];

/**
 * Naver's major category ("대분류") of a local-search category path, e.g. "카페,디저트>북카페" → "카페".
 * Naver files some places under a generic "음식점" first ("음식점>카페,디저트", "음식점>술집>요리주점")
 * and others under their own group ("카페,디저트>카페", "한식>생선회"), so the level under "음식점" is
 * used in that case, and known groups are matched by name. Empty when there is no category.
 */
export function majorCategory(category: string): string {
  const levels = category.split('>').map((s) => s.trim()).filter(Boolean);
  if (levels.length === 0) return '';
  const top = levels[0] === '음식점' && levels[1] ? levels[1] : levels[0];
  for (const [name, pattern] of MAJOR_CATEGORIES) if (pattern.test(top)) return name;
  return top.replace(/,/g, '·');
}

/**
 * Convert YYYYMMDD to YYYY-MM-DD
 */
export function tourDateToISO(yyyymmdd: string): string {
  if (yyyymmdd.length !== 8) return yyyymmdd;
  return `${yyyymmdd.slice(0, 4)}-${yyyymmdd.slice(4, 6)}-${yyyymmdd.slice(6, 8)}`;
}

/**
 * Optimize route using Nearest Neighbor TSP heuristic.
 * Keeps the starting point fixed (default index 0).
 */
export function optimizeRouteTSP(places: CoursePlace[], startIdx = 0): CoursePlace[] {
  if (places.length <= 2) return places; // No need to sort

  const unvisited = [...places];
  const sorted: CoursePlace[] = [];

  // Start with the specified starting place
  let current = unvisited.splice(startIdx, 1)[0];
  sorted.push(current);

  while (unvisited.length > 0) {
    let nearestIdx = -1;
    let minDistance = Infinity;

    const { lng: currLng, lat: currLat } = katechToWgs84(current.mapx, current.mapy);

    for (let i = 0; i < unvisited.length; i++) {
      const candidate = unvisited[i];
      const { lng: candLng, lat: candLat } = katechToWgs84(candidate.mapx, candidate.mapy);
      const dist = getStraightLineDistance(currLat, currLng, candLat, candLng);

      if (dist < minDistance) {
        minDistance = dist;
        nearestIdx = i;
      }
    }

    current = unvisited.splice(nearestIdx, 1)[0];
    sorted.push(current);
  }

  // Update order property
  return sorted.map((p, i) => ({ ...p, order: i }));
}

/**
 * Rough door-to-door travel time for a straight-line distance, used when no route is available
 * (before "경로 생성", or when a routing provider fails for a leg).
 */
export function estimateTravelMs(straightMeters: number, mode: TransitMode): number {
  if (mode === 'walking') return getWalkingTimeMs(straightMeters);
  if (mode === 'driving') return ((straightMeters * 1.3) / 25000) * 3600000 + 5 * 60000;
  // Transit: short hops are walked; otherwise ~20km/h plus ~12 min of walking to stops and waiting
  if (straightMeters < 800) return getWalkingTimeMs(straightMeters);
  return ((straightMeters * 1.35) / 20000) * 3600000 + 12 * 60000;
}

/** Straight-line distance in meters between two places (Naver mapx/mapy). */
export function placeDistanceMeters(a: { mapx: number; mapy: number }, b: { mapx: number; mapy: number }): number {
  const pa = katechToWgs84(a.mapx, a.mapy);
  const pb = katechToWgs84(b.mapx, b.mapy);
  return getStraightLineDistance(pa.lat, pa.lng, pb.lat, pb.lng);
}

/** "#D96C5C" → black or white, whichever reads better on that background. */
export function readableTextOn(hex: string): '#FFFFFF' | '#1F2220' {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return '#FFFFFF';
  const n = parseInt(m[1], 16);
  const channel = (c: number) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  const luminance = 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
  return luminance > 0.45 ? '#1F2220' : '#FFFFFF';
}
