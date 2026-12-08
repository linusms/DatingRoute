'use client';

import { useCallback, useRef, useState } from 'react';
import type { CoursePlace, DirectionLeg, DirectionResult, LegRoute, RouteLine, TransitMode } from '@/lib/types';
import { estimateTravelMs, katechToWgs84, placeDistanceMeters } from '@/lib/utils';
import { mainStopsByDay } from '@/lib/places';

class RouteFetchError extends Error {
  constructor(public code: string, message: string) {
    super(message);
  }
}

/** Legs fetched in this tab, so switching modes back and forth doesn't spend TMAP quota again. */
const legCache = new Map<string, { at: number; route: LegRoute }>();
const LEG_CACHE_MS = 60 * 60 * 1000;

const NOTICES: Record<string, string> = {
  not_configured: '도보·대중교통 경로 API(TMAP)가 연결되지 않아 직선거리로 예상한 시간이에요.',
  quota: '오늘 경로 조회 한도를 넘어 일부 구간은 직선거리로 예상했어요.',
  partial: '일부 구간은 경로를 찾지 못해 직선거리로 예상했어요.',
};

function coordOf(place: CoursePlace): [number, number] {
  const { lng, lat } = katechToWgs84(place.mapx, place.mapy);
  return [lng, lat];
}

async function readJson(res: Response): Promise<Record<string, unknown>> {
  return res.json().catch(() => ({}));
}

async function fetchLeg(mode: 'walking' | 'transit', a: [number, number], b: [number, number]): Promise<LegRoute> {
  const key = `${mode}:${a[0].toFixed(5)},${a[1].toFixed(5)}:${b[0].toFixed(5)},${b[1].toFixed(5)}`;
  const hit = legCache.get(key);
  if (hit && Date.now() - hit.at < LEG_CACHE_MS) return hit.route;
  const res = await fetch(`/api/route-leg?mode=${mode}&from=${a[0]},${a[1]}&to=${b[0]},${b[1]}`);
  const data = await readJson(res);
  if (!res.ok) throw new RouteFetchError(String(data.code || 'provider'), String(data.error || `경로 요청 실패 (${res.status})`));
  const route = data as unknown as LegRoute;
  legCache.set(key, { at: Date.now(), route });
  return route;
}

interface DrivingDay {
  path: Array<[number, number]>;
  legs: Array<{ distance: number; duration: number }>;
}

async function fetchDrivingDay(places: CoursePlace[]): Promise<DrivingDay> {
  const coords = places.map(coordOf).map(([lng, lat]) => `${lng},${lat}`);
  let url = `/api/directions?start=${coords[0]}&goal=${coords[coords.length - 1]}`;
  if (coords.length > 2) url += `&waypoints=${encodeURIComponent(coords.slice(1, -1).join('|'))}`;
  const res = await fetch(url);
  const data = await readJson(res);
  if (!res.ok || !Array.isArray(data.path) || !Array.isArray(data.legs)) {
    throw new RouteFetchError('provider', String(data.error || '자동차 경로를 불러오지 못했어요.'));
  }
  return data as unknown as DrivingDay;
}

/** Runs `fn` over `items` with at most `limit` calls in flight, keeping the order of results. */
async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

function estimatedLeg(a: CoursePlace, b: CoursePlace, mode: TransitMode): DirectionLeg {
  const meters = placeDistanceMeters(a, b);
  return {
    index: 0,
    name: '',
    fromId: a.id,
    toId: b.id,
    distance: Math.round(meters),
    duration: Math.round(estimateTravelMs(meters, mode)),
    estimated: true,
    path: [coordOf(a), coordOf(b)],
  };
}

/**
 * Routes for the course in the chosen mode:
 *  - driving: one NCP Directions call per day (all stops at once)
 *  - walking / transit: one TMAP call per leg (place → next place); a leg between two stops at
 *    the same spot (e.g. leaving the hotel and coming straight back) is 0 and not requested
 * Only main stops are routed: 플랜B stops stay off the route.
 * Legs that can't be routed fall back to straight-line estimates, flagged `estimated`.
 */
