import type { CoursePlace, Place } from './types';
import { placeDistanceMeters, stripHtml } from './utils';

/**
 * Rules for telling course rows apart. A course keeps one list of rows: day 0 is 보관함
 * (every place anyone was interested in), day N is a stop on Day N (a copy of a 보관함 row).
 * A stop with isHold on is 플랜B ("maybe"); without it, it is a main stop that gets a number,
 * a time and a route leg.
 */

/** Two rows with the same name closer than this are the same place. */
export const SAME_PLACE_METERS = 100;

export type PlaceLike = Pick<Place, 'title' | 'mapx' | 'mapy'>;

export function normTitle(title: string): string {
  return stripHtml(title || '').toLowerCase().replace(/\s+/g, '');
}

export function hasCoords(p: { mapx: number; mapy: number }): boolean {
  const x = Number(p.mapx);
  const y = Number(p.mapy);
  return Number.isFinite(x) && Number.isFinite(y) && x !== 0 && y !== 0;
}

/** Same name (ignoring tags, case and spaces), and within 100m unless either has no coordinates. */
export function samePlace(a: PlaceLike, b: PlaceLike): boolean {
  if (normTitle(a.title) !== normTitle(b.title)) return false;
  if (!hasCoords(a) || !hasCoords(b)) return true;
  return placeDistanceMeters(a, b) <= SAME_PLACE_METERS;
}

export function isStop(p: CoursePlace): boolean {
  return (p.day ?? 0) > 0;
}

export function isPlanB(p: CoursePlace): boolean {
  return isStop(p) && !!p.isHold;
}

export function isMainStop(p: CoursePlace): boolean {
  return isStop(p) && !p.isHold;
}

/** One day's rows in list order (day 0 = 보관함). */
export function dayRows(places: CoursePlace[], day: number): CoursePlace[] {
  return places.filter((p) => (p.day ?? 0) === day);
}

export function mainStops(places: CoursePlace[], day: number): CoursePlace[] {
  return places.filter((p) => isMainStop(p) && p.day === day);
}

/** Main stops grouped by day, days ascending; days without a main stop are left out. */
export function mainStopsByDay(places: CoursePlace[]): Map<number, CoursePlace[]> {
  const byDay = new Map<number, CoursePlace[]>();
  for (const p of places) {
    if (!isMainStop(p)) continue;
    const day = p.day as number;
    const list = byDay.get(day);
    if (list) list.push(p);
    else byDay.set(day, [p]);
  }
  return new Map([...byDay.entries()].sort((a, b) => a[0] - b[0]));
}

export function storageEntryOf(places: CoursePlace[], p: PlaceLike): CoursePlace | undefined {
  return places.find((q) => (q.day ?? 0) === 0 && samePlace(q, p));
}

/** Whether the place is in 보관함 and which days have it (플랜B counts), days ascending. */
export function whereIs(places: CoursePlace[], p: PlaceLike): { inStorage: boolean; days: number[] } {
  let inStorage = false;
  const days = new Set<number>();
  for (const q of places) {
    if (!samePlace(q, p)) continue;
    const day = q.day ?? 0;
    if (day === 0) inStorage = true;
    else days.add(day);
  }
  return { inStorage, days: [...days].sort((a, b) => a - b) };
}

/** The memo to show for a row: its own, else 보관함's, else the first same-place stop's. */
export function memoOf(places: CoursePlace[], p: CoursePlace): string {
  if (p.memo?.trim()) return p.memo;
  const entry = storageEntryOf(places, p);
  if (entry?.memo?.trim()) return entry.memo;
  const stop = places.find((q) => isStop(q) && q.memo?.trim() && samePlace(q, p));
  return stop?.memo ?? '';
}
