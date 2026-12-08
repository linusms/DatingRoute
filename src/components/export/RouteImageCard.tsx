'use client';

import React, { forwardRef } from 'react';
import { TRANSIT_MODE_ICONS, TRANSIT_MODE_LABELS, type TransitMode } from '@/lib/types';
import { formatDistance, formatDuration } from '@/lib/utils';
import { formatClock, formatWon } from '@/lib/timeline';
import { dayColorVar } from '@/lib/theme';
import { detourLabel } from '@/lib/dayPlan';
import type { CourseExportModel, ExportPlanB, ExportStop } from '@/lib/export/model';
import { LineChip } from '../course/LegConnector';

interface RouteImageCardProps {
  model: CourseExportModel;
  /** Day number → map image (data URL) */
  maps: Record<number, string>;
}

function LegLine({ next, mode }: { next: NonNullable<ExportStop['next']>; mode: TransitMode }) {
  const leg = next.leg && !next.leg.estimated ? next.leg : null;
  if (!leg) {
    return <span>{TRANSIT_MODE_ICONS[mode]} 약 {next.minutes}분 이동 <span className="rx-muted">(예상)</span></span>;
  }
  const rides = mode === 'transit' && !leg.walkInstead ? (leg.segments ?? []).filter((s) => s.kind !== 'walk') : [];
  if (rides.length > 0) {
    return (
      <>
        <span>🚇</span>
        {rides.map((s, i) => (
          <React.Fragment key={i}>
            {i > 0 && <span className="rx-muted">›</span>}
            <LineChip segment={s} />
          </React.Fragment>
        ))}
        <span>{formatDuration(leg.duration)}</span>
        {(leg.fare ?? 0) > 0 && <span className="rx-muted">· {formatWon(leg.fare ?? 0)}</span>}
      </>
    );
  }
  // Walking mode, or a transit answer with no ride
  const walking = mode !== 'driving';
  return (
    <span>
      {walking ? '🚶 도보' : '🚗 자동차'} {formatDuration(leg.duration)} <span className="rx-muted">· {formatDistance(leg.distance)}</span>
    </span>
  );
}

/** "10:00 도착 · 60분", or one time for a stop with no stay ("10:00 출발") */
function stopTime(stop: ExportStop, isFirst: boolean, isLast: boolean): string {
  if (stop.stay > 0) return `${formatClock(stop.arrival)} 도착 · ${stop.stay}분`;
  const word = isFirst && !isLast ? '출발' : isLast && !isFirst ? '도착' : '들르기';
  return `${formatClock(stop.arrival)} ${word}`;
}

/** A 플랜B line under the stop it hangs off: "B · 디뮤지엄 · 들르면 +1시간 40분" */
function PlanBLine({ planB }: { planB: ExportPlanB }) {
  return (
    <div className="rx-planb">
      <span className="rx-planb-badge">B</span>
      <span className="rx-planb-title">{planB.title}</span>
      {planB.extraMinutes !== null && <span className="rx-muted">· {detourLabel(planB.extraMinutes)}</span>}
    </div>
  );
}

/**
 * The exported route image (captured with html2canvas). Styled only with the app's CSS tokens
 * (features.css → .rx-*), so it follows the app's design automatically.
 */
const RouteImageCard = forwardRef<HTMLDivElement, RouteImageCardProps>(function RouteImageCard({ model, maps }, ref) {
  const { totals } = model;
  const approx = totals.estimatedLegs > 0 ? '약 ' : '';
  return (
    <div ref={ref} className="rx-card">
      <header className="rx-head">
        <div className="rx-head-top">
          <span className="rx-brand">💕 DatingRoute</span>
          {model.periodLabel && <span className="rx-period">{model.periodLabel}</span>}
        </div>
        <h1 className="rx-title">{model.title}</h1>
        {model.description && <p className="rx-desc">{model.description}</p>}
        <div className="rx-stats">
          <span className="rx-stat rx-stat-mode">{TRANSIT_MODE_ICONS[model.mode]} {TRANSIT_MODE_LABELS[model.mode]}</span>
          <span className="rx-stat">장소 <b>{totals.places}곳</b></span>
          {totals.travelMs > 0 && <span className="rx-stat">이동 <b>{approx}{formatDuration(totals.travelMs)}</b></span>}
          {totals.distance > 0 && <span className="rx-stat"><b>{approx}{(totals.distance / 1000).toFixed(1)}km</b></span>}
          {totals.fare > 0 && <span className="rx-stat">교통비 <b>{formatWon(totals.fare)}</b></span>}
        </div>
      </header>

      {model.days.map((day) => (
        <section key={day.day} className="rx-day" style={{ '--rx-day': dayColorVar(day.day) } as React.CSSProperties}>
          <div className="rx-day-head">
            <span className="rx-day-badge">Day {day.day}</span>
            {day.date && <span className="rx-day-date">{day.label.replace(/^Day \d+ · /, '')}</span>}
            {day.start !== null && day.end !== null && (
              <span className="rx-day-time">{formatClock(day.start)} – {formatClock(day.end)}</span>
            )}
          </div>
          {maps[day.day] && (
            // A data URL captured by html2canvas: next/image would get in the way
            // eslint-disable-next-line @next/next/no-img-element
            <img className="rx-map" src={maps[day.day]} alt={`${day.label} 경로 지도`} />
          )}
          <ol className="rx-stops">
            {day.planB.some((b) => b.afterNumber === 0) && (
              <li>
                {day.planB.filter((b) => b.afterNumber === 0).map((b) => <PlanBLine key={b.place.id} planB={b} />)}
              </li>
            )}
            {day.stops.map((stop, i) => (
              <li key={stop.place.id}>
                <div className="rx-stop">
                  <span className="rx-num">{stop.number}</span>
                  <div className="rx-stop-body">
                    <div className="rx-stop-title">
                      {stop.title}
                      <span className="rx-cat">{stop.facilityIcon} {stop.facilityLabel}</span>
                      {stop.repeatTag && <span className="rx-cat">↩ {stop.repeatTag}</span>}
                    </div>
                    <div className="rx-stop-time">{stopTime(stop, i === 0, i === day.stops.length - 1)}</div>
                    <div className="rx-stop-addr">{stop.place.roadAddress || stop.place.address}</div>
                    {stop.memo && <div className="rx-stop-memo">📝 {stop.memo}</div>}
                  </div>
                </div>
                {stop.next && (
                  <div className="rx-leg">
                    <LegLine next={stop.next} mode={model.mode} />
                  </div>
                )}
                {day.planB.filter((b) => b.afterNumber === stop.number).map((b) => <PlanBLine key={b.place.id} planB={b} />)}
              </li>
            ))}
            {day.planB.some((b) => b.afterNumber === null) && (
              <li>
                {day.planB.filter((b) => b.afterNumber === null).map((b) => <PlanBLine key={b.place.id} planB={b} />)}
              </li>
            )}
          </ol>
        </section>
      ))}

      <footer className="rx-foot">
        <span>DatingRoute로 만든 데이트 코스 💕</span>
        <span>{model.createdAt.toLocaleDateString('ko-KR')}</span>
      </footer>
    </div>
  );
});

export default RouteImageCard;
