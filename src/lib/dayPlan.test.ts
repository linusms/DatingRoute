import { describe, expect, it } from 'vitest';
import { at, row } from '@/test/fixtures';
import { dayPins, detourLabel, mainStopNumbers, planBDetours, repeatTags, returnTarget, stopTimeLabel } from './dayPlan';

const P = row('p', 'P', 1, { ...at(127, 37.5), stayMinutes: 60 });
const N = row('n', 'N', 1, { ...at(127, 37.509), stayMinutes: 60 });
const B = (stay: number) => row('b', 'B', 1, { ...at(127, 37.5045), isHold: true, stayMinutes: stay });

describe('planBDetours', () => {
  it('detour between P and N, walking', () => {
    expect(planBDetours([P, B(30), N], 'walking').get('b')).toEqual({ afterId: 'p', beforeId: 'n', extraMinutes: 30 });
    expect(planBDetours([P, B(0), N], 'walking').get('b')!.extraMinutes).toBe(5);
  });

  it('detour with only one side, or none', () => {
    expect(planBDetours([P, B(30)], 'walking').get('b')).toEqual({ afterId: 'p', beforeId: null, extraMinutes: 40 });
    expect(planBDetours([B(30), N], 'walking').get('b')).toEqual({ afterId: null, beforeId: 'n', extraMinutes: 40 });
    expect(planBDetours([B(30)], 'walking').get('b')).toEqual({ afterId: null, beforeId: null, extraMinutes: null });
  });

  it('two Plan Bs in one gap are computed separately', () => {
    const b2 = { ...B(30), id: 'b2' };
    const m = planBDetours([P, B(30), b2, N], 'walking');
    expect(m.get('b2')).toEqual({ afterId: 'p', beforeId: 'n', extraMinutes: 30 });
  });
});

describe('numbers and tags', () => {
  it('numbers skip Plan B', () => {
    expect([...mainStopNumbers([P, B(0), N])]).toEqual([['p', 1], ['n', 2]]);
  });

  it('repeat tags', () => {
    const H = (id: string) => row(id, '호텔', 1);
    expect([...repeatTags([H('h1'), row('a', 'A', 1), H('h2')])]).toEqual([['h2', '복귀']]);
    expect([...repeatTags([H('h1'), row('a', 'A', 1), H('h2'), row('c', 'C', 1)])]).toEqual([['h2', '다시']]);
    expect(repeatTags([H('h1'), row('h2', '호텔', 1, { isHold: true })]).size).toBe(0);
  });

  it('returnTarget', () => {
    expect(returnTarget([row('h', 'H', 1), row('a', 'A', 1)])!.id).toBe('h');
    expect(returnTarget([row('h', 'H', 1), row('a', 'A', 1), row('h2', 'H', 1)])).toBeNull();
    expect(returnTarget([row('h', 'H', 1), row('a', 'A', 1, { isHold: true })])).toBeNull();
  });
});

describe('pins and labels', () => {
  it('dayPins merges repeats and hides a Plan B pin on a main stop', () => {
    const pins = dayPins([row('h1', 'H', 1), row('a', 'A', 1), row('x', 'A', 1, { isHold: true }), row('b', 'B', 1, { isHold: true }), row('h2', 'H', 1)]);
    expect(pins.map((p) => [p.label, p.ids, p.planB])).toEqual([['1·3', ['h1', 'h2'], false], ['2', ['a'], false], ['B', ['b'], true]]);
  });

  it('stopTimeLabel', () => {
    const e = (arrival: number, stay: number) => ({ arrival, departure: arrival + stay, stay, overEnd: false });
    expect(stopTimeLabel(e(780, 60), false, false)).toBe('13:00–14:00');
    expect(stopTimeLabel(e(600, 0), true, false)).toBe('10:00 출발');
    expect(stopTimeLabel(e(1290, 0), false, true)).toBe('21:30 도착');
    expect(stopTimeLabel(e(900, 0), false, false)).toBe('15:00 들르기');
    expect(stopTimeLabel(e(900, 0), true, true)).toBe('15:00 들르기');
  });

  it('detourLabel', () => {
    expect(detourLabel(25)).toBe('들르면 +25분');
    expect(detourLabel(100)).toBe('들르면 +1시간 40분');
  });
});
