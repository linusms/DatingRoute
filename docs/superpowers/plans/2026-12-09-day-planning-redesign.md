# 코스 탭 재설계 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 이번 재설계로 코스 탭에서 다음을 할 수 있게 한다.

- 그날에 바로 넣기
- 다른 날·다른 순서로 한 번에 옮기기
- 같은 곳을 하루에 여러 번 넣기
- 플랜B를 곁가지로 두기
- 메모를 같은 장소의 모든 줄이 함께 쓰기
- TMAP 영업시간 보기

**Architecture:** DB와 서버 API는 그대로 둔다. `course_places` 줄(day 0은 보관함, day N은 정류장)에 대한 규칙을 순수 함수로 모으고 vitest로 고정한다. 규칙을 담는 파일은 다음과 같다.

- `places.ts`: 같은 장소 판정과 조회
- `placeEdits.ts`: 목록 편집
- `dayPlan.ts`: 하루 단위 계산
- `distribute.ts`: 날짜별 자동 분배
- `hours.ts`: 영업시간 해석
- `mapPins.ts`: 지도 핀과 정보창 HTML

화면과 훅은 이 함수로 다음 목록을 만들어 `applyPlaces`에 넘긴다. 영업시간은 서버 전용 `tmapPoi.ts`가 TMAP POI 결과를 23시간 캐시해 `/api/place-info`로 내준다.

**Tech Stack:** Next.js 16.2(App Router), React 19.2, TypeScript(strict), Supabase, 네이버 지도, TMAP. vitest는 이번에 개발용 의존성으로 새로 넣는다.

**Spec:** `docs/superpowers/specs/2026-12-09-day-planning-redesign-design.md`. 아래에서 §N은 이 문서의 절이다.

## Global Constraints

- **DB와 API**: DB 스키마와 서버 API 계약은 바꾸지 않는다. 예외는 `/api/place-info` 응답에 `week`를 더하는 것 하나다(하위 호환).
- **카카오**: 카카오 API(지도 링크, SDK, 공유)는 쓰지 않는다. 네이버와 TMAP만 쓴다.
- **TMAP**: POI 결과는 23시간 캐시한다. 못 찾은 결과도 캐시한다. POI 멈춤(10분)은 경로용 walking/transit 멈춤과 따로 센다.
- **Next 문서**: `src/app/**`를 고치기 전에 해당 Next 문서를 읽는다. 모두 `node_modules/next/dist/docs/01-app/` 아래에 있다.
  - route handler: `01-getting-started/15-route-handlers.md`
  - CSS: `01-getting-started/11-css.md`
  - 페이지: `01-getting-started/03-layouts-and-pages.md`
  - OG: `01-getting-started/14-metadata-and-og-images.md`, `03-api-reference/03-file-conventions/01-metadata/opengraph-image.md`
  - 동적 경로: `03-api-reference/03-file-conventions/dynamic-routes.md`
- **공유 페이지**: 메모·반응·사진을 보이지 않는다.
- **이름**: 확정 정류장 코드에 `confirmed`를 쓰지 않는다. 지금의 `isConfirmed`는 "💖 모두 찜"이라는 뜻이다. `isMainStop`, `mainStops`, `isPlanB`를 쓴다.
- **문구**: 아래 문구를 글자 그대로 쓴다.
  - ⋯ 메뉴: `옮기기` · `플랜B로` · `확정으로` · `한 번 더 넣기` · `비슷한 곳으로 바꾸기` · `일정에서 빼기` · `일정에 넣기` · `삭제`
  - 꼬리표: `↩ 복귀` · `↩ 다시`
  - 플랜B: `들르면 +N분`(60분 이상은 `들르면 +1시간 40분`)
  - 순서 편집: `순서 편집` / `완료`
  - 추가 패널: `＋ 장소 추가` · `＋ 넣기` · `＋ 한 번 더` · `↩ {이름}(으)로 돌아오기`
  - 담을 곳 바: `담을 곳` · `＋ Day N` · `＋ 보관함` · `✓ Day N에 있음` · `✓ 보관함에 있음`
  - 옮기기 시트: `여기로` · `이 날 첫 장소로` · `보관함으로 빼기`
- **테스트**: `npm test`(= `vitest run`)로 돌린다. 테스트 파일은 `src/**/*.test.ts`에 둔다.
- **태스크 끝**: `npx tsc --noEmit`이 통과해야 한다(중간 커밋도 빌드할 수 있는 상태).
- **커밋**: `feat/day-planning-redesign`에 한다. 메시지 끝에 `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`를 단다.

## Review Focus

1. **옛 데이터**: 보관함 줄이 없는 정류장, 보관함 줄의 `isHold`, 일정 기간 밖 날의 정류장이 말없이 사라지면 안 된다.
   - 테스트: T2 `removeStop`, `resetDaysTo` · T3 `daysToShow` · T5 `autoDistributePlaces`
2. **같은 이름의 다른 지점**(300m 떨어짐): 중복 검사, 메모 공유, 삭제, 핀 합치기에서 같은 곳으로 묶으면 안 된다.
   - 테스트: T1, T2, T4
3. **메모 HTML**: 다른 참여자가 쓴 메모의 HTML이 지도 정보창에서 실행되면 안 된다.
   - 테스트: T14 `infoWindowHtml`
4. **"↩ 돌아오기" 두 번 누르기**: 빨리 두 번 눌러도 복귀 정류장은 하나만 생긴다.
   - 테스트: T4 `withReturnStop` 반복 적용
   - 훅은 `coursePlacesRef`의 최신 목록에 편집을 적용한다(T7 `editPlaces`).
5. **자정을 넘는 시간**: 시간표상 도착이 1440분 이상인 경우, 그리고 새벽까지 여는 곳의 영업시간 판단.
   - 테스트: T17 `hoursStatus`

---

## 파일 구조

| 파일 | 맡는 일 |
|---|---|
| `src/lib/places.ts` (새) | 같은 장소 판정, 줄 종류(정류장, 확정, 플랜B), 날별 줄, 담긴 곳(`whereIs`), 보여 줄 메모(`memoOf`) |
| `src/lib/placeEdits.ts` (새) | 목록을 받아 새 목록을 돌려주는 편집. 줄 만들기, 넣기, 빼기, 삭제, 메모 쓰기, 바꾸기, 자리 옮기기, 복귀 넣기 |
| `src/lib/dayPlan.ts` (새) | 하루치 줄의 번호, 플랜B 곁가지와 `+N분`, 반복 꼬리표, 복귀 대상, 핀 묶음, 시간 문구, 동선 최적화 |
| `src/lib/distribute.ts` (새) | 날짜별 자동 분배(`utils.ts`에서 옮김) |
| `src/lib/hours.ts` (새) | TMAP 영업시간 해석, 상태 문구, `isLikelyClosed`(`timeline.ts`에서 옮김) |
| `src/lib/tmapPoi.ts` (새, server-only) | TMAP POI 찾기와 상세 조회, 23시간 캐시, 10분 멈춤 |
| `src/lib/mapPins.ts` (새) | 지도 핀과 정보창 HTML, HTML 이스케이프 |
| `src/test/fixtures.ts`, `src/test/server-only-stub.ts`, `vitest.config.ts` (새) | 테스트 도구 |
| `src/components/course/OverflowMenu.tsx` (새) | ⋯ 메뉴. `CourseActions`에서 떼어 낸다 |
| `src/components/course/MoveSheet.tsx` (새) | 옮기기 시트 |
| `src/components/course/OrderEditList.tsx` (새) | 순서 편집 모드 |
| `src/components/course/DaySection.tsx` (새) | 하루 목록 배치: 확정 카드, 연결선, 플랜B 곁가지, 추가 패널 |
| `src/components/course/DayAddPanel.tsx` (새) | 일차 안 "＋ 장소 추가" 패널. `StoragePicker`를 대신한다 |
| `src/components/AddTargetBar.tsx`, `src/components/AddToTargetButton.tsx` (새) | 검색·AI 탭의 담을 곳 바와 결과 버튼 |
| `src/app/day-planning.css` (새) | 이번 화면의 스타일. 접두사는 `dp-` |
| 고침 | `types.ts`, `utils.ts`, `timeline.ts`, `placeOps.ts`, `useCourseSession.ts`, `useDirections.ts`, `CourseBuilder.tsx`, `PlaceCard.tsx`, `LegConnector.tsx`, `CourseActions.tsx`, `DayTabs.tsx`, `DayOfBanner.tsx`, `DashboardScreen.tsx`, `page.tsx`, `layout.tsx`, `SearchPanel.tsx`, `AIRecommendPanel.tsx`, `NaverMap.tsx`, `export/model.ts`, `export/routeMap.ts`, `export/excel.ts`, `RouteImageCard.tsx`, `ExportSection.tsx`, `s/[shareId]/page.tsx`, `s/[shareId]/opengraph-image.tsx`, `db.ts`, `api/place-info/route.ts`, `usePlaceInfo.ts`, `features.css` |
| 지움 | `src/components/course/StoragePicker.tsx`, `src/lib/useDragAndDrop.ts` |

**공용 테스트 픽스처** `src/test/fixtures.ts`:
```ts
export const at = (lng: number, lat: number) => ({ mapx: Math.round(lng * 1e7), mapy: Math.round(lat * 1e7) });
/** 기본 좌표는 at(127, 37.5)라서, 따로 주지 않으면 이름만으로 같은 장소가 갈린다. */
export function row(id: string, title: string, day = 0, extra: Partial<CoursePlace> = {}): CoursePlace;
// 나머지 필드: category '', address '', roadAddress '', link '', description '', order 0, memo '', reactions {}
```
거리 감각: 위도 0.00045도는 약 50m, 0.0027도는 약 300m, 0.009도는 약 1,000m다.

---

### Task 1: 테스트 도구와 같은 장소 판정 (`places.ts`)

**Files:**
- Create: `vitest.config.ts`, `src/test/server-only-stub.ts`, `src/test/fixtures.ts`, `src/lib/places.ts`, `src/lib/places.test.ts`
- Modify: `package.json`, `src/lib/types.ts`, `src/hooks/useCourseSession.ts`
- Commit with it: `docs/superpowers/` (설계 문서, 시안, 이 계획)

**Interfaces:**
- Produces:
```ts
// types.ts (useCourseSession.ts에서 옮기고, 거기서는 다시 내보낸다)
export type NewPlaceInput = Place & { day?: number; stayMinutes?: number | null };
// places.ts
export const SAME_PLACE_METERS = 100;
export type PlaceLike = Pick<Place, 'title' | 'mapx' | 'mapy'>;
export function normTitle(title: string): string;            // stripHtml → toLowerCase → 공백 제거
export function hasCoords(p: { mapx: number; mapy: number }): boolean; // 0이나 NaN이 아님
export function samePlace(a: PlaceLike, b: PlaceLike): boolean;      // §6.2
export function isStop(p: CoursePlace): boolean;       // (day ?? 0) > 0
export function isPlanB(p: CoursePlace): boolean;      // isStop && !!isHold
export function isMainStop(p: CoursePlace): boolean;   // isStop && !isHold
export function dayRows(places: CoursePlace[], day: number): CoursePlace[];   // 목록 순서 유지
export function mainStops(places: CoursePlace[], day: number): CoursePlace[];
export function mainStopsByDay(places: CoursePlace[]): Map<number, CoursePlace[]>; // 날 오름차순, 확정이 있는 날만
export function storageEntryOf(places: CoursePlace[], p: PlaceLike): CoursePlace | undefined;
export function whereIs(places: CoursePlace[], p: PlaceLike): { inStorage: boolean; days: number[] }; // 플랜B 포함, 중복 없이 오름차순
export function memoOf(places: CoursePlace[], p: CoursePlace): string;       // §6.6
```

- [ ] **Step 1: 테스트 도구 설치와 설정**

`npm i -D vitest`를 실행하고 `package.json`에 `"test": "vitest run"`을 넣는다.

`vitest.config.ts`는 `defineConfig`로 쓴다.
- alias 두 개:
  - `'@'` → `fileURLToPath(new URL('./src', import.meta.url))`
  - `'server-only'` → `./src/test/server-only-stub.ts`
- `test: { include: ['src/**/*.test.ts'], environment: 'node' }`

