/** HTML for map pins and info windows (Naver Maps takes marker and info window content as HTML). */

import { majorCategory, parseCategoryToFacility } from './utils';
import type { FacilityType } from './types';

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
}

interface PinOptions {
  /** "1", "1·4" (one place visited twice), or "B" */
  label: string;
  color: string;
  textColor: string;
  planB: boolean;
  /** Someone wrote a memo: a yellow dot at the top right */
  memo: boolean;
  highlight?: boolean;
}

const MEMO_DOT =
  '<span class="dp-pin-memo" style="position:absolute;top:-3px;right:-3px;width:8px;height:8px;border-radius:50%;background:#FACC15;border:1.5px solid #fff;box-sizing:content-box;"></span>';

/**
 * A main stop is a 32px day-colored circle that grows into a pill for merged labels
 * (width 16 + 7 × characters). 플랜B is a smaller hollow circle with a dashed day-colored border.
 */
export function pinHtml(o: PinOptions): { html: string; width: number; height: number } {
  const dot = o.memo ? MEMO_DOT : '';
  const lift = o.highlight ? 'transform:scale(1.2);' : '';
  if (o.planB) {
    const size = 26;
    return {
      width: size,
      height: size,
      html: `<div style="position:relative;box-sizing:border-box;width:${size}px;height:${size}px;display:flex;align-items:center;justify-content:center;border-radius:50%;background:#fff;border:2px dashed ${o.color};color:${o.color};font-weight:700;font-size:11px;box-shadow:0 1px 4px rgba(0,0,0,0.25);${lift}">${escapeHtml(o.label)}${dot}</div>`,
    };
  }
  // Main stops stand out: larger, a thick white border with a day-colored halo and a deep shadow
  const height = 34;
  const width = o.label.length > 2 ? Math.max(34, 18 + 7 * o.label.length) : 34;
  return {
    width,
    height,
    html: `<div style="position:relative;box-sizing:border-box;width:${width}px;height:${height}px;display:flex;align-items:center;justify-content:center;border-radius:${height / 2}px;background:${o.color};color:${o.textColor};font-weight:800;font-size:14px;white-space:nowrap;box-shadow:0 0 0 2px ${o.color},0 3px 10px rgba(0,0,0,0.35);border:2.5px solid #fff;${lift}">${escapeHtml(o.label)}${dot}</div>`,
  };
}

/** A 보관함 place's group, named after Naver's major categories ("대분류"), with its pin icon and color */
export interface PinCategory {
  name: string;
  icon: string;
  color: string;
}

export const PIN_CATEGORIES: PinCategory[] = [
  { name: '음식점', icon: '🍽️', color: '#E8692E' },
  { name: '카페', icon: '☕', color: '#9A6334' },
  { name: '술집', icon: '🍷', color: '#B5345C' },
  { name: '여행·명소', icon: '🌳', color: '#2E9459' },
  { name: '문화·예술', icon: '🎨', color: '#7652CC' },
  { name: '쇼핑', icon: '🛍️', color: '#D64E92' },
  { name: '스포츠·오락', icon: '🎳', color: '#2F6BD6' },
  { name: '숙박', icon: '🏨', color: '#23879E' },
  { name: '기타', icon: '📍', color: '#6E6E78' },
];

const BY_NAME = new Map(PIN_CATEGORIES.map((c) => [c.name, c]));

/** For categories Naver files under a group we don't list, fall back on the facility type */
const FACILITY_GROUP: Record<FacilityType, string> = {
  restaurant: '음식점',
  cafe: '카페',
  bar: '술집',
  park: '여행·명소',
  culture: '문화·예술',
  shopping: '쇼핑',
  entertainment: '스포츠·오락',
  accommodation: '숙박',
  other: '기타',
};

/** "카페,디저트>북카페" → 카페, "음식점>술집>요리주점" → 술집, unknown or empty → 기타 */
export function pinCategory(category: string): PinCategory {
  const major = BY_NAME.get(majorCategory(category || ''));
  if (major) return major;
  return BY_NAME.get(FACILITY_GROUP[parseCategoryToFacility(category || '')]) as PinCategory;
}

/**
 * A 보관함 place: a white circle with the category's icon and a ring in the category's color —
 * a different shape from the solid numbered day stops. `muted` (laid over a day's plan) makes it
 * smaller and faded so the day's own stops stay in front.
 */
