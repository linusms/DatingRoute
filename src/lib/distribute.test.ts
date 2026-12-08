import { describe, expect, it } from 'vitest';
import { at, row } from '@/test/fixtures';
import { autoDistributePlaces, hasUndistributed } from './distribute';

describe('autoDistributePlaces', () => {
  it('distributes only unplaced storage, ignoring isHold, as clean copies', () => {
    const list = [
      row('a', 'A', 0, { ...at(127, 37.5), isHold: true, memo: 'm' }),
      row('b', 'B', 0, at(127.1, 37.6)),
      row('c', 'C', 0, at(127, 37.5)),
      row('c1', 'C', 1, at(127, 37.5)),
    ];
    const next = autoDistributePlaces(list, 2);
    const stops = next.filter((p) => (p.day ?? 0) > 0 && p.id !== 'c1');
    expect(stops.map((p) => p.title).sort()).toEqual(['A', 'B']);
    stops.forEach((s) => expect(s).toMatchObject({ isHold: false, memo: '', reactions: {} }));
    expect(next.filter((p) => (p.day ?? 0) === 0)).toHaveLength(3);
  });

  it('keeps stops on days beyond dayCount', () => {
    const next = autoDistributePlaces([row('s', 'S'), row('x', 'X', 4)], 2);
    expect(next.some((p) => p.id === 'x' && p.day === 4)).toBe(true);
    expect(next.filter((p) => (p.day ?? 0) > 0 && p.title === 'S')).toHaveLength(1);
  });

  it('hasUndistributed', () => {
    expect(hasUndistributed([row('s', 'A'), row('d', 'A', 1)])).toBe(false);
    expect(hasUndistributed([row('s', 'A', 0, { isHold: true })])).toBe(true);
  });
});