`server-only-stub.ts`의 내용은 `export {};` 한 줄이다. `fixtures.ts`는 위 계약대로 쓴다.

- [ ] **Step 2: 실패하는 테스트 작성** `src/lib/places.test.ts`

```ts
it('normTitle ignores tags, case and spaces', () => expect(normTitle('<b>Blue Bottle</b> 성수')).toBe('bluebottle성수'));
it('same name within 100m is one place', () => expect(samePlace(row('a','성수 베이글',0,at(127,37.5)), row('b','성수베이글',1,at(127,37.50045)))).toBe(true));
it('same name 300m apart are different branches', () => expect(samePlace(row('a','스타벅스',0,at(127,37.5)), row('b','스타벅스',0,at(127,37.5027)))).toBe(false));
it('missing coordinates compare names only', () => expect(samePlace(row('a','A',0,{mapx:0,mapy:0}), row('b','A',0,at(128,36)))).toBe(true));
it('different names at the same spot differ', () => expect(samePlace(row('a','A'), row('b','B'))).toBe(false));
it('memoOf: own, then storage, then first stop, else empty', () => {
  const s = row('s','A',0,{memo:'보관함'}), d1 = row('d1','A',1), d2 = row('d2','A',2,{memo:'둘째날'});
  expect(memoOf([s,d1,d2], d1)).toBe('보관함');
  expect(memoOf([row('s','A'), d1, d2], d1)).toBe('둘째날');
  expect(memoOf([d1], d1)).toBe('');
  expect(memoOf([s, {...d1, memo:'내 메모'}], {...d1, memo:'내 메모'})).toBe('내 메모');
});
it('whereIs counts Plan B, unique ascending days', () => {
  const list = [row('s','A'), row('x','A',3), row('y','A',1,{isHold:true}), row('z','A',1)];
  expect(whereIs(list, row('q','A'))).toEqual({ inStorage: true, days: [1, 3] });
});
it('mainStopsByDay skips Plan B and empty days', () => {
  const m = mainStopsByDay([row('a','A',2), row('b','B',1,{isHold:true}), row('c','C',1)]);
  expect([...m.keys()]).toEqual([1, 2]);
  expect(m.get(1)!.map((p) => p.id)).toEqual(['c']);
});
```

- [ ] **Step 3: 실패 확인**

Run: `npx vitest run src/lib/places.test.ts`
Expected: FAIL(모듈 없음)

- [ ] **Step 4: `places.ts` 구현과 `NewPlaceInput` 이동**

`samePlace`는 `normTitle`이 같아야 한다. 그리고 한쪽이라도 `!hasCoords`이면 참이고, 아니면 `placeDistanceMeters(a, b) <= SAME_PLACE_METERS`일 때 참이다.

`memoOf`의 순서는 이렇다.
1. 자기 메모가 `trim()` 뒤 비어 있지 않으면 그 값
2. `storageEntryOf`의 메모
3. 목록 순서상 처음 나오는 같은 장소 정류장의 메모
4. 셋 다 없으면 `''`

- [ ] **Step 5: 통과 확인**

Run: `npx vitest run src/lib/places.test.ts && npx tsc --noEmit`
Expected: PASS, 타입 오류 없음

- [ ] **Step 6: 커밋**

```bash
git add package.json package-lock.json vitest.config.ts src/test src/lib/places.ts src/lib/places.test.ts src/lib/types.ts src/hooks/useCourseSession.ts docs/superpowers
git commit -m "test: add vitest and same-place helpers; add redesign spec and plan"
```

---

### Task 2: 넣기 · 빼기 · 삭제 · 메모 규칙 (`placeEdits.ts` 1부)

**Files:**
- Create: `src/lib/placeEdits.ts`, `src/lib/placeEdits.test.ts`

**Interfaces:**
- Consumes: T1의 `places.ts` 전부, `NewPlaceInput`
- Produces:
```ts
/** 새 줄. id = crypto.randomUUID(), title = stripHtml, isHold false, memo '', reactions {},
 *  방문 기록·사진·cost는 비움. stayMinutes는 day > 0이면 source.stayMinutes ?? null, day 0이면 null. */
export function makeRow(source: NewPlaceInput | CoursePlace, day: number, addedBy?: string): CoursePlace;
/** row(같은 id가 있으면 빼고)를 day의 beforeId 앞에 넣는다.
 *  beforeId가 없으면 그날 마지막 줄 뒤에, 그날 줄이 없으면 맨 끝에 넣고, 날 기준으로 안정 정렬한다. §9.3 */
export function placeAt(list: CoursePlace[], row: CoursePlace, day: number, beforeId: string | null): CoursePlace[];
export interface AddOutcome { next: CoursePlace[]; added: CoursePlace[]; skipped: number }
export function addPlacesTo(places: CoursePlace[], inputs: NewPlaceInput[], opts: { day: number; allowRepeat?: boolean }, addedBy?: string): AddOutcome; // §6.4
export function removeStop(places: CoursePlace[], id: string): CoursePlace[];               // §6.5
export function removeStorageEntries(places: CoursePlace[], ids: string[]): CoursePlace[];  // 보관함 줄과 같은 장소의 모든 정류장
export function resetDaysTo(places: CoursePlace[], scope: 'all' | number): CoursePlace[];   // 범위 안 정류장마다 removeStop
export function setMemo(places: CoursePlace[], id: string, memo: string): CoursePlace[];    // 같은 장소의 모든 줄
export function replaceWith(places: CoursePlace[], id: string, input: NewPlaceInput, addedBy?: string): CoursePlace[]; // §6.4 마지막 항목
```

- [ ] **Step 1: 실패하는 테스트 작성** `src/lib/placeEdits.test.ts`

```ts
it('makeRow copies place fields only', () => {
  const src = row('s','<b>A</b>',0,{memo:'m', isHold:true, visitedAt:'x', rating:5, reactions:{u:'❤️'}, stayMinutes:90});
  const r = makeRow(src, 2, '민');
  expect(r).toMatchObject({ title:'A', day:2, isHold:false, memo:'', reactions:{}, visitedAt:null, rating:null, stayMinutes:90, addedBy:'민' });
  expect(r.id).not.toBe('s');
  expect(makeRow(src, 0).stayMinutes).toBeNull();
});
it('adding to a day appends a stop and ensures a storage entry', () => {
  const { next, added } = addPlacesTo([row('d','B',2)], [row('n','A')], { day: 2 });
  expect(added).toHaveLength(1);
  expect(next.filter((p) => p.day === 2).map((p) => p.title)).toEqual(['B','A']);
  expect(next.some((p) => (p.day ?? 0) === 0 && p.title === 'A')).toBe(true);
});
it('skips a place already on that day, Plan B included, unless allowRepeat', () => {
  const list = [row('s','A'), row('h','A',1,{isHold:true})];
  expect(addPlacesTo(list, [row('n','A')], { day: 1 }).skipped).toBe(1);
  expect(addPlacesTo(list, [row('n','A')], { day: 1, allowRepeat: true }).added).toHaveLength(1);
});
it('storage add skips duplicates, keeps far branches', () => {
  const list = [row('s','스타벅스',0,at(127,37.5))];
  expect(addPlacesTo(list, [row('n','스타벅스',0,at(127,37.5))], { day: 0 }).skipped).toBe(1);
  expect(addPlacesTo(list, [row('n','스타벅스',0,at(127,37.5027))], { day: 0 }).added).toHaveLength(1);
});
it('removeStop deletes the stop and keeps its memo in storage', () => {
  const next = removeStop([row('s','A'), row('d','A',1,{memo:'창가'})], 'd');
  expect(next).toHaveLength(1);
  expect(next[0]).toMatchObject({ id:'s', memo:'창가' });
});
it('removeStop turns a legacy orphan stop into a storage entry', () => {
  expect(removeStop([row('d','A',1,{isHold:true})], 'd')[0]).toMatchObject({ id:'d', day:0, isHold:false });
});
it('removeStorageEntries removes same-place stops, not far branches', () => {
  const list = [row('s','스타벅스',0,at(127,37.5)), row('d','스타벅스',1,at(127,37.5)), row('f','스타벅스',2,at(127,37.5027))];
  expect(removeStorageEntries(list, ['s']).map((p) => p.id)).toEqual(['f']);
});
it('resetDaysTo leaves one storage entry for two orphan copies', () => {
  const next = resetDaysTo([row('a','A',2), row('b','A',2,{isHold:true}), row('c','C',1)], 2);
  expect(next.map((p) => [p.id, p.day])).toEqual([['a',0],['c',1]]);
});
it('setMemo writes every same-place row only', () => {
  const list = [row('s','A',0,at(127,37.5)), row('d','A',3,at(127,37.5)), row('f','A',1,at(127,37.5027))];
  expect(setMemo(list, 'd', '예약').map((p) => p.memo)).toEqual(['예약','예약','']);
});
it('replaceWith keeps a stop’s day, slot and Plan B flag and adds storage', () => {
  const list = [row('a','A',1), row('b','B',1,{isHold:true}), row('c','C',1)];
  const next = replaceWith(list, 'b', row('n','N'));
  expect(next.filter((p) => p.day === 1).map((p) => p.title)).toEqual(['A','N','C']);
  expect(next.find((p) => p.title === 'N' && p.day === 1)!.isHold).toBe(true);
  expect(next.some((p) => p.title === 'N' && (p.day ?? 0) === 0)).toBe(true);
});
it('placeAt inserts before an id, or at the end of the day', () => {
  const list = [row('a','A',1), row('b','B',1), row('c','C',2)];
  expect(placeAt(list, row('x','X'), 1, 'b').map((p) => p.id)).toEqual(['a','x','b','c']);
  expect(placeAt(list, row('x','X'), 1, null).map((p) => p.id)).toEqual(['a','b','x','c']);
  expect(placeAt(list, row('x','X'), 3, null).map((p) => p.id)).toEqual(['a','b','c','x']);
});
```

- [ ] **Step 2: 실패 확인**

Run: `npx vitest run src/lib/placeEdits.test.ts`
Expected: FAIL

- [ ] **Step 3: 구현**

규칙은 §6.4와 §6.5 그대로다. 세부는 다음과 같다.

- **`addPlacesTo`**
  - 입력을 하나씩 처리하고, 앞에서 넣은 결과를 다음 입력의 중복 검사에 반영한다.
  - Day N에 넣을 때 보관함에 같은 장소가 없으면 보관함 줄을 목록 끝에 함께 만든다.
  - `added`에는 목표 날의 새 줄만 담는다.
- **`removeStop`**: 보관함 줄이 있고 그 메모가 비었고 지우는 정류장에 메모가 있으면, 메모를 보관함 줄로 옮긴 뒤 정류장을 지운다.
- **`replaceWith`**
  - 정류장을 바꿀 때: 새 줄(`makeRow` + 옛 `isHold`)을 같은 자리에 둔다. 보관함에 새 장소가 없으면 보관함 줄을 끝에 붙인다.
  - 보관함 줄을 바꿀 때: 보관함에 새 장소가 이미 있으면 옛 줄만 지운다. 없으면 그 자리에서 바꾼다.

- [ ] **Step 4: 통과 확인**

Run: `npx vitest run src/lib/placeEdits.test.ts && npx tsc --noEmit`
Expected: PASS

- [ ] **Step 5: 커밋**

```bash
git add src/lib/placeEdits.ts src/lib/placeEdits.test.ts
git commit -m "feat: add place list rules for adding, removing, memos and replacing"
```

---

### Task 3: 자리 옮기기 (`placeEdits.ts` 2부)

**Files:**
- Modify: `src/lib/placeEdits.ts`, `src/lib/placeEdits.test.ts`

