'use client';

import { Fragment, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import type { CoursePlace } from '@/lib/types';
import { stripHtml } from '@/lib/utils';
import { dayRows, isMainStop, samePlace } from '@/lib/places';
import { mainStopNumbers } from '@/lib/dayPlan';
import { sheetSlots } from '@/lib/placeEdits';

/** move = 옮기기, copy = 한 번 더 넣기, insert = 보관함에서 일정에 넣기 */
export type MoveSheetMode = 'move' | 'copy' | 'insert';

export interface MoveSheetProps {
  mode: MoveSheetMode;
  place: CoursePlace;
  places: CoursePlace[];
  days: number[];
  getDayLabel: (day: number) => string;
  /** The day to scroll to when the sheet opens */
  currentDay: number | null;
  onPick: (day: number, beforeId: string | null) => void;
  /** move: "보관함으로 빼기" */
  onRemove?: () => void;
  onClose: () => void;
}

function sheetTitle(mode: MoveSheetMode, name: string): string {
  if (mode === 'move') return `'${name}' 어디로 옮길까요?`;
  if (mode === 'copy') return '어디에 한 번 더 넣을까요?';
  return '어느 날 어디에 넣을까요?';
}

/** Picks a day and a slot for a place: a bottom sheet on phones, a centered dialog on desktop. */
export default function MoveSheet({ mode, place, places, days, getDayLabel, currentDay, onPick, onRemove, onClose }: MoveSheetProps) {
  const bodyRef = useRef<HTMLDivElement>(null);
  const dayRefs = useRef(new Map<number, HTMLElement>());

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  // Open at the current day
  const initialDay = useRef(currentDay);
  useEffect(() => {
    const section = initialDay.current != null ? dayRefs.current.get(initialDay.current) : undefined;
    if (section && bodyRef.current) bodyRef.current.scrollTop = section.offsetTop;
  }, []);

  if (typeof document === 'undefined') return null;

  const movingId = mode === 'move' ? place.id : null;
  const title = sheetTitle(mode, stripHtml(place.title));

  return createPortal(
    <div className="dp-sheet-backdrop" onClick={onClose}>
      <div className="dp-sheet" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="dp-sheet-head">
          <h3 className="dp-sheet-title">{title}</h3>
          <button type="button" className="dp-sheet-close" onClick={onClose} aria-label="닫기">✕</button>
        </div>

        <div className="dp-sheet-body" ref={bodyRef}>
          {days.map((day) => {
            const rows = dayRows(places, day);
            const numbers = mainStopNumbers(rows);
            const slots = new Set(sheetSlots(rows, movingId));
            const already = mode !== 'move' && rows.some((r) => samePlace(r, place));
            const slot = (beforeId: string | null) => (
              <button type="button" className="dp-slot" onClick={() => onPick(day, beforeId)}>여기로</button>
            );
            return (
              <section
                key={day}
                className="dp-sheet-day"
                ref={(el) => { if (el) dayRefs.current.set(day, el); else dayRefs.current.delete(day); }}
              >
                <div className="dp-sheet-day-head">
                  <span>{getDayLabel(day)}</span>
                  {already && <span className="dp-sheet-has">✓ 있음</span>}
                </div>
                {rows.length === 0 ? (
                  <button type="button" className="dp-slot" onClick={() => onPick(day, null)}>이 날 첫 장소로</button>
                ) : (
                  <>
                    {rows.map((row) => (
                      <Fragment key={row.id}>
                        {slots.has(row.id) && slot(row.id)}
                        <div className={`dp-sheet-row ${row.id === movingId ? 'is-moving' : ''}`}>
                          {isMainStop(row)
                            ? <span className="dp-sheet-num">{numbers.get(row.id)}</span>
                            : <span className="dp-planb-badge" title="플랜B">B</span>}
                          <span className="dp-sheet-name">{stripHtml(row.title)}</span>
                        </div>
                      </Fragment>
                    ))}
                    {slots.has(null) && slot(null)}
                  </>
                )}
              </section>
            );
          })}
        </div>

        {mode === 'move' && onRemove && (
          <div className="dp-sheet-foot">
            <button type="button" className="dp-sheet-remove" onClick={onRemove}>보관함으로 빼기</button>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}
