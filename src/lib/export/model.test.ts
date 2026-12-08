import { describe, expect, it } from 'vitest';
import { at, row } from '@/test/fixtures';
import { buildExportModel } from './model';

// Day 1: hotel → A → (플랜B B) → back to the hotel; 보관함 holds A with a memo
const H1 = row('h1', 'H', 1, { ...at(127, 37.5), stayMinutes: 0 });
const A = row('a', 'A', 1, { ...at(127.01, 37.5), stayMinutes: 60 });
const B = row('b', 'B', 1, { ...at(127.005, 37.505), isHold: true, stayMinutes: 30 });
const H2 = row('h2', 'H', 1, { ...at(127, 37.5), stayMinutes: 0 });
const storedA = row('sa', 'A', 0, { ...at(127.01, 37.5), memo: '보관함 메모' });

const model = buildExportModel({
  places: [storedA, H1, A, B, H2],
  directions: null,
  routeLines: null,
  schedule: null,
  mode: 'walking',
  courseName: '테스트',
  courseDescription: '',
  members: [],
});
const day = model.days[0];

describe('buildExportModel', () => {
  it('numbers main stops only and tags the return', () => {
    expect(day.stops.map((s) => s.number)).toEqual([1, 2, 3]);
    expect(day.stops[2].repeatTag).toBe('복귀');
    expect(day.stops[1].repeatTag).toBeUndefined();
  });

  it('uses the shared memo', () => {
    expect(day.stops[1].memo).toBe('보관함 메모');
    expect(model.storage[0].memo).toBe('보관함 메모');
  });

  it('lists Plan B after the stop it hangs off, with its detour', () => {
    expect(day.planB).toEqual([expect.objectContaining({ title: 'B', afterNumber: 2 })]);
    expect(day.planB[0].extraMinutes).toBeGreaterThanOrEqual(30);
  });

  it('merges repeat pins and keeps Plan B pins', () => {
    expect(day.pins.map((p) => p.label)).toEqual(['1·3', '2', 'B']);
    expect(day.pins[2].planB).toBe(true);
  });

  it('draws the fallback line through main stops only', () => {
    expect(day.stopPath).toHaveLength(3);
  });

  it('counts main stops and finds where storage places are scheduled', () => {
    expect(model.totals.places).toBe(3);
    expect(model.storage[0].assignedDays).toEqual([1]);
  });

  it('afterNumber is 0 before the first stop and null on a day without main stops', () => {
    const early = buildExportModel({
      places: [row('x', 'X', 2, { isHold: true }), row('y', 'Y', 2, { ...at(127.02, 37.5) }), row('z', 'Z', 3, { isHold: true })],
      directions: null, routeLines: null, schedule: null, mode: 'walking', courseName: '', courseDescription: '', members: [],
    });
    expect(early.days.find((d) => d.day === 2)!.planB[0].afterNumber).toBe(0);
    expect(early.days.find((d) => d.day === 3)!.planB[0].afterNumber).toBeNull();
  });
});