**Interfaces:**
- Consumes: T2의 `placeAt`, `makeRow`
- Produces:
```ts
export function moveRowTo(places: CoursePlace[], rowId: string, day: number, beforeId: string | null): CoursePlace[]; // isHold 유지
export function insertCopyAt(places: CoursePlace[], source: CoursePlace, day: number, beforeId: string | null, addedBy?: string): { next: CoursePlace[]; stop: CoursePlace }; // 새 확정 정류장 + 보관함 보장
export function withDayOrder(places: CoursePlace[], day: number, ordered: CoursePlace[]): CoursePlace[]; // 그날 줄이 있던 자리에 ordered 순서로
export function sheetSlots(rows: CoursePlace[], movingId: string | null): (string | null)[]; // "여기로" 자리의 beforeId 목록
export function stepRow(places: CoursePlace[], rowId: string, delta: -1 | 1, opts: { crossDays: boolean; lastDay: number }): CoursePlace[]; // 못 움직이면 같은 배열을 돌려준다
export function canStep(places: CoursePlace[], rowId: string, delta: -1 | 1, opts: { crossDays: boolean; lastDay: number }): boolean;
export function daysToShow(places: CoursePlace[], dayCount: number): number[]; // 1..max(dayCount, 정류장의 가장 큰 날)
export function positionInDay(places: CoursePlace[], rowId: string): number;   // 그날 줄 안에서 몇 번째인지(1부터)
```

- [ ] **Step 1: 실패하는 테스트 추가**

```ts
const day1 = [row('a','A',1), row('b','B',1), row('c','C',1)];
it('sheetSlots hides the moving row’s own slots', () => {
  expect(sheetSlots(day1, 'b')).toEqual(['a', null]);
  expect(sheetSlots(day1, 'c')).toEqual(['a', 'b']);
  expect(sheetSlots(day1, 'a')).toEqual(['c', null]);
  expect(sheetSlots(day1, null)).toEqual(['a','b','c', null]);
  expect(sheetSlots([], null)).toEqual([null]);
});
it('moveRowTo keeps Plan B and lands before the target', () => {
  const list = [...day1, row('p','P',2,{isHold:true}), row('d','D',2)];
  const next = moveRowTo(list, 'p', 1, 'b');
  expect(next.filter((x) => x.day === 1).map((x) => x.id)).toEqual(['a','p','b','c']);
  expect(next.find((x) => x.id === 'p')!.isHold).toBe(true);
});
it('insertCopyAt makes a new main stop', () => {
  const { next, stop } = insertCopyAt([row('s','S',0,{isHold:true}), ...day1], row('s','S',0,{isHold:true}), 1, null);
  expect(stop).toMatchObject({ day: 1, isHold: false });
  expect(next.filter((x) => x.day === 1).at(-1)!.id).toBe(stop.id);
});
it('stepRow crosses day borders only in the all tab', () => {
  const list = [row('a','A',1), row('b','B',2), row('c','C',2)];
  expect(stepRow(list, 'b', -1, { crossDays: true, lastDay: 3 }).find((x) => x.id === 'b')!.day).toBe(1);
  expect(stepRow(list, 'b', -1, { crossDays: false, lastDay: 3 })).toBe(list);
  const down = stepRow(list, 'c', 1, { crossDays: true, lastDay: 3 });
  expect(down.find((x) => x.id === 'c')!.day).toBe(3);
  expect(canStep(list, 'a', -1, { crossDays: true, lastDay: 3 })).toBe(false);
});
it('daysToShow keeps out-of-range days visible', () => {
  expect(daysToShow([row('x','X',4)], 2)).toEqual([1,2,3,4]);
  expect(daysToShow([], 2)).toEqual([1,2]);
});
it('withDayOrder reorders one day in place', () => {
  const list = [row('s','S'), ...day1];
  expect(withDayOrder(list, 1, [day1[2], day1[0], day1[1]]).map((x) => x.id)).toEqual(['s','c','a','b']);
});
```

- [ ] **Step 2: 실패 확인**

Run: `npx vitest run src/lib/placeEdits.test.ts`
Expected: FAIL

- [ ] **Step 3: 구현**

- **`sheetSlots`**: 슬롯은 그날 각 줄 앞의 자리와 맨 끝 자리(`null`)다. 옮기는 줄이 그날에 있으면, 그 줄 바로 앞의 자리와 바로 뒤의 자리(다음 줄 앞, 또는 맨 끝)를 뺀다.
- **`stepRow`**
  - 같은 날 안에서는 이웃 줄과 자리를 바꾼다.
  - `crossDays`이면 날 경계에서 날을 넘긴다. 첫 줄의 ▲는 `placeAt(prevDay, null)`로 앞날 끝에 간다. 끝 줄의 ▼는 다음 날 첫 줄 앞에 가고, 다음 날이 비어 있으면 `placeAt(nextDay, null)`이다.
  - 넘길 날은 1 이상, `lastDay` 이하일 때만 있다.

- [ ] **Step 4: 통과 확인**

Run: `npx vitest run src/lib/placeEdits.test.ts && npx tsc --noEmit`
Expected: PASS

- [ ] **Step 5: 커밋**

```bash
git add src/lib/placeEdits.ts src/lib/placeEdits.test.ts
git commit -m "feat: add slot, step and move helpers for the move sheet and order editing"
```

---

### Task 4: 하루 계산 (`dayPlan.ts`)과 복귀 넣기

**Files:**
- Create: `src/lib/dayPlan.ts`, `src/lib/dayPlan.test.ts`, `src/lib/utils.test.ts`
- Modify: `src/lib/timeline.ts`(`roundUp5` 내보내기), `src/lib/utils.ts`(`josaRo`), `src/lib/placeEdits.ts`, `src/lib/placeEdits.test.ts`

**Interfaces:**
- Consumes: `places.ts`, `estimateTravelMs`, `placeDistanceMeters`, `stayMinutesOf`, `formatClock`, `formatDuration`, `TimelineEntry`
- Produces:
```ts
// dayPlan.ts — rows는 언제나 한 날의 줄(목록 순서)
export function mainStopNumbers(rows: CoursePlace[]): Map<string, number>;
export interface PlanBDetour { afterId: string | null; beforeId: string | null; extraMinutes: number | null }
export function planBDetours(rows: CoursePlace[], mode: TransitMode): Map<string, PlanBDetour>; // §7.2, §7.3
export type RepeatTag = '복귀' | '다시';
export function repeatTags(rows: CoursePlace[]): Map<string, RepeatTag>;  // §8, 확정만
export function returnTarget(rows: CoursePlace[]): CoursePlace | null;    // 확정 2곳 이상이고 마지막 ≠ 첫 → 첫 확정
export interface DayPin { place: CoursePlace; ids: string[]; label: string; planB: boolean }
export function dayPins(rows: CoursePlace[]): DayPin[];                   // §8 핀 합치기
export function stopTimeLabel(entry: TimelineEntry, isFirst: boolean, isLast: boolean): string;
export function detourLabel(minutes: number): string;                     // '들르면 +25분' / '들르면 +1시간 40분'
// placeEdits.ts
export function withReturnStop(places: CoursePlace[], day: number, addedBy?: string): { next: CoursePlace[]; stop: CoursePlace | null };
// utils.ts
export function josaRo(word: string): string; // '호텔'→'호텔로', '서울숲'→'서울숲으로', '서울'→'서울로', 'ABC'→'ABC(으)로'
// timeline.ts
export function roundUp5(minutes: number): number; // 지금 함수를 내보내기만 한다
```

- [ ] **Step 1: 실패하는 테스트 작성**

```ts
// dayPlan.test.ts
const P = row('p','P',1,{...at(127,37.5), stayMinutes:60});
const N = row('n','N',1,{...at(127,37.509), stayMinutes:60});
const B = (stay: number) => row('b','B',1,{...at(127,37.5045), isHold:true, stayMinutes:stay});
it('detour between P and N, walking', () => {
  expect(planBDetours([P, B(30), N], 'walking').get('b')).toEqual({ afterId:'p', beforeId:'n', extraMinutes:30 });
  expect(planBDetours([P, B(0), N], 'walking').get('b')!.extraMinutes).toBe(5);
});
it('detour with only one side, or none', () => {
  expect(planBDetours([P, B(30)], 'walking').get('b')).toEqual({ afterId:'p', beforeId:null, extraMinutes:40 });
  expect(planBDetours([B(30), N], 'walking').get('b')).toEqual({ afterId:null, beforeId:'n', extraMinutes:40 });
  expect(planBDetours([B(30)], 'walking').get('b')).toEqual({ afterId:null, beforeId:null, extraMinutes:null });
});
it('two Plan Bs in one gap are computed separately', () => {
  const b2 = { ...B(30), id: 'b2' };
  const m = planBDetours([P, B(30), b2, N], 'walking');
  expect(m.get('b2')).toEqual({ afterId:'p', beforeId:'n', extraMinutes:30 });
});
it('numbers skip Plan B', () => expect([...mainStopNumbers([P, B(0), N])]).toEqual([['p',1],['n',2]]));
it('repeat tags', () => {
  const H = (id: string) => row(id,'호텔',1);
  expect([...repeatTags([H('h1'), row('a','A',1), H('h2')])]).toEqual([['h2','복귀']]);
  expect([...repeatTags([H('h1'), row('a','A',1), H('h2'), row('c','C',1)])]).toEqual([['h2','다시']]);
  expect(repeatTags([H('h1'), row('h2','호텔',1,{isHold:true})]).size).toBe(0);
});
it('returnTarget', () => {
  expect(returnTarget([row('h','H',1), row('a','A',1)])!.id).toBe('h');
  expect(returnTarget([row('h','H',1), row('a','A',1), row('h2','H',1)])).toBeNull();
  expect(returnTarget([row('h','H',1), row('a','A',1,{isHold:true})])).toBeNull();
});
it('dayPins merges repeats and hides a Plan B pin on a main stop', () => {
  const pins = dayPins([row('h1','H',1), row('a','A',1), row('x','A',1,{isHold:true}), row('b','B',1,{isHold:true}), row('h2','H',1)]);
  expect(pins.map((p) => [p.label, p.ids, p.planB])).toEqual([['1·3',['h1','h2'],false],['2',['a'],false],['B',['b'],true]]);
});
it('stopTimeLabel', () => {
  const e = (arrival: number, stay: number) => ({ arrival, departure: arrival + stay, stay, overEnd: false });
  expect(stopTimeLabel(e(780, 60), false, false)).toBe('13:00–14:00');
  expect(stopTimeLabel(e(600, 0), true, false)).toBe('10:00 출발');
  expect(stopTimeLabel(e(1290, 0), false, true)).toBe('21:30 도착');
  expect(stopTimeLabel(e(900, 0), false, false)).toBe('15:00 들르기');
  expect(stopTimeLabel(e(900, 0), true, true)).toBe('15:00 들르기');
});
it('detourLabel', () => {
  expect(detourLabel(25)).toBe('들르면 +25분');
  expect(detourLabel(100)).toBe('들르면 +1시간 40분');
});
// placeEdits.test.ts
it('withReturnStop adds one 0-minute return stop even when tapped twice', () => {
  const list = [row('h','H',1,{stayMinutes:null}), row('a','A',1)];
  const once = withReturnStop(list, 1);
  expect(once.stop).toMatchObject({ title:'H', day:1, stayMinutes:0, isHold:false });
  const twice = withReturnStop(once.next, 1);
  expect(twice.stop).toBeNull();
  expect(twice.next).toBe(once.next);
});
// utils.test.ts
it('josaRo', () => {
  expect(['성수 스테이 호텔','서울숲','서울','ABC'].map(josaRo)).toEqual(['성수 스테이 호텔로','서울숲으로','서울로','ABC(으)로']);
});
```

- [ ] **Step 2: 실패 확인**

Run: `npx vitest run src/lib`
Expected: FAIL

- [ ] **Step 3: 구현**

**`planBDetours`**
- 이동 시간: `t(a,b) = estimateTravelMs(placeDistanceMeters(a,b), mode) / 60000`이다. 두 장소 중 하나라도 `!hasCoords`이면 0으로 친다.
- 머무는 시간은 `stayMinutesOf(B)`다.
- 원래 값은 §7.3 공식으로 구한다.
- 결과는 `roundUp5(Math.round(raw))`다. 먼저 분 단위로 반올림해서 부동소수 오차로 5분이 더 붙지 않게 한다. `roundUp5`에 이미 최솟값 5가 들어 있다.

**`dayPins`**
- 확정 핀: 확정 정류장을 처음 나온 순서대로 `samePlace`끼리 묶고, 번호를 `·`로 잇는다.
- 플랜B 핀:
  - 그날 확정 정류장 가운데 같은 장소가 있는 플랜B는 핀을 만들지 않는다.
  - 나머지 플랜B는 같은 장소끼리 묶어 라벨 `B`로 만든다.
  - 확정 핀 다음에 놓는다.

