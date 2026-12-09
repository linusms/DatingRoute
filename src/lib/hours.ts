import type { DayHours, PlaceInfo, WeekHours } from './types';
import { formatClock, WEEKDAYS_KO } from './timeline';

/*
 * Opening hours: reading TMAP's [영업시간] text (spec §10.2) and picking the one status a stop
 * shows for its arrival time (spec §10.3). Pure functions.
 */

const WEEKDAY_CHARS = '일월화수목금토';
const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];
const DAY = '([일월화수목금토])(?:요일)?';
const RANGE_PREFIX = new RegExp(`^${DAY}\\s*[~\\-]\\s*${DAY}(?=\\s|\\d|$)`);
const DAY_PREFIX = new RegExp(`^${DAY}(?=\\s|\\d|$)`);
const LIST_PREFIX = /^[일월화수목금토](?:요일)?(?:\s*[,·/]\s*[일월화수목금토](?:요일)?)+(?=\s|\d|$)/;
const TIME_RANGE = /(\d{1,2}):(\d{2})\s*[~\-–]\s*(\d{1,2}):(\d{2})/g;
const TIME = /(\d{1,2}):(\d{2})/;

const minutes = (h: string, m: string) => Number(h) * 60 + Number(m);

/** The "[영업시간]" part of TMAP's additionalInfo, up to the next "[…]" section. */
export function extractHoursSection(additionalInfo: string): string | null {
  const marker = '[영업시간]';
  const start = additionalInfo.indexOf(marker);
  if (start === -1) return null;
  const rest = additionalInfo.slice(start + marker.length);
  const end = rest.indexOf('[');
  const section = end === -1 ? rest : rest.slice(0, end);
  return section.trim() ? section : null;
}

/** One line per ";" piece, for the expanded card. */
export function formatHoursText(section: string): string {
  return section.split(';').map((s) => s.trim()).filter(Boolean).join('\n');
}

/**
 * The weekdays a piece starts with: null = every day (매일 or nothing written), or "skip" for
 * 공휴일 notes, which never drive a warning.
 */
function readPrefix(piece: string): { days: number[] | null; rest: string } | 'skip' {
  if (piece.startsWith('공휴일')) return 'skip';
  if (piece.startsWith('매일')) return { days: null, rest: piece.slice(2).trim() };
  if (piece.startsWith('평일')) return { days: [1, 2, 3, 4, 5], rest: piece.slice(2).trim() };
  if (piece.startsWith('주말')) return { days: [0, 6], rest: piece.slice(2).trim() };
  const range = RANGE_PREFIX.exec(piece);
  if (range) {
    const from = WEEKDAY_CHARS.indexOf(range[1]);
    const to = WEEKDAY_CHARS.indexOf(range[2]);
    const days: number[] = [];
    // 금~일 wraps past Sunday
    for (let d = from; ; d = (d + 1) % 7) {
      days.push(d);
      if (d === to || days.length === 7) break;
    }
    return { days: days.sort((a, b) => a - b), rest: piece.slice(range[0].length).trim() };
  }
  const list = LIST_PREFIX.exec(piece);
  if (list) {
    // "월요일" also holds 일, so the 요일 suffixes go first
    const named = [...list[0].replace(/요일/g, '').matchAll(/[일월화수목금토]/g)].map((m) => WEEKDAY_CHARS.indexOf(m[0]));
    return { days: [...new Set(named)].sort((a, b) => a - b), rest: piece.slice(list[0].length).trim() };
  }
  const single = DAY_PREFIX.exec(piece);
  if (single) return { days: [WEEKDAY_CHARS.indexOf(single[1])], rest: piece.slice(single[0].length).trim() };
  return { days: null, rest: piece };
}

type Scoped<T> = { days: number[] | null } & T;

/** Values written for this weekday win over the ones written for every day. */
function forDay<T>(list: Scoped<T>[], day: number): Scoped<T>[] {
  const specific = list.filter((x) => x.days?.includes(day));
  return specific.length > 0 ? specific : list.filter((x) => x.days === null);
}

