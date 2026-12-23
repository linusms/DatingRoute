import { describe, expect, it } from 'vitest';
import { activeCategoryPicks, categoriesIn, escapeHtml, filterByCategories, infoWindowHtml, pinCategory, pinHtml, storagePinHtml } from './mapPins';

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
    expect(pinHtml({ label: '1·4', color: '#D96C5C', textColor: '#fff', planB: false, memo: false }).width).toBeGreaterThan(34);
    expect(pinHtml({ label: '12', color: '#D96C5C', textColor: '#fff', planB: false, memo: false }).width).toBe(34);
    const b = pinHtml({ label: 'B', color: '#D96C5C', textColor: '#fff', planB: true, memo: true });
    expect(b.width).toBe(26);
    expect(b.html).toContain('dashed');
    expect(b.html).toContain('dp-pin-memo');
  });

  it('pinCategory follows Naver major categories, falling back on the facility type', () => {
    expect(pinCategory('카페,디저트>북카페').name).toBe('카페');
    expect(pinCategory('음식점>술집>요리주점').name).toBe('술집');
    expect(pinCategory('한식>생선회').name).toBe('음식점');
    expect(pinCategory('스포츠,오락>볼링장').name).toBe('스포츠·오락');
    expect(pinCategory('여행,명소>공원').name).toBe('여행·명소');
    expect(pinCategory('찜질방').name).toBe('스포츠·오락');
    expect(pinCategory('').name).toBe('기타');
    expect(pinCategory('생활,편의>세탁소').name).toBe('기타');
  });

  it('storage pins are smaller and faded over a day, full size on 보관함', () => {
    const cat = pinCategory('카페');
    const muted = storagePinHtml({ category: cat, muted: true });
    const full = storagePinHtml({ category: cat, muted: false });
    expect(muted.width).toBeLessThan(full.width);
    expect(muted.html).toContain('opacity:0.72');
    expect(full.html).toContain(cat.icon);
    expect(storagePinHtml({ category: cat, muted: true, highlight: true }).html).toContain('opacity:1');
  });

  it('info window over a day offers main and 플랜B buttons with the category chip', () => {
    const html = infoWindowHtml({ title: 'A', address: '', memo: '', planB: false, category: pinCategory('카페'), addToDay: 2 });
    expect(html).toContain('data-action="main"');
    expect(html).toContain('data-action="planb"');
    expect(html).toContain('Day 2에 넣기');
    expect(html).toContain('카페');
    expect(infoWindowHtml({ title: 'A', address: '', memo: '', planB: false })).not.toContain('data-action');
  });

  it('category filter: nothing picked shows all, picks show only those, stale picks are ignored', () => {
    const pins = [
      { id: 'a', category: pinCategory('카페,디저트>카페') },
      { id: 'b', category: pinCategory('한식>국밥') },
      { id: 'c', category: pinCategory('카페,디저트>베이커리') },
    ];
    expect(filterByCategories(pins, new Set()).map((p) => p.id)).toEqual(['a', 'b', 'c']);
    expect(filterByCategories(pins, new Set(['카페'])).map((p) => p.id)).toEqual(['a', 'c']);
    expect(filterByCategories(pins, new Set(['카페', '숙박'])).map((p) => p.id)).toEqual(['a', 'c']);
    expect(filterByCategories(pins, new Set(['숙박'])).map((p) => p.id)).toEqual(['a', 'b', 'c']);
    expect([...activeCategoryPicks(pins, new Set(['카페', '숙박']))]).toEqual(['카페']);
  });

  it('categoriesIn lists each category once in legend order', () => {
    const pins = [{ category: pinCategory('카페,디저트>카페') }, { category: pinCategory('한식>국밥') }, { category: pinCategory('카페') }];
    expect(categoriesIn(pins).map((c) => c.name)).toEqual(['음식점', '카페']);
  });
});