**`stopTimeLabel`**
- 머무는 시간이 0보다 크면 `formatClock(arrival)–formatClock(departure)`(en dash `–`)를 쓴다.
- 0이면 다음과 같다.
  - 처음이자 마지막: `들르기`
  - 처음: `출발`
  - 마지막: `도착`
  - 그 밖: `들르기`

**`detourLabel`**은 `` `들르면 +${formatDuration(minutes * 60000)}` ``이다.

**`josaRo`**
- 마지막 글자가 한글 음절이면 받침(`(code - 0xAC00) % 28`)을 본다. 받침이 없거나 ㄹ(8)이면 `로`, 그 밖에는 `으로`를 붙인다.
- 한글이 아니면 `(으)로`를 붙인다.

**`withReturnStop`**
- `returnTarget(dayRows(places, day))`이 없으면 `{ next: places, stop: null }`이다. 이때 같은 배열을 돌려준다.
- 대상이 있으면 `makeRow(target, day, addedBy)`에 `stayMinutes: 0`을 주고 `placeAt(…, day, null)`로 넣는다.

- [ ] **Step 4: 통과 확인**

Run: `npx vitest run src/lib && npx tsc --noEmit`
Expected: PASS

- [ ] **Step 5: 커밋**

```bash
git add src/lib/dayPlan.ts src/lib/dayPlan.test.ts src/lib/utils.ts src/lib/utils.test.ts src/lib/timeline.ts src/lib/placeEdits.ts src/lib/placeEdits.test.ts
git commit -m "feat: add day plan math: numbers, Plan B detours, repeat tags, merged pins"
```

---

### Task 5: 동선 최적화와 날짜별 자동 분배

**Files:**
- Create: `src/lib/distribute.ts`, `src/lib/distribute.test.ts`
- Modify: `src/lib/dayPlan.ts`, `src/lib/dayPlan.test.ts`, `src/lib/utils.ts`(`autoDistributePlaces` 지우기), `src/components/CourseBuilder.tsx`(`optimizeDay`, 두 메뉴의 표시 조건)

**Interfaces:**
- Consumes: `optimizeRouteTSP`, `placeDistanceMeters`, `makeRow`, `places.ts`
- Produces:
```ts
// dayPlan.ts
export function optimizeDayStops(rows: CoursePlace[]): CoursePlace[]; // §7.5. 확정 2곳 이하이면 rows를 그대로 돌려준다
// distribute.ts
export function autoDistributePlaces(places: CoursePlace[], dayCount: number, addedBy?: string): CoursePlace[];
export function hasUndistributed(places: CoursePlace[]): boolean; // 어느 날에도 없는 보관함 장소가 있나(isHold 무시)
```

- [ ] **Step 1: 실패하는 테스트 작성**

```ts
// dayPlan.test.ts
const H1 = row('h1','H',1,at(127,37.5)), H2 = row('h2','H',1,at(127,37.5));
const near = row('n','Near',1,at(127,37.501)), far = row('f','Far',1,at(127,37.52));
it('keeps first and return stops fixed', () => {
  expect(optimizeDayStops([H1, far, near, H2]).map((p) => p.id)).toEqual(['h1','n','f','h2']);
});
it('reinserts Plan B after its nearest main stop, keeping their order', () => {
  const b1 = row('b1','B1',1,{...at(127,37.5201), isHold:true}), b2 = row('b2','B2',1,{...at(127,37.5202), isHold:true});
  expect(optimizeDayStops([H1, b1, far, b2, near, H2]).map((p) => p.id)).toEqual(['h1','n','f','b1','b2','h2']);
});
it('leaves two or fewer main stops alone', () => {
  const rows = [far, row('b','B',1,{isHold:true}), near];
  expect(optimizeDayStops(rows)).toBe(rows);
});
// distribute.test.ts
it('distributes only unplaced storage, ignoring isHold, as clean copies', () => {
  const list = [row('a','A',0,{...at(127,37.5), isHold:true, memo:'m'}), row('b','B',0,at(127.1,37.6)), row('c','C',0,at(127,37.5)), row('c1','C',1,at(127,37.5))];
  const next = autoDistributePlaces(list, 2);
  const stops = next.filter((p) => (p.day ?? 0) > 0 && p.id !== 'c1');
  expect(stops.map((p) => p.title).sort()).toEqual(['A','B']);
  stops.forEach((s) => expect(s).toMatchObject({ isHold:false, memo:'', reactions:{} }));
  expect(next.filter((p) => (p.day ?? 0) === 0)).toHaveLength(3);
});
it('keeps stops on days beyond dayCount', () => {
  const next = autoDistributePlaces([row('s','S'), row('x','X',4)], 2);
  expect(next.some((p) => p.id === 'x' && p.day === 4)).toBe(true);
});
it('hasUndistributed', () => {
  expect(hasUndistributed([row('s','A'), row('d','A',1)])).toBe(false);
  expect(hasUndistributed([row('s','A',0,{isHold:true})])).toBe(true);
});
```

- [ ] **Step 2: 실패 확인**

Run: `npx vitest run src/lib`
Expected: FAIL

- [ ] **Step 3: 구현**

**`optimizeDayStops`**
1. 확정 정류장을 꺼낸다. 마지막이 첫 정류장과 같은 장소이고 확정이 3곳 이상이면 마지막을 따로 뗀다.
2. `optimizeRouteTSP([first, ...middle], 0)`을 돌리고, 뗀 마지막을 다시 붙인다.
3. 플랜B를 원래 순서대로 다시 끼운다. 기준은 가장 가까운 확정 정류장이다.
   - 거리가 같으면 앞쪽 정류장을 고른다.
   - 고른 정류장이 뗀 복귀 정류장이면 그 앞에 끼운다. 그 밖에는 그 정류장과 앞서 거기 붙은 플랜B들 뒤에 끼운다.
4. `order`는 건드리지 않는다. 지금 `optimizeRouteTSP`가 `order`를 다시 매기는 것은 괜찮다. `applyPlaces`가 정규화한다.

**`autoDistributePlaces`**
- 지금의 K-Means 코드를 옮긴다. 바뀌는 점은 다음과 같다.
  - 나눌 대상은 `whereIs(...).days`가 빈 보관함 줄이다(`isHold`는 보지 않는다).
  - 복사본은 `makeRow(entry, d, addedBy)`로 만든다.
  - 날마다 `optimizeDayStops`를 돌린다.
- 결과 목록의 순서: 1..dayCount의 날별 줄 → dayCount를 넘는 날의 정류장(원래 순서) → 보관함 줄 전부.

**호출하는 쪽**
- `CourseBuilder`의 `optimizeDay`는 `withDayOrder(places, day, optimizeDayStops(dayRows(places, day)))`를 쓴다.
- "🪄 동선 최적화" 메뉴는 그날 확정이 3곳 이상일 때만 보인다.
- "🤖 날짜별 자동 분배" 메뉴는 `hasUndistributed`일 때만 보인다.

- [ ] **Step 4: 통과 확인**

Run: `npx vitest run src/lib && npx tsc --noEmit`
Expected: PASS

- [ ] **Step 5: 커밋**

```bash
git add src/lib/dayPlan.ts src/lib/dayPlan.test.ts src/lib/distribute.ts src/lib/distribute.test.ts src/lib/utils.ts src/components/CourseBuilder.tsx
git commit -m "feat: optimize around return and Plan B stops; distribute only unplaced places"
```

---

### Task 6: 계산에서 플랜B 빼기

**Files:**
- Create: `src/lib/placeOps.test.ts`
- Modify: `src/lib/placeOps.ts`, `src/hooks/useDirections.ts`, `src/components/CourseBuilder.tsx`, `src/components/course/DayTabs.tsx`, `src/components/course/DayOfBanner.tsx`, `src/app/page.tsx`, `src/components/DashboardScreen.tsx`

**Interfaces:**
- Consumes: `isMainStop`, `mainStops`, `mainStopsByDay`, `mainStopNumbers`
- Produces: `routeKey`는 확정 정류장만 본다. 시그니처는 그대로다.

- [ ] **Step 1: 실패하는 테스트 작성** `src/lib/placeOps.test.ts`

```ts
it('routeKey ignores storage and Plan B', () => {
  const base = [row('s','S'), row('a','A',1), row('b','B',1,{isHold:true}), row('c','C',1)];
  expect(routeKey(base)).toBe('a:1|c:1');
  expect(routeKey([base[0], base[2], base[1], base[3]])).toBe('a:1|c:1');               // Plan B만 옮김
  expect(routeKey(base.map((p) => (p.id === 'b' ? { ...p, isHold: false } : p)))).toBe('a:1|b:1|c:1'); // 확정으로
});
```

- [ ] **Step 2: 실패 확인**

Run: `npx vitest run src/lib/placeOps.test.ts`
Expected: FAIL. 지금 키는 `a:1|b:1|c:1`이다.

- [ ] **Step 3: 구현**

| 파일 | 바꿀 것 |
|---|---|
| `placeOps.ts` | `routeKey`는 `list.filter(isMainStop)`에서 만든다 |
| `useDirections.ts` | `groupByDay`를 `mainStopsByDay`로 바꾼다. 도보·대중교통에서 `placeDistanceMeters < 1`인 구간은 요청하지 않고 `{ distance: 0, duration: 0, estimated: false, fromId }` 다리로 채운다 |
| `CourseBuilder.tsx` | `timelines`는 날마다 `mainStops`를 넣는다. `timeWindow`, `routeTotals`의 범위는 확정만 센다. `canCreateRoute`는 `[...mainStopsByDay(places).values()].some((l) => l.length >= 2)`이다. `showModes`도 같은 조건이다. 번호는 `mainStopNumbers`로 매긴다. `LegConnector`는 확정 → 다음 확정 사이에만 그린다 |
| `DayTabs.tsx` | 날 탭의 수는 `mainStops(places, d).length`로 센다. 보관함 수는 그대로다 |
| `DayOfBanner.tsx` | 방문 수와 다음 장소는 그날 확정 정류장 기준으로 구한다 |
| `page.tsx` | `handleCreateRoute`의 조건을 `canCreateRoute`와 같게 한다. 안내 문구는 `'경로를 만들려면 하루에 확정 장소가 2곳 이상 필요해요.'`다. 코스 탭 배지는 확정 정류장 수다 |
| `DashboardScreen.tsx` | 216행의 `dayPlaces` 계산은 확정만 센다 |

- [ ] **Step 4: 통과 확인**

Run: `npm test && npx tsc --noEmit`
Expected: PASS

- [ ] **Step 5: 커밋**

```bash
git add src/lib/placeOps.ts src/lib/placeOps.test.ts src/hooks/useDirections.ts src/components src/app/page.tsx
git commit -m "feat: leave Plan B stops out of routes, timelines, counts and numbering"
```

---

### Task 7: 규칙을 훅과 지금 화면에 연결

**Files:**
- Modify: `src/hooks/useCourseSession.ts`, `src/app/page.tsx`, `src/components/CourseBuilder.tsx`, `src/components/SearchPanel.tsx`, `src/components/course/PlaceCard.tsx`

**Interfaces:**
- Consumes: `addPlacesTo`, `replaceWith`, `setMemo`, `removeStop`, `removeStorageEntries`, `resetDaysTo`, `whereIs`, `memoOf`
- Produces(훅이 돌려주는 값과 `CourseBuilder` props):
```ts
addPlaces(inputs: NewPlaceInput[], options?: { day?: number; silent?: boolean; allowRepeat?: boolean }): number;
replacePlace(id: string, input: NewPlaceInput): void;           // replaceWith
updateMemo(id: string, memo: string): void;                     // setMemo
/** 최신 목록(coursePlacesRef)에 편집을 적용한다. 같은 배열을 돌려주면 아무것도 하지 않는다. */
editPlaces(edit: (list: CoursePlace[], addedBy: string) => CoursePlace[]): void;
// CourseBuilder props에 더한다: onEditPlaces, onUpdateMemo, onAddPlaces
```

- [ ] **Step 1: 훅 고치기**

