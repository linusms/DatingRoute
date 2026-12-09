import { describe, expect, it } from 'vitest';
import { escapeHtml, infoWindowHtml, pinHtml } from './mapPins';

describe('mapPins', () => {
  it('escapeHtml escapes markup characters', () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
  });

  it('infoWindowHtml escapes a memo written by someone else', () => {
    const html = infoWindowHtml({ title: 'A', address: '서울', memo: '<img src=x onerror=alert(1)>', planB: false });
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img');
  });

  it('info window marks Plan B and caps the memo box', () => {
    const html = infoWindowHtml({ title: 'A&B', address: '', memo: '메모', planB: true });
    expect(html).toContain('플랜B');
    expect(html).toContain('A&amp;B');
    expect(html).toContain('-webkit-line-clamp:3');
  });

  it('pins: merged label is a wider pill, Plan B is hollow and smaller, memo adds a dot', () => {
    expect(pinHtml({ label: '1·4', color: '#D96C5C', textColor: '#fff', planB: false, memo: false }).width).toBeGreaterThan(32);
    expect(pinHtml({ label: '12', color: '#D96C5C', textColor: '#fff', planB: false, memo: false }).width).toBe(32);
    const b = pinHtml({ label: 'B', color: '#D96C5C', textColor: '#fff', planB: true, memo: true });
    expect(b.width).toBe(26);
    expect(b.html).toContain('dashed');
    expect(b.html).toContain('dp-pin-memo');
  });
});
