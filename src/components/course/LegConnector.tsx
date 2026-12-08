'use client';

import { useState, type ReactNode } from 'react';
import { TRANSIT_MODE_ICONS, type CoursePlace, type DirectionLeg, type LngLatPath, type RouteSegment, type TransitMode } from '@/lib/types';
import { formatDistance, formatDuration, readableTextOn } from '@/lib/utils';
import { formatWon } from '@/lib/timeline';
import { naverRouteMode } from '@/lib/links';
import NaverRouteLink from '../NaverRouteLink';

interface LegConnectorProps {
  from: CoursePlace;
  to: CoursePlace;
  leg: DirectionLeg | null;
  transitMode: TransitMode;
  /** Estimated travel minutes when no route has been computed */
  estimatedMinutes?: number;
  /** Zoom the map to this leg */
  onFocus?: (path: LngLatPath) => void;
  /** 플랜B cards hanging off this leg (├┄┄ Ⓑ) */
  branches?: ReactNode;
}

const SEGMENT_ICONS: Record<RouteSegment['kind'], string> = {
  walk: '🚶',
  bus: '🚌',
  subway: '🚇',
  train: '🚆',
  express: '🚍',
  air: '✈️',
  ferry: '⛴️',
};

export function LineChip({ segment }: { segment: RouteSegment }) {
  const bg = segment.color || 'var(--color-text-secondary)';
  return (
    <span className="cb-line-chip" style={{ background: bg, color: segment.color ? readableTextOn(segment.color) : '#fff' }}>
      {segment.name || SEGMENT_ICONS[segment.kind]}
    </span>
  );
}

/** Between two places of the same day: how to get there (real route or estimate) and a Naver Map link. */
export default function LegConnector({ from, to, leg, transitMode, estimatedMinutes, onFocus, branches }: LegConnectorProps) {
  const [open, setOpen] = useState(false);
  const icon = TRANSIT_MODE_ICONS[transitMode];
  const real = leg && !leg.estimated ? leg : null;
  const rides = real?.segments?.filter((s) => s.kind !== 'walk') ?? [];
  const hasDetails = transitMode === 'transit' && rides.length > 0;
  // A transit answer with no ride at all is a walk
  const walkOnly = !!real && (transitMode === 'walking' || (transitMode === 'transit' && rides.length === 0));

  const summary = real ? (
    transitMode === 'transit' && rides.length > 0 ? (
      <>
        <span className="cb-leg-rides">
          {rides.map((s, i) => (
            <span key={i} className="cb-leg-ride">
              {i > 0 && <span className="cb-leg-arrow">›</span>}
              <LineChip segment={s} />
            </span>
          ))}
        </span>
        <span>{formatDuration(real.duration)}</span>
        {(real.fare ?? 0) > 0 && (
          <>
            <span className="course-leg-divider">·</span>
            <span>{formatWon(real.fare ?? 0)}</span>
          </>
        )}
      </>
    ) : (
      <>
        <span>{walkOnly ? '🚶' : icon}</span>
        {walkOnly && transitMode === 'transit' && <span>도보</span>}
        <span>{formatDuration(real.duration)}</span>
        <span className="course-leg-divider">·</span>
        <span>{formatDistance(real.distance)}</span>
      </>
    )
  ) : leg || estimatedMinutes ? (
    <span className="cb-muted">
      {icon} 약 {leg ? formatDuration(leg.duration) : `${estimatedMinutes}분`} <span className="cb-leg-est">예상</span>
    </span>
  ) : null;

  const toggle = () => {
    if (hasDetails) setOpen((v) => !v);
    const path = leg?.path;
    if (onFocus && path && path.length > 1) onFocus(path);
  };

  return (
    <div className="course-leg-wrap animate-fade-in">
      <div className="course-leg-connector">
        <div className="course-leg-line" />
        <div className="course-leg-info-card">
          {summary && (
            <button
              type="button"
              className="cb-leg-summary"
              onClick={toggle}
              aria-expanded={hasDetails ? open : undefined}
              title={hasDetails ? '자세한 경로 보기' : '지도에서 이 구간 보기'}
            >
              {summary}
              {hasDetails && <span className="cb-leg-caret" aria-hidden="true">{open ? '▴' : '▾'}</span>}
            </button>
          )}
          <NaverRouteLink className="cb-leg-link" from={from} to={to} mode={naverRouteMode(transitMode)}>
            네이버 지도 ↗
          </NaverRouteLink>
        </div>
        <div className="course-leg-line" />
      </div>

      {open && hasDetails && real?.segments && (
        <ol className="cb-leg-details">
          {real.segments.map((s, i) => (
            <li key={i}>
              {s.kind === 'walk' ? (
                <span className="cb-leg-step-walk">🚶 도보 {formatDuration(s.duration)} · {formatDistance(s.distance)}</span>
              ) : (
                <>
                  <LineChip segment={s} />
                  <span className="cb-leg-step-text">
                    {s.from} → {s.to}
                    {s.stops ? ` · ${s.stops}개 ${s.kind === 'subway' || s.kind === 'train' ? '역' : '정류장'}` : ''} · {formatDuration(s.duration)}
                  </span>
                </>
              )}
            </li>
          ))}
          {(real.transfers ?? 0) > 0 && <li className="cb-leg-step-meta">환승 {real.transfers}회</li>}
        </ol>
      )}

      {branches && <div className="dp-branch-group">{branches}</div>}
    </div>
  );
}
