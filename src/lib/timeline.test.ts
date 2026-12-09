import { describe, expect, it } from 'vitest';
import type { DateSchedule } from './types';
import { dayLabel } from './timeline';

const schedule: DateSchedule = { startDate: '2026-12-09', endDate: '2026-12-11', startTime: '10:00', endTime: '22:00' };

describe('dayLabel', () => {
  it('names 보관함 for day 0', () => {
    expect(dayLabel(schedule, 0)).toBe('보관함');
  });

  it('adds the date and weekday when the schedule has dates', () => {
    expect(dayLabel(schedule, 2)).toBe('Day 2 (12/10 목)');
  });

  it('is just "Day N" without a schedule', () => {
    expect(dayLabel(null, 3)).toBe('Day 3');
  });
});
