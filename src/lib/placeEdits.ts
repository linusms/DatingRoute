import type { CoursePlace, NewPlaceInput } from './types';
import { stripHtml } from './utils';
import { dayRows, isStop, samePlace, storageEntryOf } from './places';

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
