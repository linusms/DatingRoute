import {
  FACILITY_ICONS,
  FACILITY_LABELS,
  type CoursePlace,
  type DateSchedule,
  type DirectionLeg,
  type DirectionResult,
  type FacilityType,
  type RoomMember,
  type RouteLine,
  type TransitMode,
} from '../types';
import { formatDistance, formatDuration, parseCategoryToFacility, stripHtml } from '../utils';
import { computeDayTimeline, dateOfDay, WEEKDAYS_KO } from '../timeline';

/*
 * One description of the course shared by both exports (route image and Excel), so they always
 * agree on order, times, travel and totals.
 */

export interface ExportStop {
  place: CoursePlace;
  title: string;
  number: number;
  facility: FacilityType;
  facilityLabel: string;
  facilityIcon: string;
  arrival: number; // minutes from midnight
  departure: number;
  stay: number;
  /** Travel to the next stop of the same day (undefined for the last one) */
  next?: {
    minutes: number;
    estimated: boolean;
    leg: DirectionLeg | null;
  };
}

export interface ExportDay {
  day: number;
  date: string | null;
  /** "Day 1 · 11월 28일 (금)" */
  label: string;
  stops: ExportStop[];
  start: number | null;
  end: number | null;
  overEnd: boolean;
  /** Exact for routed legs, estimated for the rest */
  travelMs: number;
  /** Legs whose time is a straight-line estimate */
  estimatedLegs: number;
  distance: number; // meters (route legs only)
  fare: number;
  cost: number;
  lines: RouteLine[];
}

export interface ExportStoragePlace {
  place: CoursePlace;
  title: string;
  facilityLabel: string;
  /** Days this place was added to */
  assignedDays: number[];
  /** Everyone in the course reacted with ❤️ */
  lovedByAll: boolean;
}

export interface CourseExportModel {
  title: string;
  description: string;
  schedule: DateSchedule | null;
  mode: TransitMode;
  /** Travel comes from computed routes (not straight-line estimates) */
  routeReady: boolean;
  days: ExportDay[];
  storage: ExportStoragePlace[];
  memberNames: string[];
  /** "2026.11.28 (토) – 11.29 (일) · 12:00–22:00" */
  periodLabel: string;
  totals: { places: number; travelMs: number; estimatedLegs: number; distance: number; fare: number; cost: number };
  createdAt: Date;
}

function shortDate(iso: string, withYear: boolean): string {
  const d = new Date(`${iso}T00:00:00`);
  const md = `${d.getMonth() + 1}.${d.getDate()} (${WEEKDAYS_KO[d.getDay()]})`;
  return withYear ? `${d.getFullYear()}.${md}` : md;
}

export function exportDayLabel(schedule: DateSchedule | null, day: number): string {
  const iso = dateOfDay(schedule, day);
  if (!iso) return `Day ${day}`;
  const d = new Date(`${iso}T00:00:00`);
  return `Day ${day} · ${d.getMonth() + 1}월 ${d.getDate()}일 (${WEEKDAYS_KO[d.getDay()]})`;
}

function periodLabel(schedule: DateSchedule | null): string {
  if (!schedule?.startDate) return '';
  const end = schedule.endDate && schedule.endDate !== schedule.startDate ? ` – ${shortDate(schedule.endDate, false)}` : '';
  const time = schedule.startTime && schedule.endTime ? ` · ${schedule.startTime}–${schedule.endTime}` : '';
  return `${shortDate(schedule.startDate, true)}${end}${time}`;
}

interface BuildInput {
  places: CoursePlace[];
  /** Only used when it was computed for `mode` */
  directions: DirectionResult | null;
  routeLines: RouteLine[] | null;
  schedule: DateSchedule | null;
  mode: TransitMode;
  courseName: string;
  courseDescription: string;
  members: RoomMember[];
}

