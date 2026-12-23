'use client';

import React, { useState, useCallback, useRef } from 'react';
import Header from '@/components/Header';
import SearchPanel from '@/components/SearchPanel';
import AIRecommendPanel from '@/components/AIRecommendPanel';
import CourseBuilder from '@/components/CourseBuilder';
import NaverMap from '@/components/NaverMap';
import ReviewPanel, { type ReviewMode } from '@/components/ReviewPanel';
import DashboardScreen from '@/components/DashboardScreen';
import AuthScreen from '@/components/AuthScreen';
import MembersPanel from '@/components/course/MembersPanel';
import AddTargetBar from '@/components/AddTargetBar';
import { TRANSIT_MODES, type CoursePlace, type LngLatPath, type Place, type TransitMode } from '@/lib/types';
import { useCourseSession } from '@/hooks/useCourseSession';
import { useResizable } from '@/hooks/useResizable';
import { useDirections } from '@/hooks/useDirections';
import { useConnections } from '@/hooks/useConnections';
import { isMainStop, mainStopsByDay } from '@/lib/places';
import { scheduleDayCount } from '@/lib/schedule';
import { addStopFromStorage } from '@/lib/placeEdits';
import { stripHtml } from '@/lib/utils';
import { dayLabel } from '@/lib/timeline';

const TRANSIT_MODE_KEY = 'datingroute:transitMode';

