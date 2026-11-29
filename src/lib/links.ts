import type { TransitMode } from './types';
import { katechToWgs84, stripHtml } from './utils';

/*
 * Naver Map deep links. The app URL scheme is from the official guide
 * (guide.ncloud-docs.com/docs/application-maps-url-scheme-vpc):
 *   nmap://route/{public|walk|car}?slat=&slng=&sname=&dlat=&dlng=&dname=&appname=
 * Without slat/slng the app starts from the user's current location. Every URL needs `appname`
 * (for mobile web: the page URL). Names are URL-encoded.
 */

interface LinkPlace {
  title: string;
  mapx: number;
  mapy: number;
}

export type NaverRouteMode = 'public' | 'walk' | 'car';

export function naverRouteMode(mode: TransitMode): NaverRouteMode {
  return mode === 'transit' ? 'public' : mode === 'walking' ? 'walk' : 'car';
}

export function naverSearchUrl(title: string): string {
  return `https://map.naver.com/p/search/${encodeURIComponent(stripHtml(title))}`;
}

function mobileSearchUrl(title: string): string {
  return `https://m.map.naver.com/search2/search.naver?query=${encodeURIComponent(stripHtml(title))}`;
}

function appName(): string {
  return encodeURIComponent(typeof window !== 'undefined' ? window.location.origin : 'datingroute');
}

function pointParams(prefix: 's' | 'd', place: LinkPlace): string {
  const { lat, lng } = katechToWgs84(place.mapx, place.mapy);
  const name = encodeURIComponent(stripHtml(place.title).trim() || (prefix === 's' ? '출발' : '도착'));
  return `${prefix}lat=${lat}&${prefix}lng=${lng}&${prefix}name=${name}`;
}

/** "route/public?slat=…&dlat=…" — the action path and query, without the nmap:// scheme. */
function routeAction(to: LinkPlace, mode: NaverRouteMode, from?: LinkPlace | null): string {
  const start = from ? `${pointParams('s', from)}&` : '';
  return `route/${mode}?${start}${pointParams('d', to)}&appname=${appName()}`;
}

function deviceOs(): 'android' | 'ios' | null {
  if (typeof navigator === 'undefined') return null;
  const ua = navigator.userAgent;
  if (/Android/i.test(ua)) return 'android';
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1)) return 'ios';
  return null;
}

/**
 * Opens `action` (e.g. "search?query=…") in the Naver Map app on phones, falling back to the
 * mobile web when the app isn't installed. On desktop it does nothing, so the link's own href opens.
 */
function openInNaverApp(event: { preventDefault: () => void }, action: string, webFallback: string) {
  const os = deviceOs();
  if (!os) return;
  event.preventDefault();
  if (os === 'android') {
    // Chrome opens the app, or the fallback URL when it isn't installed
    window.location.href = `intent://${action}#Intent;scheme=nmap;action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;package=com.nhn.android.nmap;S.browser_fallback_url=${encodeURIComponent(webFallback)};end`;
    return;
  }
  const startedAt = Date.now();
  window.location.href = `nmap://${action}`;
  setTimeout(() => {
    // Still here (the app didn't take over): open the mobile web instead
    if (document.visibilityState === 'visible' && Date.now() - startedAt < 3000) window.location.href = webFallback;
  }, 1500);
}

/** Place search in the Naver Map app on phones; the link's href (naverSearchUrl) opens on desktop. */
export function openNaverMap(event: { preventDefault: () => void }, title: string) {
  openInNaverApp(event, `search?query=${encodeURIComponent(stripHtml(title))}&appname=${appName()}`, mobileSearchUrl(title));
}

/**
 * Directions in the Naver Map app on phones (from `from`, or the current location when omitted).
 * On desktop the link's href opens instead: use naverSearchUrl(to.title) there, since Naver Map's
 * web directions URL isn't documented.
 */
export function openNaverRoute(event: { preventDefault: () => void }, to: LinkPlace, mode: NaverRouteMode, from?: LinkPlace | null) {
  openInNaverApp(event, routeAction(to, mode, from), mobileSearchUrl(to.title));
}
