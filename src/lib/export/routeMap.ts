'use client';

import type { LngLatPath, RouteLine } from '../types';
import { readableTextOn } from '../utils';
import { themeDayColor, type ExportTheme } from '../theme';

/*
 * Draws one day's route onto an NCP static map (via /api/static-map) for the exported image.
 * Projection checked against the API: one world is 512 × 2^level px at scale 1 (Web Mercator).
 * Without a map background (no key / API error) the route is drawn on a plain backdrop.
 */

const WORLD_TILE = 512;
const SCALE = 2;
const MAX_LEVEL = 16;
const MIN_LEVEL = 3;

export interface MapPin {
  lng: number;
  lat: number;
  /** "1", "1·3" (merged repeat → a pill), or "B" */
  label: string;
  /** 플랜B: a smaller hollow pin with a dashed border */
  planB?: boolean;
}

function project(lng: number, lat: number, level: number): [number, number] {
  const world = WORLD_TILE * 2 ** level;
  const sin = Math.sin((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180);
  return [((lng + 180) / 360) * world, (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * world];
}

function unproject(x: number, y: number, level: number): { lng: number; lat: number } {
  const world = WORLD_TILE * 2 ** level;
  const n = Math.PI - (2 * Math.PI * y) / world;
  return { lng: (x / world) * 360 - 180, lat: (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n))) };
}

/** Closest zoom level that fits every point inside the frame (minus padding), and its center. */
function fitView(points: LngLatPath, width: number, height: number, padding: number) {
  for (let level = MAX_LEVEL; level >= MIN_LEVEL; level--) {
    const xy = points.map(([lng, lat]) => project(lng, lat, level));
    const xs = xy.map((p) => p[0]);
    const ys = xy.map((p) => p[1]);
    const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const fits = maxX - minX <= width - padding * 2 && maxY - minY <= height - padding * 2;
    if (fits || level === MIN_LEVEL) {
      return { level, center: unproject((minX + maxX) / 2, (minY + maxY) / 2, level) };
    }
  }
  return { level: MIN_LEVEL, center: { lng: points[0][0], lat: points[0][1] } };
}

async function loadStaticMap(center: { lng: number; lat: number }, level: number, width: number, height: number): Promise<CanvasImageSource | null> {
  try {
    const res = await fetch(`/api/static-map?center=${center.lng.toFixed(6)},${center.lat.toFixed(6)}&level=${level}&w=${width}&h=${height}&scale=${SCALE}`);
    if (!res.ok) return null;
    const blob = await res.blob();
    return await createImageBitmap(blob);
  } catch {
    return null;
  }
}

function drawBackdrop(ctx: CanvasRenderingContext2D, w: number, h: number, theme: ExportTheme) {
  ctx.fillStyle = theme.bgSecondary;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = theme.border;
  ctx.lineWidth = SCALE;
  const step = 48 * SCALE;
  for (let x = step; x < w; x += step) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
  for (let y = step; y < h; y += step) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
}

/**
 * Renders the day's map as a PNG data URL (width × height CSS px, drawn at 2×).
 * Lines follow the in-app map: rides in their line color, walks dotted, drives solid, estimates dashed.
 */
