'use client';

import type { CellObject, Row, Sheet } from 'write-excel-file/universal';

type XlsxSheet = Sheet<Blob>;
import { TRANSIT_MODE_LABELS } from '../types';
import { formatClock } from '../timeline';
import { formatDuration, readableTextOn } from '../utils';
import { naverSearchUrl } from '../links';
import { mixHex, themeDayColor, type ExportTheme } from '../theme';
import { detourLabel } from '../dayPlan';
import { describeLeg, exportFileName, type CourseExportModel, type ExportDay, type ExportPlanB, type ExportStop } from './model';

/*
 * Excel export: 요약 (summary), 일정 (one row per stop) and 보관함 (saved places).
 * Every color and the font come from `theme` (the app's CSS tokens at export time).
 */

const WON = '#,##0"원"';
const MINUTES = '0"분"';
const KM = '0.0"km"';

function hyperlink(url: string, label: string): CellObject {
  const safe = (s: string) => s.replace(/"/g, '""');
  // Written as-is into <f>, where OOXML formulas have no leading "="
  return { type: 'Formula', value: `HYPERLINK("${safe(url)}","${safe(label)}")` };
}

function styles(theme: ExportTheme) {
  const cell = (value: CellObject['value'] | null, extra: Partial<CellObject> = {}): CellObject => {
    // An empty cell keeps its borders and colors but can't carry a number format
    const empty = value === '' || value === null || value === undefined;
    const { format, ...style } = extra;
    return {
      value: empty ? undefined : value,
      ...(empty || format === undefined ? {} : { format }),
      textColor: theme.text,
      alignVertical: 'center',
      borderStyle: 'thin',
      borderColor: theme.border,
      ...style,
    };
  };
  const header = (value: string): CellObject => ({
    value,
    fontWeight: 'bold',
    textColor: readableTextOn(theme.accent),
    backgroundColor: theme.accent,
    align: 'center',
    alignVertical: 'center',
    borderStyle: 'thin',
    borderColor: theme.accent,
    height: 24,
  });
  const day = (dayNumber: number, label: string, extra: Partial<CellObject> = {}): CellObject => {
    const color = themeDayColor(theme, dayNumber);
    return cell(label, { backgroundColor: color, textColor: readableTextOn(color), fontWeight: 'bold', align: 'center', ...extra });
  };
  return { cell, header, day };
}

function summarySheet(model: CourseExportModel, theme: ExportTheme): XlsxSheet {
  const { cell, header, day } = styles(theme);
  const width = 7;
  const span = (value: string, extra: Partial<CellObject> = {}): Row =>
    [{ value, columnSpan: width, alignVertical: 'center', ...extra }, ...Array<null>(width - 1).fill(null)];
  const keyValue = (key: string, value: CellObject['value'], extra: Partial<CellObject> = {}): Row => [
    cell(key, { fontWeight: 'bold', textColor: theme.textSecondary, backgroundColor: theme.bgSecondary }),
    cell(value, { columnSpan: width - 1, ...extra }),
    ...Array<null>(width - 2).fill(null),
  ];

  const approx = model.totals.estimatedLegs > 0 ? '약 ' : '';
  const travelText = model.totals.travelMs > 0
    ? `${approx}${formatDuration(model.totals.travelMs)}${model.totals.distance > 0 ? ` · ${(model.totals.distance / 1000).toFixed(1)}km` : ''}`
    : '-';
  const data: Row[] = [
    span(`💕 ${model.title}`, { fontSize: 18, fontWeight: 'bold', textColor: theme.accent, height: 36 }),
    span([model.periodLabel, model.description].filter(Boolean).join('  ·  ') || 'DatingRoute 데이트 코스', { textColor: theme.textSecondary, height: 20 }),
    span(''),
    keyValue('이동 수단', `${TRANSIT_MODE_LABELS[model.mode]} ${model.routeReady ? '(실제 경로 기준)' : '(직선거리 기준 예상)'}`),
    keyValue('함께하는 사람', model.memberNames.join(', ') || '-'),
    keyValue('장소', `${model.totals.places}곳`),
    keyValue('총 이동', travelText),
    keyValue('교통비 (1인)', model.totals.fare, { format: WON, align: 'left' }),
    span(''),
    ['일차', '날짜', '장소 수', '예상 일정', '이동 시간', '이동 거리', '교통비 (1인)'].map(header),
    ...model.days.map((d): Row => [
      day(d.day, `Day ${d.day}`),
      cell(d.date ? d.label.replace(/^Day \d+ · /, '') : '-', { align: 'center' }),
      cell(d.stops.length, { align: 'center', format: '0"곳"' }),
      cell(d.start !== null && d.end !== null ? `${formatClock(d.start)} – ${formatClock(d.end)}` : '-', { align: 'center', textColor: d.overEnd ? theme.warning : theme.text }),
      cell(Math.round(d.travelMs / 60000), { format: MINUTES, align: 'right' }),
      cell(d.distance / 1000, { format: KM, align: 'right' }),
      cell(d.fare, { format: WON, align: 'right' }),
    ]),
    [
      cell('합계', { fontWeight: 'bold', align: 'center', backgroundColor: mixHex(theme.accent, theme.card, 0.88), topBorderStyle: 'medium', topBorderColor: theme.accent }),
      ...[
        '',
        model.totals.places,
        '',
        Math.round(model.totals.travelMs / 60000),
        model.totals.distance / 1000,
        model.totals.fare,
      ].map((value, i) => cell(value, {
        fontWeight: 'bold',
        align: i === 1 ? 'center' : 'right',
        format: [undefined, '0"곳"', undefined, MINUTES, KM, WON][i],
        backgroundColor: mixHex(theme.accent, theme.card, 0.88),
        topBorderStyle: 'medium',
        topBorderColor: theme.accent,
      })),
    ],
    span(''),
    span(`DatingRoute에서 ${model.createdAt.toLocaleString('ko-KR')}에 내보냄`, { textColor: theme.textTertiary, fontSize: 9 }),
  ];

  return {
    data,
    sheet: '요약',
    columns: [{ width: 14 }, { width: 18 }, { width: 10 }, { width: 18 }, { width: 12 }, { width: 12 }, { width: 14 }],
    showGridLines: false,
  };
}

/** One itinerary line: a main stop, or a 플랜B right after the stop it hangs off */
type ItineraryLine = { d: ExportDay; firstOfDay: boolean } & ({ kind: 'stop'; stop: ExportStop } | { kind: 'planB'; planB: ExportPlanB });

function itineraryLines(model: CourseExportModel): ItineraryLine[] {
  return model.days.flatMap((d) => {
    const planB = (after: number | null) => d.planB.filter((b) => b.afterNumber === after).map((b) => ({ d, kind: 'planB' as const, planB: b }));
    const lines = [
      ...planB(0),
      ...d.stops.flatMap((stop) => [{ d, kind: 'stop' as const, stop }, ...planB(stop.number)]),
      ...planB(null),
    ];
    return lines.map((line, i) => ({ ...line, firstOfDay: i === 0 }));
  });
}

function itinerarySheet(model: CourseExportModel, theme: ExportTheme): XlsxSheet {
  const { cell, header, day } = styles(theme);
  const lines = itineraryLines(model);
  const placeOf = (line: ItineraryLine) => (line.kind === 'stop' ? line.stop.place : line.planB.place);
  const hasMemories = lines.some((line) => {
    const place = placeOf(line);
    return place.visitedAt || place.rating || place.review;
  });

  const headers = [
    '일차', '날짜', '순서', '구분', '도착', '출발', '머무는 시간', '장소', '분류', '주소',
    '다음 장소까지', '이동 시간', '이동 거리', '교통비', '메모', '네이버 지도', '홈페이지',
    ...(hasMemories ? ['방문', '별점', '후기'] : []),
  ];
  const widths = [8, 16, 6, 8, 9, 9, 10, 26, 10, 36, 30, 10, 10, 10, 32, 12, 12, ...(hasMemories ? [12, 8, 32] : [])];

  const rows: Row[] = lines.map((line) => {
    const { d, firstOfDay } = line;
    // A heavier line where a new day starts
    const edge: Partial<CellObject> = firstOfDay && d !== model.days[0] ? { topBorderStyle: 'medium', topBorderColor: themeDayColor(theme, d.day) } : {};
    const c = (value: CellObject['value'], extra: Partial<CellObject> = {}) => cell(value, { ...edge, ...extra });
    const place = placeOf(line);
    const title = line.kind === 'stop' ? line.stop.title : line.planB.title;
    const homepage = place.link && /^https?:\/\//i.test(place.link) ? place.link : null;
    const visited = place.visitedAt ? new Date(place.visitedAt) : null;
    const muted = line.kind === 'planB' ? { textColor: theme.textSecondary } : {};

    let timing: Row;
    if (line.kind === 'stop') {
      const { stop } = line;
      const leg = stop.next?.leg && !stop.next.leg.estimated ? stop.next.leg : null;
      timing = [
        c(stop.number, { align: 'center' }),
        c('확정', { align: 'center' }),
        c(formatClock(stop.arrival), { align: 'center' }),
        c(formatClock(stop.departure), { align: 'center' }),
        c(stop.stay, { format: MINUTES, align: 'right' }),
        c(stop.title, { fontWeight: 'bold', wrap: true }),
        c(stop.facilityLabel, { align: 'center', textColor: theme.textSecondary }),
        c(place.roadAddress || place.address || '', { wrap: true, textColor: theme.textSecondary }),
        c(stop.next ? describeLeg(stop.next, model.mode) : '', { wrap: true, textColor: stop.next?.estimated ? theme.textTertiary : theme.text }),
        c(stop.next ? (leg ? Math.round(leg.duration / 60000) : stop.next.minutes) : '', { format: MINUTES, align: 'right' }),
        c(leg ? leg.distance / 1000 : '', { format: KM, align: 'right' }),
        c(leg?.fare ?? '', { format: WON, align: 'right' }),
        c(stop.memo, { wrap: true }),
      ];
    } else {
      const { planB } = line;
      timing = [
        c('B', { align: 'center', ...muted }),
        c('플랜B', { align: 'center', ...muted }),
        c(''),
        c(''),
        c(''),
        c(planB.title, { wrap: true, ...muted }),
        c(planB.facilityLabel, { align: 'center', textColor: theme.textSecondary }),
        c(place.roadAddress || place.address || '', { wrap: true, textColor: theme.textSecondary }),
        c(''),
        c(planB.extraMinutes !== null ? detourLabel(planB.extraMinutes) : '', { align: 'right', ...muted }),
        c(''),
        c(''),
        c(planB.memo, { wrap: true }),
      ];
    }

    return [
      day(d.day, `Day ${d.day}`, edge),
      c(d.date ? d.label.replace(/^Day \d+ · /, '') : '-', { align: 'center' }),
      ...timing,
      { ...hyperlink(naverSearchUrl(title), '지도 보기'), ...edge, textColor: theme.accent, align: 'center', alignVertical: 'center', borderStyle: 'thin', borderColor: theme.border },
      homepage
        ? { ...hyperlink(homepage, '홈페이지'), ...edge, textColor: theme.accent, align: 'center', alignVertical: 'center', borderStyle: 'thin', borderColor: theme.border }
        : c(''),
      ...(hasMemories ? [
        c(visited ? `${visited.getMonth() + 1}/${visited.getDate()}` : '', { align: 'center' }),
        c(place.rating ? '★'.repeat(place.rating) : '', { align: 'center', textColor: theme.warning }),
        c(place.review || '', { wrap: true }),
      ] : []),
    ];
  });

  return {
    data: [headers.map(header), ...rows],
    sheet: '일정',
    columns: widths.map((width) => ({ width })),
    stickyRowsCount: 1,
    stickyColumnsCount: 1,
    showGridLines: false,
  };
}

function storageSheet(model: CourseExportModel, theme: ExportTheme): XlsxSheet | null {
  if (model.storage.length === 0) return null;
  const { cell, header } = styles(theme);
  const headers = ['장소', '분류', '주소', '담긴 일정', '모두 찜', '메모', '네이버 지도'];
  const rows: Row[] = model.storage.map((s) => [
    cell(s.title, { fontWeight: 'bold', wrap: true }),
    cell(s.facilityLabel, { align: 'center', textColor: theme.textSecondary }),
    cell(s.place.roadAddress || s.place.address || '', { wrap: true, textColor: theme.textSecondary }),
    cell(s.assignedDays.length > 0 ? s.assignedDays.map((d) => `Day ${d}`).join(', ') : '-', { align: 'center' }),
    cell(s.lovedByAll ? '❤️' : '', { align: 'center' }),
    cell(s.memo, { wrap: true }),
    { ...hyperlink(naverSearchUrl(s.title), '지도 보기'), textColor: theme.accent, align: 'center', alignVertical: 'center', borderStyle: 'thin', borderColor: theme.border },
  ]);
  return {
    data: [headers.map(header), ...rows],
    sheet: '보관함',
    columns: [{ width: 26 }, { width: 10 }, { width: 36 }, { width: 14 }, { width: 8 }, { width: 32 }, { width: 12 }],
    stickyRowsCount: 1,
    showGridLines: false,
  };
}

export async function buildCourseWorkbook(model: CourseExportModel, theme: ExportTheme): Promise<Blob> {
  const { default: writeXlsxFile } = await import('write-excel-file/universal');
  const sheets = [summarySheet(model, theme), itinerarySheet(model, theme), storageSheet(model, theme)]
    .filter((s): s is XlsxSheet => !!s);
  return writeXlsxFile(sheets, { fontFamily: theme.sheetFont, fontSize: 10 }).toBlob();
}

/** Builds the workbook and starts the download. */
export async function downloadCourseExcel(model: CourseExportModel, theme: ExportTheme): Promise<void> {
  const blob = await buildCourseWorkbook(model, theme);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = exportFileName(model.title, 'xlsx');
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
