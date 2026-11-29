'use client';

import React, { useEffect, useRef, useCallback } from 'react';
import Script from 'next/script';
import type { CoursePlace, LngLatPath, Place, RouteLine } from '@/lib/types';
import { katechToWgs84, stripHtml } from '@/lib/utils';
import { readToken, resolveDayColor, toHex } from '@/lib/theme';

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

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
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
  const polylineRef = useRef<any[]>([]);
  const highlightMarkerRef = useRef<any>(null);
  const circleRef = useRef<any>(null);

  const clientId = process.env.NEXT_PUBLIC_NCP_CLIENT_ID;

  const clearMarkers = useCallback(() => {
    markersRef.current.forEach((m) => m.setMap(null));
    markersRef.current = [];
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

    const placesToShow = coursePlaces.filter((p) => {
      const isStorage = (p.day ?? 0) === 0;
      if (showStoragePins && isStorage) return true;
      if (activeDayTab === 'all') return !isStorage;
      return (p.day ?? 0) === activeDayTab;
    });

    if (placesToShow.length === 0) return;

    const counters = new Map<number, number>();
    placesToShow.forEach((place, idx) => {
      const { lng, lat } = katechToWgs84(place.mapx, place.mapy);
      const pos = new maps.LatLng(lat, lng);
      bounds.extend(pos);

      const placeDay = place.day ?? 1;
      // Numbers restart for each day, matching the list
      const number = (counters.get(placeDay) ?? 0) + 1;
      counters.set(placeDay, number);

      let iconContent = '';
      if (placeDay === 0) {
        iconContent = `
          <div style="
            width:16px;height:16px;
            border-radius:50%;
            background:var(--color-text-secondary);
            border:2px solid white;
            box-shadow:0 2px 4px rgba(0,0,0,0.3);
          "></div>
        `;
      } else {
        const bg = resolveDayColor(placeDay);
        iconContent = `
          <div style="
            width:32px;height:32px;
            display:flex;align-items:center;justify-content:center;
            border-radius:50%;
            background:${bg};
            color:white;font-weight:700;font-size:13px;
            box-shadow:0 2px 8px ${bg}80;
            border:2px solid white;
          ">${number}</div>
        `;
      }

      const marker = new maps.Marker({
        map,
        position: pos,
        icon: {
          content: iconContent,
          size: new maps.Size(32, 32),
          anchor: new maps.Point(16, 16),
        },
        zIndex: 100 + idx,
      });

      const iw = new maps.InfoWindow({
        content: `
          <div style="
            padding:10px 14px;
            font-family:Pretendard,sans-serif;
            font-size:13px;
            background:var(--color-bg-card);
            color:var(--color-text-primary);
            border:1px solid var(--color-border);
            border-radius:10px;
            box-shadow:0 4px 16px rgba(0,0,0,0.5);
            max-width:220px;
          ">
            <div style="font-weight:600;margin-bottom:4px;">${escapeHtml(stripHtml(place.title))}</div>
            <div style="font-size:11px;color:var(--color-text-secondary);">${escapeHtml(place.roadAddress || place.address)}</div>
          </div>
        `,
        borderWidth: 0,
        backgroundColor: 'transparent',
        disableAnchor: true,
        pixelOffset: new maps.Point(0, -20),
      });

      maps.Event.addListener(marker, 'click', () => {
        if (iw.getMap()) iw.close();
        else iw.open(map, marker);
      });

      markersRef.current.push(marker);
    });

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
    } else if (coursePlaces.length > 1) {
      // No route yet: straight dashed lines between each day's stops
      const byDay = new Map<number, LngLatPath>();
      coursePlaces.forEach((place) => {
        const d = place.day ?? 1;
        if (d === 0 || !inScope(d)) return;
        const { lng, lat } = katechToWgs84(place.mapx, place.mapy);
        (byDay.get(d) ?? byDay.set(d, []).get(d)!).push([lng, lat]);
      });
      byDay.forEach((path, day) => {
        addLine(path, { strokeColor: resolveDayColor(day), strokeWeight: 5, strokeOpacity: 0.95, strokeStyle: 'dash' });
      });
    }

    // Fit bounds
    if (placesToShow.length === 1 && !(routeLines && routeLines.length > 0)) {
      const { lng, lat } = katechToWgs84(placesToShow[0].mapx, placesToShow[0].mapy);
      map.setCenter(new maps.LatLng(lat, lng));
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
