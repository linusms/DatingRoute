import 'server-only';
import type { LegRoute, LngLatPath, RouteSegment } from './types';
import { getStraightLineDistance } from './utils';

/*
 * TMAP (SK open API) walking and public-transit routes. Naver Cloud's Directions API only does driving.
 *  - Walking:  POST https://apis.openapi.sk.com/tmap/routes/pedestrian?version=1  (form body, GeoJSON reply)
 *  - Transit:  POST https://apis.openapi.sk.com/transit/routes                  (JSON body)
 * Both use the `appKey` header (TMAP_APP_KEY). TMAP's terms allow keeping results for under 24 hours.
 */

export interface LngLat { lng: number; lat: number }

export type TmapErrorCode = 'not_configured' | 'quota' | 'no_route' | 'too_close' | 'provider';

export class TmapError extends Error {
  constructor(public code: TmapErrorCode, message: string, public httpStatus = 502) {
    super(message);
  }
}

const PEDESTRIAN_URL = 'https://apis.openapi.sk.com/tmap/routes/pedestrian?version=1';
const TRANSIT_URL = 'https://apis.openapi.sk.com/transit/routes';
const TIMEOUT_MS = 8000;
const PAUSE_MS = 10 * 60 * 1000;

// After a quota or key error, stop calling that product for a while instead of failing every leg
const pausedUntil: Record<'walking' | 'transit', number> = { walking: 0, transit: 0 };

function appKey(): string {
  const key = process.env.TMAP_APP_KEY;
  if (!key) throw new TmapError('not_configured', 'TMAP_APP_KEY가 설정되지 않았습니다.', 503);
  return key;
}

export function hasTmap(): boolean {
  return !!process.env.TMAP_APP_KEY;
}

function checkPaused(product: 'walking' | 'transit') {
  if (Date.now() < pausedUntil[product]) {
    throw new TmapError('quota', 'TMAP 사용량 한도를 넘었거나 권한이 없어 잠시 쉬고 있어요.', 429);
  }
}

/** Quota or key problems: TMAP will keep refusing for a while, so the caller pauses. */
export function isQuotaReply(status: number, body: string): boolean {
  return status === 429 || status === 401 || status === 403 || (status >= 400 && status < 500 && /quota|exceed|한도/i.test(body));
}

/** Maps a failed HTTP reply to an error; quota and key problems pause the product. */
function httpError(product: 'walking' | 'transit', status: number, body: string): TmapError {
  if (isQuotaReply(status, body)) {
    pausedUntil[product] = Date.now() + PAUSE_MS;
    return new TmapError('quota', `TMAP ${product === 'transit' ? '대중교통' : '보행자'} API를 쓸 수 없어요 (${status}).`, 429);
  }
  return new TmapError('provider', `TMAP 응답 오류 (${status})`, 502);
}

/** "127.02,37.50 127.03,37.51" → [[127.02, 37.50], [127.03, 37.51]] */
function parseLineString(text: unknown): LngLatPath {
  if (typeof text !== 'string') return [];
  const out: LngLatPath = [];
  for (const pair of text.trim().split(/\s+/)) {
    const [x, y] = pair.split(',').map(Number);
    if (Number.isFinite(x) && Number.isFinite(y)) out.push([x, y]);
  }
  return out;
}

function appendPath(target: LngLatPath, points: LngLatPath) {
  for (const p of points) {
    const last = target[target.length - 1];
    if (!last || last[0] !== p[0] || last[1] !== p[1]) target.push(p);
  }
}

/* ─────────── Walking ─────────── */