**`addPlaces`**는 `addPlacesTo(coursePlacesRef.current, inputs, { day, allowRepeat }, nickname)`를 쓴다. `day`는 `options.day ?? inputs[0]?.day ?? 0`이다. 안내 문구는 다음과 같다.

| 경우 | 문구 |
|---|---|
| 모두 건너뜀 | `'이미 Day N에 있어요'` / `'이미 보관함에 있어요'` |
| 하나 넣음 | `'"X" Day N에 넣었어요'` / `'"X" 보관함에 담았어요'` |
| 여럿 넣음 | `'n곳을 Day N에 넣었어요'` / `'n곳을 보관함에 담았어요'` |

`silent`이면 안내를 띄우지 않는다.

**`replacePlace`**와 **`updateMemo`**는 `editPlaces`를 거친다.

- [ ] **Step 2: `CourseBuilder` 고치기**

`places`에서 바로 계산하던 편집을 `onEditPlaces`로 바꾼다.

- **일정에서 빼기**: `removeStop`
- **보관함 삭제**: 일정에 있으면 `confirm` 뒤에 `removeStorageEntries`를 부른다. 문구는 `` `'${title}'은 ${days.map((d) => `Day ${d}`).join(', ')} 일정에도 있어요. 일정에서도 함께 뺄까요?` ``다.
- **선택 삭제**: 지금 확인 문구에 일정에 있는 장소가 있으면 `` ` 일정에 있는 ${n}곳도 함께 빠져요.` ``를 붙인다.
- **보관함으로 되돌리기**: `resetDaysTo`
- **동선 최적화와 자동 분배**: T5대로 연결한다.
- **보류/해제 버튼을 없앤다**(`toggleHoldSelected`와 버튼). "보류됨" 배지도 없앤다.
- **보관함 카드의 담긴 날**: `whereIs(places, p).days`로 구한다. `assignedDaysOf`와 `sameTitle`은 이것으로 대신하고 지운다.
- **보관함 정렬**: 같은 기준으로, 어느 날에도 없는 곳이 위로 오게 한다.

- [ ] **Step 3: 검색과 카드 고치기**

- `SearchPanel`의 "담음" 판단은 `whereIs(coursePlaces, item).inStorage`로 한다.
- `PlaceCard`는 메모를 props `memo`(=`memoOf`)로 받는다. 저장은 `onUpdateMemo(text)`로 한다.

- [ ] **Step 4: 확인**

Run: `npm test && npx tsc --noEmit && npm run lint`
Expected: PASS

- [ ] **Step 5: 커밋**

```bash
git add src/hooks/useCourseSession.ts src/app/page.tsx src/components
git commit -m "feat: route course edits through shared place rules; share memos across rows"
```

---

### Task 8: 카드 간소화와 ⋯ 메뉴

**Files:**
- Create: `src/components/course/OverflowMenu.tsx`, `src/app/day-planning.css`
- Modify: `src/components/course/CourseActions.tsx`, `src/components/course/PlaceCard.tsx`(다시 씀), `src/components/CourseBuilder.tsx`, `src/app/layout.tsx`(CSS import. 먼저 CSS 문서를 읽는다)

**Interfaces:**
- Consumes: `repeatTags`, `mainStopNumbers`, `planBDetours`, `stopTimeLabel`, `detourLabel`, `memoOf`, `whereIs`
- Produces:
```ts
// OverflowMenu.tsx (CourseActions의 cb-menu 마크업과 바깥 클릭 닫기를 그대로 옮긴다)
export interface MenuItem { key: string; label: string; danger?: boolean; onSelect: () => void }
export default function OverflowMenu(props: { items: MenuItem[]; label?: string /* 기본 '더보기' */ }): JSX.Element;
// PlaceCard.tsx
export type PlaceCardVariant = 'stop' | 'planB' | 'storage';
export interface PlaceCardProps {
  place: CoursePlace; variant: PlaceCardVariant;
  number?: number; repeatTag?: RepeatTag; timeLabel?: string; overEnd?: boolean;
  arrival?: number; departure?: number;          // T18 영업시간 판단용
  detourMinutes?: number | null;                 // planB
  dayDate?: string | null; isToday?: boolean;
  assignedDays?: number[];                       // storage
  memo: string; isConfirmed: boolean; dimmed?: boolean; justMoved?: boolean;
  selectable?: boolean; selected?: boolean; onToggleSelect?: () => void;
  menuItems: MenuItem[];
  onUpdate(fields: PlaceUpdatableFields): void; onUpdateMemo(memo: string): void;
  // 그 밖에 반응, 후기, 사진, 강조용 props는 지금 PlaceCard에 있는 그대로 둔다
}
```

- [ ] **Step 1: `OverflowMenu`를 떼어 내고 `CourseActions`가 쓰게 한다**

버튼은 40px 안팎으로 하고 `aria-label`을 단다.

- [ ] **Step 2: `PlaceCard`를 §9.1대로 다시 쓴다**

**접힌 상태**

| 카드 | 첫 줄 | 둘째 줄 | 그다음 |
|---|---|---|---|
| 확정 | 번호 배지(다녀오면 ✓) · 이름 · 시설 아이콘 · `↩ 복귀`/`↩ 다시` · `💖 모두 찜` · ⋯ | `🕐 {timeLabel}` + 머무는 시간 선택 + 영업 상태 | 메모 |
| 플랜B | 점선 `B` 배지 · 이름 · 시설 아이콘 · ⋯ | `detourLabel` + 영업 상태 | 메모 |
| 보관함 | 이름 · 시설 아이콘 · `Day 1·3` · `💖 모두 찜` · ⋯ | 주소 한 줄(말줄임) | 메모 · 반응 줄 |

- 확정 카드는 `overEnd`이면 둘째 줄에 경고색을 쓴다.
- 메모 줄은 `📝 …` 노란 줄로 두 줄까지 보이고, 넘치면 말줄임한다.
- 영업 상태는 이 태스크에서는 지금처럼 `isLikelyClosed`일 때 `⚠️ 휴무일일 수 있어요`만 보인다. T18에서 바꾼다.

**펼치기**: 카드에서 버튼, a, select, input, textarea, label 말고 아무 데나 누르면 펼쳐진다. 키보드로도 쓸 수 있게 이름을 `<button aria-expanded>`로 둔다.

**펼친 상태**에 들어가는 것은 다음과 같다.
- 정류장 주소
- `PlaceLinks`, 오늘이면 `NaverRouteLink`
- 플랜B면 머무는 시간 선택
- 메모 편집 칸. 안내 문구는 `같이 보는 사람 모두에게 보여요 · 같은 장소에 모두 적용`이고 blur할 때 저장한다.
- 정류장이면 `✓ 다녀왔어요`, `MemoryEditor`, `ReactionBar`

**없앨 것**: 분류 글자, 카드 안의 Day 선택, `메모·추억 ▼`, ▲▼, ✕, 이름을 눌러 후기를 여는 동작.

- [ ] **Step 3: `CourseBuilder`에서 카드 props와 ⋯ 메뉴를 만든다**

메뉴는 §9.2를 따른다. 이 태스크에서 만드는 항목은 다음과 같다.

| 카드 | 항목 |
|---|---|
| 확정 정류장 | `플랜B로` · `비슷한 곳으로 바꾸기` · `일정에서 빼기` |
| 플랜B | `확정으로` · `비슷한 곳으로 바꾸기` · `일정에서 빼기` |
| 보관함 | `비슷한 곳으로 바꾸기` · `삭제` |

- `플랜B로`와 `확정으로`는 `onUpdate({ isHold })`를 부른다. 경로가 초기화되면 지금 안내가 뜬다.
- 시트가 필요한 항목은 T9에서 더한다.

- [ ] **Step 4: 확인**

Run: `npx tsc --noEmit && npm run lint`
Expected: PASS

- [ ] **Step 5: 커밋**

```bash
git add src/components src/app/day-planning.css src/app/layout.tsx
git commit -m "feat: simplify place cards behind a ⋯ menu with memo line and Plan B badge"
```

---

### Task 9: 옮기기 시트

**Files:**
- Create: `src/components/course/MoveSheet.tsx`
- Modify: `src/components/CourseBuilder.tsx`, `src/app/day-planning.css`

**Interfaces:**
- Consumes: `sheetSlots`, `daysToShow`, `moveRowTo`, `insertCopyAt`, `positionInDay`, `whereIs`, `mainStopNumbers`
- Produces:
```ts
export type MoveSheetMode = 'move' | 'copy' | 'insert';
export interface MoveSheetProps {
  mode: MoveSheetMode; place: CoursePlace; places: CoursePlace[]; days: number[];
  getDayLabel: (day: number) => string; currentDay: number | null;
  onPick: (day: number, beforeId: string | null) => void;
  onRemove?: () => void; // move 모드의 '보관함으로 빼기'
  onClose: () => void;
}
```

- [ ] **Step 1: `MoveSheet` 구현** (§9.3)

**표시**
- `createPortal(…, document.body)`로 연다. 모바일은 아래에서 올라오고, 데스크톱(640px 이상)은 가운데 창이다.
- Esc를 누르거나 바깥을 누르면 닫힌다.
- 제목은 모드마다 다르다.
  - move: `'{이름}' 어디로 옮길까요?`
  - copy: `어디에 한 번 더 넣을까요?`
  - insert: `어느 날 어디에 넣을까요?`

**날 목록**
- 날마다 머리글을 단다.
- 줄마다 번호나 `B` 배지와 이름을 보인다.
- 줄 사이에 `sheetSlots`의 자리마다 `여기로` 버튼을 둔다. 빈 날에는 `이 날 첫 장소로` 하나만 둔다.

**모드별 차이**
- move:
  - 옮기는 줄은 취소선으로 흐리게 보인다.
  - 맨 아래에 `보관함으로 빼기`를 둔다.
- copy·insert: 그날에 이미 있으면 머리글에 `✓ 있음`을 단다.

**열 때**: `currentDay`의 머리글이 보이도록 스크롤한다.

- [ ] **Step 2: `CourseBuilder`에 연결**

**메뉴 항목**
- 정류장: `옮기기`, `한 번 더 넣기`
- 보관함: `일정에 넣기`

**자리를 고르면**
- move: `moveRowTo`. 안내는 `` `Day ${d}의 ${positionInDay(next, id)}번째로 옮겼어요` ``다.
- copy·insert: `insertCopyAt`. 안내는 `` `Day ${d}의 ${n}번째에 넣었어요` ``다.

옮긴 카드에는 `justMoved` 강조를 쓰고 시트를 닫는다.

- [ ] **Step 3: 확인과 커밋**

Run: `npx tsc --noEmit && npm run lint`
Expected: PASS

```bash
git add src/components src/app/day-planning.css
git commit -m "feat: add the move sheet to move, repeat or insert a place at any day and slot"
```

---

### Task 10: 순서 편집 모드

**Files:**
- Create: `src/components/course/OrderEditList.tsx`
- Modify: `src/components/CourseBuilder.tsx`, `src/app/day-planning.css`
- Delete: `src/lib/useDragAndDrop.ts`

**Interfaces:**
- Consumes: `stepRow`, `canStep`, `moveRowTo`, `daysToShow`, `mainStopNumbers`
- Produces:
```ts
export interface OrderEditListProps {
  places: CoursePlace[]; scope: 'all' | number; days: number[]; showDayHeaders: boolean;
  getDayLabel: (day: number) => string;
  onEdit: (edit: (list: CoursePlace[]) => CoursePlace[]) => void;
  onOpenSheet: (row: CoursePlace) => void;
}
```

- [ ] **Step 1: 구현** (§9.4)

**목록 위 버튼**: `순서 편집`. 켜면 `완료`로 바뀐다. 날 탭과 전체 탭에서, 범위 안 정류장이 2곳 이상일 때만 보인다.

**줄 모양**: `≡ ① 이름 ▲ ▼`. 플랜B는 `B` 배지다.

**▲▼**
- `stepRow`를 쓴다. 전체 탭에서는 `crossDays: true`이고 `lastDay`는 `days`의 마지막 값이다. 날 탭에서는 `crossDays: false`다.
- 못 움직이면 `canStep`이 false라서 버튼이 꺼진다.