export async function renderDayMap(options: {
  day: number;
  pins: MapPin[];
  lines: RouteLine[];
  /** Main stops in order: the dashed line drawn when there is no route */
  stopPath?: LngLatPath;
  width: number;
  height: number;
  theme: ExportTheme;
}): Promise<string> {
  const { day, pins, theme, width, height } = options;
  const dayColor = themeDayColor(theme, day);
  // Before a route is computed: straight dashed lines through the main stops
  const fallback = options.stopPath ?? pins.filter((p) => !p.planB).map((p) => [p.lng, p.lat] as [number, number]);
  const lines: RouteLine[] = options.lines.length > 0
    ? options.lines
    : fallback.length > 1 ? [{ day, kind: 'estimate', path: fallback }] : [];

  const points: LngLatPath = [...pins.map((p) => [p.lng, p.lat] as [number, number]), ...lines.flatMap((l) => l.path)];
  const { level, center } = fitView(points.length > 0 ? points : [[126.978, 37.5665]], width, height, 44);

  const canvas = document.createElement('canvas');
  canvas.width = width * SCALE;
  canvas.height = height * SCALE;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas unavailable');

  const background = await loadStaticMap(center, level, width, height);
  if (background) ctx.drawImage(background, 0, 0, canvas.width, canvas.height);
  else drawBackdrop(ctx, canvas.width, canvas.height, theme);

  const [cx, cy] = project(center.lng, center.lat, level);
  const toCanvas = ([lng, lat]: [number, number]): [number, number] => {
    const [x, y] = project(lng, lat, level);
    return [(x - cx) * SCALE + canvas.width / 2, (y - cy) * SCALE + canvas.height / 2];
  };
  const stroke = (path: LngLatPath, color: string, lineWidth: number, dash: number[] = [], alpha = 1) => {
    if (path.length < 2) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth * SCALE;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.setLineDash(dash.map((d) => d * SCALE));
    ctx.beginPath();
    path.forEach((point, i) => {
      const [x, y] = toCanvas(point);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.stroke();
    ctx.restore();
  };

  const ordered = [...lines].sort((a, b) => Number(a.kind === 'ride') - Number(b.kind === 'ride'));
  for (const line of ordered) {
    if (line.kind === 'ride') {
      stroke(line.path, theme.card, 10);
      stroke(line.path, line.color || dayColor, 6);
    } else if (line.kind === 'walk') {
      stroke(line.path, theme.card, 8, [], 0.6);
      stroke(line.path, dayColor, 5, [0.1, 9]);
    } else if (line.kind === 'drive') {
      stroke(line.path, theme.card, 9, [], 0.9);
      stroke(line.path, dayColor, 6);
    } else {
      stroke(line.path, dayColor, 4, [9, 8], 0.85);
    }
  }

  // Pins on top: 플랜B first (underneath), then numbered main stops; merged labels become pills
  const radius = 14 * SCALE;
  const textColor = readableTextOn(dayColor);
  const pillPath = (x: number, y: number, w: number, h: number) => {
    const r = h / 2;
    ctx.beginPath();
    ctx.moveTo(x - w / 2 + r, y - r);
    ctx.lineTo(x + w / 2 - r, y - r);
    ctx.arc(x + w / 2 - r, y, r, -Math.PI / 2, Math.PI / 2);
    ctx.lineTo(x - w / 2 + r, y + r);
    ctx.arc(x - w / 2 + r, y, r, Math.PI / 2, (Math.PI * 3) / 2);
    ctx.closePath();
  };
  const pinOrder = [...pins].sort((a, b) => Number(!a.planB) - Number(!b.planB));
  for (const pin of pinOrder) {
    const [x, y] = toCanvas([pin.lng, pin.lat]);
    if (pin.planB) {
      const r = 11 * SCALE;
      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.2)';
      ctx.shadowBlur = 4 * SCALE;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = theme.card;
      ctx.fill();
      ctx.restore();
      ctx.save();
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.lineWidth = 2 * SCALE;
      ctx.setLineDash([4 * SCALE, 3 * SCALE]);
      ctx.strokeStyle = dayColor;
      ctx.stroke();
      ctx.restore();
      ctx.fillStyle = dayColor;
      ctx.font = `800 ${12 * SCALE}px ${theme.fontFamily}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(pin.label, x, y + SCALE);
      continue;
    }
    ctx.font = `800 ${15 * SCALE}px ${theme.fontFamily}`;
    const w = Math.max(radius * 2, ctx.measureText(pin.label).width + 16 * SCALE);
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.28)';
    ctx.shadowBlur = 6 * SCALE;
    ctx.shadowOffsetY = 2 * SCALE;
    pillPath(x, y, w, radius * 2);
    ctx.fillStyle = dayColor;
    ctx.fill();
    ctx.restore();
    pillPath(x, y, w, radius * 2);
    ctx.lineWidth = 3 * SCALE;
    ctx.strokeStyle = theme.card;
    ctx.stroke();
    ctx.fillStyle = textColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(pin.label, x, y + SCALE);
  }

  return canvas.toDataURL('image/png');
}
