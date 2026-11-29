import type { DateSchedule } from './types';

/*
 * Date-schedule rules shared by the client and the API, so both keep the same stored shape.
 */

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^\d{2}:\d{2}$/;
const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;
const MAX_DAYS = 30;

/** Days the schedule covers: 1 without dates, at most 30. */
export function scheduleDayCount(schedule: Pick<DateSchedule, 'startDate' | 'endDate'> | null): number {
  if (!schedule?.startDate || !schedule?.endDate) return 1;
  const diff = Math.round((Date.parse(`${schedule.endDate}T00:00:00`) - Date.parse(`${schedule.startDate}T00:00:00`)) / 86400000) + 1;
  return Number.isFinite(diff) ? Math.max(1, Math.min(MAX_DAYS, diff)) : 1;
}

/** Start time ("HH:mm") of Day N: its own when set, otherwise the schedule's. */
export function dayStartTime(schedule: DateSchedule | null, day: number): string | undefined {
  return schedule?.dayStartTimes?.[String(day)] ?? schedule?.startTime;
}

/** The schedule with Day N starting at `time`; null (or the schedule's own start time) follows the schedule again. */
export function withDayStartTime(schedule: DateSchedule, day: number, time: string | null): DateSchedule {
  const overrides = { ...schedule.dayStartTimes };
  if (!time || time === schedule.startTime) delete overrides[String(day)];
  else overrides[String(day)] = time;
  const next: DateSchedule = { ...schedule, dayStartTimes: overrides };
  if (Object.keys(overrides).length === 0) delete next.dayStartTimes;
  return next;
}

/**
 * Validates a schedule from a client. Null without a valid start date.
 * Per-day start times are kept only for days inside a multi-day range and only when they differ
 * from the schedule's start time.
 */
export function sanitizeSchedule(value: unknown): DateSchedule | null {
  if (!value || typeof value !== 'object') return null;
  const s = value as Record<string, unknown>;
  if (typeof s.startDate !== 'string' || !DATE.test(s.startDate)) return null;
  const endDate = typeof s.endDate === 'string' && DATE.test(s.endDate) ? s.endDate : s.startDate;
  const clean: DateSchedule = {
    startDate: s.startDate,
    endDate: endDate < s.startDate ? s.startDate : endDate,
    startTime: typeof s.startTime === 'string' && TIME.test(s.startTime) ? s.startTime : '12:00',
    endTime: typeof s.endTime === 'string' && TIME.test(s.endTime) ? s.endTime : '22:00',
  };

  const days = scheduleDayCount(clean);
  const raw = s.dayStartTimes;
  if (days > 1 && raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const overrides: Record<string, string> = {};
    for (const [key, time] of Object.entries(raw as Record<string, unknown>)) {
      const day = Number(key);
      if (Number.isInteger(day) && day >= 1 && day <= days && typeof time === 'string' && CLOCK.test(time) && time !== clean.startTime) {
        overrides[String(day)] = time;
      }
    }
    if (Object.keys(overrides).length > 0) clean.dayStartTimes = overrides;
  }
  return clean;
}