export function useDirections() {
  const [directions, setDirections] = useState<DirectionResult | null>(null);
  const [routeLines, setRouteLines] = useState<RouteLine[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const requestRef = useRef(0);

  const fetchDirections = useCallback(async (places: CoursePlace[], mode: TransitMode) => {
    const request = ++requestRef.current;
    const days = [...mainStopsByDay(places).entries()].filter(([, list]) => list.length >= 2);
    if (days.length === 0) {
      setDirections(null);
      setRouteLines(null);
      setNotice(null);
      setLoading(false);
      return;
    }
    setLoading(true);

    const legs: DirectionLeg[] = [];
    const lines: RouteLine[] = [];
    const problems = new Set<string>();
    const addEstimate = (day: number, a: CoursePlace, b: CoursePlace) => {
      const leg = estimatedLeg(a, b, mode);
      legs.push(leg);
      lines.push({ day, path: leg.path!, kind: 'estimate' });
    };

    try {
      if (mode === 'driving') {
        const results = await Promise.all(days.map(async ([day, list]) => {
          try { return { day, list, route: await fetchDrivingDay(list) }; } catch { return { day, list, route: null }; }
        }));
        for (const { day, list, route } of results) {
          if (!route || route.legs.length !== list.length - 1) {
            problems.add('partial');
            for (let i = 0; i < list.length - 1; i++) addEstimate(day, list[i], list[i + 1]);
            continue;
          }
          route.legs.forEach((leg, i) => {
            legs.push({ index: 0, name: '', fromId: list[i].id, toId: list[i + 1].id, distance: leg.distance, duration: leg.duration });
          });
          lines.push({ day, path: route.path, kind: 'drive' });
        }
      } else {
        const pairs = days.flatMap(([day, list]) => list.slice(0, -1).map((a, i) => ({ day, a, b: list[i + 1] })));
        // Once the provider says "no key" or "over quota", skip the remaining calls
        let stopCode: string | null = null;
        const results = await mapLimit(pairs, 3, async ({ day, a, b }) => {
          if (placeDistanceMeters(a, b) < 1) {
            return { day, a, b, route: { distance: 0, duration: 0, path: [coordOf(a), coordOf(b)] } as LegRoute | null };
          }
          if (stopCode) return { day, a, b, route: null as LegRoute | null };
          try {
            return { day, a, b, route: await fetchLeg(mode, coordOf(a), coordOf(b)) };
          } catch (err) {
            const code = err instanceof RouteFetchError ? err.code : 'provider';
            if (code === 'not_configured' || code === 'quota') {
              stopCode = code;
              problems.add(code);
            } else {
              problems.add('partial');
            }
            return { day, a, b, route: null };
          }
        });
        for (const { day, a, b, route } of results) {
          if (!route) {
            addEstimate(day, a, b);
            continue;
          }
          legs.push({ index: 0, name: '', fromId: a.id, toId: b.id, ...route });
          if (route.distance === 0) continue;
          if (mode === 'transit' && route.segments?.length) {
            for (const s of route.segments) lines.push({ day, path: s.path, kind: s.kind === 'walk' ? 'walk' : 'ride', color: s.color });
          } else {
            lines.push({ day, path: route.path, kind: 'walk' });
          }
        }
      }
    } catch (err) {
      console.error('[directions]', err);
      problems.add('partial');
    }

    if (request !== requestRef.current) return; // a newer request (or a reset) replaced this one
    setLoading(false);
    legs.forEach((leg, i) => { leg.index = i; });
    setDirections({
      mode,
      totalDistance: legs.reduce((sum, l) => sum + l.distance, 0),
      totalDuration: legs.reduce((sum, l) => sum + l.duration, 0),
      legs,
    });
    setRouteLines(lines);
    const key = ['not_configured', 'quota', 'partial'].find((k) => problems.has(k));
    setNotice(key ? NOTICES[key] : null);
  }, []);

  const clearDirections = useCallback(() => {
    requestRef.current++;
    setDirections(null);
    setRouteLines(null);
    setNotice(null);
    setLoading(false);
  }, []);

  return { directions, routeLines, loading, notice, fetchDirections, clearDirections };
}
