import type { CoursePlace, TransitMode } from './types';
import { estimateTravelMs, formatDuration, optimizeRouteTSP, placeDistanceMeters } from './utils';
import { formatClock, roundUp5, stayMinutesOf, type TimelineEntry } from './timeline';
import { hasCoords, isMainStop, isPlanB, samePlace } from './places';

/*
 * Per-day derived information. `rows` is always one day's rows in list order: main stops get
 * numbers, times and route legs; 플랜B rows hang off the gap between two main stops.
 */

export function mainStopNumbers(rows: CoursePlace[]): Map<string, number> {
  const numbers = new Map<string, number>();
  rows.filter(isMainStop).forEach((p, i) => numbers.set(p.id, i + 1));
  return numbers;
}

export interface PlanBDetour {
  /** The main stop before it (null: before the first main stop, or the day has none) */
  afterId: string | null;
  /** The main stop after it (null: after the last main stop, or the day has none) */
  beforeId: string | null;
  /** Minutes the visit would add to the day; null when the day has no main stop */
  extraMinutes: number | null;
}

/**
 * Where each 플랜B row branches off and how long visiting it would add, from straight-line
 * estimates for the chosen travel mode (the P→N leg is estimated too, so the subtraction
 * compares like with like). Each 플랜B is measured against its own P and N only.
 */
export function planBDetours(rows: CoursePlace[], mode: TransitMode): Map<string, PlanBDetour> {
  const travel = (a: CoursePlace, b: CoursePlace) =>
    hasCoords(a) && hasCoords(b) ? estimateTravelMs(placeDistanceMeters(a, b), mode) / 60000 : 0;
  const result = new Map<string, PlanBDetour>();
  rows.forEach((row, i) => {
    if (!isPlanB(row)) return;
    const before = rows.slice(0, i).reverse().find(isMainStop) ?? null;
    const after = rows.slice(i + 1).find(isMainStop) ?? null;
    if (!before && !after) {
      result.set(row.id, { afterId: null, beforeId: null, extraMinutes: null });
      return;
    }
    const stay = stayMinutesOf(row);
    let raw: number;
    if (before && after) raw = travel(before, row) + stay + travel(row, after) - travel(before, after);
    else if (before) raw = travel(before, row) + stay;
    else raw = stay + travel(row, after as CoursePlace);
    // Whole minutes first, so floating-point dust never adds an extra 5 minutes
    result.set(row.id, { afterId: before?.id ?? null, beforeId: after?.id ?? null, extraMinutes: roundUp5(Math.round(raw)) });
  });
  return result;
}

export type RepeatTag = '복귀' | '다시';

/** "↩ 복귀" on a last main stop back at the first one; "↩ 다시" on other repeats. 플랜B gets none. */
export function repeatTags(rows: CoursePlace[]): Map<string, RepeatTag> {
  const mains = rows.filter(isMainStop);
  const tags = new Map<string, RepeatTag>();
  mains.forEach((stop, i) => {
    if (i === 0) return;
    if (i === mains.length - 1 && samePlace(stop, mains[0])) tags.set(stop.id, '복귀');
    else if (mains.slice(0, i).some((prev) => samePlace(prev, stop))) tags.set(stop.id, '다시');
  });
  return tags;
}

/** The place the "↩ 돌아오기" button returns to: the first main stop, unless the day already ends there. */
export function returnTarget(rows: CoursePlace[]): CoursePlace | null {
  const mains = rows.filter(isMainStop);
  if (mains.length < 2) return null;
  return samePlace(mains[mains.length - 1], mains[0]) ? null : mains[0];
}

export interface DayPin {
  place: CoursePlace;
  ids: string[];
  /** "1", "1·4" for a place visited twice, "B" for 플랜B */
  label: string;
  planB: boolean;
}

/**
 * Map pins for one day: repeat visits share one pin with joined numbers; a 플랜B at a place the
 * day already visits gets no pin of its own. Main pins first, then 플랜B pins.
 */
export function dayPins(rows: CoursePlace[]): DayPin[] {
  const mains = rows.filter(isMainStop);
  const pins: DayPin[] = [];
  mains.forEach((stop, i) => {
    const pin = pins.find((p) => samePlace(p.place, stop));
    if (pin) {
      pin.ids.push(stop.id);
      pin.label += `·${i + 1}`;
    } else {
      pins.push({ place: stop, ids: [stop.id], label: String(i + 1), planB: false });
    }
  });
  const planBPins: DayPin[] = [];
  rows.filter(isPlanB).forEach((row) => {
    if (mains.some((stop) => samePlace(stop, row))) return;
    const pin = planBPins.find((p) => samePlace(p.place, row));
    if (pin) pin.ids.push(row.id);
    else planBPins.push({ place: row, ids: [row.id], label: 'B', planB: true });
  });
  return [...pins, ...planBPins];
}

/** "13:00–14:00", or one time for a 0-minute stop: "10:00 출발", "21:30 도착", "15:00 들르기". */
export function stopTimeLabel(entry: TimelineEntry, isFirst: boolean, isLast: boolean): string {
  if (entry.stay > 0) return `${formatClock(entry.arrival)}–${formatClock(entry.departure)}`;
  const clock = formatClock(entry.arrival);
  if (isFirst && !isLast) return `${clock} 출발`;
  if (isLast && !isFirst) return `${clock} 도착`;
  return `${clock} 들르기`;
}

export function detourLabel(minutes: number): string {
  return `들르면 +${formatDuration(minutes * 60000)}`;
}

/**
 * "🪄 동선 최적화" for one day: main stops in nearest-neighbour order from the first stop; a
 * last stop back at the first place (복귀) stays last. Each 플랜B goes right after the main stop
 * nearest to it (before it when that is the 복귀 stop), keeping their original order.
 * Two or fewer main stops: unchanged.
 */
export function optimizeDayStops(rows: CoursePlace[]): CoursePlace[] {
  const mains = rows.filter(isMainStop);
  if (mains.length <= 2) return rows;
  const first = mains[0];
  const last = mains[mains.length - 1];
  const returnStop = samePlace(last, first) ? last : null;
  const middle = mains.slice(1, returnStop ? -1 : undefined);
  const route = [...optimizeRouteTSP([first, ...middle], 0), ...(returnStop ? [returnStop] : [])];

  const result = [...route];
  for (const planB of rows.filter(isPlanB)) {
    let anchor = route[0];
    let nearest = Infinity;
    for (const stop of route) {
      const distance = hasCoords(stop) && hasCoords(planB) ? placeDistanceMeters(stop, planB) : Infinity;
      if (distance < nearest) { nearest = distance; anchor = stop; }
    }
    if (anchor === returnStop) {
      result.splice(result.indexOf(returnStop), 0, planB);
      continue;
    }
    let index = result.indexOf(anchor) + 1;
    while (index < result.length && isPlanB(result[index])) index += 1;
    result.splice(index, 0, planB);
  }
  return result;
}
