'use client';

import type { ComponentProps } from 'react';
import { TRANSIT_MODES, TRANSIT_MODE_ICONS, TRANSIT_MODE_LABELS, type TransitMode } from '@/lib/types';
import { formatDuration } from '@/lib/utils';
import { formatClock, formatWon } from '@/lib/timeline';
import DayStartSelect from './DayStartSelect';

/** Route totals for the active tab (전체 or one day) */
export interface RouteTotals {
  duration: number; // ms
  distance: number; // meters
  fare: number;
  transfers: number;
  legCount: number;
  estimatedCount: number;
}

interface CourseSummaryProps {
  /** Some day has 2+ places, so there is travel to plan */
  showModes: boolean;
  transitMode: TransitMode;
  onChangeTransitMode: (mode: TransitMode) => void;
  isRouteCreated: boolean;
  routeLoading: boolean;
  /** Set once the route for the selected mode has loaded */
  routeTotals: RouteTotals | null;
  routeNotice: string | null;
  /** Planned time window of the active day (minutes from midnight) */
  timeWindow: { start: number; end: number; overEnd: boolean; endTime?: string } | null;
  /** Start-time picker for the active day (multi-day schedules) */
  dayStart: ComponentProps<typeof DayStartSelect> | null;
  scopeLabel: string;
}

export default function CourseSummary({
  showModes,
  transitMode,
  onChangeTransitMode,
  isRouteCreated,
  routeLoading,
  routeTotals,
  routeNotice,
  timeWindow,
  dayStart,
  scopeLabel,
}: CourseSummaryProps) {
  if (!showModes && !timeWindow) return null;
  const modeLabel = TRANSIT_MODE_LABELS[transitMode];
  const approx = routeTotals && routeTotals.estimatedCount > 0 ? '약 ' : '';

  return (
    <div className="cb-summary animate-fade-in">
      {showModes && (
        <div className="cb-segmented" role="radiogroup" aria-label="이동 수단">
          {TRANSIT_MODES.map((mode) => (
            <button
              key={mode}
              type="button"
              role="radio"
              aria-checked={transitMode === mode}
              className={transitMode === mode ? 'active' : ''}
              onClick={() => onChangeTransitMode(mode)}
            >
              {TRANSIT_MODE_ICONS[mode]} {TRANSIT_MODE_LABELS[mode]}
            </button>
          ))}
        </div>
      )}

      {showModes && isRouteCreated && routeLoading && (
        <div className="cb-summary-loading" role="status">
          <span className="cb-spinner" aria-hidden="true" /> {modeLabel} 경로를 찾는 중…
        </div>
      )}

      {routeTotals && !routeLoading && routeTotals.legCount > 0 && (
        <>
          <div className="cb-summary-row">
            <div>
              <div className="cb-summary-label">{scopeLabel} 이동 시간</div>
              <div className="cb-summary-value">{approx}{formatDuration(routeTotals.duration)}</div>
            </div>
            <div className="cb-summary-right">
              <div className="cb-summary-label">이동 거리</div>
              <div className="cb-summary-value accent">{approx}{(routeTotals.distance / 1000).toFixed(1)}km</div>
            </div>
          </div>
          {transitMode === 'transit' && (routeTotals.fare > 0 || routeTotals.transfers > 0) && (
            <div className="cb-summary-meta">
              {routeTotals.fare > 0 && <span>💳 교통비 1인 {formatWon(routeTotals.fare)}</span>}
              {routeTotals.transfers > 0 && <span>🔁 환승 {routeTotals.transfers}회</span>}
            </div>
          )}
        </>
      )}

      {showModes && !isRouteCreated && (
        <div className="cb-summary-hint">‘경로 생성’을 누르면 {modeLabel} 경로를 지도에 그려드려요.</div>
      )}
      {/* Only where this tab actually has estimated legs */}
      {isRouteCreated && !routeLoading && routeNotice && (routeTotals?.estimatedCount ?? 0) > 0 && (
        <div className="cb-summary-note">{routeNotice}</div>
      )}

      {timeWindow && (
        <div className="cb-summary-row cb-summary-sub">
          <div>
            <div className="cb-summary-label">{scopeLabel} 예상 일정</div>
            <div className={`cb-summary-small cb-summary-time ${timeWindow.overEnd ? 'warn' : ''}`}>
              {dayStart ? <DayStartSelect {...dayStart} /> : formatClock(timeWindow.start)}
              <span>– {formatClock(timeWindow.end)}</span>
              {timeWindow.overEnd && timeWindow.endTime && <span>(종료 {timeWindow.endTime} 초과)</span>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
