'use client';

import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { FACILITY_ICONS, FACILITY_LABELS, type CoursePlace, type PlaceUpdatableFields, type RoomMember, type TransitMode } from '@/lib/types';
import { parseCategoryToFacility, stripHtml } from '@/lib/utils';
import { hoursStatus } from '@/lib/hours';
import { stayMinutesOf } from '@/lib/timeline';
import { detourLabel, type RepeatTag } from '@/lib/dayPlan';
import { naverRouteMode } from '@/lib/links';
import { usePlaceInfo } from '@/hooks/usePlaceInfo';
import type { ReviewMode } from '../ReviewPanel';
import PlaceLinks from '../PlaceLinks';
import NaverRouteLink from '../NaverRouteLink';
import ReactionBar from './ReactionBar';
import MemoryEditor from './MemoryEditor';
import OverflowMenu, { type MenuItem } from './OverflowMenu';

const STAY_OPTIONS = [0, 30, 60, 90, 120, 150, 180, 240];

/** stop = 확정 정류장 (numbered), planB = 플랜B branch card, storage = 보관함 card */
export type PlaceCardVariant = 'stop' | 'planB' | 'storage';

interface PlaceCardProps {
  place: CoursePlace;
  variant: PlaceCardVariant;
  /** stop: its number on the day */
  number?: number;
  repeatTag?: RepeatTag;
  /** stop: "13:00–14:00", "10:00 출발" … */
  timeLabel?: string;
  overEnd?: boolean;
  arrival?: number;
  departure?: number;
  /** planB: minutes the visit would add */
  detourMinutes?: number | null;
  /** ISO date of the card's day (stops), for opening hours */
  dayDate?: string | null;
  isToday?: boolean;
  /** storage: days that have this place */
  assignedDays?: number[];
  /** The memo to show (shared by every row of the same place) */
  memo: string;
  /** 💖 모두 찜: every member hearted it */
  isConfirmed: boolean;
  dimmed?: boolean;
  /** storage selection mode */
  selectable?: boolean;
  selected?: boolean;
  onToggleSelect?: () => void;
  menuItems: MenuItem[];
  /** Travel mode for the day-of "여기로 길찾기" link */
  transitMode: TransitMode;
  currentUserId: string;
  members: RoomMember[];
  onShowReview: (mode: ReviewMode) => void;
  onHighlight: (on: boolean) => void;
  onUpdate: (fields: PlaceUpdatableFields) => void;
  /** Saves the memo to every row of the same place */
  onUpdateMemo: (memo: string) => void;
  onReact: (emoji: string | null) => void;
  onUploadPhoto: (file: Blob | null) => Promise<void>;
  /** This card was just moved: highlight it and keep it in view */
  justMoved?: boolean;
  onMoveSettled?: () => void;
}

function stayLabel(minutes: number): string {
  if (minutes === 0) return '잠깐 들르기';
  if (minutes < 60) return `${minutes}분`;
  return `${Math.floor(minutes / 60)}시간${minutes % 60 ? ` ${minutes % 60}분` : ''}`;
}

function StaySelect({ place, onUpdate }: { place: CoursePlace; onUpdate: (fields: PlaceUpdatableFields) => void }) {
  const stay = stayMinutesOf(place);
  return (
    <select
      className="cb-stay-select"
      value={STAY_OPTIONS.includes(stay) ? stay : 'custom'}
      onChange={(e) => onUpdate({ stayMinutes: Number(e.target.value) })}
      aria-label="머무는 시간"
    >
      {!STAY_OPTIONS.includes(stay) && <option value="custom">{stay}분</option>}
      {STAY_OPTIONS.map((m) => <option key={m} value={m}>{stayLabel(m)}</option>)}
    </select>
  );
}

/** Clicks on these do their own thing instead of expanding the card */
const INTERACTIVE = 'button, a, select, input, textarea, label, [role="menu"]';

