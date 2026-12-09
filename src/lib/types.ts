export interface Place {
  id: string;
  title: string;
  category: string;
  address: string;
  roadAddress: string;
  mapx: number;
  mapy: number;
  link: string;
  description: string;
}

export interface CoursePlace extends Place {
  order: number;
  memo: string;
  /** 0 = 보관함, 1..N = Day N */
  day?: number;
  isHold?: boolean;
  reactions?: Record<string, string>; // userId -> emoji
  addedBy?: string;
  /** 머무는 시간(분). 비어 있으면 시설 종류별 기본값을 씁니다. */
  stayMinutes?: number | null;
  /** 이 장소의 예상 총비용(원). 화면에서는 더 이상 입력·표시하지 않지만 기존 값은 DB에 남아 있어요. */
  cost?: number | null;
  visitedAt?: string | null;
  rating?: number | null;
  review?: string;
  photoUrl?: string | null; // 서버가 발급한 서명 URL (읽기 전용)
}

/** 코스에 새로 넣을 장소(검색 결과, AI 추천 등). day를 주면 그날 정류장으로 넣습니다. */
export type NewPlaceInput = Place & { day?: number; stayMinutes?: number | null };

/** PATCH로 바꿀 수 있는 장소 필드 */
export type PlaceUpdatableFields = Partial<Pick<CoursePlace, 'memo' | 'isHold' | 'stayMinutes' | 'cost' | 'visitedAt' | 'rating' | 'review'>>;

export type TransitMode = 'transit' | 'walking' | 'driving';

export const TRANSIT_MODES: TransitMode[] = ['transit', 'walking', 'driving'];
export const TRANSIT_MODE_LABELS: Record<TransitMode, string> = { transit: '대중교통', walking: '도보', driving: '자동차' };
export const TRANSIT_MODE_ICONS: Record<TransitMode, string> = { transit: '🚇', walking: '🚶', driving: '🚗' };

/** [lng, lat] pairs (WGS84) */
export type LngLatPath = Array<[number, number]>;

/** One piece of a transit leg: a walk, or a ride on one bus/subway/train line. */
export interface RouteSegment {
  kind: 'walk' | 'bus' | 'subway' | 'train' | 'express' | 'air' | 'ferry';
  duration: number; // ms
  distance: number; // meters
  path: LngLatPath;
  /** Line name for rides, e.g. "2호선", "472" */
  name?: string;
  /** Line color from the provider ("#RRGGBB") */
  color?: string;
  /** Boarding and alighting stops */
  from?: string;
  to?: string;
  stops?: number;
}

/** The route of one leg as returned by /api/route-leg (walking or transit) */
export interface LegRoute {
  distance: number; // meters
  duration: number; // ms
  path: LngLatPath;
  segments?: RouteSegment[];
  fare?: number;
  transfers?: number;
  walkDuration?: number;
  /** Transit was asked for, but the places are close enough that walking was used */
  walkInstead?: boolean;
}

export interface DirectionLeg extends Partial<Omit<LegRoute, 'distance' | 'duration'>> {
  index: number;
  distance: number; // meters
  duration: number; // milliseconds
  name: string;
  fromId?: string;
  toId?: string;
  /** No route from the provider: distance/time are straight-line estimates */
  estimated?: boolean;
}

export interface DirectionResult {
  mode: TransitMode;
  totalDistance: number;
  totalDuration: number;
  legs: DirectionLeg[];
}

/** A line drawn for a computed route (map and exported image) */
export interface RouteLine {
  day: number;
  path: LngLatPath;
  /** drive/walk use the day color; ride uses the transit line's color; estimate is a dashed straight line */
  kind: 'drive' | 'walk' | 'ride' | 'estimate';
  color?: string;
}

export interface Course {
  id: string;
  name: string;           // internal name (저장된 경로) or '저장되지 않은 경로'
  displayName?: string;   // user-set label for live courses
  description: string;
  places: CoursePlace[];
  schedule?: DateSchedule;
  roomId?: string;
  isCollaborative?: boolean;
  isLive?: boolean;       // true = live (auto-saved) course, false = named snapshot
  memberCount?: number;
  isMine?: boolean;        // the user created this course (room owner)
  ownerNickname?: string;  // set for courses someone else shared with the user
  createdAt: string;
  updatedAt: string;
}

/* ---- Facility Type Badge ---- */
export type FacilityType =
  | 'restaurant'
  | 'cafe'
  | 'culture'
  | 'park'
  | 'shopping'
  | 'bar'
  | 'entertainment'
  | 'accommodation'
  | 'other';

export const FACILITY_ICONS: Record<FacilityType, string> = {
  restaurant: '🍽️',
  cafe: '☕',
  culture: '🏛️',
  park: '🌳',
  shopping: '🛍️',
  bar: '🍷',
  entertainment: '🎯',
  accommodation: '🏨',
  other: '📍',
};

