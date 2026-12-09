'use client';

import { Fragment, useState, type DragEvent, type MouseEvent } from 'react';
import type { CoursePlace } from '@/lib/types';
import { stripHtml } from '@/lib/utils';
import { dayRows, isMainStop } from '@/lib/places';
import { mainStopNumbers } from '@/lib/dayPlan';
import { canStep, moveRowTo, stepRow } from '@/lib/placeEdits';

export interface OrderEditListProps {
  places: CoursePlace[];
  /** 전체 = every day in one list (▲▼ cross days), or one day */
  scope: 'all' | number;
  days: number[];
  showDayHeaders: boolean;
  getDayLabel: (day: number) => string;
  onEdit: (edit: (list: CoursePlace[]) => CoursePlace[]) => void;
  /** Tapping a row opens the move sheet, for sending it far */
  onOpenSheet: (row: CoursePlace) => void;
}

/** Where a dragged row would land: before a row, after it, or at the top of a day */
type DropTarget = { kind: 'row'; id: string; after: boolean } | { kind: 'day'; day: number };

/** Order editing (spec §9.4): ≡ ① 이름 ▲ ▼ rows; every tap applies at once. */
export default function OrderEditList({ places, scope, days, showDayHeaders, getDayLabel, onEdit, onOpenSheet }: OrderEditListProps) {
  const [dragId, setDragId] = useState<string | null>(null);
  const [target, setTarget] = useState<DropTarget | null>(null);

  const shownDays = scope === 'all' ? days : [scope];
  const opts = { crossDays: scope === 'all', lastDay: days[days.length - 1] ?? 1 };

  const step = (id: string, delta: -1 | 1) => onEdit((list) => stepRow(list, id, delta, opts));

  const endDrag = () => { setDragId(null); setTarget(null); };

  /** Drops `dragId` on the current target (desktop only; touch uses ▲▼ and the sheet) */
  const drop = (e: DragEvent) => {
    e.preventDefault();
    const id = dragId;
    const where = target;
    endDrag();
    if (!id || !where) return;
    if (where.kind === 'day') {
      onEdit((list) => moveRowTo(list, id, where.day, dayRows(list, where.day).find((p) => p.id !== id)?.id ?? null));
      return;
    }
    if (where.id === id) return;
    onEdit((list) => {
      const row = list.find((p) => p.id === where.id);
      if (!row) return list;
      const day = row.day ?? 0;
      if (!where.after) return moveRowTo(list, id, day, row.id);
      const rows = dayRows(list, day).filter((p) => p.id !== id);
      return moveRowTo(list, id, day, rows[rows.findIndex((p) => p.id === row.id) + 1]?.id ?? null);
    });
  };

  const overRow = (row: CoursePlace) => (e: DragEvent<HTMLDivElement>) => {
    if (!dragId) return;
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    const after = e.clientY > rect.top + rect.height / 2;
    if (target?.kind !== 'row' || target.id !== row.id || target.after !== after) setTarget({ kind: 'row', id: row.id, after });
  };

  const overDay = (day: number) => (e: DragEvent) => {
    if (!dragId) return;
    e.preventDefault();
    if (target?.kind !== 'day' || target.day !== day) setTarget({ kind: 'day', day });
  };

  const onRowClick = (row: CoursePlace) => (e: MouseEvent) => {
    if ((e.target as HTMLElement).closest('button:not(.dp-order-name)')) return;
    onOpenSheet(row);
  };

  return (
    <div className="dp-order-list" onDragEnd={endDrag}>
      {shownDays.map((day) => {
        const rows = dayRows(places, day);
        const numbers = mainStopNumbers(rows);
        return (
          <Fragment key={day}>
            {showDayHeaders && (
              <div
                className={`dp-order-day ${target?.kind === 'day' && target.day === day ? 'is-over' : ''}`}
                onDragOver={overDay(day)}
                onDrop={drop}
              >
                📅 {getDayLabel(day)}
                {rows.length === 0 && <span className="dp-order-empty">비어 있어요</span>}
              </div>
            )}
            {rows.map((row) => {
              const over = target?.kind === 'row' && target.id === row.id ? (target.after ? 'is-over-after' : 'is-over-before') : '';
              return (
                <div
                  key={row.id}
                  className={`dp-order-row ${row.id === dragId ? 'is-dragging' : ''} ${over}`}
                  draggable
                  onDragStart={(e) => { setDragId(row.id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', row.id); }}
                  onDragOver={overRow(row)}
                  onDrop={drop}
                  onClick={onRowClick(row)}
                >
                  <span className="dp-order-handle" aria-hidden="true">≡</span>
                  {isMainStop(row)
                    ? <span className="dp-sheet-num">{numbers.get(row.id)}</span>
                    : <span className="dp-planb-badge" title="플랜B">B</span>}
                  <button type="button" className="dp-order-name" title="옮기기">{stripHtml(row.title)}</button>
                  <button
                    type="button"
                    className="dp-order-step"
                    onClick={() => step(row.id, -1)}
                    disabled={!canStep(places, row.id, -1, opts)}
                    aria-label="위로"
                  >
                    ▲
                  </button>
                  <button
                    type="button"
                    className="dp-order-step"
                    onClick={() => step(row.id, 1)}
                    disabled={!canStep(places, row.id, 1, opts)}
                    aria-label="아래로"
                  >
                    ▼
                  </button>
                </div>
              );
            })}
          </Fragment>
        );
      })}
    </div>
  );
}