export default function PlaceCard(props: PlaceCardProps) {
  const { place, variant, memo: sharedMemo, dayDate = null, assignedDays = [], currentUserId, members } = props;
  const [expanded, setExpanded] = useState(false);
  const [memo, setMemo] = useState(sharedMemo);

  // Re-sync the draft when the shared memo changes (another member edited)
  const [syncedMemo, setSyncedMemo] = useState(sharedMemo);
  if (sharedMemo !== syncedMemo) {
    setSyncedMemo(sharedMemo);
    setMemo(sharedMemo);
  }

  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (props.justMoved) rootRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [props.justMoved]);

  const isStop = variant !== 'storage';
  const title = stripHtml(place.title);
  const facility = parseCategoryToFacility(place.category);
  const info = usePlaceInfo(title, place.mapx, place.mapy, isStop && (expanded || !!dayDate));
  const visited = !!place.visitedAt;
  // 플랜B has no arrival time: only a closing day or the day's hours
  const status = variant === 'stop' ? hoursStatus(info, dayDate, props.arrival, props.departure)
    : variant === 'planB' ? hoursStatus(info, dayDate)
    : null;
  const hoursNote = status ? <span className={`dp-hours ${status.warn ? 'warn' : ''}`}>{status.text}</span> : null;

  const onCardClick = (e: MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest(INTERACTIVE)) return;
    if (props.selectable) props.onToggleSelect?.();
    else setExpanded((v) => !v);
  };

  const classes = [
    'cb-place', 'dp-card', `dp-${variant}`,
    props.dimmed ? 'is-dimmed' : '',
    visited ? 'is-visited' : '',
    props.selected ? 'is-selected' : '',
    props.justMoved ? 'is-moved' : '',
    expanded ? 'is-expanded' : '',
  ].filter(Boolean).join(' ');

  return (
    <div
      ref={rootRef}
      className={classes}
      onAnimationEnd={(e) => { if (e.animationName === 'cb-moved') props.onMoveSettled?.(); }}
      onMouseEnter={() => !props.selectable && props.onHighlight(true)}
      onMouseLeave={() => !props.selectable && props.onHighlight(false)}
      onClick={onCardClick}
    >
      <div className="cb-place-main">
        {props.selectable ? (
          <input type="checkbox" className="cb-checkbox" checked={!!props.selected} onChange={() => props.onToggleSelect?.()} aria-label="선택" />
        ) : variant === 'stop' ? (
          <div className={`cb-place-number ${visited ? 'done' : ''}`}>{visited ? '✓' : props.number}</div>
        ) : variant === 'planB' ? (
          <div className="dp-planb-badge" title="플랜B">B</div>
        ) : null}

        <div className="cb-place-body">
          <div className="cb-place-title-row">
            <button
              type="button"
              className="cb-place-title"
              aria-expanded={props.selectable ? undefined : expanded}
              onClick={() => (props.selectable ? props.onToggleSelect?.() : setExpanded((v) => !v))}
            >
              {title}
            </button>
            <span className="facility-badge" title={FACILITY_LABELS[facility]}>{FACILITY_ICONS[facility]}</span>
            {props.repeatTag && <span className="dp-tag">↩ {props.repeatTag}</span>}
            {variant === 'storage' && assignedDays.length > 0 && <span className="dp-tag days">Day {assignedDays.join('·')}</span>}
            {props.isConfirmed && <span className="cb-badge love">💖 모두 찜</span>}
          </div>

          {variant === 'stop' && (
            <div className={`dp-line2 ${props.overEnd ? 'warn' : ''}`}>
              {props.timeLabel && <span className="dp-time">🕐 {props.timeLabel}</span>}
              <StaySelect place={place} onUpdate={props.onUpdate} />
              {hoursNote && <><span className="dp-dot">·</span>{hoursNote}</>}
              {props.overEnd && <span className="cb-warn-text">종료 시간 이후</span>}
            </div>
          )}
          {variant === 'planB' && (props.detourMinutes != null || hoursNote) && (
            <div className="dp-line2">
              {props.detourMinutes != null && <span className="dp-detour">{detourLabel(props.detourMinutes)}</span>}
              {props.detourMinutes != null && hoursNote && <span className="dp-dot">·</span>}
              {hoursNote}
            </div>
          )}
          {variant === 'storage' && <div className="cb-place-address dp-address">{place.roadAddress || place.address}</div>}

          {sharedMemo && !expanded && <div className="dp-memo">📝 {sharedMemo}</div>}
        </div>

        {!props.selectable && <OverflowMenu items={props.menuItems} className="dp-card-menu" />}
      </div>

      {variant === 'storage' && currentUserId && !props.selectable && (
        <ReactionBar reactions={place.reactions || {}} currentUserId={currentUserId} members={members} onReact={props.onReact} />
      )}

      {expanded && (
        <div className="dp-details" onClick={(e) => e.stopPropagation()}>
          {isStop && <div className="cb-place-address">{place.roadAddress || place.address}</div>}
          <PlaceLinks
            className="cb-place-links"
            title={title}
            homepage={place.link}
            onShowReview={() => props.onShowReview('reviews')}
            onShowSummary={() => props.onShowReview('summary')}
          >
            {props.isToday && isStop && (
              <NaverRouteLink to={place} mode={naverRouteMode(props.transitMode)} className="cb-link-chip">🧭 여기로 길찾기</NaverRouteLink>
            )}
          </PlaceLinks>

          {isStop && info?.found && (info.hours || info.restDate) && (
            <div className="dp-hours-detail">
              <span className="cb-field-label">🕐 영업시간</span>
              {info.hours && <div className="dp-hours-text">{info.hours}</div>}
              {info.restDate && <div className="dp-hours-text">휴무 {info.restDate}</div>}
              <div className="dp-hours-source">
                {info.source && <>출처 {info.source} · </>}영업시간은 바뀔 수 있어요
              </div>
            </div>
          )}

          {variant === 'planB' && (
            <label className="dp-inline-field">
              <span className="cb-field-label">머무는 시간</span>
              <StaySelect place={place} onUpdate={props.onUpdate} />
            </label>
          )}

          <label className="cb-field">
            <span className="cb-field-label">📝 메모</span>
            <textarea
              className="cb-input cb-textarea"
              rows={2}
              maxLength={1000}
              value={memo}
              placeholder="예) 창가 자리 예약, 시그니처 메뉴 꼭 먹기"
              onChange={(e) => setMemo(e.target.value)}
              onBlur={() => { if (memo !== sharedMemo) props.onUpdateMemo(memo); }}
            />
            <span className="dp-hint">같이 보는 사람 모두에게 보여요 · 같은 장소에 모두 적용</span>
          </label>

          {isStop && (
            <>
              <div className="cb-detail-actions">
                <button
                  type="button"
                  className={`cb-chip-btn ${visited ? 'on' : ''}`}
                  onClick={() => props.onUpdate({ visitedAt: visited ? null : new Date().toISOString() })}
                >
                  {visited ? '✓ 다녀왔어요 (취소)' : '✓ 다녀왔어요'}
                </button>
              </div>
              <MemoryEditor place={place} onUpdate={props.onUpdate} onUploadPhoto={props.onUploadPhoto} />
              {currentUserId && (
                <ReactionBar reactions={place.reactions || {}} currentUserId={currentUserId} members={members} onReact={props.onReact} />
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
