import 'server-only';
import { getCache, setCache } from './cache';
import { extractHoursSection, formatHoursText, parseTmapHours } from './hours';
import { normTitle } from './places';
import { isQuotaReply } from './tmap';
import type { PlaceInfo } from './types';
import { getStraightLineDistance } from './utils';

/*
 * Opening hours from TMAP POI (spec §10.1), with the same TMAP_APP_KEY as the routes:
 *  - Search: GET https://apis.openapi.sk.com/tmap/pois?version=1&searchKeyword=…  (nearest first)
 *  - Detail: GET https://apis.openapi.sk.com/tmap/pois/{id}?version=1  → poiDetailInfo.additionalInfo
 * TMAP's terms allow keeping results for under 24 hours.
 */

const POI_URL = 'https://apis.openapi.sk.com/tmap/pois';
const TIMEOUT_MS = 6000;
const CACHE_MS = 23 * 60 * 60 * 1000;
const PAUSE_MS = 10 * 60 * 1000;
const MATCH_METERS = 300;

// After a quota or key error POI lookups rest for a while, apart from the route pauses
let poiPausedUntil = 0;

type Reply = { ok: true; data: unknown } | { ok: false; miss: boolean };

/** miss = TMAP answered that there is nothing (204); other failures are not worth remembering */
async function getJson(url: string, key: string): Promise<Reply> {
  try {
    const res = await fetch(url, {
      headers: { appKey: key, Accept: 'application/json' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.status === 204) return { ok: false, miss: true };
    const text = await res.text();
    if (!res.ok) {
      if (isQuotaReply(res.status, text)) poiPausedUntil = Date.now() + PAUSE_MS;
      return { ok: false, miss: false };
    }
    return { ok: true, data: JSON.parse(text) };
  } catch {
    return { ok: false, miss: false };
  }
}

interface Poi { id?: unknown; name?: unknown; noorLat?: unknown; noorLon?: unknown }

/** The first result whose name contains (or is contained in) ours, within 300m */
function pickPoi(data: unknown, name: string, lat: number, lng: number): Poi | undefined {
  const pois = (data as { searchPoiInfo?: { pois?: { poi?: unknown } } })?.searchPoiInfo?.pois?.poi;
  if (!Array.isArray(pois)) return undefined;
  return (pois as Poi[]).find((p) => {
    const other = normTitle(String(p?.name ?? ''));
    if (!other || !(other.includes(name) || name.includes(other))) return false;
    const pLat = Number(p.noorLat);
    const pLng = Number(p.noorLon);
    return Number.isFinite(pLat) && Number.isFinite(pLng) && getStraightLineDistance(lat, lng, pLat, pLng) <= MATCH_METERS;
  });
}

/** The place's hours; null when TMAP has no such place or no hours, undefined when the lookup failed. */
async function lookup(title: string, name: string, lat: number, lng: number, key: string): Promise<PlaceInfo | null | undefined> {
  const query = new URLSearchParams({
    version: '1',
    searchKeyword: title,
    centerLat: String(lat),
    centerLon: String(lng),
    radius: '1',
    searchtypCd: 'R',
    count: '5',
    reqCoordType: 'WGS84GEO',
    resCoordType: 'WGS84GEO',
  });
  const search = await getJson(`${POI_URL}?${query}`, key);
  if (!search.ok) return search.miss ? null : undefined;
  const poi = pickPoi(search.data, name, lat, lng);
  if (poi?.id === undefined || poi.id === null || poi.id === '') return null;

  const detail = await getJson(`${POI_URL}/${encodeURIComponent(String(poi.id))}?version=1&resCoordType=WGS84GEO`, key);
  if (!detail.ok) return detail.miss ? null : undefined;
  const additionalInfo = (detail.data as { poiDetailInfo?: { additionalInfo?: unknown } })?.poiDetailInfo?.additionalInfo;
  const section = typeof additionalInfo === 'string' ? extractHoursSection(additionalInfo) : null;
  if (!section) return null;
  const week = parseTmapHours(section);
  return { found: true, hours: formatHoursText(section), source: 'TMAP', ...(week ? { week } : {}) };
}

/**
 * Opening hours from TMAP when it knows the place, else null (not found, no hours, paused, error
 * or no key): the caller then asks TourAPI. Answers, misses included, are kept for 23 hours.
 */
export async function getTmapPlaceHours(title: string, lat: number, lng: number): Promise<PlaceInfo | null> {
  const key = process.env.TMAP_APP_KEY;
  const name = normTitle(title);
  if (!key || !name || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;

  const cacheKey = `tmap-poi:${name}:${lat.toFixed(4)}:${lng.toFixed(4)}`;
  const cached = getCache<PlaceInfo>(cacheKey);
  if (cached) return cached.found ? cached : null;
  if (Date.now() < poiPausedUntil) return null;

  const info = await lookup(title, name, lat, lng, key);
  if (info === undefined) return null;
  setCache<PlaceInfo>(cacheKey, info ?? { found: false }, CACHE_MS);
  return info;
}
