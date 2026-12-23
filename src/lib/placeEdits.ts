import type { CoursePlace, NewPlaceInput } from './types';
import { stripHtml } from './utils';
import { dayRows, isStop, samePlace, storageEntryOf } from './places';
import { returnTarget } from './dayPlan';

/*
 * Course list edits as pure functions: each takes the whole list and returns the next one,
 * which useCourseSession.applyPlaces diffs into server operations. Rows that do not change
 * keep their identity so the diff only patches what moved.
 */

/**
 * A fresh row for a place: new id, clean title, confirmed (not 플랜B), no memo, reactions or
 * visit record. A stop keeps the source's stay time; a 보관함 row has none.
 */
export function makeRow(source: NewPlaceInput | CoursePlace, day: number, addedBy?: string): CoursePlace {
  return {
    id: crypto.randomUUID(),
    title: stripHtml(source.title || ''),
    category: source.category || '',
    address: source.address || '',
    roadAddress: source.roadAddress || '',
    mapx: Number(source.mapx) || 0,
    mapy: Number(source.mapy) || 0,
    link: source.link || '',
    description: source.description || '',
    order: 0,
    memo: '',
    day,
    isHold: false,
    reactions: {},
    addedBy: addedBy ?? '',
    stayMinutes: day > 0 ? (source.stayMinutes ?? null) : null,
    cost: null,
    visitedAt: null,
    rating: null,
    review: '',
    photoUrl: null,
  };
}

/** Stable sort by day (보관함 first), keeping list order within each day. */
function sortByDay(list: CoursePlace[]): CoursePlace[] {
  return list
    .map((p, i) => ({ p, i }))
    .sort((a, b) => (a.p.day ?? 0) - (b.p.day ?? 0) || a.i - b.i)
    .map(({ p }) => p);
}

/**
 * Puts `row` (taken out first if it is already in the list) on `day`: before `beforeId`, or
 * after that day's last row, or at the end when the day is empty. Then sorts stably by day.
 */
export function placeAt(list: CoursePlace[], row: CoursePlace, day: number, beforeId: string | null): CoursePlace[] {
  const rest = list.filter((p) => p.id !== row.id);
  const placed = (row.day ?? 0) === day ? row : { ...row, day };
  let index = beforeId ? rest.findIndex((p) => p.id === beforeId) : -1;
  if (index === -1) {
    let last = -1;
    rest.forEach((p, i) => { if ((p.day ?? 0) === day) last = i; });
    index = last === -1 ? rest.length : last + 1;
  }
  rest.splice(index, 0, placed);
  return sortByDay(rest);
}

export interface AddOutcome {
  next: CoursePlace[];
  /** The new rows on the target day (not the 보관함 rows created alongside stops) */
  added: CoursePlace[];
  skipped: number;
}

/**
 * Adds places to 보관함 (day 0) or to the end of Day N. A place already there is skipped
 * unless `allowRepeat` (플랜B counts as there). A new stop also gets a 보관함 row when
 * 보관함 does not have the place yet, so 보관함 keeps every place the course ever had.
 */
export function addPlacesTo(
  places: CoursePlace[],
  inputs: NewPlaceInput[],
  opts: { day: number; allowRepeat?: boolean },
  addedBy?: string
): AddOutcome {
  const { day, allowRepeat = false } = opts;
  let next = places;
  const added: CoursePlace[] = [];
  let skipped = 0;
  for (const input of inputs) {
    if (day === 0) {
      if (storageEntryOf(next, input)) { skipped += 1; continue; }
      const entry = makeRow(input, 0, addedBy);
      next = placeAt(next, entry, 0, null);
      added.push(entry);
      continue;
    }
    if (!allowRepeat && dayRows(next, day).some((p) => samePlace(p, input))) { skipped += 1; continue; }
    const stop = makeRow(input, day, addedBy);
    next = placeAt(next, stop, day, null);
    added.push(stop);
    if (!storageEntryOf(next, input)) next = placeAt(next, makeRow(input, 0, addedBy), 0, null);
  }
  return { next, added, skipped };
}