**줄 누르기**: ▲▼와 손잡이 말고 줄을 누르면 `onOpenSheet`가 열린다.

**전체 탭의 날 머리글**: `showDayHeaders`일 때 빈 날까지 보인다.

**데스크톱 끌어 놓기**(편집 모드에서만)
- 줄에 놓으면 `moveRowTo(id, row.day, row.id)`다.
- 머리글에 놓으면 `moveRowTo(id, day, 그날 첫 줄 id ?? null)`이다.

**정리**: 편집 모드 밖의 끌어 놓기와 ▲▼ 코드, 보관함 끌어 놓기, `useDragAndDrop`을 지운다.

- [ ] **Step 2: 확인과 커밋**

Run: `npx tsc --noEmit && npm run lint`
Expected: PASS

```bash
git add -A src/components src/lib/useDragAndDrop.ts src/app/day-planning.css
git commit -m "feat: add order edit mode with cross-day steps; drop always-on drag and arrows"
```

---

### Task 11: 하루 목록과 플랜B 곁가지

**Files:**
- Create: `src/components/course/DaySection.tsx`
- Modify: `src/components/course/LegConnector.tsx`, `src/components/CourseBuilder.tsx`, `src/app/day-planning.css`

**Interfaces:**
- Consumes: `planBDetours`, `isMainStop`, `isPlanB`, `daysToShow`
- Produces:
```ts
// LegConnector props에 더한다
branches?: React.ReactNode;
// DaySection.tsx
export interface DaySectionProps {
  rows: CoursePlace[]; detours: Map<string, PlanBDetour>;
  header?: React.ReactNode;
  renderStop: (row: CoursePlace) => React.ReactNode;
  renderPlanB: (row: CoursePlace) => React.ReactNode;
  renderLeg: (from: CoursePlace, to: CoursePlace, branches: React.ReactNode | null) => React.ReactNode;
  footer?: React.ReactNode;
}
```

- [ ] **Step 1: `DaySection` 배치** (§7.2)

곁가지 위치는 `planBDetours`의 `afterId`로 정한다.

| 경우 | 배치 |
|---|---|
| 확정이 없음 | 플랜B 카드만 `dp-branch-group`으로 늘어놓는다 |
| `afterId`가 null | 첫 확정 카드 위의 `dp-branch-group head`에 둔다 |
| 확정 i(마지막이 아님) | `renderLeg(i, i+1, afterId가 i인 플랜B 곁가지)` |
| 마지막 확정 | 카드 아래 `dp-branch-group tail`에 둔다 |

맨 끝에 `footer`를 놓는다.

- [ ] **Step 2: `LegConnector`에 곁가지를 넣는다**

`branches`는 연결선 옆에 `├┄┄` 모양으로 그린다. CSS: `.dp-branch::before`에 점선 가로줄을 긋는다.

- [ ] **Step 3: `CourseBuilder` 목록 다시 짜기**

| 탭 | 목록 |
|---|---|
| 날 탭 | 그날 `DaySection` 하나 |
| 전체 탭, 여러 날 | `daysToShow`의 날마다 머리글을 단 `DaySection`(빈 날 포함) |
| 전체 탭, 하루짜리 | 머리글 없이 |
| 보관함 탭 | 지금처럼 보관함 카드 목록 |

`renderLeg`는 지금 `LegConnector` props(leg, transitMode, 예상 시간)를 넘긴다. 플랜B 카드에는 `detourMinutes`를 넘긴다.

- [ ] **Step 4: 확인과 커밋**

Run: `npx tsc --noEmit && npm run lint`
Expected: PASS

```bash
git add src/components src/app/day-planning.css
git commit -m "feat: show Plan B as side branches between main stops"
```

---

### Task 12: 일차 안 "＋ 장소 추가" 패널

**Files:**
- Create: `src/components/course/DayAddPanel.tsx`
- Modify: `src/components/CourseBuilder.tsx`, `src/app/day-planning.css`
- Delete: `src/components/course/StoragePicker.tsx`(와 그 CSS)

**Interfaces:**
- Consumes: `whereIs`, `normTitle`, `returnTarget`, `withReturnStop`, `josaRo`, `addPlaces`(훅)
- Produces:
```ts
export interface DayAddPanelProps {
  day: number; places: CoursePlace[]; open: boolean;
  onOpenChange: (open: boolean) => void;          // 한 번에 하나만 열린다. CourseBuilder가 열린 날을 관리
  returnTo: CoursePlace | null;
  onAdd: (place: NewPlaceInput, allowRepeat: boolean) => void;
  onAddReturn: () => void;
  onHover?: (id: string | null) => void;
}
```

- [ ] **Step 1: 구현** (§9.5)

**접힌 상태**: 버튼 줄은 `＋ 장소 추가`와, `returnTo`가 있을 때만 `` `↩ ${josaRo(이름)} 돌아오기` ``다.

**펼친 상태**
- 제목은 `Day N에 추가`, 오른쪽에 ✕.
- 입력 칸의 placeholder는 `보관함에서 찾거나 새로 검색`이고 옆에 `[검색]` 버튼을 둔다.
- 글자를 치면 보관함을 `normTitle` 포함 검색으로 바로 거른다. 순서는 어느 날에도 없는 곳 → 다른 날에 있는 곳 → 이 날에 있는 곳이다.
- Enter를 누르거나 `[검색]`을 누르면 `/api/places?query=…&display=10`을 불러 "검색 결과"에 붙인다.

**항목**
- 상태 글자는 `이 날에 있음` / `Day 1에 있음`(여러 날이면 `Day 1·3에 있음`)이다.
- 버튼은 `＋ 넣기`, 이 날에 있으면 `＋ 한 번 더`(allowRepeat)다.
- 넣은 뒤에도 패널은 열려 있다.

**지도**: 패널이 열리면 `showStoragePins`를 켜고, 닫으면 끈다. 지금 `StoragePicker`가 쓰던 상태를 그대로 쓴다.

**연결**
- 각 `DaySection`의 `footer`가 이 패널이다.
- `onAdd`는 `addPlaces([p], { day, allowRepeat })`다.
- `onAddReturn`은 `onEditPlaces((l, by) => withReturnStop(l, day, by).next)`다.

**빈 코스**: `places.length === 0`이면 빈 화면 안내 아래에, 지금 탭의 날(전체나 보관함이면 Day 1)의 패널을 연 상태로 보인다.

**정리**: `StoragePicker`를 지운다.

- [ ] **Step 2: 확인과 커밋**

Run: `npx tsc --noEmit && npm run lint`
Expected: PASS

```bash
git add -A src/components src/app/day-planning.css src/app/features.css
git commit -m "feat: add places to a day in place, from storage or a fresh search, with a return button"
```

---

### Task 13: 검색·AI 탭의 담을 곳 바

**Files:**
- Create: `src/components/AddTargetBar.tsx`, `src/components/AddToTargetButton.tsx`
- Modify: `src/lib/timeline.ts`(`dayLabel`), `src/components/CourseBuilder.tsx`(`getDayLabel` → `dayLabel`), `src/app/page.tsx`(먼저 페이지 문서를 읽는다), `src/components/SearchPanel.tsx`, `src/components/AIRecommendPanel.tsx`, `src/app/day-planning.css`

**Interfaces:**
- Produces:
```ts
// timeline.ts — 지금 CourseBuilder의 getDayLabel 형식을 그대로 옮긴다(예: 'Day 2 (12/10 수)', 날짜 없으면 'Day 2')
export function dayLabel(schedule: DateSchedule | null, day: number): string;
// AddTargetBar.tsx
export default function AddTargetBar(props: { target: number; dayCount: number; getDayLabel: (d: number) => string; onChange: (t: number) => void }): JSX.Element;
// AddToTargetButton.tsx
export default function AddToTargetButton(props: { place: PlaceLike; target: number; places: CoursePlace[]; onAdd: () => void }): JSX.Element;
// SearchPanel, AIRecommendPanel props에 더한다
addTarget: number;
```

- [ ] **Step 1: `page.tsx`**

- 상태 `addTarget`(처음 0)을 둔다.
- `selectDayTab(tab)`은 `setActiveDayTab(tab)`을 하고, 숫자 탭이면 `setAddTarget(tab)`도 한다. `CourseBuilder`와 `AIRecommendPanel`의 `onOpenDay`가 이것을 쓴다.
- 일정 날 수가 줄어 `addTarget`이 범위를 넘으면 마지막 날로 맞춘다.
- 검색 탭과 AI 추천 탭의 패널 위에 `<AddTargetBar>`를 놓는다. 옵션은 `보관함`, Day 1…N이다.
- `handleAddPlace(place)`는 `addPlaces([place], { day: addTarget })`다.

- [ ] **Step 2: 결과 버튼**

`AddToTargetButton`의 모양은 다음과 같다.

| 상태 | 표시 |
|---|---|
| 이미 있음 | `✓ Day N에 있음` / `✓ 보관함에 있음`(누를 수 없음) |
| 없음 | `＋ Day N` / `＋ 보관함` 버튼 |
| 목표가 Day N이고 다른 날에 있음 | 버튼 옆에 흐린 `Day 1에 있음` |

**쓰는 곳**
- `SearchPanel`의 `+ 담기`/`담음`을 이 버튼으로 바꾼다.
- `AIRecommendPanel`의 장소·행사 `+ 경로 추가` 두 곳도 바꾼다. 행 1005 부근의 `recToPlace`, 1076 부근의 `eventToPlace`다.
- AI 코스 초안 패널의 버튼은 그대로 둔다.

- [ ] **Step 3: 확인과 커밋**

Run: `npx tsc --noEmit && npm run lint`
Expected: PASS

```bash
git add src/components src/app/page.tsx src/lib/timeline.ts src/app/day-planning.css
git commit -m "feat: add a target bar so search and AI results go straight to a day"
```

---

### Task 14: 지도

**Files:**
- Create: `src/lib/mapPins.ts`, `src/lib/mapPins.test.ts`
- Modify: `src/components/NaverMap.tsx`

**Interfaces:**
- Consumes: `dayPins`, `memoOf`, `mainStopsByDay`
- Produces:
```ts
export function escapeHtml(s: string): string;
export function pinHtml(o: { label: string; color: string; textColor: string; planB: boolean; memo: boolean }): { html: string; width: number; height: number };
export function infoWindowHtml(o: { title: string; address: string; memo: string; planB: boolean }): string;
```

- [ ] **Step 1: 실패하는 테스트 작성**

```ts
it('infoWindowHtml escapes a memo written by someone else', () => {
  const html = infoWindowHtml({ title: 'A', address: '서울', memo: '<img src=x onerror=alert(1)>', planB: false });
  expect(html).not.toContain('<img');
  expect(html).toContain('&lt;img');
});
it('info window marks Plan B and caps the memo box', () => {
  const html = infoWindowHtml({ title: 'A&B', address: '', memo: '메모', planB: true });
  expect(html).toContain('플랜B');
  expect(html).toContain('A&amp;B');
});
it('pins: merged label is a wider pill, Plan B is hollow and smaller, memo adds a dot', () => {
  expect(pinHtml({ label: '1·4', color: '#D96C5C', textColor: '#fff', planB: false, memo: false }).width).toBeGreaterThan(32);
  const b = pinHtml({ label: 'B', color: '#D96C5C', textColor: '#fff', planB: true, memo: true });
  expect(b.width).toBe(26);
  expect(b.html).toContain('dashed');
  expect(b.html).toContain('dp-pin-memo');
});
```

- [ ] **Step 2: 실패 확인**

Run: `npx vitest run src/lib/mapPins.test.ts`
Expected: FAIL

- [ ] **Step 3: 구현**

**`mapPins.ts`**

| 핀 | 모양 |
|---|---|
| 확정 | 32px 원. 라벨이 두 글자를 넘으면 알약이 된다(너비 = 16 + 7 × 글자 수, 최소 32) |
| 플랜B | 26px 흰 원, `2px dashed {color}` 테두리, `B` |
| 메모 | 오른쪽 위 8px 노란 점 `dp-pin-memo` |

정보창 메모는 노란 칸에 담고, `-webkit-line-clamp: 3`으로 최대 3줄까지 보인다.