export function buildExportModel(input: BuildInput): CourseExportModel {
  const { places, schedule, mode } = input;
  const directions = input.directions && input.directions.mode === mode ? input.directions : null;
  const legs = directions?.legs ?? [];
  const legByFrom = new Map(legs.filter((l) => l.fromId).map((l) => [l.fromId as string, l]));

  const byDay = new Map<number, CoursePlace[]>();
  for (const p of places) {
    const d = p.day ?? 0;
    if (d > 0) (byDay.get(d) ?? byDay.set(d, []).get(d)!).push(p);
  }

  const days: ExportDay[] = Array.from(byDay.keys()).sort((a, b) => a - b).map((day) => {
    const list = byDay.get(day)!;
    const timeline = computeDayTimeline(list, schedule, mode, legs);
    const stops: ExportStop[] = list.map((place, i) => {
      const t = timeline.get(place.id)!;
      const facility = parseCategoryToFacility(place.category);
      return {
        place,
        title: stripHtml(place.title),
        number: i + 1,
        facility,
        facilityLabel: FACILITY_LABELS[facility],
        facilityIcon: FACILITY_ICONS[facility],
        arrival: t.arrival,
        departure: t.departure,
        stay: t.stay,
        next: i < list.length - 1 && t.travelNext !== undefined
          ? { minutes: t.travelNext, estimated: !!t.travelEstimated, leg: legByFrom.get(place.id) ?? null }
          : undefined,
      };
    });
    const dayLegs = stops.map((s) => s.next?.leg).filter((l): l is DirectionLeg => !!l);
    const last = stops[stops.length - 1];
    return {
      day,
      date: dateOfDay(schedule, day),
      label: exportDayLabel(schedule, day),
      stops,
      start: stops[0]?.arrival ?? null,
      end: last?.departure ?? null,
      overEnd: stops.some((s) => timeline.get(s.place.id)?.overEnd),
      // Same numbers as the app's summary: leg durations when routed, the timeline's estimate otherwise
      travelMs: stops.reduce((sum, s) => (s.next ? sum + (s.next.leg ? s.next.leg.duration : s.next.minutes * 60000) : sum), 0),
      estimatedLegs: stops.filter((s) => s.next && (!s.next.leg || s.next.leg.estimated)).length,
      distance: dayLegs.reduce((sum, l) => sum + l.distance, 0),
      fare: dayLegs.reduce((sum, l) => sum + (l.fare ?? 0), 0),
      cost: list.reduce((sum, p) => sum + (p.cost ?? 0), 0),
      lines: (input.routeLines ?? []).filter((l) => l.day === day),
    };
  });

  return {
    title: input.courseName?.trim() || '나의 데이트 코스',
    description: input.courseDescription?.trim() || '',
    schedule,
    mode,
    routeReady: !!directions && legs.some((l) => !l.estimated),
    days,
    storage: places.filter((p) => (p.day ?? 0) === 0).map((place) => {
      const title = stripHtml(place.title);
      return {
        place,
        title,
        facilityLabel: FACILITY_LABELS[parseCategoryToFacility(place.category)],
        assignedDays: Array.from(new Set(places.filter((o) => (o.day ?? 0) > 0 && stripHtml(o.title) === title).map((o) => o.day as number))).sort((a, b) => a - b),
        lovedByAll: input.members.length >= 2 && input.members.every((m) => place.reactions?.[m.userId] === '❤️'),
      };
    }),
    memberNames: input.members.map((m) => m.nickname).filter((n): n is string => !!n),
    periodLabel: periodLabel(schedule),
    totals: {
      places: days.reduce((sum, d) => sum + d.stops.length, 0),
      travelMs: days.reduce((sum, d) => sum + d.travelMs, 0),
      estimatedLegs: days.reduce((sum, d) => sum + d.estimatedLegs, 0),
      distance: days.reduce((sum, d) => sum + d.distance, 0),
      fare: days.reduce((sum, d) => sum + d.fare, 0),
      cost: days.reduce((sum, d) => sum + d.cost, 0),
    },
    createdAt: new Date(),
  };
}

/** "성수 데이트_데이트코스" → safe file name (no path characters). */
export function exportFileName(title: string, extension: string): string {
  const base = title.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || '데이트코스';
  return `${base}.${extension}`;
}

/** Describes how to travel a leg in one line: "2호선 › 7호선 (32분, 1,500원)", "도보 8분 · 550m". */
export function describeLeg(next: NonNullable<ExportStop['next']>, mode: TransitMode): string {
  const leg = next.leg;
  if (!leg || leg.estimated) return `약 ${next.minutes}분 (예상)`;
  const minutes = formatDuration(leg.duration);
  const km = formatDistance(leg.distance);
  if (mode === 'transit' && !leg.walkInstead) {
    const rides = (leg.segments ?? []).filter((s) => s.kind !== 'walk').map((s) => s.name || '').filter(Boolean);
    if (rides.length > 0) return `${rides.join(' › ')} · ${minutes}`;
  }
  const how = mode === 'driving' ? '자동차' : '도보';
  return `${how} ${minutes} · ${km}`;
}