/**
 * Puts a 보관함 place at the end of Day N, as a main stop or as 플랜B (picked on the map).
 * Nothing changes when the place is already on that day (플랜B counts); the stop keeps 보관함's row.
 */
export function addStopFromStorage(
  places: CoursePlace[],
  entry: CoursePlace,
  day: number,
  planB: boolean,
  addedBy?: string
): { next: CoursePlace[]; stop: CoursePlace | null } {
  if (day < 1 || dayRows(places, day).some((p) => samePlace(p, entry))) return { next: places, stop: null };
  const stop = { ...makeRow(entry, day, addedBy), isHold: planB };
  return { next: placeAt(places, stop, day, null), stop };
}

/**
 * "일정에서 빼기": deletes the stop. A stop whose place is not in 보관함 (older courses) becomes
 * the 보관함 row instead, so the place never silently disappears. A memo only the stop had
 * moves to the 보관함 row first.
 */
export function removeStop(places: CoursePlace[], id: string): CoursePlace[] {
  const target = places.find((p) => p.id === id);
  if (!target || !isStop(target)) return places;
  const entry = storageEntryOf(places, target);
  if (!entry) return places.map((p) => (p.id === id ? { ...p, day: 0, isHold: false } : p));
  const moveMemo = !!target.memo?.trim() && !entry.memo?.trim();
  return places
    .filter((p) => p.id !== id)
    .map((p) => (moveMemo && p.id === entry.id ? { ...p, memo: target.memo } : p));
}

/** Deletes 보관함 rows together with every stop of the same places. */
export function removeStorageEntries(places: CoursePlace[], ids: string[]): CoursePlace[] {
  const idSet = new Set(ids);
  const entries = places.filter((p) => idSet.has(p.id) && (p.day ?? 0) === 0);
  return places.filter((p) => {
    if (idSet.has(p.id)) return false;
    return !(isStop(p) && entries.some((e) => samePlace(e, p)));
  });
}

/** "보관함으로 되돌리기": takes every stop in scope out of the schedule (플랜B included). */
export function resetDaysTo(places: CoursePlace[], scope: 'all' | number): CoursePlace[] {
  let next = places;
  for (const p of places) {
    if (isStop(p) && (scope === 'all' || p.day === scope)) next = removeStop(next, p.id);
  }
  return next;
}

/** Writes the memo to every row of the same place (보관함 and all stops). */
export function setMemo(places: CoursePlace[], id: string, memo: string): CoursePlace[] {
  const target = places.find((p) => p.id === id);
  if (!target) return places;
  return places.map((p) => (p.memo !== memo && samePlace(p, target) ? { ...p, memo } : p));
}

/**
 * "비슷한 곳으로 바꾸기". A stop keeps its day, slot and 플랜B flag, and the new place gets a
 * 보관함 row. A 보관함 row is swapped in place (or just removed if 보관함 already has the new place).
 */
export function replaceWith(places: CoursePlace[], id: string, input: NewPlaceInput, addedBy?: string): CoursePlace[] {
  const old = places.find((p) => p.id === id);
  if (!old) return places;
  if (isStop(old)) {
    const fresh = { ...makeRow(input, old.day as number, addedBy), isHold: !!old.isHold };
    const next = places.map((p) => (p.id === id ? fresh : p));
    return storageEntryOf(next, fresh) ? next : placeAt(next, makeRow(input, 0, addedBy), 0, null);
  }
  if (places.some((p) => p.id !== id && (p.day ?? 0) === 0 && samePlace(p, input))) {
    return places.filter((p) => p.id !== id);
  }
  return places.map((p) => (p.id === id ? makeRow(input, 0, addedBy) : p));
}

/* ─────────── Positions: the move sheet and order editing ─────────── */

/** Moves an existing row to `day`, before `beforeId` or at the end of that day. 플랜B stays 플랜B. */
export function moveRowTo(places: CoursePlace[], rowId: string, day: number, beforeId: string | null): CoursePlace[] {
  const target = places.find((p) => p.id === rowId);
  return target ? placeAt(places, target, day, beforeId) : places;
}

