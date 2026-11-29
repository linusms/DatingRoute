import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/session';
import { areaFromAddress, reverseGeocode, searchLocal } from '@/lib/naver';
import { getStraightLineDistance, katechToWgs84, majorCategory, parseCategoryToFacility, stripHtml } from '@/lib/utils';
import type { FacilityType } from '@/lib/types';

/** Search words per Naver major category (see majorCategory); results outside the category are dropped */
const MAJOR_WORDS: Record<string, string[]> = {
  '카페': ['카페', '디저트 카페', '분위기 좋은 카페'],
  '음식점': ['맛집', '데이트 맛집'],
  '술집': ['술집', '분위기 좋은 술집'],
  '여행·명소': ['가볼만한곳', '명소', '산책하기 좋은 곳'],
  '문화·예술': ['전시', '문화공간', '공연'],
  '쇼핑': ['소품샵', '편집샵', '쇼핑'],
  '숙박': ['숙소', '호텔'],
  '스포츠·오락': ['놀거리', '데이트 체험', '실내 데이트'],
};

/** For categories outside the known groups */
const FACILITY_WORD: Record<FacilityType, string> = {
  restaurant: '맛집',
  cafe: '카페',
  culture: '전시',
  park: '공원',
  shopping: '소품샵',
  bar: '바',
  entertainment: '데이트 체험',
  accommodation: '숙소',
  other: '가볼만한곳',
};

const lastLevel = (category: string) => category.split('>').pop()?.trim() ?? '';

/**
 * GET /api/places/similar?title=&category=&address=&mapx=&mapy=
 * Nearby places in the same Naver major category (카페, 음식점, 여행·명소…), same detailed category first.
 */
export async function GET(request: NextRequest) {
  const auth = await requireUser(request);
  if (!auth.ok) return auth.response;

  const params = request.nextUrl.searchParams;
  const title = stripHtml(params.get('title') || '');
  const category = params.get('category') || '';
  const address = params.get('address') || '';
  if (!params.get('mapx') || !params.get('mapy')) {
    return NextResponse.json({ error: 'mapx, mapy가 필요합니다.' }, { status: 400 });
  }
  const { lat, lng } = katechToWgs84(params.get('mapx'), params.get('mapy'));

  let area = areaFromAddress(address);
  if (!area) {
    const r = await reverseGeocode(lat, lng);
    area = r ? `${r.area2} ${r.area3}`.trim() : '';
  }
  const major = majorCategory(category);
  const detail = lastLevel(category); // e.g. "북카페", "생선회"
  const specific = detail.split(',')[0]?.trim() || '';
  const words = MAJOR_WORDS[major] ?? [FACILITY_WORD[parseCategoryToFacility(category)]];
  const queries = Array.from(new Set([
    specific && `${area} ${specific}`,
    ...words.map((w) => `${area} ${w}`),
    `${area} 데이트 ${words[0]}`,
  ].filter(Boolean) as string[])).slice(0, 5);

  // Naver returns 5 places per search, so both orders (most reviewed, most relevant) widen the pool
  const found = (await Promise.all(queries.flatMap((q) => [searchLocal(q, 'comment'), searchLocal(q, 'random')]))).flat();
  const seen = new Set<string>([title]);
  const results = found
    .filter((p) => p.name && !seen.has(p.name) && (seen.add(p.name), true))
    // At least the same major category as the place being replaced
    .filter((p) => !major || majorCategory(p.category) === major)
    .map((p) => {
      const pos = katechToWgs84(p.mapx, p.mapy);
      return { ...p, distance: Math.round(getStraightLineDistance(lat, lng, pos.lat, pos.lng)) };
    })
    .filter((p) => p.distance <= 2000)
    .sort((a, b) => Number(lastLevel(b.category) === detail) - Number(lastLevel(a.category) === detail) || a.distance - b.distance)
    .slice(0, 6);

  return NextResponse.json({ places: results, major });
}
