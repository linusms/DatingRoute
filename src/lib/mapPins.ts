/** HTML for map pins and info windows (Naver Maps takes marker and info window content as HTML). */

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
  const height = 32;
  const width = o.label.length > 2 ? Math.max(32, 16 + 7 * o.label.length) : 32;
  return {
    width,
    height,
    html: `<div style="position:relative;box-sizing:border-box;width:${width}px;height:${height}px;display:flex;align-items:center;justify-content:center;border-radius:${height / 2}px;background:${o.color};color:${o.textColor};font-weight:700;font-size:13px;white-space:nowrap;box-shadow:0 2px 8px ${o.color}80;border:2px solid #fff;${lift}">${escapeHtml(o.label)}${dot}</div>`,
  };
}

/** Name, address, the shared memo (yellow box, three lines at most) and a 플랜B mark — all escaped. */
export function infoWindowHtml(o: { title: string; address: string; memo: string; planB: boolean }): string {
  const badge = o.planB
    ? '<span style="flex-shrink:0;padding:1px 6px;border:1.5px dashed var(--color-text-tertiary);border-radius:6px;font-size:10px;font-weight:700;color:var(--color-text-secondary);">플랜B</span>'
    : '';
  const address = o.address ? `<div style="font-size:11px;color:var(--color-text-secondary);">${escapeHtml(o.address)}</div>` : '';
  const memo = o.memo
    ? `<div style="margin-top:6px;padding:4px 8px;border-radius:6px;background:rgba(250,204,21,0.18);font-size:12px;line-height:1.45;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;word-break:break-all;white-space:pre-line;">📝 ${escapeHtml(o.memo)}</div>`
    : '';
  return `<div style="padding:10px 14px;font-family:Pretendard,sans-serif;font-size:13px;background:var(--color-bg-card);color:var(--color-text-primary);border:1px solid var(--color-border);border-radius:10px;box-shadow:0 4px 16px rgba(0,0,0,0.25);max-width:240px;"><div style="display:flex;align-items:center;gap:6px;font-weight:600;margin-bottom:4px;">${badge}<span>${escapeHtml(o.title)}</span></div>${address}${memo}</div>`;
}
