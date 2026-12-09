import { describe, expect, it } from 'vitest';
import { row } from '@/test/fixtures';
import { routeKey } from './placeOps';

describe('routeKey', () => {
  it('ignores storage and Plan B', () => {
    const base = [row('s', 'S'), row('a', 'A', 1), row('b', 'B', 1, { isHold: true }), row('c', 'C', 1)];
    expect(routeKey(base)).toBe('a:1|c:1');
    // Only a Plan B moved: the drawn route stays
    expect(routeKey([base[0], base[2], base[1], base[3]])).toBe('a:1|c:1');
    // A Plan B confirmed: the route is stale
    expect(routeKey(base.map((p) => (p.id === 'b' ? { ...p, isHold: false } : p)))).toBe('a:1|b:1|c:1');
  });
});