/** The interval a time falls in (also after midnight, as +1440), else the last one. */
function intervalFor(hours: DayHours[], t: number): { hours: DayHours; t: number } {
  const inside = hours.find((h) => h.open <= t && t <= h.close);
  if (inside) return { hours: inside, t };
  const late = hours.find((h) => h.open <= t + 1440 && t + 1440 <= h.close);
  if (late) return { hours: late, t: t + 1440 };
  return { hours: hours[hours.length - 1], t };
}

/**
 * Reads TMAP's [영업시간] pieces (spec §10.2). A weekday that is not written is unknown, never
 * closed; a closing note counts only when it names its weekdays. Null when nothing could be read.
 */
export function parseTmapHours(section: string): WeekHours | null {
  const intervals: Scoped<{ open: number; close: number }>[] = [];
  const lastOrders: Scoped<{ time: number }>[] = [];
  const breaks: Scoped<{ start: number; end: number }>[] = [];
  const closed = new Set<number>();

  for (const raw of section.split(';')) {
    const piece = raw.trim();
    if (!piece) continue;
    const prefix = readPrefix(piece);
    if (prefix === 'skip') continue;
    const { days, rest } = prefix;

    // 1. Closing days: "월 휴무", "매주 월요일 휴무", "정기휴무 (매주 일요일)"
    if (/휴무|휴관/.test(rest) && !/무휴|없음/.test(rest)) {
      // Monthly or every-other-week closings would warn wrongly most weeks
      if (/격주|매월|째/.test(piece)) continue;
      const named = [...piece.matchAll(/([일월화수목금토])요일/g)].map((m) => WEEKDAY_CHARS.indexOf(m[1]));
      const closing = named.length > 0 ? named : days ?? [];
      closing.forEach((d) => closed.add(d));
      continue;
    }

    // 2. Last order
    if (/라스트\s*오더/.test(rest)) {
      const time = TIME.exec(rest);
      if (time) lastOrders.push({ days, time: minutes(time[1], time[2]) });
      continue;
    }

    // 3. Break time
    if (/브레이크\s*타임/.test(rest)) {
      const range = new RegExp(TIME_RANGE.source).exec(rest);
      if (range) breaks.push({ days, start: minutes(range[1], range[2]), end: minutes(range[3], range[4]) });
      continue;
    }

    // 4. Open all day
    if (/24\s*시간/.test(rest)) {
      intervals.push({ days, open: 0, close: 1440 });
      continue;
    }

    // 5. Opening intervals; closing at or before opening means after midnight
    for (const m of rest.matchAll(TIME_RANGE)) {
      const open = minutes(m[1], m[2]);
      let close = minutes(m[3], m[4]);
      if (close <= open) close += 1440;
      intervals.push({ days, open, close });
    }
  }

  const week: WeekHours = { days: {}, closed: [...closed].sort((a, b) => a - b) };
  for (const day of ALL_DAYS) {
    const hours: DayHours[] = forDay(intervals, day)
      .map(({ open, close }) => ({ open, close }))
      .sort((a, b) => a.open - b.open);
    if (hours.length === 0) continue;
    for (const lo of forDay(lastOrders, day)) {
      const at = intervalFor(hours, lo.time);
      at.hours.lastOrder = at.t;
    }
    for (const b of forDay(breaks, day)) {
      const at = intervalFor(hours, b.start);
      const shift = at.t - b.start;
      at.hours.breaks = [...(at.hours.breaks ?? []), { start: b.start + shift, end: b.end + shift }];
    }
    week.days[day] = hours;
  }

  return Object.keys(week.days).length > 0 || week.closed.length > 0 ? week : null;
}

/** TourAPI rest-day wording ("매주 월요일") against a date. */
export function isLikelyClosed(restDate: string | undefined, isoDate: string | null): boolean {
  if (!restDate || !isoDate || /연중무휴|없음/.test(restDate)) return false;
  const weekday = WEEKDAYS_KO[new Date(`${isoDate}T00:00:00`).getDay()];
  return restDate.includes(`${weekday}요일`);
}

export interface HoursStatus {
  text: string;
  /** A warning (⚠️) rather than the muted "영업 ~22:00" */
  warn: boolean;
}

