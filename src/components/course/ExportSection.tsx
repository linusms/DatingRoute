'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { CoursePlace, DateSchedule, DirectionResult, RoomMember, RouteLine, TransitMode } from '@/lib/types';
import { buildExportModel, exportFileName, type CourseExportModel } from '@/lib/export/model';
import { readExportTheme } from '@/lib/theme';
import { katechToWgs84 } from '@/lib/utils';
import RouteImageCard from '../export/RouteImageCard';

interface ExportSectionProps {
  places: CoursePlace[];
  /** The computed route, when it matches `transitMode` */
  directions: DirectionResult | null;
  routeLines: RouteLine[] | null;
  schedule: DateSchedule | null;
  transitMode: TransitMode;
  courseName: string;
  courseDescription: string;
  members: RoomMember[];
  onShowToast: (msg: string) => void;
}

type ImageState =
  | { status: 'idle' }
  | { status: 'drawing' }
  | { status: 'capturing'; model: CourseExportModel; maps: Record<number, string> }
  | { status: 'ready'; url: string; fileName: string }
  | { status: 'error'; message: string };

const MAP_WIDTH = 640;
const MAP_HEIGHT = 360;

async function waitForImages(root: HTMLElement) {
  await Promise.all(Array.from(root.querySelectorAll('img')).map((img) => (
    img.complete ? Promise.resolve() : new Promise<void>((resolve) => { img.onload = () => resolve(); img.onerror = () => resolve(); })
  )));
}

