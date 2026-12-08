'use client';

import type { CoursePlace } from '@/lib/types';
import { whereIs, type PlaceLike } from '@/lib/places';

interface AddToTargetButtonProps {
  place: PlaceLike;
  /** 0 = 보관함, N = Day N */
  target: number;
  places: CoursePlace[];
  onAdd: () => void;
}

/** "＋ Day 2" / "＋ 보관함", or "✓ Day 2에 있음" when it is already there (no repeats from search). */
export default function AddToTargetButton({ place, target, places, onAdd }: AddToTargetButtonProps) {
  const { inStorage, days } = whereIs(places, place);
  const name = target === 0 ? '보관함' : `Day ${target}`;
  if (target === 0 ? inStorage : days.includes(target)) {
    return <span className="dp-target-done">✓ {name}에 있음</span>;
  }
  const elsewhere = target > 0 ? days : [];
  return (
    <span className="dp-target">
      {elsewhere.length > 0 && <span className="dp-target-note">Day {elsewhere.join('·')}에 있음</span>}
      <button
        type="button"
        className="btn btn-primary btn-sm dp-target-btn"
        onClick={(e) => { e.stopPropagation(); onAdd(); }}
      >
        ＋ {name}
      </button>
    </span>
  );
}
