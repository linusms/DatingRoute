import { NextRequest } from 'next/server';
import { requireUser } from '@/lib/session';
import { getCache, setCache } from '@/lib/cache';
import { parseLngLat } from '@/lib/geo';
import { hasTmap, routeLeg, TmapError } from '@/lib/tmap';
import type { LegRoute } from '@/lib/types';

// TMAP's terms allow using stored results for less than 24 hours
const CACHE_MS = 6 * 60 * 60 * 1000;

/**
 * Walking or public-transit route between two points (one leg of a day's course).
 * GET /api/route-leg?mode=walking|transit&from=lng,lat&to=lng,lat
 */
export async function GET(request: NextRequest) {
  const auth = await requireUser(request);
  if (!auth.ok) return auth.response;

  const params = request.nextUrl.searchParams;
  const mode = params.get('mode');
  if (mode !== 'walking' && mode !== 'transit') {
    return Response.json({ error: 'mode는 walking 또는 transit이어야 합니다.', code: 'bad_request' }, { status: 400 });
  }
  const from = parseLngLat(params.get('from'));
  const to = parseLngLat(params.get('to'));
  if (!from || !to) {
    return Response.json({ error: 'from, to는 국내 좌표(lng,lat)여야 합니다.', code: 'bad_request' }, { status: 400 });
  }
  if (!hasTmap()) {
    return Response.json({ error: '도보·대중교통 경로 API(TMAP_APP_KEY)가 설정되지 않았습니다.', code: 'not_configured' }, { status: 503 });
  }

  const key = `leg:${mode}:${from.lng.toFixed(5)},${from.lat.toFixed(5)}:${to.lng.toFixed(5)},${to.lat.toFixed(5)}`;
  const cached = getCache<LegRoute>(key);
  if (cached) return Response.json(cached, { headers: { 'Cache-Control': 'private, max-age=3600' } });

  try {
    const route = await routeLeg(mode, from, to);
    setCache(key, route, CACHE_MS);
    return Response.json(route, { headers: { 'Cache-Control': 'private, max-age=3600' } });
  } catch (err) {
    if (err instanceof TmapError) {
      return Response.json({ error: err.message, code: err.code }, { status: err.httpStatus });
    }
    console.error('[route-leg]', err);
    return Response.json({ error: '경로를 불러오지 못했어요.', code: 'provider' }, { status: 502 });
  }
}