/** Export the course as a route image (map + schedule) or an Excel file. Both follow the app's design tokens. */
export default function ExportSection(props: ExportSectionProps) {
  const { places, directions, routeLines, schedule, transitMode, courseName, courseDescription, members, onShowToast } = props;
  const [image, setImage] = useState<ImageState>({ status: 'idle' });
  const [excelBusy, setExcelBusy] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);
  const urlRef = useRef<string | null>(null);

  const hasDayPlaces = places.some((p) => (p.day ?? 0) > 0);
  const routeReady = !!directions && directions.mode === transitMode;

  const makeModel = useCallback(() => buildExportModel({
    places,
    directions: routeReady ? directions : null,
    routeLines: routeReady ? routeLines : null,
    schedule,
    mode: transitMode,
    courseName,
    courseDescription,
    members,
  }), [places, routeReady, directions, routeLines, schedule, transitMode, courseName, courseDescription, members]);

  const releaseUrl = () => {
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    urlRef.current = null;
  };
  useEffect(() => releaseUrl, []);

  // Bumped on every start and close, so a run that was closed midway can't reopen the dialog
  const runRef = useRef(0);

  const closeImage = () => {
    runRef.current++;
    releaseUrl();
    setImage({ status: 'idle' });
  };

  const startImage = async () => {
    const run = ++runRef.current;
    releaseUrl();
    setImage({ status: 'drawing' });
    try {
      const theme = readExportTheme();
      const model = makeModel();
      const maps: Record<number, string> = {};
      for (const day of model.days) {
        const pins = day.stops.map((s) => {
          const { lng, lat } = katechToWgs84(s.place.mapx, s.place.mapy);
          return { lng, lat, label: String(s.number) };
        });
        try {
          const { renderDayMap } = await import('@/lib/export/routeMap');
          maps[day.day] = await renderDayMap({ day: day.day, pins, lines: day.lines, width: MAP_WIDTH, height: MAP_HEIGHT, theme });
        } catch (err) {
          console.warn('[export] map image failed', err);
        }
      }
      if (run !== runRef.current) return;
      // The card renders off-screen next; the effect below captures it
      setImage({ status: 'capturing', model, maps });
    } catch (err) {
      console.error('[export] image', err);
      if (run === runRef.current) setImage({ status: 'error', message: '이미지를 만들지 못했어요. 잠시 후 다시 시도해주세요.' });
    }
  };

  useEffect(() => {
    if (image.status !== 'capturing') return;
    const card = cardRef.current;
    if (!card) return;
    const fileName = exportFileName(image.model.title, 'png');
    let cancelled = false;
    (async () => {
      await document.fonts?.ready;
      await waitForImages(card);
      const html2canvas = (await import('html2canvas')).default;
      const canvas = await html2canvas(card, {
        scale: 2,
        backgroundColor: readExportTheme().card,
        logging: false,
        windowWidth: 1024,
        // The card sits off-screen; bring it to the origin inside html2canvas' copy of the page
        onclone: (doc) => {
          const stage = doc.querySelector<HTMLElement>('.rx-stage');
          if (stage) stage.style.left = '0px';
        },
      });
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (cancelled) return;
      if (!blob) throw new Error('empty image');
      const url = URL.createObjectURL(blob);
      urlRef.current = url;
      setImage({ status: 'ready', url, fileName });
    })().catch((err) => {
      console.error('[export] capture', err);
      if (!cancelled) setImage({ status: 'error', message: '이미지를 만들지 못했어요. 잠시 후 다시 시도해주세요.' });
    });
    return () => { cancelled = true; };
  }, [image]);

  const exportExcel = async () => {
    setExcelBusy(true);
    try {
      const { downloadCourseExcel } = await import('@/lib/export/excel');
      await downloadCourseExcel(makeModel(), readExportTheme());
      onShowToast('엑셀 파일을 저장했어요');
    } catch (err) {
      console.error('[export] excel', err);
      onShowToast('엑셀 파일을 만들지 못했어요');
    } finally {
      setExcelBusy(false);
    }
  };

  const imageBusy = image.status === 'drawing' || image.status === 'capturing';

  return (
    <>
      <div className="cb-export">
        <div className="cb-export-head">
          <span className="cb-export-title">📤 내보내기</span>
          {hasDayPlaces && !routeReady && <span className="cb-export-hint">경로를 생성하면 실제 이동 경로가 담겨요</span>}
        </div>
        <div className="cb-export-buttons">
          <button type="button" className="cb-export-btn" onClick={startImage} disabled={!hasDayPlaces || imageBusy}>
            <span className="cb-export-icon" aria-hidden="true">🖼️</span>
            <span className="cb-export-text">
              <strong>경로 이미지</strong>
              <small>{hasDayPlaces ? '지도와 일정을 한 장에' : '일정에 장소를 담아주세요'}</small>
            </span>
          </button>
          <button type="button" className="cb-export-btn" onClick={exportExcel} disabled={excelBusy}>
            <span className="cb-export-icon" aria-hidden="true">📊</span>
            <span className="cb-export-text">
              <strong>{excelBusy ? '만드는 중…' : '엑셀 파일'}</strong>
              <small>장소·시간·메모 정리</small>
            </span>
          </button>
        </div>
      </div>

      {/* On <body>, so the sidebar's stacking context can't put the map controls above it */}
      {image.status !== 'idle' && createPortal(
        <div className="modal-overlay" onClick={closeImage}>
          <div className="modal cb-export-modal" role="dialog" aria-label="경로 이미지" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>🖼️ 경로 이미지</h3>
              <button className="modal-close" onClick={closeImage} aria-label="닫기">✕</button>
            </div>
            <div className="modal-body">
              {imageBusy && (
                <div className="cb-export-progress" role="status">
                  <span className="cb-spinner" aria-hidden="true" /> 지도와 일정을 그리는 중…
                </div>
              )}
              {image.status === 'ready' && (
                // A local blob URL: next/image can't optimize it
                // eslint-disable-next-line @next/next/no-img-element
                <img className="cb-export-preview" src={image.url} alt="경로 이미지 미리보기" />
              )}
              {image.status === 'error' && <p className="modal-text error">{image.message}</p>}
            </div>
            {image.status === 'ready' && (
              <div className="modal-footer cb-export-footer">
                <span className="cb-export-tip">휴대폰에서는 이미지를 길게 눌러 사진에 저장할 수도 있어요</span>
                <a className="btn btn-primary" href={image.url} download={image.fileName}>⬇️ 이미지 저장</a>
              </div>
            )}
          </div>
        </div>,
        document.body,
      )}

      {image.status === 'capturing' && createPortal(
        <div className="rx-stage" aria-hidden="true">
          <RouteImageCard ref={cardRef} model={image.model} maps={image.maps} />
        </div>,
        document.body,
      )}
    </>
  );
}
