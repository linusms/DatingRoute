'use client';

import React, { useMemo, useState } from 'react';
import type {
  CoursePlace,
  DateSchedule,
  DirectionLeg,
  DirectionResult,
  LngLatPath,
  PlaceUpdatableFields,
  RoomMember,
  RouteLine,
  TransitMode,
} from '@/lib/types';
import type { NewPlaceInput } from '@/hooks/useCourseSession';
import type { ReviewMode } from './ReviewPanel';
import { stripHtml } from '@/lib/utils';
import { autoDistributePlaces, hasUndistributed } from '@/lib/distribute';
import { mainStopNumbers, optimizeDayStops, planBDetours, repeatTags, returnTarget, stopTimeLabel, type PlanBDetour, type RepeatTag } from '@/lib/dayPlan';
import { dayRows, isStop, mainStops, mainStopsByDay, memoOf, whereIs } from '@/lib/places';
import { daysToShow, insertCopyAt, moveRowTo, positionInDay, removeStop, removeStorageEntries, resetDaysTo, withDayOrder, withReturnStop } from '@/lib/placeEdits';
import { routeKey } from '@/lib/placeOps';
import { scheduleDayCount, withDayStartTime } from '@/lib/schedule';
import { computeDayTimeline, dateOfDay, todayDayNumber, WEEKDAYS_KO, type TimelineEntry } from '@/lib/timeline';
import type { MenuItem } from './course/OverflowMenu';
import DateSchedulePicker from './DateSchedulePicker';
import CourseHeader from './course/CourseHeader';
import CourseActions from './course/CourseActions';
import CourseSummary, { type RouteTotals } from './course/CourseSummary';
import DayTabs from './course/DayTabs';
import DayOfBanner from './course/DayOfBanner';
import DayStartSelect from './course/DayStartSelect';
import LegConnector from './course/LegConnector';
import PlaceCard, { type PlaceCardVariant } from './course/PlaceCard';
import MoveSheet, { type MoveSheetMode } from './course/MoveSheet';
import OrderEditList from './course/OrderEditList';
import DaySection from './course/DaySection';
import ExportSection from './course/ExportSection';
import SimilarPlacesModal from './course/SimilarPlacesModal';
import DayAddPanel from './course/DayAddPanel';

interface CourseBuilderProps {
  places: CoursePlace[];
  directions: DirectionResult | null;
  routeLines: RouteLine[] | null;
  routeLoading: boolean;
  routeNotice: string | null;
  isRouteCreated: boolean;
  transitMode: TransitMode;
  onChangeTransitMode: (mode: TransitMode) => void;
  onCreateRoute: () => void;
  /** Applies an edit to the latest place list (see useCourseSession.editPlaces) */
  onEditPlaces: (edit: (list: CoursePlace[], addedBy: string) => CoursePlace[]) => void;
  onUpdateMemo: (id: string, memo: string) => void;
  onAddPlaces: (inputs: NewPlaceInput[], options?: { day?: number; silent?: boolean; allowRepeat?: boolean }) => number;
  onRemovePlace: (id: string) => void;
  onUpdatePlace: (id: string, fields: PlaceUpdatableFields) => void;
  onReact: (id: string, emoji: string | null) => void;
  onReplacePlace: (id: string, input: NewPlaceInput) => void;
  onUploadPhoto: (id: string, file: Blob | null) => Promise<void>;
  onShowReview: (placeName: string, mode?: ReviewMode) => void;
  onHighlightPlace: (place: CoursePlace | null) => void;
  /** Zoom the map to one leg's route */
  onFocusLeg: (path: LngLatPath) => void;
  members: RoomMember[];
  currentUserId: string;
  schedule: DateSchedule | null;
  onScheduleChange: (schedule: DateSchedule | null) => void;
  courseName: string;
  courseDescription: string;
  onUpdateCourseName: (displayName: string, description: string) => Promise<void>;
  activeDayTab: 'all' | number;
  setActiveDayTab: (tab: 'all' | number) => void;
  showStoragePins: boolean;
  setShowStoragePins: (show: boolean) => void;
  onShowToast: (msg: string) => void;
}