export async function tmapPedestrian(from: LngLat, to: LngLat): Promise<LegRoute> {
  checkPaused('walking');
  const body = new URLSearchParams({
    startX: String(from.lng),
    startY: String(from.lat),
    endX: String(to.lng),
    endY: String(to.lat),
    // Required by the API (used only in its turn-by-turn text); no place names are sent
    startName: '출발',
    endName: '도착',
    reqCoordType: 'WGS84GEO',
    resCoordType: 'WGS84GEO',
    searchOption: '0',
  });
  const res = await fetch(PEDESTRIAN_URL, {
    method: 'POST',
    headers: { appKey: appKey(), Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const text = await res.text();
  if (!res.ok) throw httpError('walking', res.status, text);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let data: any;
  try { data = JSON.parse(text); } catch { throw new TmapError('provider', 'TMAP 보행자 응답을 읽지 못했어요.'); }
  const features = Array.isArray(data?.features) ? data.features : [];
  if (features.length === 0) throw new TmapError('no_route', '도보 경로를 찾지 못했어요.', 404);

  let distance = 0;
  let seconds = 0;
  let lineDistance = 0;
  let lineSeconds = 0;
  const path: LngLatPath = [];
  for (const f of features) {
    const props = f?.properties ?? {};
    if (f?.geometry?.type === 'Point' && props.pointType === 'SP') {
      distance = Number(props.totalDistance) || 0;
      seconds = Number(props.totalTime) || 0;
    } else if (f?.geometry?.type === 'LineString' && Array.isArray(f.geometry.coordinates)) {
      appendPath(path, f.geometry.coordinates.filter((c: unknown) => Array.isArray(c) && c.length >= 2) as LngLatPath);
      lineDistance += Number(props.distance) || 0;
      lineSeconds += Number(props.time) || 0;
    }
  }
  if (path.length < 2) throw new TmapError('no_route', '도보 경로를 찾지 못했어요.', 404);
  return {
    distance: Math.round(distance || lineDistance),
    duration: Math.round((seconds || lineSeconds) * 1000),
    path,
  };
}

/* ─────────── Transit ─────────── */

const KIND_BY_MODE: Record<string, RouteSegment['kind']> = {
  WALK: 'walk',
  BUS: 'bus',
  SUBWAY: 'subway',
  TRAIN: 'train',
  EXPRESSBUS: 'express',
  AIRPLANE: 'air',
  FERRY: 'ferry',
};

/** "수도권2호선" → "2호선", "간선:472" → "472" */
function lineName(kind: RouteSegment['kind'], route: unknown): string | undefined {
  if (typeof route !== 'string' || !route.trim()) return undefined;
  const name = route.trim();
  if (kind === 'subway') return name.replace(/^수도권\s*/, '');
  if (kind === 'bus') return name.includes(':') ? name.split(':').pop()!.trim() : name;
  return name;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function toSegment(leg: any): RouteSegment | null {
  const kind = KIND_BY_MODE[String(leg?.mode ?? '').toUpperCase()] ?? 'bus';
  const distance = Number(leg?.distance) || 0;
  const duration = (Number(leg?.sectionTime) || 0) * 1000;
  if (kind === 'walk' && distance < 1 && duration === 0) return null;

  const path: LngLatPath = [];
  if (kind === 'walk') {
    for (const step of Array.isArray(leg?.steps) ? leg.steps : []) appendPath(path, parseLineString(step?.linestring));
  } else {
    appendPath(path, parseLineString(leg?.passShape?.linestring));
  }
  const start = leg?.start;
  const end = leg?.end;
  if (path.length < 2 && start && end && Number.isFinite(start.lon) && Number.isFinite(end.lon)) {
    path.splice(0, path.length, [Number(start.lon), Number(start.lat)], [Number(end.lon), Number(end.lat)]);
  }
  // The live API sends `stations`; the docs say `stationList`
  const stations = leg?.passStopList?.stations ?? leg?.passStopList?.stationList;
  const color = typeof leg?.routeColor === 'string' && /^[0-9a-f]{6}$/i.test(leg.routeColor) ? `#${leg.routeColor.toUpperCase()}` : undefined;
  return {
    kind,
    duration,
    distance,
    path,
    name: kind === 'walk' ? undefined : lineName(kind, leg?.route),
    color: kind === 'walk' ? undefined : color,
    from: typeof start?.name === 'string' ? start.name : undefined,
    to: typeof end?.name === 'string' ? end.name : undefined,
    stops: kind !== 'walk' && Array.isArray(stations) && stations.length > 1 ? stations.length - 1 : undefined,
  };
}

export async function tmapTransit(from: LngLat, to: LngLat): Promise<LegRoute> {
  checkPaused('transit');
  const res = await fetch(TRANSIT_URL, {
    method: 'POST',
    headers: { appKey: appKey(), accept: 'application/json', 'content-type': 'application/json' },
    body: JSON.stringify({
      startX: String(from.lng),
      startY: String(from.lat),
      endX: String(to.lng),
      endY: String(to.lat),
      count: 5,
      lang: 0,
      format: 'json',
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const text = await res.text();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let data: any = null;
  try { data = JSON.parse(text); } catch { /* handled below */ }

  // "No route" answers come back in result.status, sometimes with HTTP 200
  const status = Number(data?.result?.status);
  if (status === 11) throw new TmapError('too_close', '출발지와 도착지가 가까워요.', 404);
  if (status === 12 || status === 13 || status === 14) throw new TmapError('no_route', '대중교통 경로를 찾지 못했어요.', 404);
  if (!res.ok) throw httpError('transit', res.status, text);

  const itineraries = data?.metaData?.plan?.itineraries;
  if (!Array.isArray(itineraries) || itineraries.length === 0) throw new TmapError('no_route', '대중교통 경로를 찾지 못했어요.', 404);

  // Fastest option, with a small penalty per transfer so near-ties pick the simpler route
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const score = (it: any) => (Number(it?.totalTime) || Infinity) + (Number(it?.transferCount) || 0) * 180;
  const best = itineraries.reduce((a, b) => (score(b) < score(a) ? b : a));

  const segments = (Array.isArray(best.legs) ? best.legs : []).map(toSegment).filter((s: RouteSegment | null): s is RouteSegment => !!s);
  const path: LngLatPath = [];
  for (const s of segments) appendPath(path, s.path);
  const fare = Number(best?.fare?.regular?.totalFare);
  return {
    distance: Math.round(Number(best.totalDistance) || segments.reduce((sum: number, s: RouteSegment) => sum + s.distance, 0)),
    duration: Math.round((Number(best.totalTime) || 0) * 1000),
    path,
    segments,
    fare: Number.isFinite(fare) ? fare : undefined,
    transfers: Number(best.transferCount) || 0,
    walkDuration: (Number(best.totalWalkTime) || 0) * 1000,
  };
}

/* ─────────── One leg, with fallbacks ─────────── */

/** Within this straight-line distance a "no transit route" answer falls back to walking. */
const WALK_FALLBACK_METERS = 3000;

export async function routeLeg(mode: 'walking' | 'transit', from: LngLat, to: LngLat): Promise<LegRoute> {
  if (mode === 'walking') return tmapPedestrian(from, to);
  try {
    return await tmapTransit(from, to);
  } catch (err) {
    if (!(err instanceof TmapError)) throw err;
    const meters = getStraightLineDistance(from.lat, from.lng, to.lat, to.lng);
    // Too close for transit, or no line nearby: walking is the honest answer for short hops
    if (err.code === 'too_close' || (err.code === 'no_route' && meters <= WALK_FALLBACK_METERS)) {
      const walk = await tmapPedestrian(from, to);
      return {
        ...walk,
        segments: [{ kind: 'walk', duration: walk.duration, distance: walk.distance, path: walk.path }],
        fare: 0,
        transfers: 0,
        walkDuration: walk.duration,
        walkInstead: true,
      };
    }
    throw err;
  }
}
