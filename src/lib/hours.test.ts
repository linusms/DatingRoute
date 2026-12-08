import { describe, expect, it } from 'vitest';
import type { DayHours, PlaceInfo } from './types';
import { extractHoursSection, formatHoursText, hoursStatus, isLikelyClosed, parseTmapHours } from './hours';

const all = (h: DayHours) => Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [d, [h]]));

describe('parseTmapHours', () => {
  it('매일 with holiday note', () =>
    expect(parseTmapHours('매일 08:00~20:00;공휴일 07:30~20:30;')).toEqual({ days: all({ open: 480, close: 1200 }), closed: [] }));

  it('per-weekday lines, last order, missing days are not closed', () => {
    const w = parseTmapHours('월 09:30~17:30;월 라스트오더 17:00;화 09:30~17:30;토 09:30~21:00;')!;
    expect(w.days[1]).toEqual([{ open: 570, close: 1050, lastOrder: 1020 }]);
    expect(w.days[6]).toEqual([{ open: 570, close: 1260 }]);
    expect(w.days[3]).toBeUndefined();
    expect(w.closed).toEqual([]);
  });

  it('break, last order and weekly closing day', () => {
    const w = parseTmapHours('매일 11:00~22:00;브레이크타임 15:00~17:00;라스트오더 21:00;매주 월요일 휴무;')!;
    expect(w.days[2]).toEqual([{ open: 660, close: 1320, breaks: [{ start: 900, end: 1020 }], lastOrder: 1260 }]);
    expect(w.closed).toEqual([1]);
  });

  it('overnight, 24h, ranges, weekdays and weekends', () => {
    expect(parseTmapHours('매일 18:00~02:00;')!.days[0]).toEqual([{ open: 1080, close: 1560 }]);
    expect(parseTmapHours('24시간')!.days[3]).toEqual([{ open: 0, close: 1440 }]);
    expect(Object.keys(parseTmapHours('월~금 10:00~19:00')!.days)).toEqual(['1', '2', '3', '4', '5']);
    const w = parseTmapHours('평일 10:00~19:00;주말 11:00~18:00;정기휴무 (매주 일요일);')!;
    expect(w.days[6]).toEqual([{ open: 660, close: 1080 }]);
    expect(w.closed).toEqual([0]);
  });

  it('a range may wrap past Sunday', () => {
    expect(Object.keys(parseTmapHours('금~일 12:00~23:00')!.days)).toEqual(['0', '5', '6']);
  });

  it('lunch and dinner each get their own break-free interval and last order', () => {
    const w = parseTmapHours('매일 11:30~15:00;매일 17:00~22:00;라스트오더 14:30;라스트오더 21:00;')!;
    expect(w.days[4]).toEqual([{ open: 690, close: 900, lastOrder: 870 }, { open: 1020, close: 1320, lastOrder: 1260 }]);
  });

  it('a closing note without a weekday does not close every day', () => {
    expect(parseTmapHours('매일 10:00~20:00;명절 당일 휴무;')!.closed).toEqual([]);
    expect(parseTmapHours('연중무휴;매일 10:00~20:00;')!.closed).toEqual([]);
  });

  it('a weekday list prefix applies only to those days', () => {
    expect(Object.keys(parseTmapHours('월,수,금 10:00~19:00;')!.days)).toEqual(['1', '3', '5']);
  });

  it('is null when nothing can be read', () => {
    expect(parseTmapHours('공휴일 정상영업 합니다;')).toBeNull();
  });

  it('extracts only the hours section', () => {
    expect(extractHoursSection('[주차]가능;[영업시간]매일 09:00~18:00;[휴무일]없음')).toBe('매일 09:00~18:00;');
    expect(extractHoursSection('[주차]가능')).toBeNull();
  });

  it('formats the section one line per piece', () => {
    expect(formatHoursText(' 매일 08:00~20:00; 공휴일 07:30~20:30;')).toBe('매일 08:00~20:00\n공휴일 07:30~20:30');
  });
});

const info = (text: string): PlaceInfo => ({ found: true, hours: text, source: 'TMAP', week: parseTmapHours(text)! });
const R = info('매일 11:00~22:00;브레이크타임 15:00~17:00;라스트오더 21:00;매주 월요일 휴무;');

