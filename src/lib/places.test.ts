import { describe, expect, it } from 'vitest';
import { at, row } from '@/test/fixtures';
import { mainStopsByDay, memoOf, normTitle, samePlace, whereIs } from './places';

describe('same place', () => {
  it('normTitle ignores tags, case and spaces', () => {
    expect(normTitle('<b>Blue Bottle</b> 성수')).toBe('bluebottle성수');
  });

  it('same name within 100m is one place', () => {
    expect(samePlace(row('a', '성수 베이글', 0, at(127, 37.5)), row('b', '성수베이글', 1, at(127, 37.50045)))).toBe(true);
  });

  it('same name 300m apart are different branches', () => {
    expect(samePlace(row('a', '스타벅스', 0, at(127, 37.5)), row('b', '스타벅스', 0, at(127, 37.5027)))).toBe(false);
  });

  it('missing coordinates compare names only', () => {
    expect(samePlace(row('a', 'A', 0, { mapx: 0, mapy: 0 }), row('b', 'A', 0, at(128, 36)))).toBe(true);
  });

  it('different names at the same spot differ', () => {
    expect(samePlace(row('a', 'A'), row('b', 'B'))).toBe(false);
  });
});

describe('memoOf', () => {
  it('uses its own memo, then storage, then the first stop, else empty', () => {
    const s = row('s', 'A', 0, { memo: '보관함' });
    const d1 = row('d1', 'A', 1);
    const d2 = row('d2', 'A', 2, { memo: '둘째날' });
    expect(memoOf([s, d1, d2], d1)).toBe('보관함');
    expect(memoOf([row('s', 'A'), d1, d2], d1)).toBe('둘째날');
    expect(memoOf([d1], d1)).toBe('');
    const own = { ...d1, memo: '내 메모' };
    expect(memoOf([s, own], own)).toBe('내 메모');
  });
});

describe('whereIs and day lists', () => {
  it('whereIs counts Plan B, unique ascending days', () => {
    const list = [row('s', 'A'), row('x', 'A', 3), row('y', 'A', 1, { isHold: true }), row('z', 'A', 1)];
    expect(whereIs(list, row('q', 'A'))).toEqual({ inStorage: true, days: [1, 3] });
  });

  it('mainStopsByDay skips Plan B and empty days', () => {
    const m = mainStopsByDay([row('a', 'A', 2), row('b', 'B', 1, { isHold: true }), row('c', 'C', 1)]);
    expect([...m.keys()]).toEqual([1, 2]);
    expect(m.get(1)!.map((p) => p.id)).toEqual(['c']);
  });
});
