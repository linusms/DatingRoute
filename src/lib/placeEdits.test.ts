import { describe, expect, it } from 'vitest';
import { at, row } from '@/test/fixtures';
import {
  addPlacesTo,
  makeRow,
  placeAt,
  removeStop,
  removeStorageEntries,
  replaceWith,
  resetDaysTo,
  setMemo,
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
