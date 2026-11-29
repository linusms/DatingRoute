'use client';

/*
 * The design tokens live in CSS (`:root` in globals.css). Everything drawn outside CSS — map
 * polylines, the map inside the exported image, the Excel file — reads them here at runtime,
 * so changing the app's design in globals.css changes those too. Don't hardcode colors there.
 */

export const DAY_COLOR_COUNT = 6;

function dayIndex(day: number): number {
  return ((Math.max(1, Math.floor(day)) - 1) % DAY_COLOR_COUNT) + 1;
}

/** CSS reference for HTML content (map pins, export card): resolves in the page itself. */
export function dayColorVar(day: number): string {
  return `var(--color-day-${dayIndex(day)})`;
}

export function readToken(name: string, fallback = ''): string {
  if (typeof window === 'undefined') return fallback;
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

let probe: CanvasRenderingContext2D | null = null;

/**
 * Any CSS color the browser understands (hex, rgb(), hsl(), oklch(), names…) → "#RRGGBB".
 * Translucent colors are flattened onto `background`.
 */
export function toHex(color: string, background = '#FFFFFF'): string {
  const value = color.trim();
  if (/^#[0-9a-f]{6}$/i.test(value)) return value.toUpperCase();
  if (typeof document === 'undefined' || !value) return background;
  probe ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const ctx = probe;
  if (!ctx) return background;
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, 1, 1);
  ctx.fillStyle = '#010203';
  ctx.fillStyle = value; // ignored by the browser when the color is invalid
  if (ctx.fillStyle === '#010203' && value.toLowerCase() !== '#010203') return background;
  ctx.fillRect(0, 0, 1, 1);
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`.toUpperCase();
}

/** Blend two "#RRGGBB" colors: amount 0 → a, 1 → b. */
export function mixHex(a: string, b: string, amount: number): string {
  const pa = parseInt(a.slice(1), 16);
  const pb = parseInt(b.slice(1), 16);
  const channel = (shift: number) => Math.round(((pa >> shift) & 255) * (1 - amount) + ((pb >> shift) & 255) * amount);
  return `#${[16, 8, 0].map((s) => channel(s).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
}

/** The day's color as "#RRGGBB" (for canvas/SVG drawing where CSS variables don't apply). */
export function resolveDayColor(day: number): string {
  return toHex(readToken(`--color-day-${dayIndex(day)}`, readToken('--color-accent-primary', '#D96C5C')));
}

export interface ExportTheme {
  accent: string;
  secondary: string;
  text: string;
  textSecondary: string;
  textTertiary: string;
  bg: string;
  bgSecondary: string;
  bgTertiary: string;
  card: string;
  border: string;
  warning: string;
  /** CSS font stack (canvas text) */
  fontFamily: string;
  /** One installed font name for Excel, which can't use web fonts */
  sheetFont: string;
  dayColors: string[];
}

/** Snapshot of the current design tokens, resolved to plain hex colors. */
export function readExportTheme(): ExportTheme {
  const card = toHex(readToken('--color-bg-card', '#FFFFFF'));
  const color = (name: string, fallback: string) => toHex(readToken(name, fallback), card);
  const sheetFont = readToken('--export-sheet-font', 'Malgun Gothic').split(',')[0].trim().replace(/^['"]|['"]$/g, '') || 'Malgun Gothic';
  return {
    accent: color('--color-accent-primary', '#D96C5C'),
    secondary: color('--color-accent-secondary', '#5D7A68'),
    text: color('--color-text-primary', '#1F2220'),
    textSecondary: color('--color-text-secondary', '#6B7270'),
    textTertiary: color('--color-text-tertiary', '#9AA09D'),
    bg: color('--color-bg-primary', '#FCFCFC'),
    bgSecondary: color('--color-bg-secondary', '#F5F5F5'),
    bgTertiary: color('--color-bg-tertiary', '#EBEBEB'),
    card,
    border: color('--color-border', '#EAEAEA'),
    warning: color('--color-warning', '#E0A96D'),
    fontFamily: readToken('--font-primary', 'system-ui, sans-serif'),
    sheetFont,
    dayColors: Array.from({ length: DAY_COLOR_COUNT }, (_, i) => resolveDayColor(i + 1)),
  };
}

export function themeDayColor(theme: ExportTheme, day: number): string {
  return theme.dayColors[dayIndex(day) - 1] ?? theme.accent;
}
