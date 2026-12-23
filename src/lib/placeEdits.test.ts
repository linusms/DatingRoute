import { describe, expect, it } from 'vitest';
import { at, row } from '@/test/fixtures';
import {
  addPlacesTo,
  addStopFromStorage,
  canStep,
  daysToShow,
  insertCopyAt,
  makeRow,
  moveRowTo,
  placeAt,
  positionInDay,
  removeStop,
  removeStorageEntries,
  replaceWith,
  resetDaysTo,
  setMemo,
  sheetSlots,
  stepRow,
  withDayOrder,
  withReturnStop,
} from './placeEdits';

describe('making rows', () => {
  it('makeRow copies place fields only', () => {
    const src = row('s', '<b>A</b>', 0, { memo: 'm', isHold: true, visitedAt: 'x', rating: 5, reactions: { u: '❤️' }, stayMinutes: 90 });
    const r = makeRow(src, 2, '민');
    expect(r).toMatchObject({ title: 'A', day: 2, isHold: false, memo: '', reactions: {}, visitedAt: null, rating: null, stayMinutes: 90, addedBy: '민' });
    expect(r.id).not.toBe('s');
    expect(makeRow(src, 0).stayMinutes).toBeNull();
  });
});

describe('adding', () => {
  it('adding to a day appends a stop and ensures a storage entry', () => {
    const { next, added } = addPlacesTo([row('d', 'B', 2)], [row('n', 'A')], { day: 2 });
    expect(added).toHaveLength(1);
    expect(next.filter((p) => p.day === 2).map((p) => p.title)).toEqual(['B', 'A']);
    expect(next.some((p) => (p.day ?? 0) === 0 && p.title === 'A')).toBe(true);
  });

  it('skips a place already on that day, Plan B included, unless allowRepeat', () => {
    const list = [row('s', 'A'), row('h', 'A', 1, { isHold: true })];
    expect(addPlacesTo(list, [row('n', 'A')], { day: 1 }).skipped).toBe(1);
    expect(addPlacesTo(list, [row('n', 'A')], { day: 1, allowRepeat: true }).added).toHaveLength(1);
  });

  it('storage add skips duplicates, keeps far branches', () => {
    const list = [row('s', '스타벅스', 0, at(127, 37.5))];
    expect(addPlacesTo(list, [row('n', '스타벅스', 0, at(127, 37.5))], { day: 0 }).skipped).toBe(1);
    expect(addPlacesTo(list, [row('n', '스타벅스', 0, at(127, 37.5027))], { day: 0 }).added).toHaveLength(1);
  });
});

describe('adding from the map', () => {
  it('addStopFromStorage appends a main stop or 플랜B and keeps the storage row', () => {
    const list = [row('s', 'A'), row('d', 'B', 1)];
    const main = addStopFromStorage(list, list[0], 1, false, '민');
    expect(main.next.filter((p) => p.day === 1).map((p) => [p.title, !!p.isHold])).toEqual([['B', false], ['A', false]]);
    expect(main.next.some((p) => p.id === 's')).toBe(true);
    const planB = addStopFromStorage(list, list[0], 1, true);
    expect(planB.stop?.isHold).toBe(true);
    expect(planB.stop?.day).toBe(1);
  });

  it('addStopFromStorage changes nothing when the day already has the place', () => {
    const list = [row('s', 'A'), row('h', 'A', 2, { isHold: true })];
    const out = addStopFromStorage(list, list[0], 2, false);
    expect(out.next).toBe(list);
    expect(out.stop).toBeNull();
    expect(addStopFromStorage(list, list[0], 0, false).stop).toBeNull();
  });
});

describe('removing', () => {
  it('removeStop deletes the stop and keeps its memo in storage', () => {
    const next = removeStop([row('s', 'A'), row('d', 'A', 1, { memo: '창가' })], 'd');
    expect(next).toHaveLength(1);
    expect(next[0]).toMatchObject({ id: 's', memo: '창가' });
  });

  it('removeStop turns a legacy orphan stop into a storage entry', () => {
    expect(removeStop([row('d', 'A', 1, { isHold: true })], 'd')[0]).toMatchObject({ id: 'd', day: 0, isHold: false });
  });

  it('removeStorageEntries removes same-place stops, not far branches', () => {
    const list = [row('s', '스타벅스', 0, at(127, 37.5)), row('d', '스타벅스', 1, at(127, 37.5)), row('f', '스타벅스', 2, at(127, 37.5027))];
    expect(removeStorageEntries(list, ['s']).map((p) => p.id)).toEqual(['f']);
  });

  it('resetDaysTo leaves one storage entry for two orphan copies', () => {
    const next = resetDaysTo([row('a', 'A', 2), row('b', 'A', 2, { isHold: true }), row('c', 'C', 1)], 2);
    expect(next.map((p) => [p.id, p.day])).toEqual([['a', 0], ['c', 1]]);
  });
});

