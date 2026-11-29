import { NextRequest } from 'next/server';
import { requireUser } from '@/lib/session';
import { getCache, setCache } from '@/lib/cache';

interface DrivingRoute {
  distance: number; // meters
  duration: number; // ms
  path: Array<[number, number]>;
  /** One entry per leg (start → waypoint 1 → … → goal) */
  legs: Array<{ distance: number; duration: number }>;
}

/**
 * Driving route for one day via NCP Directions 15 (start, up to 15 waypoints, goal).
 * GET /api/directions?start=lng,lat&goal=lng,lat&waypoints=lng,lat|lng,lat
 */
export async function GET(request: NextRequest) {
  const auth = await requireUser(request);
  if (!auth.ok) return auth.response;

  const start = request.nextUrl.searchParams.get('start');
  const goal = request.nextUrl.searchParams.get('goal');
  const waypoints = request.nextUrl.searchParams.get('waypoints');

  if (!start || !goal) {
    return Response.json({ error: 'start and goal parameters are required (lng,lat format)' }, { status: 400 });
  }

  const cacheKey = `directions:${start}:${goal}:${waypoints || ''}`;
  const cached = getCache<DrivingRoute>(cacheKey);
  if (cached) return Response.json(cached, { headers: { 'Cache-Control': 'private, max-age=300' } });

  const clientId = process.env.NEXT_PUBLIC_NCP_CLIENT_ID;
  const clientSecret = process.env.NCP_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    return Response.json({ error: 'NCP API keys not configured' }, { status: 500 });
  }

  try {
    let url = `https://maps.apigw.ntruss.com/map-direction-15/v1/driving?start=${start}&goal=${goal}`;
    if (waypoints) url += `&waypoints=${waypoints}`;

    const res = await fetch(url, {
      headers: { 'x-ncp-apigw-api-key-id': clientId, 'x-ncp-apigw-api-key': clientSecret },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      const text = await res.text();
      return Response.json({ error: `NCP Directions API error: ${res.status}`, detail: text.slice(0, 300) }, { status: res.status });
    }

    const data = await res.json();
    const routeObj = data.route?.traoptimal?.[0] || data.route?.trafast?.[0] || data.route?.traoption?.[0];
    if (!routeObj) {
      return Response.json({ error: data.message || '자동차 경로를 찾지 못했어요.' }, { status: 404 });
    }

    const summary = routeObj.summary ?? {};
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const legs = [...(summary.waypoints || []), ...(summary.goal ? [summary.goal] : [])].map((wp: any) => ({
      distance: wp.distance || 0,
      duration: wp.duration || 0,
    }));
    const route: DrivingRoute = {
      distance: summary.distance || 0,
      duration: summary.duration || 0,
      path: routeObj.path || [],
      legs,
    };

    setCache(cacheKey, route, 300_000);
    return Response.json(route, { headers: { 'Cache-Control': 'private, max-age=300' } });
  } catch (err) {
    return Response.json({ error: 'Failed to fetch directions', detail: String(err) }, { status: 500 });
  }
}