**`NaverMap.tsx`**
- 날마다 `dayPins`로 마커를 만든다. 확정은 zIndex 100, 플랜B는 50이다.
- 강조는 `pin.ids`에 강조 id가 들어 있으면 켠다.
- 정보창은 `infoWindowHtml`로 만든다. 지금의 지역 `escapeHtml`은 지운다.
- 경로가 없을 때의 점선은 `mainStopsByDay`의 확정 정류장만 잇는다.
- 보관함 핀은 지금 그대로 둔다.

- [ ] **Step 4: 통과 확인과 커밋**

Run: `npm test && npx tsc --noEmit`
Expected: PASS

```bash
git add src/lib/mapPins.ts src/lib/mapPins.test.ts src/components/NaverMap.tsx
git commit -m "feat: merge repeat pins, hollow Plan B pins, memo dots and safe memo info windows"
```

---

### Task 15: 내보내기

**Files:**
- Create: `src/lib/export/model.test.ts`
- Modify: `src/lib/export/model.ts`, `src/lib/export/routeMap.ts`, `src/lib/export/excel.ts`, `src/components/export/RouteImageCard.tsx`, `src/components/course/ExportSection.tsx`

**Interfaces:**
- Consumes: `mainStops`, `planBDetours`, `mainStopNumbers`, `repeatTags`, `dayPins`, `memoOf`, `whereIs`
- Produces:
```ts
// model.ts
export interface ExportStop { /* 지금 필드 */ memo: string; repeatTag?: RepeatTag }
export interface ExportPlanB { place: CoursePlace; title: string; facilityIcon: string; afterNumber: number | null; extraMinutes: number | null; memo: string }
export interface ExportPin { lng: number; lat: number; label: string; planB: boolean }
export interface ExportDay { /* 지금 필드, stops는 확정만 */ planB: ExportPlanB[]; pins: ExportPin[]; stopPath: Array<[number, number]> }
export interface ExportStoragePlace { /* 지금 필드, assignedDays는 whereIs */ memo: string }
// routeMap.ts
export interface MapPin { lng: number; lat: number; label: string; planB?: boolean }
// renderDayMap 입력에 stopPath?: Array<[number, number]>를 더한다. 경로선이 없을 때만 쓴다
```

- [ ] **Step 1: 실패하는 테스트 작성** `src/lib/export/model.test.ts`

입력은 지금 `buildExportModel` 입력 형태를 따른다. 정류장은 Day 1에 `[H, A, B(플랜B), H]`, 보관함에는 메모가 있는 `A`다.

```ts
expect(day.stops.map((s) => s.number)).toEqual([1, 2, 3]);
expect(day.stops[2].repeatTag).toBe('복귀');
expect(day.stops[1].memo).toBe('보관함 메모');                       // memoOf
expect(day.planB).toEqual([expect.objectContaining({ title: 'B', afterNumber: 2 })]);
expect(day.pins.map((p) => p.label)).toEqual(['1·3', '2', 'B']);
expect(day.stopPath).toHaveLength(3);
expect(model.totals.places).toBe(3);
expect(model.storage[0].assignedDays).toEqual([1]);
```

- [ ] **Step 2: 실패 확인**

Run: `npx vitest run src/lib/export/model.test.ts`
Expected: FAIL

- [ ] **Step 3: 구현** (§11)

**`model.ts`**: 플랜B의 `afterNumber`는 앞 확정의 번호다. 첫 확정보다 앞이면 0, 그날 확정이 없으면 null이다.

**`RouteImageCard.tsx`**
- 정류장 메모는 `stop.memo`로 두 줄 말줄임한다.
- 플랜B는 붙는 정류장 아래에 들여 쓴 흐린 줄로 보인다. 모양은 `B · {이름} · {detourLabel}`이고 왼쪽에 점선을 긋는다. `afterNumber`가 0이면 첫 정류장 위, null이면 목록 끝이다.

**`routeMap.ts`**
- `label` 길이에 따라 알약 핀을 그린다.
- `planB`는 흰 바탕에 점선 테두리다.
- 대체선은 `stopPath`를 잇는다.

**`ExportSection.tsx`**: 핀은 `day.pins`, 대체선은 `day.stopPath`로 넘긴다.

**`excel.ts`**
- 일정 시트의 `'순서'` 다음에 `'구분'` 열을 넣는다. 너비는 8이다.
- 확정 줄은 `구분`이 `확정`이다.
- 플랜B 줄은 붙는 정류장 다음 줄에 넣는다(0이면 첫 줄 앞).
  - `순서`는 `B`, `구분`은 `플랜B`다.
  - 시간 세 칸은 비우고, `이동 시간` 칸에 `detourLabel`을 쓴다.
- 메모 열은 일정 시트와 보관함 시트 모두 `memo`(= `memoOf`)를 쓴다.

- [ ] **Step 4: 통과 확인과 커밋**

Run: `npm test && npx tsc --noEmit`
Expected: PASS

```bash
git add src/lib/export src/components/export src/components/course/ExportSection.tsx
git commit -m "feat: export Plan B rows, shared memos, repeat tags and merged pins"
```

---

### Task 16: 공유 페이지

**Files:**
- Modify: `src/lib/db.ts`, `src/app/s/[shareId]/page.tsx`, `src/app/s/[shareId]/opengraph-image.tsx`(먼저 동적 경로 문서와 OG 문서를 읽는다)

**Interfaces:**
- Consumes: `mainStops`, `planBDetours`, `mainStopNumbers`

- [ ] **Step 1: 구현** (§11)

**`db.ts`**: `getSharedCourse`의 select 문자열 끝에 `, is_hold`를 더한다. `mapDbPlaceToCoursePlace`는 이미 매핑한다.

**공유 페이지**
- 날마다 시간표와 번호는 `mainStops`로만 만든다.
- 플랜B는 `planBDetours`의 `afterId`가 가리키는 정류장 아래에 작은 `플랜B · {이름}` 줄로 보인다. 시간은 없다.
- `placeSummary`와 `generateMetadata`의 장소 수는 확정만 센다.
- 메모, 반응, 사진은 보이지 않는다. 지금도 보이지 않는다.

**`opengraph-image.tsx`**: 31–32행과 83행의 `dayPlaces` 필터를 확정 정류장으로 바꾼다.

- [ ] **Step 2: 확인과 커밋**

Run: `npx tsc --noEmit && npm run lint`
Expected: PASS

```bash
git add src/lib/db.ts "src/app/s/[shareId]"
git commit -m "feat: show Plan B on shared courses without counting it in times"
```

---

### Task 17: 영업시간 해석 (`hours.ts`)

**Files:**
- Create: `src/lib/hours.ts`, `src/lib/hours.test.ts`
- Modify: `src/lib/types.ts`, `src/lib/timeline.ts`(`isLikelyClosed`를 옮기고 import를 고친다)

**Interfaces:**
- Produces:
```ts
// types.ts
export interface DayHours { open: number; close: number; breaks?: { start: number; end: number }[]; lastOrder?: number }
export interface WeekHours { days: Partial<Record<number, DayHours[]>>; closed: number[] } // 요일 번호는 Date#getDay()와 같다
// PlaceInfo에 더한다: week?: WeekHours
// hours.ts
export function extractHoursSection(additionalInfo: string): string | null; // '[영업시간]' 뒤부터 다음 '[' 앞까지
export function formatHoursText(section: string): string;                   // ';'로 나눠 trim하고 '\n'으로 잇는다
export function parseTmapHours(section: string): WeekHours | null;          // §10.2
export function hoursStatus(info: PlaceInfo | null | undefined, isoDate: string | null, arrival?: number, departure?: number): { text: string; warn: boolean } | null; // §10.3
export function isLikelyClosed(restDate: string | undefined, isoDate: string | null): boolean; // timeline.ts에서 그대로 옮긴다
```

- [ ] **Step 1: 실패하는 테스트 작성**

```ts
const all = (h: DayHours) => Object.fromEntries([0,1,2,3,4,5,6].map((d) => [d, [h]]));
it('매일 with holiday note', () =>
  expect(parseTmapHours('매일 08:00~20:00;공휴일 07:30~20:30;')).toEqual({ days: all({ open: 480, close: 1200 }), closed: [] }));
it('per-weekday lines, last order, missing days are not closed', () => {
  const w = parseTmapHours('월 09:30~17:30;월 라스트오더 17:00;화 09:30~17:30;토 09:30~21:00;')!;
  expect(w.days[1]).toEqual([{ open: 570, close: 1050, lastOrder: 1020 }]);
  expect(w.days[6]).toEqual([{ open: 570, close: 1260 }]);
  expect(w.days[3]).toBeUndefined();
  expect(w.closed).toEqual([]);
});
it('break, last order and weekly closing day', () => {
  const w = parseTmapHours('매일 11:00~22:00;브레이크타임 15:00~17:00;라스트오더 21:00;매주 월요일 휴무;')!;
  expect(w.days[2]).toEqual([{ open: 660, close: 1320, breaks: [{ start: 900, end: 1020 }], lastOrder: 1260 }]);
  expect(w.closed).toEqual([1]);
});
it('overnight, 24h, ranges, weekdays and weekends', () => {
  expect(parseTmapHours('매일 18:00~02:00;')!.days[0]).toEqual([{ open: 1080, close: 1560 }]);
  expect(parseTmapHours('24시간')!.days[3]).toEqual([{ open: 0, close: 1440 }]);
  expect(Object.keys(parseTmapHours('월~금 10:00~19:00')!.days)).toEqual(['1','2','3','4','5']);
  const w = parseTmapHours('평일 10:00~19:00;주말 11:00~18:00;정기휴무 (매주 일요일);')!;
  expect(w.days[6]).toEqual([{ open: 660, close: 1080 }]);
  expect(w.closed).toEqual([0]);
});
it('extracts only the hours section', () => {
  expect(extractHoursSection('[주차]가능;[영업시간]매일 09:00~18:00;[휴무일]없음')).toBe('매일 09:00~18:00;');
  expect(extractHoursSection('[주차]가능')).toBeNull();
});
const info = (text: string): PlaceInfo => ({ found: true, hours: text, source: 'TMAP', week: parseTmapHours(text)! });
const R = info('매일 11:00~22:00;브레이크타임 15:00~17:00;라스트오더 21:00;매주 월요일 휴무;');
it('status order follows the table', () => {
  expect(hoursStatus(R, '2026-12-07', 780, 840)).toEqual({ text: '⚠️ 월 휴무', warn: true });
  expect(hoursStatus(R, '2026-12-08', 1380, 1440)).toEqual({ text: '⚠️ 영업 종료 후', warn: true });
  expect(hoursStatus(R, '2026-12-08', 600, 660)).toEqual({ text: '⚠️ 11:00 오픈', warn: true });
  expect(hoursStatus(R, '2026-12-08', 930, 990)).toEqual({ text: '⚠️ 브레이크타임', warn: true });
  expect(hoursStatus(R, '2026-12-08', 1270, 1300)).toEqual({ text: '⚠️ 라스트오더 21:00', warn: true });
  expect(hoursStatus(R, '2026-12-08', 1200, 1350)).toEqual({ text: '⚠️ 22:00 마감', warn: true });
  expect(hoursStatus(R, '2026-12-08', 780, 840)).toEqual({ text: '영업 ~22:00', warn: false });
});
it('past midnight: previous day’s late hours count, and arrival ≥ 1440 moves to the next weekday', () => {
  const late = info('매일 18:00~02:00;');
  expect(hoursStatus(late, '2026-12-13', 60, 90)).toEqual({ text: '영업 ~02:00', warn: false });   // 일 01:00
  expect(hoursStatus(late, '2026-12-12', 1500, 1530)).toEqual({ text: '영업 ~02:00', warn: false }); // 토 기준 다음날 01:00
  const sundayOff = info('매일 11:00~22:00;매주 일요일 휴무;');
  expect(hoursStatus(sundayOff, '2026-12-12', 1500, 1530)).toEqual({ text: '⚠️ 일 휴무', warn: true });
});
it('Plan B (no arrival), unknown date, TourAPI fallback', () => {
  expect(hoursStatus(R, '2026-12-08')).toEqual({ text: '영업 ~22:00', warn: false });
  expect(hoursStatus(R, '2026-12-07')).toEqual({ text: '⚠️ 월 휴무', warn: true });
  expect(hoursStatus(R, null)).toEqual({ text: '영업 ~22:00', warn: false });
  expect(hoursStatus(info('월 09:00~18:00;화 09:00~20:00;'), null)).toBeNull();
  expect(hoursStatus({ found: true, restDate: '매주 월요일', source: '한국관광공사' }, '2026-12-07', 600, 660))
    .toEqual({ text: '⚠️ 월 휴무일 수 있어요', warn: true });
});
```

