import { NextRequest } from 'next/server';
import { requireUser } from '@/lib/session';
import { parseLngLat } from '@/lib/geo';

function intParam(value: string | null, min: number, max: number): number | null {
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) return null;
  return n;
}

/**
 * NCP Static Map image, proxied so the browser can draw route lines on it (same-origin canvas)
 * and the API secret stays on the server. Used by the route image export.
 * GET /api/static-map?center=lng,lat&level=1..20&w=1..1024&h=1..1024&scale=1|2
 *
 * Projection (checked against the API): one world = 512 × 2^level × scale image pixels (Web Mercator).
 */
export async function GET(request: NextRequest) {
  const auth = await requireUser(request);
  if (!auth.ok) return auth.response;

  const params = request.nextUrl.searchParams;
  const center = parseLngLat(params.get('center'));
  const level = intParam(params.get('level'), 1, 20);
  const w = intParam(params.get('w'), 1, 1024);
  const h = intParam(params.get('h'), 1, 1024);
  const scale = params.get('scale') === '1' ? 1 : 2;
  if (!center || level === null || w === null || h === null) {
    return Response.json({ error: 'center, level, w, h 값을 확인해주세요.' }, { status: 400 });
  }

  const clientId = process.env.NEXT_PUBLIC_NCP_CLIENT_ID;
  const clientSecret = process.env.NCP_CLIENT_SECRET;
  if (!clientId || !clientSecret) return Response.json({ error: 'NCP API keys not configured' }, { status: 503 });

  const url = `https://maps.apigw.ntruss.com/map-static/v2/raster?w=${w}&h=${h}&center=${center.lng},${center.lat}&level=${level}&scale=${scale}&format=png&lang=ko`;
  try {
    const res = await fetch(url, {
      headers: { 'x-ncp-apigw-api-key-id': clientId, 'x-ncp-apigw-api-key': clientSecret },
      signal: AbortSignal.timeout(8000),
    });
    const type = res.headers.get('content-type') || '';
    if (!res.ok || !type.startsWith('image/')) {
      return Response.json({ error: `NCP Static Map error: ${res.status}` }, { status: 502 });
    }
    return new Response(await res.arrayBuffer(), {
      headers: { 'Content-Type': 'image/png', 'Cache-Control': 'private, max-age=86400' },
    });
  } catch (err) {
    return Response.json({ error: 'Failed to fetch static map', detail: String(err) }, { status: 502 });
  }
}