export const FACILITY_LABELS: Record<FacilityType, string> = {
  restaurant: '음식점',
  cafe: '카페',
  culture: '문화시설',
  park: '공원',
  shopping: '쇼핑',
  bar: '바/펍',
  entertainment: '엔터',
  accommodation: '숙박',
  other: '기타',
};

/** 시설 종류별 기본 체류 시간(분) */
export const DEFAULT_STAY_MINUTES: Record<FacilityType, number> = {
  restaurant: 90,
  cafe: 60,
  culture: 90,
  park: 60,
  shopping: 60,
  bar: 90,
  entertainment: 90,
  accommodation: 0,
  other: 60,
};

/* ---- Date Schedule ---- */
export interface DateSchedule {
  startDate: string; // YYYY-MM-DD
  endDate: string;   // YYYY-MM-DD
  startTime: string; // HH:mm, the start of every day unless the day has its own
  endTime: string;   // HH:mm
  /** Day N ("1", "2", …) → that day's own start time ("HH:mm"); multi-day schedules only */
  dayStartTimes?: Record<string, string>;
}

/* ---- Review types (ReviewPanel) ---- */
export interface ReviewItem {
  title: string;
  description: string;
  link: string;
  bloggername: string;
  postdate: string;
}

export interface YoutubeVideo {
  id: string;
  title: string;
  thumbnail: string;
  channelTitle: string;
  publishedAt: string;
  url: string;
}

/* ---- AI Recommend Tab types ---- */
export interface RecommendedPlace {
  name: string;
  category: string;
  reason: string;
  keywords: string[];
  sourceType: string;
  address?: string;
  roadAddress?: string;
  mapx?: number;
  mapy?: number;
  link?: string;
  mentionCount?: number;
}

export interface RegionEvent {
  contentId: string;
  title: string;
  address: string;
  imageUrl: string;
  startDate: string;
  endDate: string;
  tel: string;
  mapx: number;
  mapy: number;
  category: string;
}

/* ---- AI course draft ---- */
export interface AICourseItem {
  place: Place;
  stayMinutes: number;
  reason: string;
}

export interface AICourseDraft {
  title: string;
  summary: string;
  items: AICourseItem[];
}

/* ---- Opening hours (TourAPI) ---- */
/** Opening hours of one interval, in minutes from midnight (past 1440 when open after midnight) */
export interface DayHours {
  open: number;
  close: number;
  breaks?: { start: number; end: number }[];
  lastOrder?: number;
}

/** Parsed TMAP hours. Weekday numbers match Date#getDay() (Sunday 0). */
export interface WeekHours {
  days: Partial<Record<number, DayHours[]>>;
  closed: number[];
}

export interface PlaceInfo {
  found: boolean;
  /** Readable hours: the TMAP [영업시간] text (one line per piece) or TourAPI's wording */
  hours?: string;
  /** TourAPI rest-day wording */
  restDate?: string;
  /** 'TMAP' | '한국관광공사' */
  source?: string;
  /** Only when TMAP hours could be parsed */
  week?: WeekHours;
}

/* ---- Users & Collaboration ---- */
export interface User {
  id: string;
  nickname: string;
  createdAt?: string;
  isGuest?: boolean;
}

export interface Room {
  id: string;
  inviteCode: string;
  ownerId: string;
  createdAt: string;
  expiresAt: string;
}

export interface RoomMember {
  id: string;
  roomId: string;
  userId: string;
  joinedAt: string;
  isOwner: boolean;
  nickname?: string;
}

/** Memories view: one visited place with a rating, review or photo */
export interface Memory {
  roomId: string;
  courseName: string;
  placeId: string;
  title: string;
  address: string;
  day: number;
  visitedAt: string | null;
  rating: number | null;
  review: string;
  photoUrl: string | null;
}

/** Supabase Realtime Broadcast event name used on channel `session-<roomId>` */
export const ROOM_EVENT = 'room_event';

/** Types sent inside ROOM_EVENT broadcasts */
export type RoomEventType = 'places_changed' | 'course_updated' | 'member_joined' | 'member_removed';

export type PlacesChangeAction = 'added' | 'removed' | 'updated' | 'reordered' | 'reacted';

export interface PlacesChangedData {
  action: PlacesChangeAction;
  titles?: string[];
  count?: number;
}

export interface MemberRemovedData {
  userId: string;
  nickname?: string;
}

/** Someone the user is connected with (함께하는 사람) */
export interface Connection {
  userId: string;
  nickname: string;
  isGuest: boolean;
  /** New courses the user creates include this person automatically */
  autoShare: boolean;
  connectedAt: string;
}

export interface CourseUpdatedData {
  displayName?: string;
  description?: string;
  schedule?: DateSchedule | null;
}
