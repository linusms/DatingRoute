'use client';

/** 00:00, 00:30, … 23:30 */
const HALF_HOURS = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);

interface DayStartSelectProps {
  day: number;
  /** The day's own start time, or undefined while it follows the schedule */
  value: string | undefined;
  /** The schedule's start time, used by every day without its own */
  defaultTime: string;
  /** null = follow the schedule again */
  onChange: (time: string | null) => void;
}

/** Start time of one day in a multi-day schedule. */
export default function DayStartSelect({ day, value, defaultTime, onChange }: DayStartSelectProps) {
  const times = HALF_HOURS.filter((t) => t !== defaultTime);
  // A time off the half-hour grid (set elsewhere) stays selectable
  if (value && !times.includes(value)) times.push(value);
  times.sort();

  return (
    <select
      className={`cb-start-select ${value ? 'custom' : ''}`}
      value={value ?? ''}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => onChange(e.target.value || null)}
      aria-label={`Day ${day} 시작 시간`}
      title={`Day ${day} 시작 시간`}
    >
      <option value="">{defaultTime} (기본)</option>
      {times.map((t) => (
        <option key={t} value={t}>{t}</option>
      ))}
    </select>
  );
}