describe('memos and replacing', () => {
  it('setMemo writes every same-place row only', () => {
    const list = [row('s', 'A', 0, at(127, 37.5)), row('d', 'A', 3, at(127, 37.5)), row('f', 'A', 1, at(127, 37.5027))];
    expect(setMemo(list, 'd', '예약').map((p) => p.memo)).toEqual(['예약', '예약', '']);
  });

  it('replaceWith keeps a stop’s day, slot and Plan B flag and adds storage', () => {
    const list = [row('a', 'A', 1), row('b', 'B', 1, { isHold: true }), row('c', 'C', 1)];
    const next = replaceWith(list, 'b', row('n', 'N'));
    expect(next.filter((p) => p.day === 1).map((p) => p.title)).toEqual(['A', 'N', 'C']);
    expect(next.find((p) => p.title === 'N' && p.day === 1)!.isHold).toBe(true);
    expect(next.some((p) => p.title === 'N' && (p.day ?? 0) === 0)).toBe(true);
  });
});

describe('placeAt', () => {
  it('inserts before an id, or at the end of the day', () => {
    const list = [row('a', 'A', 1), row('b', 'B', 1), row('c', 'C', 2)];
    expect(placeAt(list, row('x', 'X'), 1, 'b').map((p) => p.id)).toEqual(['a', 'x', 'b', 'c']);
    expect(placeAt(list, row('x', 'X'), 1, null).map((p) => p.id)).toEqual(['a', 'b', 'x', 'c']);
    expect(placeAt(list, row('x', 'X'), 3, null).map((p) => p.id)).toEqual(['a', 'b', 'c', 'x']);
  });
});

describe('moving', () => {
  const day1 = [row('a', 'A', 1), row('b', 'B', 1), row('c', 'C', 1)];

  it('sheetSlots hides the moving row’s own slots', () => {
    expect(sheetSlots(day1, 'b')).toEqual(['a', null]);
    expect(sheetSlots(day1, 'c')).toEqual(['a', 'b']);
    expect(sheetSlots(day1, 'a')).toEqual(['c', null]);
    expect(sheetSlots(day1, null)).toEqual(['a', 'b', 'c', null]);
    expect(sheetSlots([], null)).toEqual([null]);
  });

  it('moveRowTo keeps Plan B and lands before the target', () => {
    const list = [...day1, row('p', 'P', 2, { isHold: true }), row('d', 'D', 2)];
    const next = moveRowTo(list, 'p', 1, 'b');
    expect(next.filter((x) => x.day === 1).map((x) => x.id)).toEqual(['a', 'p', 'b', 'c']);
    expect(next.find((x) => x.id === 'p')!.isHold).toBe(true);
    expect(positionInDay(next, 'p')).toBe(2);
  });

  it('insertCopyAt makes a new main stop', () => {
    const source = row('s', 'S', 0, { isHold: true });
    const { next, stop } = insertCopyAt([source, ...day1], source, 1, null);
    expect(stop).toMatchObject({ day: 1, isHold: false });
    expect(next.filter((x) => x.day === 1).at(-1)!.id).toBe(stop.id);
    expect(next.filter((x) => (x.day ?? 0) === 0)).toHaveLength(1);
  });

  it('stepRow crosses day borders only in the all tab', () => {
    const list = [row('a', 'A', 1), row('b', 'B', 2), row('c', 'C', 2)];
    expect(stepRow(list, 'b', -1, { crossDays: true, lastDay: 3 }).find((x) => x.id === 'b')!.day).toBe(1);
    expect(stepRow(list, 'b', -1, { crossDays: false, lastDay: 3 })).toBe(list);
    expect(stepRow(list, 'c', -1, { crossDays: false, lastDay: 3 }).filter((x) => x.day === 2).map((x) => x.id)).toEqual(['c', 'b']);
    const down = stepRow(list, 'c', 1, { crossDays: true, lastDay: 3 });
    expect(down.find((x) => x.id === 'c')!.day).toBe(3);
    expect(canStep(list, 'a', -1, { crossDays: true, lastDay: 3 })).toBe(false);
    expect(canStep(list, 'c', 1, { crossDays: true, lastDay: 2 })).toBe(false);
    expect(canStep(list, 'a', 1, { crossDays: true, lastDay: 3 })).toBe(true);
  });

  it('stepRow moves to the first slot of a non-empty next day', () => {
    const list = [row('a', 'A', 1), row('b', 'B', 2)];
    expect(stepRow(list, 'a', 1, { crossDays: true, lastDay: 2 }).filter((x) => x.day === 2).map((x) => x.id)).toEqual(['a', 'b']);
  });

  it('daysToShow keeps out-of-range days visible', () => {
    expect(daysToShow([row('x', 'X', 4)], 2)).toEqual([1, 2, 3, 4]);
    expect(daysToShow([], 2)).toEqual([1, 2]);
  });

  it('withDayOrder reorders one day in place', () => {
    const list = [row('s', 'S'), ...day1];
    expect(withDayOrder(list, 1, [day1[2], day1[0], day1[1]]).map((x) => x.id)).toEqual(['s', 'c', 'a', 'b']);
  });
});

describe('return stop', () => {
  it('withReturnStop adds one 0-minute return stop even when tapped twice', () => {
    const list = [row('h', 'H', 1, { stayMinutes: null }), row('a', 'A', 1)];
    const once = withReturnStop(list, 1);
    expect(once.stop).toMatchObject({ title: 'H', day: 1, stayMinutes: 0, isHold: false });
    expect(once.next.filter((x) => x.day === 1).at(-1)!.id).toBe(once.stop!.id);
    const twice = withReturnStop(once.next, 1);
    expect(twice.stop).toBeNull();
    expect(twice.next).toBe(once.next);
  });
});