/** A new confirmed stop copied from `source` at the chosen slot ("한 번 더 넣기", "일정에 넣기"). */
export function insertCopyAt(
  places: CoursePlace[],
  source: CoursePlace,
  day: number,
  beforeId: string | null,
  addedBy?: string
): { next: CoursePlace[]; stop: CoursePlace } {
  const stop = makeRow(source, day, addedBy);
  let next = placeAt(places, stop, day, beforeId);
  if (!storageEntryOf(next, stop)) next = placeAt(next, makeRow(source, 0, addedBy), 0, null);
  return { next, stop };
}

/** Rewrites one day's rows in the given order, in the slots that day already occupies. */
export function withDayOrder(places: CoursePlace[], day: number, ordered: CoursePlace[]): CoursePlace[] {
  const queue = [...ordered];
  return places.map((p) => ((p.day ?? 0) === day ? (queue.shift() ?? p) : p));
}

/**
 * The "여기로" slots of one day as the id each slot goes before (null = after the last row).
 * When the moving row is on this day, the slots right before and after it are dropped:
 * they would leave it where it is.
 */
export function sheetSlots(rows: CoursePlace[], movingId: string | null): (string | null)[] {
  const slots: (string | null)[] = [...rows.map((r) => r.id), null];
  const index = movingId ? rows.findIndex((r) => r.id === movingId) : -1;
  if (index === -1) return slots;
  return slots.filter((_, k) => k !== index && k !== index + 1);
}

interface StepOptions {
  /** The 전체 tab: stepping past the first/last row moves to the previous/next day */
  crossDays: boolean;
  lastDay: number;
}

/** ▲/▼ in order editing. Returns the same array when the row cannot move that way. */
export function stepRow(places: CoursePlace[], rowId: string, delta: -1 | 1, opts: StepOptions): CoursePlace[] {
  const target = places.find((p) => p.id === rowId);
  if (!target || !isStop(target)) return places;
  const day = target.day as number;
  const rows = dayRows(places, day);
  const index = rows.findIndex((p) => p.id === rowId);
  const swapWith = index + delta;
  if (swapWith >= 0 && swapWith < rows.length) {
    const beforeId = delta === -1 ? rows[swapWith].id : (rows[swapWith + 1]?.id ?? null);
    return placeAt(places, target, day, beforeId);
  }
  if (!opts.crossDays) return places;
  const toDay = day + delta;
  if (toDay < 1 || toDay > opts.lastDay) return places;
  if (delta === -1) return placeAt(places, target, toDay, null);
  return placeAt(places, target, toDay, dayRows(places, toDay)[0]?.id ?? null);
}

export function canStep(places: CoursePlace[], rowId: string, delta: -1 | 1, opts: StepOptions): boolean {
  return stepRow(places, rowId, delta, opts) !== places;
}

/** Day 1 through the schedule's last day, or further when stops sit on later days. */
export function daysToShow(places: CoursePlace[], dayCount: number): number[] {
  const maxDay = places.reduce((max, p) => Math.max(max, p.day ?? 0), 0);
  const count = Math.max(1, dayCount, maxDay);
  return Array.from({ length: count }, (_, i) => i + 1);
}

/** Where the row sits among its day's rows, counting from 1 (0 when it is not in the list). */
export function positionInDay(places: CoursePlace[], rowId: string): number {
  const target = places.find((p) => p.id === rowId);
  if (!target) return 0;
  return dayRows(places, target.day ?? 0).findIndex((p) => p.id === rowId) + 1;
}

/**
 * "↩ ○○로 돌아오기": adds the day's first stop again at the end, staying 0 minutes. Does nothing
 * (same array) once the day already ends where it started, so a double tap adds one stop.
 */
export function withReturnStop(places: CoursePlace[], day: number, addedBy?: string): { next: CoursePlace[]; stop: CoursePlace | null } {
  const target = returnTarget(dayRows(places, day));
  if (!target) return { next: places, stop: null };
  const stop = { ...makeRow(target, day, addedBy), stayMinutes: 0 };
  return { next: placeAt(places, stop, day, null), stop };
}