export default function CourseBuilder(props: CourseBuilderProps) {
  const {
    places, directions, isRouteCreated, transitMode, schedule, members, currentUserId,
    activeDayTab, setActiveDayTab, onShowToast,
  } = props;

  const [isSelectMode, setIsSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [lovedOnly, setLovedOnly] = useState(false);
  const [similarFor, setSimilarFor] = useState<CoursePlace | null>(null);
  /** The open move sheet: which place, and whether it moves, repeats or comes in from 보관함 */
  const [sheet, setSheet] = useState<{ mode: MoveSheetMode; place: CoursePlace } | null>(null);
  /** The day whose "＋ 장소 추가" panel is open (one at a time) */
  const [addPanelDay, setAddPanelDay] = useState<number | null>(null);
  /** An empty course opens its add panel right away */
  const [emptyPanelOpen, setEmptyPanelOpen] = useState(true);
  /** 순서 편집 is on for this tab (switching tabs ends it) */
  const [orderEditTab, setOrderEditTab] = useState<'all' | number | null>(null);
  /** The card just moved, briefly highlighted so it is easy to follow */
  const [movedId, setMovedId] = useState<string | null>(null);

  /* ─────────── Days ─────────── */

  const dayCount = scheduleDayCount(schedule);
  const isMultiDay = dayCount > 1;
  const todayDay = todayDayNumber(schedule);

  const getDayLabel = (day: number) => {
    if (day === 0) return '보관함';
    const iso = dateOfDay(schedule, day);
    if (!iso) return `Day ${day}`;
    const d = new Date(`${iso}T00:00:00`);
    return `Day ${day} (${d.getMonth() + 1}/${d.getDate()} ${WEEKDAYS_KO[d.getDay()]})`;
  };

  /* ─────────── Derived data ─────────── */

  const isConfirmed = (p: CoursePlace) =>
    members.length >= 2 && members.every((m) => p.reactions?.[m.userId] === '❤️');

  // A route computed for another mode (e.g. while the new one loads) is not shown
  const route = isRouteCreated && directions && directions.mode === transitMode ? directions : null;

  const legByFrom = useMemo(() => {
    const map = new Map<string, DirectionLeg>();
    if (route) for (const leg of route.legs) if (leg.fromId) map.set(leg.fromId, leg);
    return map;
  }, [route]);

  /** Each day's main stops in visiting order: what routes, times and numbers use (플랜B left out) */
  const dayLists = useMemo(() => mainStopsByDay(places), [places]);
  const canRoute = Array.from(dayLists.values()).some((list) => list.length >= 2);

  const timelines = useMemo(() => {
    const result = new Map<number, Map<string, TimelineEntry>>();
    const legs = route ? route.legs : [];
    dayLists.forEach((list, day) => result.set(day, computeDayTimeline(list, schedule, transitMode, legs, day)));
    return result;
  }, [dayLists, schedule, transitMode, route]);

  /** Per day: card numbers, ↩ tags and 플랜B detours */
  const dayInfo = useMemo(() => {
    const info = new Map<number, { numbers: Map<string, number>; tags: Map<string, RepeatTag>; detours: Map<string, PlanBDetour> }>();
    const days = new Set(places.filter(isStop).map((p) => p.day ?? 0));
    days.forEach((day) => {
      const rows = dayRows(places, day);
      info.set(day, { numbers: mainStopNumbers(rows), tags: repeatTags(rows), detours: planBDetours(rows, transitMode) });
    });
    return info;
  }, [places, transitMode]);

  const filteredPlaces = useMemo(() => {
    if (activeDayTab === 'all') {
      return places.filter((p) => (p.day ?? 0) !== 0).sort((a, b) => (a.day ?? 0) - (b.day ?? 0));
    }
    if (activeDayTab === 0) {
      const storage = places.filter((p) => (p.day ?? 0) === 0 && (!lovedOnly || isConfirmed(p)));
      // Places on no day yet come first
      const placed = (p: CoursePlace) => whereIs(places, p).days.length > 0;
      return storage.sort((a, b) => Number(placed(a)) - Number(placed(b)));
    }
    return places.filter((p) => (p.day ?? 0) === activeDayTab);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [places, activeDayTab, lovedOnly, members]);

  const timeWindow = useMemo(() => {
    if (typeof activeDayTab !== 'number' || activeDayTab === 0) return null;
    const list = dayLists.get(activeDayTab) || [];
    const tl = timelines.get(activeDayTab);
    if (!tl || list.length === 0) return null;
    const first = tl.get(list[0].id);
    const last = tl.get(list[list.length - 1].id);
    if (!first || !last) return null;
    return { start: first.arrival, end: last.departure, overEnd: last.overEnd, endTime: schedule?.endTime };
  }, [activeDayTab, dayLists, timelines, schedule?.endTime]);

  /** Route totals for the active tab (전체 = every day) */
  const routeTotals = useMemo((): RouteTotals | null => {
    if (!route || activeDayTab === 0) return null;
    const scopeIds = new Set(places.filter((p) => (activeDayTab === 'all' ? (p.day ?? 0) > 0 : p.day === activeDayTab)).map((p) => p.id));
    const legs = route.legs.filter((l) => l.fromId && scopeIds.has(l.fromId));
    return {
      duration: legs.reduce((sum, l) => sum + l.duration, 0),
      distance: legs.reduce((sum, l) => sum + l.distance, 0),
      fare: legs.reduce((sum, l) => sum + (l.fare ?? 0), 0),
      transfers: legs.reduce((sum, l) => sum + (l.transfers ?? 0), 0),
      legCount: legs.length,
      estimatedCount: legs.filter((l) => l.estimated).length,
    };
  }, [route, places, activeDayTab]);

  /** Props for a day's start-time picker; multi-day schedules only (one day uses the schedule's start time). */
  const dayStartProps = (day: number) => {
    if (!isMultiDay || !schedule) return null;
    return {
      day,
      value: schedule.dayStartTimes?.[String(day)],
      defaultTime: schedule.startTime,
      onChange: (time: string | null) => props.onScheduleChange(withDayStartTime(schedule, day, time)),
    };
  };

  /* ─────────── Mutations ─────────── */

  /**
   * Editing stays open while a route is shown. An edit that changes a day's stops resets the
   * route (useCourseSession.applyPlaces), so say why the lines disappeared. `message` names what
   * the edit did, worked out from the edited list.
   */
  const applyEdit = (
    edit: (list: CoursePlace[], addedBy: string) => CoursePlace[],
    message?: (next: CoursePlace[]) => string
  ) => {
    props.onEditPlaces((list, addedBy) => {
      const next = edit(list, addedBy);
      const reset = isRouteCreated && next !== list && routeKey(next) !== routeKey(list);
      const text = next !== list ? message?.(next) : undefined;
      if (text) onShowToast(reset ? `${text}. ‘경로 생성’을 다시 눌러주세요` : text);
      else if (reset) onShowToast('코스가 바뀌어 경로가 초기화됐어요. ‘경로 생성’을 다시 눌러주세요');
      return next;
    });
  };

  /** 플랜B로 / 확정으로: the stop stays where it is; only routes, times and numbers change */
  const setPlanB = (id: string, isHold: boolean) => {
    applyEdit((list) => list.map((p) => (p.id === id ? { ...p, isHold } : p)));
  };

  /** Takes a stop off its day (보관함 keeps the place) */
  const removeFromDay = (id: string) => applyEdit((list) => removeStop(list, id));

  /** Opening a day's add panel shows the 보관함 pins on the map; closing it hides them */
  const setAddPanel = (day: number, open: boolean) => {
    setAddPanelDay(open ? day : null);
    props.setShowStoragePins(open);
  };

  /** Switching tabs closes the add panel */
  const changeTab = (tab: 'all' | number) => {
    if (addPanelDay !== null) setAddPanel(addPanelDay, false);
    setActiveDayTab(tab);
  };

  /** "↩ ○○로 돌아오기": the day's first stop again at the end, staying 0 minutes */
  const addReturn = (day: number) => {
    const created: { id?: string } = {};
    applyEdit((list, addedBy) => {
      const { next, stop } = withReturnStop(list, day, addedBy);
      created.id = stop?.id;
      return next;
    });
    if (created.id) setMovedId(created.id);
  };

  const addPanel = (day: number, open: boolean, onOpenChange: (open: boolean) => void, showDayInLabel = false) => (
    <DayAddPanel
      day={day}
      places={places}
      open={open}
      onOpenChange={onOpenChange}
      returnTo={returnTarget(dayRows(places, day))}
      onAdd={(place, allowRepeat) => props.onAddPlaces([place], { day, allowRepeat })}
      onAddReturn={() => addReturn(day)}
      onHover={(id) => props.onHighlightPlace(id ? places.find((p) => p.id === id) ?? null : null)}
      showDayInLabel={showDayInLabel}
    />
  );

  /** A slot picked in the move sheet: move the row there, or put a new stop there */
  const pickSlot = (day: number, beforeId: string | null) => {
    if (!sheet) return;
    const { mode, place } = sheet;
    setSheet(null);
    if (mode === 'move') {
      applyEdit((list) => moveRowTo(list, place.id, day, beforeId), (next) => `Day ${day}의 ${positionInDay(next, place.id)}번째로 옮겼어요`);
      setMovedId(place.id);
      return;
    }
    const created: { id?: string } = {};
    applyEdit((list, addedBy) => {
      const { next, stop } = insertCopyAt(list, place, day, beforeId, addedBy);
      created.id = stop.id;
      return next;
    }, (next) => `Day ${day}의 ${positionInDay(next, created.id ?? '')}번째에 넣었어요`);
    if (created.id) setMovedId(created.id);
  };

  const optimizeDay = () => {
    if (typeof activeDayTab !== 'number' || activeDayTab === 0) return;
    const day = activeDayTab;
    if (mainStops(places, day).length < 3) return;
    props.onEditPlaces((list) => withDayOrder(list, day, optimizeDayStops(dayRows(list, day))));
    onShowToast(isRouteCreated ? '가까운 순서로 정리했어요. ‘경로 생성’을 다시 눌러주세요' : '가까운 순서로 동선을 정리했어요');
  };

  const autoDistribute = () => {
    if (dayCount < 2) return;
    props.onEditPlaces((list, addedBy) => autoDistributePlaces(list, dayCount, addedBy));
    onShowToast('보관함 장소를 날짜별로 나눴어요');
  };

  const resetDays = () => {
    if (activeDayTab === 0) return;
    const message = activeDayTab === 'all' ? '모든 일정을 보관함으로 되돌리시겠습니까?' : '이 일정의 장소들을 보관함으로 되돌리시겠습니까?';
    if (!confirm(message)) return;
    const scope = activeDayTab;
    applyEdit((list) => resetDaysTo(list, scope));
  };

  const deleteSelected = () => {
    const ids = [...selectedIds];
    // Deleting from 보관함 takes the place off the schedule too, so 보관함 keeps every scheduled place
    const scheduled = places.filter((p) => selectedIds.has(p.id) && whereIs(places, p).days.length > 0).length;
    const extra = scheduled > 0 ? ` 일정에 있는 ${scheduled}곳도 함께 빠져요.` : '';
    if (!confirm(`선택한 장소 ${ids.length}개를 삭제하시겠습니까?${extra}`)) return;
    applyEdit((list) => removeStorageEntries(list, ids));
    setSelectedIds(new Set());
    setIsSelectMode(false);
  };

  /** Deletes a 보관함 place; when it is on the schedule, asks first and takes it off the schedule too. */
  const deleteStorage = (place: CoursePlace) => {
    const { days } = whereIs(places, place);
    if (days.length > 0) {
      const dayText = days.map((d) => `Day ${d}`).join(', ');
      if (!confirm(`'${stripHtml(place.title)}'은 ${dayText} 일정에도 있어요. 일정에서도 함께 뺄까요?`)) return;
    }
    applyEdit((list) => removeStorageEntries(list, [place.id]));
  };

  const menuItems = [
    ...(typeof activeDayTab === 'number' && activeDayTab > 0 && mainStops(places, activeDayTab).length >= 3
      ? [{ key: 'optimize', label: '🪄 동선 최적화', onSelect: optimizeDay }] : []),
    ...((activeDayTab === 'all' || activeDayTab === 0) && isMultiDay && hasUndistributed(places)
      ? [{ key: 'distribute', label: '🤖 날짜별 자동 분배', onSelect: autoDistribute }] : []),
    ...(activeDayTab !== 0 && filteredPlaces.length > 0
      ? [{ key: 'reset', label: '🗑️ 보관함으로 되돌리기', danger: true, onSelect: resetDays }] : []),
  ];

  const isStorageTab = activeDayTab === 0;
  const scopeLabel = activeDayTab === 'all' ? '전체' : `Day ${activeDayTab}`;
  const shownDays = daysToShow(places, dayCount);
  /** 순서 편집 needs two stops in the tab (플랜B counts: it can be moved too) */
  const canEditOrder = !isStorageTab && filteredPlaces.length >= 2;
  const isEditingOrder = canEditOrder && orderEditTab === activeDayTab;

  /** The ⋯ menu of one card (spec §9.2) */
  const cardMenu = (place: CoursePlace, variant: PlaceCardVariant): MenuItem[] => {
    const similar: MenuItem = { key: 'similar', label: '비슷한 곳으로 바꾸기', onSelect: () => setSimilarFor(place) };
    if (variant === 'storage') {
      return [
        { key: 'insert', label: '일정에 넣기', onSelect: () => setSheet({ mode: 'insert', place }) },
        similar,
        { key: 'delete', label: '삭제', danger: true, onSelect: () => deleteStorage(place) },
      ];
    }
    return [
      { key: 'move', label: '옮기기', onSelect: () => setSheet({ mode: 'move', place }) },
      variant === 'stop'
        ? { key: 'planB', label: '플랜B로', onSelect: () => setPlanB(place.id, true) }
        : { key: 'main', label: '확정으로', onSelect: () => setPlanB(place.id, false) },
      { key: 'copy', label: '한 번 더 넣기', onSelect: () => setSheet({ mode: 'copy', place }) },
      similar,
      { key: 'remove', label: '일정에서 빼기', onSelect: () => removeFromDay(place.id) },
    ];
  };

  const renderLeg = (from: CoursePlace, to: CoursePlace, branches: React.ReactNode | null) => (
    <LegConnector
      from={from}
      to={to}
      leg={legByFrom.get(from.id) ?? null}
      transitMode={transitMode}
      estimatedMinutes={timelines.get(from.day ?? 0)?.get(from.id)?.travelNext}
      onFocus={props.onFocusLeg}
      branches={branches}
    />
  );

  const dayHeader = (day: number) => {
    const startProps = dayStartProps(day);
    return (
      <div className="cb-day-divider">
        <span className="cb-day-divider-label">📅 {getDayLabel(day)}</span>
        <span className="cb-day-divider-line" />
        {startProps && (
          <span className="cb-day-divider-start">
            <span aria-hidden="true">🕐</span>
            <DayStartSelect {...startProps} />
          </span>
        )}
      </div>
    );
  };

  /** One day's stops with 플랜B branches; the 전체 tab gives each day a header when there are several */
  const renderDay = (day: number, withHeader: boolean) => (
    <DaySection
      key={day}
      rows={dayRows(places, day)}
      detours={dayInfo.get(day)?.detours ?? new Map()}
      header={withHeader ? dayHeader(day) : undefined}
      footer={addPanel(day, addPanelDay === day, (open) => setAddPanel(day, open), withHeader)}
      renderStop={renderCard}
      renderPlanB={renderCard}
      renderLeg={renderLeg}
    />
  );

  const renderCard = (place: CoursePlace) => {
    const day = place.day ?? 0;
    const variant: PlaceCardVariant = day === 0 ? 'storage' : place.isHold ? 'planB' : 'stop';
    const info = dayInfo.get(day);
    const mains = dayLists.get(day) || [];
    const entry = variant === 'stop' ? timelines.get(day)?.get(place.id) : undefined;
    const assignedDays = variant === 'storage' ? whereIs(places, place).days : [];
    return (
      <PlaceCard
        place={place}
        variant={variant}
        number={info?.numbers.get(place.id)}
        repeatTag={info?.tags.get(place.id)}
        timeLabel={entry ? stopTimeLabel(entry, mains[0]?.id === place.id, mains[mains.length - 1]?.id === place.id) : undefined}
        overEnd={entry?.overEnd}
        arrival={entry?.arrival}
        departure={entry?.departure}
        detourMinutes={variant === 'planB' ? info?.detours.get(place.id)?.extraMinutes ?? null : undefined}
        dayDate={day > 0 ? dateOfDay(schedule, day) : null}
        isToday={todayDay !== null && day === todayDay}
        assignedDays={assignedDays}
        memo={memoOf(places, place)}
        isConfirmed={isConfirmed(place)}
        dimmed={variant === 'storage' && assignedDays.length > 0}
        selectable={isStorageTab && isSelectMode}
        selected={selectedIds.has(place.id)}
        onToggleSelect={() => setSelectedIds((prev) => {
          const nextSet = new Set(prev);
          if (nextSet.has(place.id)) nextSet.delete(place.id); else nextSet.add(place.id);
          return nextSet;
        })}
        menuItems={cardMenu(place, variant)}
        transitMode={transitMode}
        currentUserId={currentUserId}
        members={members}
        onShowReview={(mode) => props.onShowReview(stripHtml(place.title), mode)}
        onHighlight={(on) => props.onHighlightPlace(on ? place : null)}
        onUpdate={(fields) => props.onUpdatePlace(place.id, fields)}
        onUpdateMemo={(memo) => props.onUpdateMemo(place.id, memo)}
        onReact={(emoji) => props.onReact(place.id, emoji)}
        onUploadPhoto={(file) => props.onUploadPhoto(place.id, file)}
        justMoved={movedId === place.id}
        onMoveSettled={() => setMovedId(null)}
      />
    );
  };

  /* ─────────── Render ─────────── */

  return (
    <div className="cb-root">
      <CourseHeader courseName={props.courseName} courseDescription={props.courseDescription} onSave={props.onUpdateCourseName} />

      {todayDay !== null && (
        <DayOfBanner
          day={todayDay}
          dayPlaces={dayLists.get(todayDay) || []}
          timeline={timelines.get(todayDay) || new Map()}
          onUpdatePlace={props.onUpdatePlace}
          onOpenDay={() => setActiveDayTab(todayDay)}
          transitMode={transitMode}
        />
      )}

      <DateSchedulePicker schedule={schedule} onScheduleChange={props.onScheduleChange} />

      {places.length === 0 ? (
        <>
          <div className="course-empty">
            <div className="course-empty-icon">🗺️</div>
            <h4>경로가 비어있어요</h4>
            <p>
              아래에서 바로 찾아 넣거나,
              <br />
              장소검색·AI 추천 탭에서 담아보세요!
            </p>
          </div>
          {addPanel(typeof activeDayTab === 'number' && activeDayTab > 0 ? activeDayTab : 1, emptyPanelOpen, setEmptyPanelOpen)}
        </>
      ) : (
        <>
          <CourseActions
            isRouteCreated={isRouteCreated}
            canCreateRoute={canRoute}
            onCreateRoute={props.onCreateRoute}
            menuItems={menuItems}
          />

          <DayTabs
            dayCount={dayCount}
            activeDayTab={activeDayTab}
            onChange={changeTab}
            getDayLabel={getDayLabel}
            places={places}
            todayDay={todayDay}
          />

          {!isStorageTab && (
            <CourseSummary
              showModes={canRoute}
              transitMode={transitMode}
              onChangeTransitMode={props.onChangeTransitMode}
              isRouteCreated={isRouteCreated}
              routeLoading={props.routeLoading}
              routeTotals={routeTotals}
              routeNotice={props.routeNotice}
              timeWindow={timeWindow}
              dayStart={typeof activeDayTab === 'number' && activeDayTab > 0 ? dayStartProps(activeDayTab) : null}
              scopeLabel={scopeLabel}
            />
          )}

          {isStorageTab && (
            <div className="cb-storage-toolbar">
              <span className="cb-muted cb-small">보관함 ({filteredPlaces.length}개)</span>
              <div className="cb-toolbar-buttons">
                {members.length >= 2 && (
                  <button className={`cb-chip-btn ${lovedOnly ? 'on' : ''}`} onClick={() => setLovedOnly((v) => !v)} title="모든 참여자가 ❤️를 누른 장소만">
                    💖 모두 찜
                  </button>
                )}
                {isSelectMode ? (
                  <>
                    <button className="cb-chip-btn danger" onClick={deleteSelected} disabled={selectedIds.size === 0}>선택 삭제</button>
                    <button className="cb-chip-btn" onClick={() => { setIsSelectMode(false); setSelectedIds(new Set()); }}>취소</button>
                  </>
                ) : (
                  filteredPlaces.length > 0 && <button className="cb-chip-btn" onClick={() => setIsSelectMode(true)}>선택 모드</button>
                )}
              </div>
            </div>
          )}

          {activeDayTab !== 0 && filteredPlaces.length === 0 && (
            <div className="cb-muted cb-center cb-pad">이 날에 담긴 장소가 없어요. 아래 ‘＋ 장소 추가’로 넣어보세요.</div>
          )}

          {canEditOrder && (
            <div className="dp-list-toolbar">
              <button
                type="button"
                className={`cb-chip-btn ${isEditingOrder ? 'on' : ''}`}
                onClick={() => setOrderEditTab(isEditingOrder ? null : activeDayTab)}
              >
                {isEditingOrder ? '완료' : '순서 편집'}
              </button>
            </div>
          )}

          {isEditingOrder ? (
            <OrderEditList
              places={places}
              scope={activeDayTab}
              days={shownDays}
              showDayHeaders={activeDayTab === 'all' && shownDays.length > 1}
              getDayLabel={getDayLabel}
              onEdit={(edit) => applyEdit((list) => edit(list))}
              onOpenSheet={(row) => setSheet({ mode: 'move', place: row })}
            />
          ) : (
          <div className="cb-place-list">
            {isStorageTab
              ? filteredPlaces.map((place) => <React.Fragment key={place.id}>{renderCard(place)}</React.Fragment>)
              : activeDayTab === 'all'
                ? shownDays.map((day) => renderDay(day, shownDays.length > 1))
                : renderDay(activeDayTab, false)}
          </div>
          )}

          <ExportSection
            places={places}
            directions={route}
            routeLines={route ? props.routeLines : null}
            schedule={schedule}
            transitMode={transitMode}
            courseName={props.courseName}
            courseDescription={props.courseDescription}
            members={members}
            onShowToast={onShowToast}
          />
        </>
      )}

      {sheet && (
        <MoveSheet
          mode={sheet.mode}
          place={sheet.place}
          places={places}
          days={shownDays}
          getDayLabel={getDayLabel}
          currentDay={(sheet.place.day ?? 0) > 0 ? sheet.place.day ?? null : typeof activeDayTab === 'number' && activeDayTab > 0 ? activeDayTab : null}
          onPick={pickSlot}
          onRemove={() => { removeFromDay(sheet.place.id); setSheet(null); }}
          onClose={() => setSheet(null)}
        />
      )}

      {similarFor && (
        <SimilarPlacesModal
          place={similarFor}
          onClose={() => setSimilarFor(null)}
          onPick={(input) => props.onReplacePlace(similarFor.id, input)}
        />
      )}
    </div>
  );
}
