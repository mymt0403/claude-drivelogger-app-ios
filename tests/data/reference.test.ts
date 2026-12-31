/**
 * Android 版のコードで計算した正解（tool/make_reference_test.dart）と突き合わせる。
 * Android 版のバックアップを復元するところから始め、集計・CSV・GPX が一致することを確かめる。
 */
import fs from 'node:fs';
import path from 'node:path';

import type { AppDatabase } from '../../src/data/appDatabase';
import { ExportService } from '../../src/data/exportService';
import { MunicipalityIndex } from '../../src/data/geo/municipalityIndex';
import { TrackRepository } from '../../src/data/trackRepository';
import { directionOf, RoutePlayback } from '../../src/domain/routePlayback';
import { chartSeries } from '../../src/domain/trackView';
import type { ChartKind } from '../../src/domain/trackView';
import { Workspace } from './support';

const root = path.join(__dirname, '..', '..');
const fixture = (name: string) => path.join(root, 'tests', 'fixtures', name);
const text = (file: string) => fs.readFileSync(file, 'utf8');
const expected = JSON.parse(text(fixture('reference.json')));
const ids: string[] = expected.ids;

let space: Workspace;
let db: AppDatabase;
let tracks: TrackRepository;
let service: ExportService;

beforeAll(async () => {
  space = new Workspace();
  db = await space.open('app.db');
  const places = MunicipalityIndex.decode(
    fs.readFileSync(path.join(root, 'assets', 'geo', 'municipalities.bin')),
  );
  tracks = new TrackRepository(db, async (lat, lon) => places.lookup(lat, lon));
  service = new ExportService(db, tracks, space.files('export'));
  expect(await service.restore(fixture('reference.dlbackup'))).toBe(ids.length);
});
afterAll(() => space.dispose());

/** 数値は、計算の順序による最後の桁の違いだけを許す。 */
function near(actual: unknown, wanted: unknown): void {
  if (Array.isArray(wanted)) {
    expect(actual).toHaveLength(wanted.length);
    wanted.forEach((w, i) => near((actual as unknown[])[i], w));
  } else if (typeof wanted === 'number' && !Number.isInteger(wanted)) {
    expect(Math.abs((actual as number) - wanted)).toBeLessThanOrEqual(1e-9 * Math.max(1, Math.abs(wanted)));
  } else {
    expect(actual).toEqual(wanted);
  }
}

test.each(ids.map((id, i) => [i, id]))('集計・色分け・グラフ・再生が一致する (%i)', async (_, id) => {
  const e = expected[id];
  const d = (await tracks.detail(id))!;
  const t = d.track;
  for (const key of ['distanceM', 'movingDistanceM', 'activeMs', 'movingMs', 'startOffsetMs', 'endOffsetMs'] as const) {
    near(t[key], e[key]);
  }
  near(t.segments.map((s) => [s[0].seq, s.at(-1)!.seq, s.length]), e.segments);
  near(d.stretches.map((s) => [s.band, s.points[0].seq, s.points.at(-1)!.seq]), e.stretches);
  near(d.marks.map((m) => [m.minutes, m.point.seq]), e.marks);
  expect([d.summary.origin_name, d.summary.destination_name]).toEqual([e.origin, e.destination]);
  for (const kind of ['distance', 'speed', 'altitude'] as ChartKind[]) {
    near(
      chartSeries(t, kind).map((l) => [l.length, l[0].x, l[0].y, l.at(-1)!.x, l.at(-1)!.y]),
      e.charts[kind],
    );
  }
  const play = new RoutePlayback(t.segments);
  near(play.durationMs, e.playbackMs);
  near(
    Array.from({ length: 21 }, (_x, i) => {
      const p = play.at((play.durationMs * i) / 20);
      return [p.lat, p.lon, p.headingRad, p.elapsedMs, p.distanceM, p.speedMps, directionOf(p.headingRad)];
    }),
    e.poses,
  );
});

test('CSVが1文字も違わない (AT-012)', async () => {
  const [recordings, points] = await service.writeCsv(ids);
  expect(text(recordings) === text(fixture('reference_recordings.csv'))).toBe(true);
  expect(text(points) === text(fixture('reference_points.csv'))).toBe(true);
});

test('GPXが1文字も違わない', async () => {
  const [gpx] = await service.writeGpx([ids[0]]);
  expect(text(gpx) === text(fixture('reference.gpx'))).toBe(true);
});

test('iOS 版の表の構成が Android 版と同じ', async () => {
  const other = await space.open('fresh.db');
  await other.sql.run('ATTACH DATABASE ? AS android', fixture('reference.dlbackup'));
  for (const table of ['recordings', 'track_points', 'spans', 'edits', 'summaries', 'settings']) {
    const read = (schema: string, pragma: string) =>
      other.sql.all(`SELECT * FROM pragma_${pragma}('${table}', '${schema}')`);
    const byName = (rows: Record<string, unknown>[]) =>
      rows
        .map((r) => ({ ...r, cid: null, dflt_value: r.dflt_value ?? null }))
        .sort((a, b) => String((a as { name?: unknown }).name).localeCompare(String((b as { name?: unknown }).name)));
    expect(byName(await read('main', 'table_info'))).toEqual(byName(await read('android', 'table_info')));
    expect(await read('main', 'foreign_key_list')).toEqual(await read('android', 'foreign_key_list'));
  }
});

test('同梱データで実在の公共施設の所在地を判定する (AT-019)', () => {
  const places = MunicipalityIndex.decode(
    fs.readFileSync(path.join(root, 'assets', 'geo', 'municipalities.bin')),
  );
  expect(places.items).toHaveLength(1898);
  expect(places.lookup(37.0505, 140.8877)).toBe('福島県いわき市');
  expect(places.lookup(35.6812, 139.7671)).toBe('東京都千代田区');
  expect(places.lookup(42.9017, 140.7585)).toBe('北海道虻田郡倶知安町');
  expect(places.lookup(26.2124, 127.6792)).toBe('沖縄県那覇市');
  expect(places.lookup(30, 150)).toBeNull();
});
