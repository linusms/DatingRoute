import type { CoursePlace } from './types';
import { getStraightLineDistance, katechToWgs84 } from './utils';
import { isStop, whereIs } from './places';
import { makeRow } from './placeEdits';
import { optimizeDayStops } from './dayPlan';

/** 보관함 places that are on no day yet (플랜B counts as on a day; 보관함's isHold is ignored). */
function undistributed(places: CoursePlace[]): CoursePlace[] {
  return places.filter((p) => (p.day ?? 0) === 0 && whereIs(places, p).days.length === 0);
}

export function hasUndistributed(places: CoursePlace[]): boolean {
  return undistributed(places).length > 0;
}

type LatLng = { lat: number; lng: number };

function coordsOf(p: CoursePlace): LatLng {
  const { lat, lng } = katechToWgs84(p.mapx, p.mapy);
  return { lat, lng };
}

/**
 * "🤖 날짜별 자동 분배": spreads 보관함 places that are on no day over Day 1..dayCount with
 * K-Means (seeded by each day's existing stops), adds them as fresh stops, and optimizes the
 * days that received places. Stops on days past dayCount stay where they are.
 */
export function autoDistributePlaces(places: CoursePlace[], dayCount: number, addedBy?: string): CoursePlace[] {
  const pending = undistributed(places);
  if (pending.length === 0 || dayCount < 1) return places;

  const assigned = places.filter((p) => isStop(p) && (p.day as number) <= dayCount);
  const beyond = places.filter((p) => isStop(p) && (p.day as number) > dayCount);
  const storage = places.filter((p) => (p.day ?? 0) === 0);
  const pendingCoords = pending.map((p) => ({ place: p, coords: coordsOf(p) }));

  // Days that already have stops start at their center
  const centroids: Record<number, LatLng> = {};
  for (let d = 1; d <= dayCount; d++) {
    const dayStops = assigned.filter((p) => p.day === d);
    if (dayStops.length === 0) continue;
    const sum = dayStops.map(coordsOf).reduce((acc, c) => ({ lat: acc.lat + c.lat, lng: acc.lng + c.lng }), { lat: 0, lng: 0 });
    centroids[d] = { lat: sum.lat / dayStops.length, lng: sum.lng / dayStops.length };
  }

  // Empty days start at the pending place farthest from every existing center (K-Means++ style)
  for (let d = 1; d <= dayCount; d++) {
    if (centroids[d]) continue;
    const existing = Object.values(centroids);
    let bestIdx = Math.floor(Math.random() * pendingCoords.length);
    if (existing.length > 0) {
      let maxDist = -1;
      pendingCoords.forEach(({ coords }, i) => {
        const minDist = Math.min(...existing.map((c) => getStraightLineDistance(c.lat, c.lng, coords.lat, coords.lng)));
        if (minDist > maxDist) { maxDist = minDist; bestIdx = i; }
      });
    }
    centroids[d] = { ...pendingCoords[bestIdx].coords };
  }

  let assignments: Record<string, number> = {};
  for (let iter = 0; iter < 10; iter++) {
    assignments = {};
    const sums: Record<number, { lat: number; lng: number; count: number }> = {};
    for (let d = 1; d <= dayCount; d++) {
      sums[d] = { lat: 0, lng: 0, count: 0 };
      for (const p of assigned.filter((s) => s.day === d)) {
        const c = coordsOf(p);
        sums[d].lat += c.lat;
        sums[d].lng += c.lng;
        sums[d].count += 1;
      }
    }
    for (const { place, coords } of pendingCoords) {
      let bestDay = 1;
      let minDist = Infinity;
      for (let d = 1; d <= dayCount; d++) {
        const dist = getStraightLineDistance(centroids[d].lat, centroids[d].lng, coords.lat, coords.lng);
        if (dist < minDist) { minDist = dist; bestDay = d; }
      }
      assignments[place.id] = bestDay;
      sums[bestDay].lat += coords.lat;
      sums[bestDay].lng += coords.lng;
      sums[bestDay].count += 1;
    }
    let changed = false;
    for (let d = 1; d <= dayCount; d++) {
      if (sums[d].count === 0) continue;
      const next = { lat: sums[d].lat / sums[d].count, lng: sums[d].lng / sums[d].count };
      if (Math.abs(centroids[d].lat - next.lat) > 0.0001 || Math.abs(centroids[d].lng - next.lng) > 0.0001) changed = true;
      centroids[d] = next;
    }
    if (!changed) break;
  }

  const days: CoursePlace[] = [];
  for (let d = 1; d <= dayCount; d++) {
    const existing = assigned.filter((p) => p.day === d);
    const added = pending.filter((p) => assignments[p.id] === d).map((p) => makeRow(p, d, addedBy));
    days.push(...(added.length > 0 ? optimizeDayStops([...existing, ...added]) : existing));
  }
  return [...days, ...beyond, ...storage];
}