describe('hoursStatus', () => {
  it('status order follows the table', () => {
    expect(hoursStatus(R, '2026-12-07', 780, 840)).toEqual({ text: '⚠️ 월 휴무', warn: true });
    expect(hoursStatus(R, '2026-12-08', 1380, 1440)).toEqual({ text: '⚠️ 영업 종료 후', warn: true });
    expect(hoursStatus(R, '2026-12-08', 600, 660)).toEqual({ text: '⚠️ 11:00 오픈', warn: true });
    expect(hoursStatus(R, '2026-12-08', 930, 990)).toEqual({ text: '⚠️ 브레이크타임', warn: true });
    expect(hoursStatus(R, '2026-12-08', 1270, 1300)).toEqual({ text: '⚠️ 라스트오더 21:00', warn: true });
    expect(hoursStatus(R, '2026-12-08', 1200, 1350)).toEqual({ text: '⚠️ 22:00 마감', warn: true });
    expect(hoursStatus(R, '2026-12-08', 780, 840)).toEqual({ text: '영업 ~22:00', warn: false });
  });

  it('between lunch and dinner shows the next opening', () => {
    const split = info('매일 11:30~15:00;매일 17:00~22:00;');
    expect(hoursStatus(split, '2026-12-08', 960, 1000)).toEqual({ text: '⚠️ 17:00 오픈', warn: true });
    expect(hoursStatus(split, '2026-12-08', 720, 780)).toEqual({ text: '영업 ~15:00', warn: false });
  });

  it('past midnight: previous day’s late hours count, and arrival ≥ 1440 moves to the next weekday', () => {
    const late = info('매일 18:00~02:00;');
    expect(hoursStatus(late, '2026-12-13', 60, 90)).toEqual({ text: '영업 ~02:00', warn: false }); // 일 01:00
    expect(hoursStatus(late, '2026-12-12', 1500, 1530)).toEqual({ text: '영업 ~02:00', warn: false }); // 토 기준 다음날 01:00
    const sundayOff = info('매일 11:00~22:00;매주 일요일 휴무;');
    expect(hoursStatus(sundayOff, '2026-12-12', 1500, 1530)).toEqual({ text: '⚠️ 일 휴무', warn: true });
  });

  it('Plan B (no arrival), unknown date, TourAPI fallback', () => {
    expect(hoursStatus(R, '2026-12-08')).toEqual({ text: '영업 ~22:00', warn: false });
    expect(hoursStatus(R, '2026-12-07')).toEqual({ text: '⚠️ 월 휴무', warn: true });
    expect(hoursStatus(R, null)).toEqual({ text: '영업 ~22:00', warn: false });
    expect(hoursStatus(info('월 09:00~18:00;화 09:00~20:00;'), null)).toBeNull();
    expect(hoursStatus({ found: true, restDate: '매주 월요일', source: '한국관광공사' }, '2026-12-07', 600, 660))
      .toEqual({ text: '⚠️ 월 휴무일 수 있어요', warn: true });
  });

  it('a 24-hour place never shows a closing time', () => {
    const allDay = info('24시간');
    expect(hoursStatus(allDay, '2026-12-08', 1380, 1500)).toEqual({ text: '24시간 영업', warn: false });
    expect(hoursStatus(allDay, '2026-12-08')).toEqual({ text: '24시간 영업', warn: false });
    expect(hoursStatus(allDay, null)).toEqual({ text: '24시간 영업', warn: false });
  });

  it('no late hours carry over from a closing day', () => {
    const late = info('매일 18:00~02:00;매주 월요일 휴무;');
    expect(hoursStatus(late, '2026-12-08', 60, 90)).toEqual({ text: '⚠️ 18:00 오픈', warn: true }); // 화 01:00, 월 휴무
    expect(hoursStatus(late, '2026-12-07', 60, 90)).toEqual({ text: '영업 ~02:00', warn: false }); // 월 01:00, 일요일 밤 영업
  });

  it('a weekday the hours do not mention gives no status', () => {
    expect(hoursStatus(info('월 09:00~18:00;'), '2026-12-09', 600, 660)).toBeNull();
  });

  it('nothing known gives no status', () => {
    expect(hoursStatus(null, '2026-12-08', 600, 660)).toBeNull();
    expect(hoursStatus({ found: false }, '2026-12-08', 600, 660)).toBeNull();
  });
});

describe('isLikelyClosed', () => {
  it('matches the weekday in a TourAPI rest note', () => {
    expect(isLikelyClosed('매주 월요일', '2026-12-07')).toBe(true);
    expect(isLikelyClosed('연중무휴', '2026-12-07')).toBe(false);
    expect(isLikelyClosed('매주 월요일', null)).toBe(false);
  });
});
