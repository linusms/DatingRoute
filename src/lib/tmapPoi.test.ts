import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fetchMock = vi.fn();
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
const originalKey = process.env.TMAP_APP_KEY;

/** A fresh module each time: its cache and pause start empty */
async function load() {
  vi.resetModules();
  return (await import('./tmapPoi')).getTmapPlaceHours;
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  process.env.TMAP_APP_KEY = 'test-key';
});

afterEach(() => {
  vi.unstubAllGlobals();
  if (originalKey === undefined) delete process.env.TMAP_APP_KEY;
  else process.env.TMAP_APP_KEY = originalKey;
});

describe('getTmapPlaceHours', () => {
  it('picks the first name match within 300m and parses its hours', async () => {
    const getTmapPlaceHours = await load();
    fetchMock
      .mockResolvedValueOnce(json({ searchPoiInfo: { pois: { poi: [
        { id: '1', name: '블루보틀 강남', noorLat: '37.6', noorLon: '127.0' },
        { id: '2', name: '블루보틀 성수카페', noorLat: '37.5446', noorLon: '127.0559' },
      ] } } }))
      .mockResolvedValueOnce(json({ poiDetailInfo: { additionalInfo: '[영업시간]매일 08:00~20:00;' } }));
    const info = await getTmapPlaceHours('블루보틀', 37.5446, 127.0559);
    expect(info).toMatchObject({ found: true, source: 'TMAP', hours: '매일 08:00~20:00' });
    expect(info!.week!.days[0]).toEqual([{ open: 480, close: 1200 }]);
    expect(String(fetchMock.mock.calls[1][0])).toContain('/tmap/pois/2?');
    expect(fetchMock.mock.calls[0][1].headers).toMatchObject({ appKey: 'test-key' });
  });

  it('caches a miss for the same place', async () => {
    const getTmapPlaceHours = await load();
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    expect(await getTmapPlaceHours('없는곳', 37.5, 127)).toBeNull();
    expect(await getTmapPlaceHours('없는곳', 37.5, 127)).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('skips a name match farther than 300m', async () => {
    const getTmapPlaceHours = await load();
    fetchMock.mockResolvedValueOnce(json({ searchPoiInfo: { pois: { poi: [{ id: '1', name: '블루보틀 강남', noorLat: '37.6', noorLon: '127.0' }] } } }));
    expect(await getTmapPlaceHours('블루보틀', 37.5446, 127.0559)).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('caches a place without an hours section as a miss', async () => {
    const getTmapPlaceHours = await load();
    fetchMock
      .mockResolvedValueOnce(json({ searchPoiInfo: { pois: { poi: [{ id: '7', name: '카페', noorLat: '37.5', noorLon: '127' }] } } }))
      .mockResolvedValueOnce(json({ poiDetailInfo: { additionalInfo: '[주차]가능;' } }));
    expect(await getTmapPlaceHours('카페', 37.5, 127)).toBeNull();
    expect(await getTmapPlaceHours('카페', 37.5, 127)).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('pauses POI lookups after 429', async () => {
    const getTmapPlaceHours = await load();
    fetchMock.mockResolvedValueOnce(new Response('', { status: 429 }));
    expect(await getTmapPlaceHours('A', 37.5, 127)).toBeNull();
    expect(await getTmapPlaceHours('B', 37.5, 127)).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('pauses on quota wording in a 4xx body', async () => {
    const getTmapPlaceHours = await load();
    fetchMock.mockResolvedValueOnce(new Response('{"error":{"code":"QUOTA_EXCEEDED"}}', { status: 400 }));
    await getTmapPlaceHours('A', 37.5, 127);
    await getTmapPlaceHours('B', 37.5, 127);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('does not cache network errors', async () => {
    const getTmapPlaceHours = await load();
    fetchMock.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(new Response(null, { status: 204 }));
    await getTmapPlaceHours('A', 37.5, 127);
    await getTmapPlaceHours('A', 37.5, 127);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('returns null without a key', async () => {
    const getTmapPlaceHours = await load();
    delete process.env.TMAP_APP_KEY;
    expect(await getTmapPlaceHours('A', 37.5, 127)).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