function weekdayOf(isoDate: string): number {
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** "02:00", never "다음날 02:00" */
const clock = (m: number) => formatClock(((m % 1440) + 1440) % 1440);
const lastClose = (hours: DayHours[]) => Math.max(...hours.map((h) => h.close));
const warning = (text: string): HoursStatus => ({ text: `⚠️ ${text}`, warn: true });
const open = (close: number): HoursStatus => ({ text: `영업 ~${clock(close)}`, warn: false });
const isAllDay = (h: DayHours) => h.open <= 0 && h.close >= 1440;
/** "영업 ~00:00" would read as closing at midnight */
const ALL_DAY: HoursStatus = { text: '24시간 영업', warn: false };

function shiftHours(h: DayHours, by: number): DayHours {
  return {
    open: h.open + by,
    close: h.close + by,
    ...(h.breaks ? { breaks: h.breaks.map((b) => ({ start: b.start + by, end: b.end + by })) } : {}),
    ...(h.lastOrder !== undefined ? { lastOrder: h.lastOrder + by } : {}),
  };
}

/** Arrival inside an interval: break, then last order, then leaving after closing. */
function insideStatus(h: DayHours, t: number, dep: number): HoursStatus {
  if (h.breaks?.some((b) => b.start <= t && t < b.end)) return warning('브레이크타임');
  if (h.lastOrder !== undefined && t > h.lastOrder) return warning(`라스트오더 ${clock(h.lastOrder)}`);
  if (isAllDay(h)) return ALL_DAY;
  if (dep > h.close) return warning(`${clock(h.close)} 마감`);
  return open(h.close);
}

/**
 * The one hours status a card shows (spec §10.3), from the day's date and the stop's arrival and
 * departure (minutes from midnight; past 1440 means the next day). 플랜B passes no arrival.
 */
export function hoursStatus(
  info: PlaceInfo | null | undefined,
  isoDate: string | null,
  arrival?: number,
  departure?: number
): HoursStatus | null {
  if (!info?.found) return null;
  const week = info.week;

  // TourAPI: only its rest-day wording is known
  if (!week) {
    if (info.restDate && isoDate && isLikelyClosed(info.restDate, isoDate)) {
      return warning(`${WEEKDAYS_KO[weekdayOf(isoDate)]} 휴무일 수 있어요`);
    }
    return null;
  }

  // No date: only hours that are the same every day can be shown
  if (!isoDate) {
    const days = ALL_DAYS.map((d) => week.days[d] ?? []);
    if (days.some((hours) => hours.length === 0)) return null;
    if (days.every((hours) => hours.some(isAllDay))) return ALL_DAY;
    return new Set(days.map(lastClose)).size === 1 ? open(lastClose(days[0])) : null;
  }

  let weekday = weekdayOf(isoDate);

  // 플랜B: closing day or the day's hours only
  if (arrival === undefined) {
    if (week.closed.includes(weekday)) return warning(`${WEEKDAYS_KO[weekday]} 휴무`);
    const hours = week.days[weekday];
    if (!hours || hours.length === 0) return null;
    return hours.some(isAllDay) ? ALL_DAY : open(lastClose(hours));
  }

  // An arrival past midnight belongs to the next weekday
  const k = Math.floor(arrival / 1440);
  weekday = (weekday + k) % 7;
  const t = arrival - 1440 * k;
  const dep = (departure ?? arrival) - 1440 * k;

  // Still open from the night before (18:00~02:00 covers 01:00): judged by that interval,
  // unless the night before was a closing day
  const previous = (weekday + 6) % 7;
  const carried = (week.closed.includes(previous) ? [] : week.days[previous] ?? [])
    .filter((h) => h.close > 1440)
    .map((h) => shiftHours(h, -1440))
    .find((h) => h.open <= t && t < h.close);
  if (carried) return insideStatus(carried, t, dep);

  if (week.closed.includes(weekday)) return warning(`${WEEKDAYS_KO[weekday]} 휴무`);
  const hours = [...(week.days[weekday] ?? [])].sort((a, b) => a.open - b.open);
  if (hours.length === 0) return null;

  const current = hours.find((h) => h.open <= t && t < h.close);
  if (current) return insideStatus(current, t, dep);
  if (t < hours[0].open) return warning(`${clock(hours[0].open)} 오픈`);
  if (t >= lastClose(hours)) return warning('영업 종료 후');
  const next = hours.find((h) => h.open > t);
  return next ? warning(`${clock(next.open)} 오픈`) : warning('영업 종료 후');
}
