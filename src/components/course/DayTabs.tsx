'use client';

import type { CoursePlace } from '@/lib/types';
import { dayRows, mainStops } from '@/lib/places';

interface DayTabsProps {
  dayCount: number;
  activeDayTab: 'all' | number;
  onChange: (tab: 'all' | number) => void;
  getDayLabel: (day: number) => string;
  places: CoursePlace[];
  todayDay: number | null;
}

/**
 * Three fixed tabs — 전체 · 일자별 · 보관함 — so the row never scrolls sideways on phones.
 * "일자별" is a native <select> laid over a styled tab: tapping it opens the phone's own picker.
 */
export default function DayTabs({ dayCount, activeDayTab, onChange, getDayLabel, places, todayDay }: DayTabsProps) {
  // A day counts its main stops (플랜B left out); 보관함 counts every row
  const countOf = (day: number) => (day === 0 ? dayRows(places, 0) : mainStops(places, day)).length;
  const activeDay = typeof activeDayTab === 'number' && activeDayTab > 0 ? activeDayTab : null;
  const days = Array.from({ length: dayCount }, (_, i) => i + 1);
  const storageCount = countOf(0);
  const activeCount = activeDay ? countOf(activeDay) : 0;
  // The dot marks today's day: on the tab when it's open, or on "일자별" as a hint
  const showTodayDot = todayDay !== null && (activeDay === null || activeDay === todayDay);

  const dayTabInner = (
    <>
      <span className="cb-day-dropdown-label">{activeDay ? getDayLabel(activeDay) : '일자별'}</span>
      {showTodayDot && <span className="cb-today-dot" title="오늘" />}
      {activeDay !== null && activeCount > 0 && <span className="cb-day-count">{activeCount}</span>}
    </>
  );

  return (
    <div className="cb-day-tabs" role="tablist" aria-label="일정 보기">
      <button
        type="button"
        role="tab"
        aria-selected={activeDayTab === 'all'}
        className={`cb-day-tab ${activeDayTab === 'all' ? 'active' : ''}`}
        onClick={() => onChange('all')}
      >
        전체
      </button>

      {dayCount > 1 ? (
        <div className={`cb-day-tab cb-day-dropdown ${activeDay ? 'active' : ''}`}>
          {dayTabInner}
          <span className="cb-day-dropdown-caret" aria-hidden="true">▾</span>
          <select
            className="cb-day-dropdown-native"
            aria-label="일자 선택"
            value={activeDay ? String(activeDay) : ''}
            onChange={(e) => { const d = Number(e.target.value); if (d > 0) onChange(d); }}
          >
            <option value="" disabled>일자 선택</option>
            {days.map((d) => {
              const count = countOf(d);
              return (
                <option key={d} value={d}>
                  {getDayLabel(d)}{count > 0 ? ` · ${count}곳` : ''}{d === todayDay ? ' · 오늘' : ''}
                </option>
              );
            })}
          </select>
        </div>
      ) : (
        // A one-day course has nothing to pick: the tab opens Day 1 directly
        <button
          type="button"
          role="tab"
          aria-selected={activeDay === 1}
          className={`cb-day-tab cb-day-dropdown ${activeDay ? 'active' : ''}`}
          onClick={() => onChange(1)}
        >
          {dayTabInner}
        </button>
      )}

      <button
        type="button"
        role="tab"
        aria-selected={activeDayTab === 0}
        className={`cb-day-tab ${activeDayTab === 0 ? 'active' : ''}`}
        onClick={() => onChange(0)}
      >
        {getDayLabel(0)}
        {storageCount > 0 && <span className="cb-day-count">{storageCount}</span>}
      </button>
    </div>
  );
}
