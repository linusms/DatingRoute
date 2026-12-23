'use client';

import React, { useEffect, useRef, useCallback, useMemo, useState, useSyncExternalStore } from 'react';
import Script from 'next/script';
import type { CoursePlace, LngLatPath, Place, RouteLine } from '@/lib/types';
import { katechToWgs84, readableTextOn, stripHtml } from '@/lib/utils';
import { readToken, resolveDayColor, toHex } from '@/lib/theme';
import { dayRows, mainStopsByDay, memoOf, samePlace } from '@/lib/places';
import { dayPins } from '@/lib/dayPlan';
import { activeCategoryPicks, categoriesIn, filterByCategories, infoWindowHtml, pinCategory, pinHtml, storagePinHtml } from '@/lib/mapPins';

/* eslint-disable @typescript-eslint/no-explicit-any */
declare global {
  interface Window {
    naver: any;
  }
}

interface NaverMapProps {
  coursePlaces: CoursePlace[];
  highlightPlace: Place | null;
  /** Computed route (driving/walking/transit); null shows straight dashed lines between stops */
  routeLines: RouteLine[] | null;
  activeDayTab: 'all' | number;
  showStoragePins?: boolean;
  searchRadiusCircle?: { center: { lat: number; lng: number }; radiusKm: number } | null;
  /** Zooms the map to one leg; `key` changes on every request so the same leg can be focused again */
  focus?: { path: LngLatPath; key: number } | null;
  /** A 보관함 pin tapped over Day N: put the place on that day, as a main stop or 플랜B */
  onAddFromStorage?: (entry: CoursePlace, day: number, planB: boolean) => void;
}

const LEGEND_OPEN_KEY = 'dp-map-legend-open';

const PHONE_QUERY = '(max-width: 768px)';

/** Whether the legend starts open: the last choice on this device, else open on wide screens only */
function legendOpenByDefault(): boolean {
  try {
    const saved = localStorage.getItem(LEGEND_OPEN_KEY);
    if (saved === '1' || saved === '0') return saved === '1';
  } catch { /* storage unavailable */ }
  return !window.matchMedia(PHONE_QUERY).matches;
}

