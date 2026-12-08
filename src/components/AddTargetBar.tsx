'use client';

interface AddTargetBarProps {
  /** 0 = 보관함, N = Day N */
  target: number;
  dayCount: number;
  getDayLabel: (day: number) => string;
  onChange: (target: number) => void;
}

/** "담을 곳 [Day 2 (12/10 목) ▾]" above the search and AI tabs: where their results go. */
export default function AddTargetBar({ target, dayCount, getDayLabel, onChange }: AddTargetBarProps) {
  const days = Array.from({ length: dayCount }, (_, i) => i + 1);
  return (
    <label className="dp-target-bar">
      <span className="dp-target-bar-label">담을 곳</span>
      <select className="dp-target-select" value={target} onChange={(e) => onChange(Number(e.target.value))}>
        <option value={0}>보관함</option>
        {days.map((d) => <option key={d} value={d}>{getDayLabel(d)}</option>)}
      </select>
    </label>
  );
}