export default function HomePage() {
  const [activeTab, setActiveTab] = useState<'search' | 'ai' | 'route'>('search');

  const { directions, routeLines, loading: routeLoading, notice: routeNotice, fetchDirections, clearDirections } = useDirections();

  const [isRouteCreated, setIsRouteCreated] = useState(false);
  // Transit by default; the last mode picked on this device is remembered. (The first render is
  // the blank loading screen, so reading storage here can't cause a hydration mismatch.)
  const [transitMode, setTransitMode] = useState<TransitMode>(() => {
    if (typeof window === 'undefined') return 'transit';
    try {
      const saved = localStorage.getItem(TRANSIT_MODE_KEY) as TransitMode | null;
      if (saved && TRANSIT_MODES.includes(saved)) return saved;
    } catch { /* storage unavailable */ }
    return 'transit';
  });
  const [mapFocus, setMapFocus] = useState<{ path: LngLatPath; key: number } | null>(null);
  const [activeDayTab, setActiveDayTab] = useState<'all' | number>('all');
  /** Where search and AI results go: 0 = 보관함, N = Day N (follows the course tab's day tab) */
  const [addTarget, setAddTarget] = useState(0);
  const selectDayTab = useCallback((tab: 'all' | number) => {
    setActiveDayTab(tab);
    if (typeof tab === 'number') setAddTarget(tab);
  }, []);

  const [highlightPlace, setHighlightPlace] = useState<Place | null>(null);
  const [reviewPlace, setReviewPlace] = useState<{ name: string; mode: ReviewMode } | null>(null);
  const showReview = useCallback((name: string, mode: ReviewMode = 'reviews') => setReviewPlace({ name, mode }), []);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToastMsg = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 2800);
  }, []);

  const [showStoragePins, setShowStoragePins] = useState(false);
  const [aiRadiusCircle, setAiRadiusCircle] = useState<{ center: { lat: number; lng: number }; radiusKm: number } | null>(null);

  const session = useCourseSession({
    setActiveTab,
    showToastMsg,
    clearDirections,
    setIsRouteCreated,
  });
  const {
    currentUser,
    setCurrentUser,
    isInitializing,
    isEntering,
    coursePlaces,
    schedule,
    courseName,
    courseDescription,
    sessionMode,
    sessionId,
    members,
    onlineUserIds,
    isOwner,
    pendingInviteCode,
    pendingImport,
    sessionInvalidated,
    isConnected,
    addPlaces,
  } = session;

  // The host's connections, for switching sharing on/off per person in the open course
  const { connections: hostConnections } = useConnections(sessionMode === 'builder' && isOwner, session.connectionsVersion);

  // ──── Resize Panel State ────
  const appMainRef = useRef<HTMLDivElement>(null);
  const isMobile = typeof window !== 'undefined' && window.innerWidth <= 768;

  const { size: hookSidebarSize, handleResizeStart, isResizing } = useResizable({
    mode: 'percentage',
    direction: isMobile ? 'vertical' : 'horizontal',
    initialWidth: 50,
    initialHeight: 50,
    minWidth: 15,
    maxWidth: 70,
    minHeight: 20,
    maxHeight: 80,
    containerRef: appMainRef,
  });

  // Until the user drags the handle (hook still at its 50% default), keep the CSS layout
  const draggedSize = isMobile ? hookSidebarSize.height : hookSidebarSize.width;
  const sidebarSize = draggedSize !== 50 ? draggedSize : null;

  // ──── Directions ────
  const handleCreateRoute = useCallback(() => {
    if (![...mainStopsByDay(coursePlaces).values()].some((list) => list.length >= 2)) {
      showToastMsg('경로를 만들려면 하루에 확정 장소가 2곳 이상 필요해요.');
      return;
    }
    fetchDirections(coursePlaces, transitMode);
    setIsRouteCreated(true);
  }, [coursePlaces, fetchDirections, showToastMsg, transitMode]);

  /** Switching mode re-routes right away when a route is already shown. */
  const handleChangeTransitMode = useCallback((mode: TransitMode) => {
    setTransitMode(mode);
    try { localStorage.setItem(TRANSIT_MODE_KEY, mode); } catch { /* storage unavailable */ }
    if (isRouteCreated) fetchDirections(coursePlaces, mode);
  }, [isRouteCreated, fetchDirections, coursePlaces]);

  const handleFocusLeg = useCallback((path: LngLatPath) => {
    setMapFocus({ path, key: Date.now() });
  }, []);

  // A shorter schedule pulls the target back to its last day (there is always a Day 1)
  const targetDayCount = Math.max(1, scheduleDayCount(schedule));
  const addTargetDay = Math.min(addTarget, targetDayCount);
  const getDayLabel = useCallback((day: number) => dayLabel(schedule, day), [schedule]);

  const handleAddPlace = useCallback((place: Place) => {
    addPlaces([place], { day: addTargetDay });
  }, [addPlaces, addTargetDay]);

  const { editPlaces } = session;
  /** A 보관함 pin tapped over Day N: the place goes to the end of that day, as a main stop or 플랜B */
  const handleAddFromStorage = useCallback((entry: CoursePlace, day: number, planB: boolean) => {
    let added = false;
    editPlaces((list, addedBy) => {
      const { next, stop } = addStopFromStorage(list, entry, day, planB, addedBy);
      added = !!stop;
      return next;
    });
    const title = stripHtml(entry.title);
    if (!added) showToastMsg(`이미 Day ${day}에 있어요`);
    else if (planB) showToastMsg(`"${title}" Day ${day} 플랜B로 넣었어요`);
    else showToastMsg(`"${title}" Day ${day}에 넣었어요${isRouteCreated ? '. ‘경로 생성’을 다시 눌러주세요' : ''}`);
  }, [editPlaces, showToastMsg, isRouteCreated]);

  const copyText = useCallback(async (text: string, message: string) => {
    try {
      await navigator.clipboard.writeText(text);
      showToastMsg(message);
    } catch {
      window.prompt('아래 링크를 복사하세요', text);
    }
  }, [showToastMsg]);

  // ──── Render: Session Invalidated ────
  if (sessionInvalidated) {
    return (
      <div className="fullscreen-center">
        <div className="notice-card">
          <h2>로그인이 필요해요</h2>
          <p>로그아웃했거나 로그인한 지 오래되어 세션이 끝났습니다.<br />다시 로그인해주세요.</p>
          <button className="notice-card-btn" onClick={session.handleSessionInvalidatedLogout}>확인</button>
        </div>
      </div>
    );
  }

  if (isInitializing) {
    return <div style={{ height: '100dvh', background: 'var(--color-bg-primary)' }} />;
  }

  if (!currentUser) {
    return (
      <AuthScreen
        onLogin={setCurrentUser}
        inviteCode={pendingInviteCode}
        importName={pendingImport ? (pendingImport.kind === 'legacy' ? pendingImport.name : '공유받은 코스') : null}
      />
    );
  }

  if (sessionMode === null) {
    return (
      <>
        <DashboardScreen
          currentUser={currentUser}
          onUserChange={setCurrentUser}
          onCreateNew={session.handleCreateNewRoute}
          onLoadCourse={session.handleLoadCourseFromDashboard}
          onLogout={session.handleLogout}
          onRedeemInvite={session.handleRedeemInvite}
          connectionsVersion={session.connectionsVersion}
          onCopy={copyText}
        />
        {isEntering && (
          <div className="entering-overlay" role="status" aria-live="polite">
            <div className="dashboard-loading-spinner" />
            <span>경로를 여는 중...</span>
          </div>
        )}
        {toast && <div className="toast toast-success"><span>✅</span> {toast}</div>}
      </>
    );
  }

  const dayPlaceCount = coursePlaces.filter(isMainStop).length;

  return (
    <div className="app-layout">
      <Header
        onGoToDashboard={session.handleGoToDashboard}
        currentUser={currentUser}
        onLogout={session.handleLogout}
        members={members}
        onlineUserIds={onlineUserIds}
        isConnected={isConnected}
        membersPanel={sessionId ? (
          <MembersPanel
            roomId={sessionId}
            members={members}
            onlineUserIds={onlineUserIds}
            currentUserId={currentUser.id}
            isHost={isOwner}
            connections={hostConnections}
            onToggle={session.setMemberEnabled}
            onCopy={copyText}
          />
        ) : null}
      />

      <div className="app-main" ref={appMainRef}>
        <aside
          className="sidebar"
          style={sidebarSize != null ? (
            isMobile
              ? { height: `${sidebarSize}dvh`, maxHeight: `${sidebarSize}dvh` }
              : { width: `${sidebarSize}%`, minWidth: `${sidebarSize}%` }
          ) : undefined}
        >
          <div className="sidebar-tabs">
            <button className={`sidebar-tab ${activeTab === 'search' ? 'active' : ''}`} onClick={() => setActiveTab('search')}>
              🔍 장소검색
            </button>
            <button className={`sidebar-tab ${activeTab === 'ai' ? 'active' : ''}`} onClick={() => setActiveTab('ai')}>
              ✨ AI 추천
            </button>
            <button className={`sidebar-tab ${activeTab === 'route' ? 'active' : ''}`} onClick={() => setActiveTab('route')}>
              🗺️ 코스
              {dayPlaceCount > 0 && <span className="sidebar-tab-badge">{dayPlaceCount}</span>}
            </button>
          </div>

          <div className="sidebar-content" style={{ display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: activeTab === 'search' ? 'flex' : 'none', flexDirection: 'column', flex: 1, minHeight: 0 }}>
              <AddTargetBar target={addTargetDay} dayCount={targetDayCount} getDayLabel={getDayLabel} onChange={setAddTarget} />
              <SearchPanel
                coursePlaces={coursePlaces}
                addTarget={addTargetDay}
                onAddPlace={handleAddPlace}
                onShowReview={showReview}
                onHighlightPlace={setHighlightPlace}
              />
            </div>
            <div style={{ display: activeTab === 'ai' ? 'flex' : 'none', flexDirection: 'column', flex: 1, minHeight: 0 }}>
              <AddTargetBar target={addTargetDay} dayCount={targetDayCount} getDayLabel={getDayLabel} onChange={setAddTarget} />
              <AIRecommendPanel
                coursePlaces={coursePlaces}
                addTarget={addTargetDay}
                schedule={schedule}
                onScheduleChange={session.handleScheduleChange}
                onAddPlace={handleAddPlace}
                onAddPlaces={addPlaces}
                onShowReview={showReview}
                onHighlightPlace={setHighlightPlace}
                onRadiusCircleChange={setAiRadiusCircle}
                onOpenDay={(day) => { setActiveTab('route'); selectDayTab(day); }}
                roomId={sessionId}
              />
            </div>
            <div style={{ display: activeTab === 'route' ? 'flex' : 'none', flexDirection: 'column', flex: 1, overflowY: 'auto' }}>
              <CourseBuilder
                places={coursePlaces}
                directions={directions}
                routeLines={routeLines}
                routeLoading={routeLoading}
                routeNotice={routeNotice}
                isRouteCreated={isRouteCreated}
                transitMode={transitMode}
                onChangeTransitMode={handleChangeTransitMode}
                onCreateRoute={handleCreateRoute}
                onEditPlaces={session.editPlaces}
                onUpdateMemo={session.updateMemo}
                onAddPlaces={addPlaces}
                onRemovePlace={session.removePlace}
                onUpdatePlace={session.updatePlace}
                onReact={session.setReaction}
                onReplacePlace={session.replacePlace}
                onUploadPhoto={session.uploadPhoto}
                onShowReview={showReview}
                onHighlightPlace={setHighlightPlace}
                onFocusLeg={handleFocusLeg}
                members={members}
                currentUserId={currentUser.id}
                schedule={schedule}
                onScheduleChange={session.handleScheduleChange}
                courseName={courseName}
                courseDescription={courseDescription}
                onUpdateCourseName={session.handleUpdateCourseName}
                activeDayTab={activeDayTab}
                setActiveDayTab={selectDayTab}
                showStoragePins={showStoragePins}
                setShowStoragePins={setShowStoragePins}
                onShowToast={showToastMsg}
              />
            </div>
          </div>
        </aside>

        <div
          className={`resize-handle ${isResizing ? 'dragging' : ''}`}
          onMouseDown={handleResizeStart}
          onTouchStart={handleResizeStart}
        >
          <div className="resize-handle-bar" />
        </div>

        <NaverMap
          coursePlaces={coursePlaces}
          highlightPlace={highlightPlace}
          routeLines={isRouteCreated && directions?.mode === transitMode ? routeLines : null}
          activeDayTab={activeDayTab}
          focus={mapFocus}
          showStoragePins={showStoragePins}
          onAddFromStorage={handleAddFromStorage}
          searchRadiusCircle={activeTab === 'ai' ? aiRadiusCircle : null}
        />

        {reviewPlace && (
          <ReviewPanel
            key={reviewPlace.name}
            placeName={reviewPlace.name}
            mode={reviewPlace.mode}
            onModeChange={(mode) => setReviewPlace((prev) => (prev ? { ...prev, mode } : prev))}
            onClose={() => setReviewPlace(null)}
          />
        )}
      </div>

      {toast && (
        <div className="toast toast-success">
          <span>✅</span> {toast}
        </div>
      )}
    </div>
  );
}
