import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/session';
import { getTmapPlaceHours } from '@/lib/tmapPoi';
import { getPlaceInfo, hasTourApi } from '@/lib/tourApi';
import { katechToWgs84 } from '@/lib/utils';

const CACHE_HEADERS = { 'Cache-Control': 'private, max-age=3600' };

/**
 * GET /api/place-info?title=&mapx=&mapy= - opening hours and closed days, when known.
 * TMAP POI first; TourAPI only when TMAP has no hours for the place (the two are never mixed).
 */
export async function GET(request: NextRequest) {
  const auth = await requireUser(request);
  if (!auth.ok) return auth.response;

  const params = request.nextUrl.searchParams;
  const title = (params.get('title') || '').slice(0, 100);
  const { lat, lng } = katechToWgs84(params.get('mapx'), params.get('mapy'));
  if (!title || !params.get('mapx') || !params.get('mapy')) {
    return NextResponse.json({ error: 'title, mapx, mapy가 필요합니다.' }, { status: 400 });
  }
  const tmap = await getTmapPlaceHours(title, lat, lng);
  if (tmap) return NextResponse.json(tmap, { headers: CACHE_HEADERS });
  if (!hasTourApi()) return NextResponse.json({ found: false });

  const info = await getPlaceInfo(title, lat, lng);
  return NextResponse.json(info, { headers: CACHE_HEADERS });
}
