'use client';

import React, { useEffect, useRef, useCallback } from 'react';
import Script from 'next/script';
import type { CoursePlace, LngLatPath, Place, RouteLine } from '@/lib/types';
import { katechToWgs84, readableTextOn, stripHtml } from '@/lib/utils';
import { readToken, resolveDayColor, toHex } from '@/lib/theme';
import { dayRows, mainStopsByDay, memoOf } from '@/lib/places';
import { dayPins } from '@/lib/dayPlan';
import { infoWindowHtml, pinHtml } from '@/lib/mapPins';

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
}: NaverMapProps) {
  const mapRef = useRef<HTMLDivElement>(null);
  const mapObjRef = useRef<any>(null);
  const markersRef = useRef<any[]>([]);
  const pinMarkersRef = useRef<PinMarker[]>([]);
  const polylineRef = useRef<any[]>([]);
  const highlightMarkerRef = useRef<any>(null);
  const circleRef = useRef<any>(null);

  const clientId = process.env.NEXT_PUBLIC_NCP_CLIENT_ID;

  const clearMarkers = useCallback(() => {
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

    const addInfoWindow = (marker: any, place: CoursePlace, planB: boolean, memo: string) => {
      const iw = new maps.InfoWindow({
        content: infoWindowHtml({ title: stripHtml(place.title), address: place.roadAddress || place.address, memo, planB }),
        borderWidth: 0,
        backgroundColor: 'transparent',
        disableAnchor: true,
        pixelOffset: new maps.Point(0, -20),
      });
      maps.Event.addListener(marker, 'click', () => {
        if (iw.getMap()) iw.close();
        else iw.open(map, marker);
      });
    };

    // 보관함: small grey dots on the 보관함 tab and while a day's add panel is open
    if (showStoragePins || activeDayTab === 0) {
      coursePlaces.filter((p) => (p.day ?? 0) === 0).forEach((place) => {
        const { lng, lat } = katechToWgs84(place.mapx, place.mapy);
        const pos = new maps.LatLng(lat, lng);
        bounds.extend(pos);
        positions.push(pos);
        const marker = new maps.Marker({
          map,
          position: pos,
          icon: {
            content: '<div style="width:16px;height:16px;border-radius:50%;background:var(--color-text-secondary);border:2px solid white;box-shadow:0 2px 4px rgba(0,0,0,0.3);"></div>',
            size: new maps.Size(16, 16),
            anchor: new maps.Point(8, 8),
          },
          zIndex: 40,
        });
        addInfoWindow(marker, place, false, memoOf(coursePlaces, place));
        markersRef.current.push(marker);
      });
    }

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
        addInfoWindow(marker, pin.place, pin.planB, memo);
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
  }, [coursePlaces, routeLines, activeDayTab, showStoragePins, clearMarkers, clearPolyline]);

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
  }, [highlightPlace, coursePlaces, activeDayTab, showStoragePins]);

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
    </div>
  );
}