function subscribePhoneQuery(onChange: () => void): () => void {
  const query = window.matchMedia(PHONE_QUERY);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

/** A course pin and how to redraw it highlighted */
interface PinMarker {
  marker: any;
  ids: string[];
  zIndex: number;
  icon: (highlight: boolean) => { content: string; size: any; anchor: any };
}

export default function NaverMap({
  coursePlaces,
  highlightPlace,
  routeLines,
  activeDayTab,
  showStoragePins = false,
  searchRadiusCircle = null,
  focus = null,
  onAddFromStorage,
}: NaverMapProps) {
  const mapRef = useRef<HTMLDivElement>(null);
  const mapObjRef = useRef<any>(null);
  const markersRef = useRef<any[]>([]);
  const pinMarkersRef = useRef<PinMarker[]>([]);
  const polylineRef = useRef<any[]>([]);
  const highlightMarkerRef = useRef<any>(null);
  const circleRef = useRef<any>(null);
  const infoWindowsRef = useRef<any[]>([]);
  const onAddFromStorageRef = useRef(onAddFromStorage);
  useEffect(() => { onAddFromStorageRef.current = onAddFromStorage; }, [onAddFromStorage]);

  /** "보관함 겹쳐보기" on a day tab: 보관함 places laid over the day's plan to pick a 플랜B from */
  const [storageOverlay, setStorageOverlay] = useState(false);
  const activeDay = typeof activeDayTab === 'number' && activeDayTab > 0 ? activeDayTab : null;
  const storageVisible = activeDayTab === 0 || showStoragePins || (activeDay !== null && storageOverlay);
  /** Over a day (or 전체) the 보관함 pins step back; on the 보관함 tab they are the main thing */
  const storageMuted = activeDayTab !== 0;
  const storageCount = useMemo(() => coursePlaces.filter((p) => (p.day ?? 0) === 0).length, [coursePlaces]);

  /** Legend chips picked to show only those categories (none picked = all) */
  const [pickedCategories, setPickedCategories] = useState<ReadonlySet<string>>(() => new Set());
  /** The legend folds into a small button so it doesn't cover the map */
  const defaultLegendOpen = useSyncExternalStore(subscribePhoneQuery, legendOpenByDefault, () => true);
  const [legendChoice, setLegendChoice] = useState<boolean | null>(null);
  const legendOpen = legendChoice ?? defaultLegendOpen;
  /** The 보관함 places to pin: over a day, those already on that day are left to the day's own pins */
  const allStoragePins = useMemo(() => {
    if (!storageVisible) return [];
    const onDay = activeDay ? dayRows(coursePlaces, activeDay) : [];
    return coursePlaces
      .filter((p) => (p.day ?? 0) === 0 && !onDay.some((q) => samePlace(q, p)))
      .map((place) => ({ place, category: pinCategory(place.category) }));
  }, [coursePlaces, storageVisible, activeDay]);

  /** Every category among the 보관함 pins, for the legend (picked or not) */
  const legendCategories = useMemo(() => categoriesIn(allStoragePins), [allStoragePins]);
  const activePicks = useMemo(() => activeCategoryPicks(allStoragePins, pickedCategories), [allStoragePins, pickedCategories]);
  /** The 보관함 pins drawn: only the picked categories, if any are picked */
  const storagePins = useMemo(() => filterByCategories(allStoragePins, activePicks), [allStoragePins, activePicks]);

  const toggleLegend = () => {
    const open = !legendOpen;
    setLegendChoice(open);
    try { localStorage.setItem(LEGEND_OPEN_KEY, open ? '1' : '0'); } catch { /* storage unavailable */ }
  };
  const toggleCategory = (name: string) => {
    setPickedCategories((prev) => {
      // Start from the picks still on the map, so a stale pick can't linger unseen
      const next = activeCategoryPicks(allStoragePins, prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  };

  const clientId = process.env.NEXT_PUBLIC_NCP_CLIENT_ID;

  const clearMarkers = useCallback(() => {
    infoWindowsRef.current.forEach((iw) => iw.close());
    infoWindowsRef.current = [];
    markersRef.current.forEach((m) => m.setMap(null));
    markersRef.current = [];
    pinMarkersRef.current = [];
  }, []);

  const clearPolyline = useCallback(() => {
    polylineRef.current.forEach((p) => p.setMap(null));
    polylineRef.current = [];
  }, []);

  const clearHighlight = useCallback(() => {
    if (highlightMarkerRef.current) {
      highlightMarkerRef.current.setMap(null);
      highlightMarkerRef.current = null;
    }
  }, []);

  const clearCircle = useCallback(() => {
    if (circleRef.current) {
      circleRef.current.setMap(null);
      circleRef.current = null;
    }
  }, []);

  const initMap = useCallback(() => {
    if (!mapRef.current || !window.naver?.maps) return;
    if (mapObjRef.current) return;

    const map = new window.naver.maps.Map(mapRef.current, {
      center: new window.naver.maps.LatLng(37.5665, 126.978),
      zoom: 13,
      mapTypeControl: false,
      scaleControl: false,
      logoControl: true,
      mapDataControl: false,
      zoomControl: true,
      zoomControlOptions: {
        position: window.naver.maps.Position.RIGHT_CENTER,
        style: window.naver.maps.ZoomControlStyle.SMALL,
      },
    });

    mapObjRef.current = map;
  }, []);

  // Course markers + route lines
  useEffect(() => {
    const map = mapObjRef.current;
    if (!map || !window.naver?.maps) return;
    const maps = window.naver.maps;

    clearMarkers();
    clearPolyline();

    if (coursePlaces.length === 0) return;

    const bounds = new maps.LatLngBounds();
    const inScope = (day: number) => activeDayTab === 'all' || activeDayTab === day;
    const positions: any[] = [];

    /** `onAction` receives the data-action of a button tapped inside the window */
    const addInfoWindow = (marker: any, html: string, onAction?: (action: string) => void) => {
      let content: string | HTMLElement = html;
      if (onAction) {
        const el = document.createElement('div');
        el.innerHTML = html;
        el.addEventListener('click', (e) => {
          const button = (e.target as HTMLElement).closest('[data-action]');
          if (!button) return;
          e.stopPropagation();
          iw.close();
          onAction(button.getAttribute('data-action') || '');
        });
        content = el;
      }
      const iw = new maps.InfoWindow({
        content,
        borderWidth: 0,
        backgroundColor: 'transparent',
        disableAnchor: true,
        pixelOffset: new maps.Point(0, -20),
      });
      infoWindowsRef.current.push(iw);
      maps.Event.addListener(marker, 'click', () => {
        if (iw.getMap()) iw.close();
        else iw.open(map, marker);
      });
    };

    // 보관함: white category-icon pins. Over a day they are smaller, faded and below the day's
    // stops, and do not pull the view away from the day (unless the day has nothing yet).
    const dayHasPins = coursePlaces.some((p) => (p.day ?? 0) > 0 && inScope(p.day ?? 0));
    storagePins.forEach(({ place, category }) => {
      const { lng, lat } = katechToWgs84(place.mapx, place.mapy);
      const pos = new maps.LatLng(lat, lng);
      if (!storageMuted || !dayHasPins) {
        bounds.extend(pos);
        positions.push(pos);
      }
      const icon = (highlight: boolean) => {
        const { html, width, height } = storagePinHtml({ category, muted: storageMuted, highlight });
        return { content: html, size: new maps.Size(width, height), anchor: new maps.Point(width / 2, height / 2) };
      };
      const zIndex = storageMuted ? 30 : 60;
      const marker = new maps.Marker({ map, position: pos, icon: icon(false), zIndex });
      const day = activeDay;
      const canAdd = day !== null && !!onAddFromStorageRef.current;
      addInfoWindow(
        marker,
        infoWindowHtml({
          title: stripHtml(place.title),
          address: place.roadAddress || place.address,
          memo: memoOf(coursePlaces, place),
          planB: false,
          category,
          addToDay: canAdd ? day : undefined,
        }),
        canAdd ? (action) => onAddFromStorageRef.current?.(place, day, action === 'planb') : undefined
      );
      markersRef.current.push(marker);
      pinMarkersRef.current.push({ marker, ids: [place.id], zIndex, icon });
    });

    // Each day's pins: repeats merged ("1·4"), 플랜B hollow and below the main stops
    const days = [...new Set(coursePlaces.map((p) => p.day ?? 0))].filter((d) => d > 0 && inScope(d)).sort((a, b) => a - b);
    days.forEach((day) => {
      const color = resolveDayColor(day);
      const textColor = readableTextOn(color);
      dayPins(dayRows(coursePlaces, day)).forEach((pin) => {
        const { lng, lat } = katechToWgs84(pin.place.mapx, pin.place.mapy);
        const pos = new maps.LatLng(lat, lng);
        bounds.extend(pos);
        positions.push(pos);
        const memo = memoOf(coursePlaces, pin.place);
        const icon = (highlight: boolean) => {
          const { html, width, height } = pinHtml({ label: pin.label, color, textColor, planB: pin.planB, memo: !!memo, highlight });
          return { content: html, size: new maps.Size(width, height), anchor: new maps.Point(width / 2, height / 2) };
        };
        const zIndex = pin.planB ? 50 : 100;
        const marker = new maps.Marker({ map, position: pos, icon: icon(false), zIndex });
        addInfoWindow(
          marker,
          infoWindowHtml({ title: stripHtml(pin.place.title), address: pin.place.roadAddress || pin.place.address, memo, planB: pin.planB })
        );
        markersRef.current.push(marker);
        pinMarkersRef.current.push({ marker, ids: pin.ids, zIndex, icon });
      });
    });

    if (positions.length === 0) return;

    const toLatLngs = (path: LngLatPath) => path.map(([lng, lat]) => new maps.LatLng(lat, lng));
    const addLine = (path: LngLatPath, options: Record<string, unknown>) => {
      if (path.length < 2) return;
      polylineRef.current.push(new maps.Polyline({ map, path: toLatLngs(path), strokeLineCap: 'round', strokeLineJoin: 'round', ...options }));
    };

    if (routeLines && routeLines.length > 0) {
      const outline = toHex(readToken('--color-bg-card', '#FFFFFF'));
      const visible = routeLines.filter((l) => inScope(l.day));
      // Rides go on top of walks so stations read clearly
      for (const line of [...visible].sort((a, b) => Number(a.kind === 'ride') - Number(b.kind === 'ride'))) {
        const dayColor = resolveDayColor(line.day);
        if (line.kind === 'ride') {
          addLine(line.path, { strokeColor: outline, strokeWeight: 10, strokeOpacity: 0.95, zIndex: 20 });
          addLine(line.path, { strokeColor: line.color || dayColor, strokeWeight: 6, strokeOpacity: 1, zIndex: 21 });
        } else if (line.kind === 'walk') {
          addLine(line.path, { strokeColor: dayColor, strokeWeight: 5, strokeOpacity: 0.95, strokeStyle: 'shortdot', zIndex: 15 });
        } else if (line.kind === 'drive') {
          addLine(line.path, { strokeColor: dayColor, strokeWeight: 6, strokeOpacity: 0.95, zIndex: 15 });
        } else {
          addLine(line.path, { strokeColor: dayColor, strokeWeight: 4, strokeOpacity: 0.7, strokeStyle: 'dash', zIndex: 10 });
        }
        for (const [lng, lat] of line.path) bounds.extend(new maps.LatLng(lat, lng));
      }
    } else {
      // No route yet: straight dashed lines through each day's main stops (플랜B stays off the line)
      mainStopsByDay(coursePlaces).forEach((stops, day) => {
        if (!inScope(day)) return;
        const path: LngLatPath = stops.map((p) => {
          const { lng, lat } = katechToWgs84(p.mapx, p.mapy);
          return [lng, lat];
        });
        addLine(path, { strokeColor: resolveDayColor(day), strokeWeight: 5, strokeOpacity: 0.95, strokeStyle: 'dash' });
      });
    }

    // Fit bounds
    if (positions.length === 1 && !(routeLines && routeLines.length > 0)) {
      map.setCenter(positions[0]);
      map.setZoom(15);
    } else {
      map.fitBounds(bounds, { top: 60, right: 60, bottom: 60, left: 60 });
    }
  }, [coursePlaces, routeLines, activeDayTab, storagePins, storageMuted, activeDay, clearMarkers, clearPolyline]);

  // Zoom to one leg (tapped in the course list)
  useEffect(() => {
    const map = mapObjRef.current;
    if (!map || !window.naver?.maps || !focus || focus.path.length === 0) return;
    const maps = window.naver.maps;
    const bounds = new maps.LatLngBounds();
    for (const [lng, lat] of focus.path) bounds.extend(new maps.LatLng(lat, lng));
    map.fitBounds(bounds, { top: 50, right: 50, bottom: 50, left: 50 });
  }, [focus]);

  // A course pin grows and comes to the front while its card (or a merged visit) is hovered
  useEffect(() => {
    const id = highlightPlace?.id;
    pinMarkersRef.current.forEach((pin) => {
      const on = !!id && pin.ids.includes(id);
      pin.marker.setIcon(pin.icon(on));
      pin.marker.setZIndex(on ? 300 : pin.zIndex);
    });
  }, [highlightPlace, coursePlaces, activeDayTab, storagePins]);

  // Highlight place on hover from search results
  useEffect(() => {
    const map = mapObjRef.current;
    if (!map || !window.naver?.maps) return;

    clearHighlight();

    if (!highlightPlace) return;

    const { lng, lat } = katechToWgs84(highlightPlace.mapx, highlightPlace.mapy);
    const pos = new window.naver.maps.LatLng(lat, lng);

    highlightMarkerRef.current = new window.naver.maps.Marker({
      map,
      position: pos,
      icon: {
        content: `
          <div style="
            width:20px;height:20px;
            border-radius:50%;
            background:var(--color-border);
            border:3px solid var(--color-accent-primary);
            box-shadow:0 0 12px var(--color-border);
            animation:pulse 1.5s infinite;
          "></div>
        `,
        size: new window.naver.maps.Size(20, 20),
        anchor: new window.naver.maps.Point(10, 10),
      },
      zIndex: 200,
    });

    map.panTo(pos);
  }, [highlightPlace, clearHighlight]);

  // Radius circle overlay for AI recommend location
  useEffect(() => {
    const map = mapObjRef.current;
    if (!map || !window.naver?.maps) return;

    clearCircle();

    if (!searchRadiusCircle) return;

    const { center, radiusKm } = searchRadiusCircle;
    const centerLatLng = new window.naver.maps.LatLng(center.lat, center.lng);
    const accent = toHex(readToken('--color-accent-primary', '#D96C5C'));

    circleRef.current = new window.naver.maps.Circle({
      map,
      center: centerLatLng,
      radius: radiusKm * 1000,
      fillColor: accent,
      fillOpacity: 0.1,
      strokeColor: accent,
      strokeOpacity: 0.85,
      strokeWeight: 2,
      strokeStyle: 'dash',
      zIndex: 10,
    });

    map.panTo(centerLatLng);
  }, [searchRadiusCircle, clearCircle]);

  return (
    <div className="map-container">
      <Script
        src={`https://oapi.map.naver.com/openapi/v3/maps.js?ncpKeyId=${clientId}`}
        strategy="afterInteractive"
        onReady={initMap}
      />
      <div ref={mapRef} className="map-inner" />

      {(activeDay !== null && storageCount > 0) || (storageVisible && legendCategories.length > 0) ? (
        <div className="dp-map-overlay">
          {activeDay !== null && storageCount > 0 && (
            <button
              type="button"
              className={`dp-map-toggle ${storageVisible ? 'on' : ''}`}
              aria-pressed={storageVisible}
              disabled={showStoragePins}
              title={showStoragePins ? '장소 추가 중에는 보관함이 항상 보여요' : '보관함 장소를 이 날 지도 위에 함께 보여줘요'}
              onClick={() => setStorageOverlay((on) => !on)}
            >
              <span className="dp-map-toggle-switch" aria-hidden="true" />
              보관함 겹쳐보기
            </button>
          )}
          {storageVisible && legendCategories.length > 0 && (
            <div className={`dp-map-legend ${legendOpen ? 'open' : ''}`}>
              <button
                type="button"
                className="dp-map-legend-head"
                aria-expanded={legendOpen}
                onClick={toggleLegend}
                title={legendOpen ? '범례 접기' : '범례 펼치기'}
              >
                <span>{storageMuted ? '보관함 분류' : '분류'}</span>
                {activePicks.size > 0 && (
                  <span className="dp-map-legend-count">
                    {legendCategories.filter((c) => activePicks.has(c.name)).map((c) => c.icon).join('')}
                  </span>
                )}
                <span className="dp-map-legend-chevron" aria-hidden="true">{legendOpen ? '▴' : '▾'}</span>
              </button>
              {legendOpen && (
                <>
                  {storageMuted && activeDay !== null && (
                    <div className="dp-map-legend-row dp-map-legend-key">
                      <span className="dp-map-legend-day" style={{ background: resolveDayColor(activeDay), color: readableTextOn(resolveDayColor(activeDay)) }}>1</span>
                      <span>Day {activeDay} 일정</span>
                      <span className="dp-map-legend-planb">B</span>
                      <span>플랜B</span>
                    </div>
                  )}
                  <div className="dp-map-legend-row dp-map-legend-cats" role="group" aria-label="분류별로 보기">
                    <button
                      type="button"
                      className={`dp-map-legend-cat all ${activePicks.size === 0 ? 'on' : ''}`}
                      aria-pressed={activePicks.size === 0}
                      onClick={() => setPickedCategories(new Set())}
                    >
                      전체
                    </button>
                    {legendCategories.map((c) => {
                      const on = activePicks.has(c.name);
                      const dim = activePicks.size > 0 && !on;
                      const count = allStoragePins.filter((p) => p.category.name === c.name).length;
                      return (
                        <button
                          type="button"
                          key={c.name}
                          className={`dp-map-legend-cat ${on ? 'on' : ''} ${dim ? 'dim' : ''}`}
                          style={{ borderColor: c.color, ...(on ? { background: c.color, color: readableTextOn(c.color) } : {}) }}
                          aria-pressed={on}
                          title={on ? `${c.name} 필터 끄기` : `${c.name}만 보기`}
                          onClick={() => toggleCategory(c.name)}
                        >
                          <span aria-hidden="true">{c.icon}</span>
                          <span className="dp-map-legend-name">{c.name}</span>
                          <span className="dp-map-legend-num">{count}</span>
                        </button>
                      );
                    })}
                  </div>
                  {activeDay !== null && onAddFromStorage && (
                    <div className="dp-map-legend-hint">보관함 핀을 누르면 플랜B로 넣을 수 있어요</div>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