export function storagePinHtml(o: { category: PinCategory; muted: boolean; highlight?: boolean }): { html: string; width: number; height: number } {
  const size = o.muted ? 24 : 30;
  const look = o.highlight
    ? 'opacity:1;transform:scale(1.25);'
    : o.muted
      ? 'opacity:0.72;'
      : '';
  const shadow = o.muted ? '0 1px 3px rgba(0,0,0,0.25)' : '0 2px 6px rgba(0,0,0,0.3)';
  return {
    width: size,
    height: size,
    html: `<div class="dp-storage-pin" style="box-sizing:border-box;width:${size}px;height:${size}px;display:flex;align-items:center;justify-content:center;border-radius:50%;background:#fff;border:${o.muted ? 2 : 2.5}px solid ${o.category.color};font-size:${o.muted ? 12 : 15}px;line-height:1;box-shadow:${shadow};${look}">${o.category.icon}</div>`,
  };
}

/** Name, address, the shared memo (yellow box, three lines at most) and a 플랜B mark — all escaped. */
export function infoWindowHtml(o: {
  title: string;
  address: string;
  memo: string;
  planB: boolean;
  /** A 보관함 place: its category chip */
  category?: PinCategory;
  /** A 보관함 place seen over Day N: buttons to put it on that day (data-action="main" | "planb") */
  addToDay?: number;
}): string {
  const badge = o.planB
    ? '<span style="flex-shrink:0;padding:1px 6px;border:1.5px dashed var(--color-text-tertiary);border-radius:6px;font-size:10px;font-weight:700;color:var(--color-text-secondary);">플랜B</span>'
    : o.category
      ? `<span style="flex-shrink:0;padding:1px 6px;border:1.5px solid ${o.category.color};border-radius:6px;font-size:10px;font-weight:700;color:${o.category.color};">${o.category.icon} ${escapeHtml(o.category.name)}</span>`
      : '';
  const button = (action: string, label: string, primary: boolean) =>
    `<button type="button" data-action="${action}" style="flex:1;padding:6px 10px;white-space:nowrap;border-radius:8px;font:inherit;font-size:12px;font-weight:700;cursor:pointer;${primary ? 'background:var(--color-accent-primary);color:#fff;border:1px solid var(--color-accent-primary);' : 'background:transparent;color:var(--color-text-primary);border:1.5px dashed var(--color-text-tertiary);'}">${label}</button>`;
  const actions = o.addToDay
    ? `<div style="display:flex;gap:6px;margin-top:8px;">${button('main', `Day ${o.addToDay}에 넣기`, true)}${button('planb', '플랜B로 넣기', false)}</div>`
    : '';
  const address = o.address ? `<div style="font-size:11px;color:var(--color-text-secondary);">${escapeHtml(o.address)}</div>` : '';
  const memo = o.memo
    ? `<div style="margin-top:6px;padding:4px 8px;border-radius:6px;background:rgba(250,204,21,0.18);font-size:12px;line-height:1.45;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;word-break:break-all;white-space:pre-line;">📝 ${escapeHtml(o.memo)}</div>`
    : '';
  return `<div style="padding:10px 14px;font-family:Pretendard,sans-serif;font-size:13px;background:var(--color-bg-card);color:var(--color-text-primary);border:1px solid var(--color-border);border-radius:10px;box-shadow:0 4px 16px rgba(0,0,0,0.25);max-width:260px;"><div style="display:flex;align-items:center;gap:6px;font-weight:600;margin-bottom:4px;">${badge}<span>${escapeHtml(o.title)}</span></div>${address}${memo}${actions}</div>`;
}

/** The distinct categories among `pins`, in PIN_CATEGORIES order (for the legend) */
export function categoriesIn(pins: { category: PinCategory }[]): PinCategory[] {
  const names = new Set(pins.map((p) => p.category.name));
  return PIN_CATEGORIES.filter((c) => names.has(c.name));
}

/**
 * The legend's category filter: with nothing picked every pin shows; otherwise only pins in a
 * picked category. Picks for categories no longer on the map are ignored, so a stale pick
 * never hides everything.
 */
export function filterByCategories<T extends { category: PinCategory }>(pins: T[], picked: ReadonlySet<string>): T[] {
  const active = activeCategoryPicks(pins, picked);
  return active.size === 0 ? pins : pins.filter((p) => active.has(p.category.name));
}

/** The picks that still match a category on the map */
export function activeCategoryPicks(pins: { category: PinCategory }[], picked: ReadonlySet<string>): Set<string> {
  return new Set(pins.map((p) => p.category.name).filter((name) => picked.has(name)));
}
