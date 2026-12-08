'use client';

import { useState, type FormEvent } from 'react';
import { FACILITY_ICONS, FACILITY_LABELS, type CoursePlace, type NewPlaceInput, type Place } from '@/lib/types';
import { josaRo, parseCategoryToFacility, stripHtml } from '@/lib/utils';
import { normTitle, whereIs } from '@/lib/places';

export interface DayAddPanelProps {
  day: number;
  places: CoursePlace[];
  open: boolean;
  /** One panel is open at a time; CourseBuilder keeps which */
  onOpenChange: (open: boolean) => void;
  /** "↩ ○○로 돌아오기" target (spec §8), or null to hide the button */
  returnTo: CoursePlace | null;
  onAdd: (place: NewPlaceInput, allowRepeat: boolean) => void;
  onAddReturn: () => void;
  /** Highlights a 보관함 place on the map */
  onHover?: (id: string | null) => void;
  /** 전체 tab with several days: "＋ Day 3에 장소 추가" */
  showDayInLabel?: boolean;
}

type DayStatus = { onThisDay: boolean; text: string };

function statusOf(places: CoursePlace[], place: Place, day: number): DayStatus {
  const { days } = whereIs(places, place);
  if (days.includes(day)) return { onThisDay: true, text: '이 날에 있음' };
  if (days.length > 0) return { onThisDay: false, text: `Day ${days.join('·')}에 있음` };
  return { onThisDay: false, text: '' };
}

/** "＋ 장소 추가" at the end of a day: pick from 보관함 or search anew, and add without leaving the day. */
export default function DayAddPanel({ day, places, open, onOpenChange, returnTo, onAdd, onAddReturn, onHover, showDayInLabel }: DayAddPanelProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Place[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) {
    return (
      <div className="dp-add-row">
        <button type="button" className="dp-add-btn" onClick={() => onOpenChange(true)}>
          {showDayInLabel ? `＋ Day ${day}에 장소 추가` : '＋ 장소 추가'}
        </button>
        {returnTo && (
          <button type="button" className="dp-return-btn" onClick={onAddReturn}>
            ↩ {josaRo(stripHtml(returnTo.title))} 돌아오기
          </button>
        )}
      </div>
    );
  }

  const search = async (e?: FormEvent) => {
    e?.preventDefault();
    const q = query.trim();
    if (!q) return;
    setSearching(true);
    setError(null);
    try {
      const res = await fetch(`/api/places?${new URLSearchParams({ query: q, display: '10' })}`);
      if (!res.ok) throw new Error();
      const data = await res.json();
      setResults(Array.isArray(data.items) ? data.items : []);
    } catch {
      setError('검색하지 못했어요. 잠시 뒤 다시 해 주세요.');
    } finally {
      setSearching(false);
    }
  };

  const needle = normTitle(query);
  // Places on no day first, then those on other days, then those already on this day
  const rank = (s: DayStatus) => (s.onThisDay ? 2 : s.text ? 1 : 0);
  const storage = places
    .filter((p) => (p.day ?? 0) === 0 && (!needle || normTitle(p.title).includes(needle)))
    .map((p) => ({ place: p, status: statusOf(places, p, day) }))
    .map((item, i) => ({ ...item, i }))
    .sort((a, b) => rank(a.status) - rank(b.status) || a.i - b.i);

  const item = (key: string, place: Place, status: DayStatus, hoverId?: string) => {
    const facility = parseCategoryToFacility(place.category);
    return (
      <li
        key={key}
        className="dp-add-item"
        onMouseEnter={hoverId ? () => onHover?.(hoverId) : undefined}
        onMouseLeave={hoverId ? () => onHover?.(null) : undefined}
      >
        <span className="dp-add-name">{stripHtml(place.title)}</span>
        <span className="facility-badge" title={FACILITY_LABELS[facility]}>{FACILITY_ICONS[facility]}</span>
        {status.text && <span className="dp-add-status">{status.text}</span>}
        <button type="button" className="dp-add-put" onClick={() => onAdd(place, status.onThisDay)}>
          {status.onThisDay ? '＋ 한 번 더' : '＋ 넣기'}
        </button>
      </li>
    );
  };

  return (
    <div className="dp-add-panel">
      <div className="dp-add-head">
        <span className="dp-add-title">Day {day}에 추가</span>
        <button type="button" className="dp-sheet-close" onClick={() => onOpenChange(false)} aria-label="닫기">✕</button>
      </div>
      <form className="dp-add-search" onSubmit={search}>
        <input
          className="cb-input"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="보관함에서 찾거나 새로 검색"
          aria-label="장소 이름"
        />
        <button type="submit" className="cb-chip-btn" disabled={searching || !query.trim()}>
          {searching ? '검색 중…' : '검색'}
        </button>
      </form>

      <div className="dp-add-section">보관함</div>
      {storage.length > 0 ? (
        <ul className="dp-add-list">
          {storage.map(({ place, status }) => item(place.id, place, status, place.id))}
        </ul>
      ) : (
        <div className="dp-add-empty">{needle ? '보관함에 맞는 곳이 없어요. 검색해 보세요.' : '보관함이 비어 있어요. 이름을 넣고 검색해 보세요.'}</div>
      )}

      {(results || error) && (
        <>
          <div className="dp-add-section">검색 결과</div>
          {error ? (
            <div className="dp-add-empty">{error}</div>
          ) : results && results.length > 0 ? (
            <ul className="dp-add-list">
              {results.map((place, i) => item(`r-${place.id ?? i}-${i}`, place, statusOf(places, place, day)))}
            </ul>
          ) : (
            <div className="dp-add-empty">검색 결과가 없어요.</div>
          )}
        </>
      )}
    </div>
  );
}