- [ ] **Step 2: 실패 확인**

Run: `npx vitest run src/lib/hours.test.ts`
Expected: FAIL

- [ ] **Step 3: 구현**

**`parseTmapHours`**: 먼저 `;`로 나눈 조각마다 요일 접두어를 읽는다.

| 접두어 | 요일 |
|---|---|
| `매일` | 전부 |
| `평일` | 1–5 |
| `주말` | 0, 6 |
| `월~금` 같은 범위 | 범위 안의 요일. `금~일`처럼 한 바퀴를 넘어도 된다 |
| `월`(`요일`이 붙어도 됨) | 그 요일 |
| 없음 | 전부 |
| `공휴일` | 건너뛴다 |

나머지 글은 다음 순서로 읽는다.
1. `휴무`가 들어 있고 `연중무휴`·`무휴`가 아니면 휴무다. 글 안의 `X요일`이 휴무 요일이고, 없으면 접두어 요일이다.
2. `라스트오더 HH:MM`은 라스트오더 후보다.
3. `브레이크타임 HH:MM~HH:MM`은 쉬는 시간 후보다.
4. `24시간`은 0~1440이다.
5. `HH:MM~HH:MM`은 영업 구간이다. 닫는 시각이 여는 시각 이하이면 1440을 더한다.

라스트오더와 쉬는 시간은 조각을 다 읽은 뒤 붙인다.
- 그 요일에 구간이 있을 때만 붙인다.
- 요일을 적은 값이 공통값보다 먼저다.
- 시각이 들어가는 구간에 붙이고, 그런 구간이 없으면 마지막 구간에 붙인다.

구간과 휴무가 하나도 없으면 null이다.

**`hoursStatus`**

1. `week`가 없으면 TourAPI 경로다. `restDate`가 있고 `isoDate`가 있고 `isLikelyClosed`이면 `⚠️ {요일} 휴무일 수 있어요`다. 그 밖에는 null이다.
2. `isoDate`가 없으면, 모든 요일에 구간이 있고 마지막 닫는 시각이 모두 같을 때만 `영업 ~HH:MM`이다. 그 밖에는 null이다.
3. 요일은 `new Date(Date.UTC(y, m - 1, d)).getUTCDay()`로 구한다. `arrival`이 있으면 다음과 같이 맞춘다.
   - `k = Math.floor(arrival / 1440)`
   - `weekday = (weekday + k) % 7`
   - `t = arrival − 1440·k`
   - `dep = departure − 1440·k`
4. 앞 요일의 구간 가운데 1440을 넘는 것을 −1440만큼 당겨서, `t`가 그 안에 들면 그 구간으로 판단한다. 이때는 휴무 판단을 건너뛴다.
5. 아니면 다음을 본다.
   - 그 요일이 `closed`이면 `⚠️ {요일} 휴무`다.
   - `arrival`이 없으면(플랜B) `영업 ~{마지막 close}`다. 그날 구간이 없으면 null이다.
   - 구간 밖이면:
     - 첫 open보다 앞: `⚠️ HH:MM 오픈`
     - 마지막 close 이후(같은 시각 포함): `⚠️ 영업 종료 후`
     - 구간 사이: `⚠️ {다음 open} 오픈`
   - 구간 안이면, 이 순서로 처음 맞는 것을 보인다.
     1. 쉬는 시간 안: `⚠️ 브레이크타임`
     2. `t > lastOrder`: `⚠️ 라스트오더 HH:MM`
     3. `dep > close`: `⚠️ HH:MM 마감`
     4. 그 밖: `영업 ~HH:MM`

시각 글자는 `formatClock(m % 1440)`으로 써서 `다음날`이 붙지 않게 한다.

- [ ] **Step 4: 통과 확인과 커밋**

Run: `npm test && npx tsc --noEmit`
Expected: PASS

```bash
git add src/lib/hours.ts src/lib/hours.test.ts src/lib/types.ts src/lib/timeline.ts src/components
git commit -m "feat: parse TMAP opening hours and pick one status for the arrival time"
```

---

### Task 18: TMAP 영업시간 조회와 카드 표시

**Files:**
- Create: `src/lib/tmapPoi.ts`, `src/lib/tmapPoi.test.ts`
- Modify: `src/app/api/place-info/route.ts`(먼저 route handler 문서를 읽는다), `src/hooks/usePlaceInfo.ts`(필요하면), `src/components/course/PlaceCard.tsx`, `src/app/day-planning.css`

**Interfaces:**
- Consumes: `getCache`/`setCache`(`cache.ts`), `extractHoursSection`, `formatHoursText`, `parseTmapHours`, `hoursStatus`, `normTitle`, `getStraightLineDistance`
- Produces:
```ts
/** 영업시간을 찾으면 PlaceInfo, 아니면 null(못 찾음·영업시간 없음·멈춤·오류·키 없음). null이면 TourAPI로 넘어간다. */
export async function getTmapPlaceHours(title: string, lat: number, lng: number): Promise<PlaceInfo | null>;
```

- [ ] **Step 1: 실패하는 테스트 작성** `src/lib/tmapPoi.test.ts`

준비:
- `vi.stubGlobal('fetch', vi.fn())`
- `process.env.TMAP_APP_KEY = 'test-key'`
- 테스트마다 `vi.resetModules()`를 하고 `await import('./tmapPoi')`로 새로 불러온다.

검색 응답은 `{ searchPoiInfo: { pois: { poi: [{ id, name, noorLat, noorLon }] } } }`이고, 상세 응답은 `{ poiDetailInfo: { additionalInfo } }`이다.

```ts
it('picks the first name match within 300m and parses its hours', async () => {
  fetchMock.mockResolvedValueOnce(json({ searchPoiInfo: { pois: { poi: [
    { id: '1', name: '블루보틀 강남', noorLat: '37.6', noorLon: '127.0' },
    { id: '2', name: '블루보틀 성수카페', noorLat: '37.5446', noorLon: '127.0559' }] } } }))
    .mockResolvedValueOnce(json({ poiDetailInfo: { additionalInfo: '[영업시간]매일 08:00~20:00;' } }));
  const info = await getTmapPlaceHours('블루보틀', 37.5446, 127.0559);
  expect(info).toMatchObject({ found: true, source: 'TMAP', hours: '매일 08:00~20:00' });
  expect(info!.week!.days[0]).toEqual([{ open: 480, close: 1200 }]);
  expect(String(fetchMock.mock.calls[1][0])).toContain('/tmap/pois/2?');
});
it('caches a miss for the same place', async () => {
  fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
  expect(await getTmapPlaceHours('없는곳', 37.5, 127)).toBeNull();
  expect(await getTmapPlaceHours('없는곳', 37.5, 127)).toBeNull();
  expect(fetchMock).toHaveBeenCalledTimes(1);
});
it('pauses POI lookups after 429', async () => {
  fetchMock.mockResolvedValueOnce(new Response('', { status: 429 }));
  expect(await getTmapPlaceHours('A', 37.5, 127)).toBeNull();
  expect(await getTmapPlaceHours('B', 37.5, 127)).toBeNull();
  expect(fetchMock).toHaveBeenCalledTimes(1);
});
it('does not cache network errors', async () => {
  fetchMock.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(new Response(null, { status: 204 }));
  await getTmapPlaceHours('A', 37.5, 127);
  await getTmapPlaceHours('A', 37.5, 127);
  expect(fetchMock).toHaveBeenCalledTimes(2);
});
it('returns null without a key', async () => {
  delete process.env.TMAP_APP_KEY;
  expect(await getTmapPlaceHours('A', 37.5, 127)).toBeNull();
  expect(fetchMock).not.toHaveBeenCalled();
});
```

- [ ] **Step 2: 실패 확인**

Run: `npx vitest run src/lib/tmapPoi.test.ts`
Expected: FAIL

- [ ] **Step 3: `tmapPoi.ts` 구현** (§10.1)

- 첫 줄은 `import 'server-only'`다.
- 요청은 §10.1의 두 URL이고, 헤더 `appKey`를 붙인다.
- 캐시
  - 키: `tmap-poi:{normTitle}:{lat.toFixed(4)}:{lng.toFixed(4)}`
  - 보관 기간: 23시간
  - 못 찾았거나 영업시간이 없으면 `{ found: false }`를 캐시한다.
- 응답별 처리

| 응답 | 처리 |
|---|---|
| 204 | 못 찾음으로 확정한다 |
| 429/401/403, 또는 본문에 `tmap.ts`의 한도 판단이 걸림 | 모듈 변수 `poiPausedUntil = now + 10분`, 캐시하지 않음 |
| 그 밖의 비정상 응답, 던져진 오류 | 캐시하지 않음 |

- 이름 일치는 `normTitle`로 정규화한 뒤 한쪽이 다른 쪽을 포함하는 것이다.
- 거리는 `getStraightLineDistance(lat, lng, noorLat, noorLon) <= 300`이다.
- 지금 `tmap.ts`의 멈춤과 오류 판단 코드를 읽고 같은 방식을 따른다. 다만 멈춤 변수는 따로 둔다.

- [ ] **Step 4: 통과 확인**

Run: `npx vitest run src/lib/tmapPoi.test.ts`
Expected: PASS

- [ ] **Step 5: route와 카드**

**`/api/place-info`**
1. `katechToWgs84(mapx, mapy)`로 좌표를 구한다.
2. `getTmapPlaceHours`를 부르고, 결과가 있으면 그대로 돌려준다.
3. 없으면 지금의 TourAPI 경로를 그대로 탄다.

**`PlaceCard`**
- 둘째 줄 영업 상태:
  - 확정: `hoursStatus(info, dayDate, arrival, departure)`
  - 플랜B: `hoursStatus(info, dayDate)`
  - `warn`이면 경고색, 아니면 흐리게 보인다.
- 펼친 곳:
  - `info.hours` 원문(`white-space: pre-line`)
  - `출처 TMAP` / `출처 한국관광공사`
  - `영업시간은 바뀔 수 있어요`
- 조회 조건: 보관함 카드가 아니고, 펼쳤거나 `dayDate`가 있을 때 조회한다.

- [ ] **Step 6: 확인과 커밋**

Run: `npm test && npx tsc --noEmit && npm run lint`
Expected: PASS

```bash
git add src/lib/tmapPoi.ts src/lib/tmapPoi.test.ts src/app/api/place-info src/hooks/usePlaceInfo.ts src/components/course/PlaceCard.tsx src/app/day-planning.css
git commit -m "feat: look up opening hours from TMAP POI with a 23h cache and TourAPI fallback"
```

---

### Task 19: 정리와 전체 확인

**Files:**
- Modify: 쓰지 않게 된 코드와 CSS(`features.css`의 `.cb-move-btns`, `.cb-storage-picker` 등)

- [ ] **Step 1: 남은 코드 정리**

1. `grep`으로 다음을 찾아 옛 경로가 남지 않았는지 본다.
   - `isConfirmed`가 확정 정류장의 뜻으로 쓰인 곳
   - `StoragePicker`, `useDragAndDrop`, `assignedDaysOf`, `toggleHoldSelected`, `보류됨`
2. 쓰지 않는 CSS 선택자를 지운다.

- [ ] **Step 2: 자동 확인**

Run: `npm test && npm run lint && npm run build`
Expected: 모든 테스트 통과, lint 오류 0, 빌드 성공

- [ ] **Step 3: 브라우저 확인**

`npm run dev`로 로컬에서 띄우고, 데스크톱 폭과 모바일 폭(375px)에서 §14의 1–9를 확인한다.
- 10(두 사람 동시 편집)은 창 두 개로 확인한다.
- 만든 테스트 코스는 확인을 마치면 지운다.

- [ ] **Step 4: 커밋**

```bash
git add -A
git commit -m "chore: remove dead course-tab code and styles"
```
