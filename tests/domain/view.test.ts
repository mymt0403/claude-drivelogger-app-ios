import { defaultQuery, applyQuery } from '../../src/domain/historyQuery';
import type { HistoryItem } from '../../src/domain/historyQuery';
import {
  defaultSettings,
  settingsFromMap,
  settingsToMap,
} from '../../src/domain/recordingSettings';
import { directionOf, RoutePlayback } from '../../src/domain/routePlayback';
import { analyzeTrack } from '../../src/domain/trackAnalyzer';
import { chartSeries, colorStretches, downsample, timeMarks } from '../../src/domain/trackView';
import { metersPerDegree, point, range } from '../helpers';

const run = (from: number, to: number, speed: number, offset = 0) =>
  range(from, to, (i) => point(i, i, offset + (i - from) * speed, { speedMps: speed }));

describe('色分け (AT-014)', () => {
  test('同じ速度帯を1本にまとめ、変わり目の点を共有する', () => {
    const s = colorStretches([[...run(0, 60, 5), ...run(61, 120, 25, 325)]]);
    expect(s[0].band).toBe('under20');
    expect(s.at(-1)!.band).toBe('over80');
    for (let i = 1; i < s.length; i++) {
      expect(s[i].points[0]).toBe(s[i - 1].points.at(-1));
      expect(s[i].band).not.toBe(s[i - 1].band);
    }
  });

  test('一瞬の速度の乱れでは色が変わらず、分断をまたがない', () => {
    const points = run(0, 60, 14);
    points[30] = point(30, 30, 420, { speedMps: 25 });
    expect(colorStretches([points]).map((s) => s.band)).toEqual(['from40']);
    const cut = colorStretches([run(0, 10, 10), run(20, 30, 10, 900)]);
    expect(cut.map((s) => [s.points[0].seq, s.points.at(-1)!.seq])).toEqual([
      [0, 10],
      [20, 30],
    ]);
  });

  test('端末の速度がなければ距離から求め、時間差がなければ未計測にする', () => {
    expect(colorStretches([[point(1, 0, 0), point(2, 10, 100)]])[0].band).toBe('from20');
    expect(colorStretches([[point(1, 5, 0), point(2, 5, 100)]])[0].band).toBeNull();
  });
});

describe('15分地点 (AT-015)', () => {
  const drive = () => range(0, 92, (i) => point(i, i * 30, i * 300, { speedMps: 10 }));
  const total = 46 * 60000;

  test('15分刻みで置き、ちょうど15分の記録にも付ける', () => {
    const marks = timeMarks(analyzeTrack({ points: drive(), totalElapsedMs: total }));
    expect(marks.map((m) => [m.minutes, m.point.seq])).toEqual([
      [15, 30],
      [30, 60],
      [45, 90],
    ]);
    const exact = analyzeTrack({ points: drive().slice(0, 31), totalElapsedMs: 900000 });
    expect(timeMarks(exact).map((m) => m.point.seq)).toEqual([30]);
    const short = analyzeTrack({ points: drive().slice(0, 30), totalElapsedMs: 899999 });
    expect(timeMarks(short)).toEqual([]);
  });

  test('一時停止の時間は数えず、近くに点がなければ置かない', () => {
    const paused = analyzeTrack({
      points: drive(),
      totalElapsedMs: total,
      pauses: [{ startMs: 301000, endMs: 601000 }],
    });
    expect(timeMarks(paused)[0].point.seq).toBe(40);
    const hole = analyzeTrack({
      points: drive().filter((p) => p.seq <= 25 || p.seq >= 35),
      totalElapsedMs: total,
      gaps: [{ startMs: 751000, endMs: 1049000 }],
    });
    expect(timeMarks(hole).map((m) => m.minutes)).toEqual([30, 45]);
  });
});

describe('グラフ (AT-013)', () => {
  const altitude = (p: { seq: number }) => ({
    altitudeM: p.seq,
    verticalAccuracyM: p.seq === 30 ? 80 : 5,
  });
  const summary = analyzeTrack({
    points: [...run(0, 60, 10), ...run(120, 180, 10, 900)].map((p) => ({ ...p, ...altitude(p) })),
    totalElapsedMs: 180000,
    gaps: [{ startMs: 60500, endMs: 119500 }],
  });

  test('欠損の前後を別の線にし、距離は途切れても積み上げる', () => {
    const d = chartSeries(summary, 'distance');
    expect(d).toHaveLength(2);
    expect(d[0].at(-1)!.y).toBeCloseTo(0.6, 3);
    expect(d[1][0].y).toBeCloseTo(0.6, 3);
    expect(d[1].at(-1)!.y).toBeCloseTo(1.2, 3);
  });

  test('速度は km/h、高度は精度の悪い点を除いて線を切る', () => {
    expect(chartSeries(summary, 'speed').flat().every((p) => Math.abs(p.y - 36) < 0.01)).toBe(true);
    const a = chartSeries(summary, 'altitude');
    expect(a).toHaveLength(3);
    expect([a[0].at(-1)!.y, a[1][0].y]).toEqual([29, 31]);
  });

  test('間引いても両端と最大・最小が残る', () => {
    const points = range(0, 9999, (x) => ({ x, y: x === 5000 ? 99 : x === 7000 ? -99 : 0 }));
    const d = downsample(points, 100);
    expect(d.length).toBeLessThanOrEqual(100);
    expect([d[0], d.at(-1)]).toEqual([points[0], points[9999]]);
    expect(d).toEqual(expect.arrayContaining([points[5000], points[7000]]));
    expect(d.every((p, i) => i === 0 || p.x > d[i - 1].x)).toBe(true);
  });
});

describe('走行の再生', () => {
  const north = (lat: number) => (lat - 35) * metersPerDegree;
  const go = (from: number, to: number, offset: number, speedMps = 10) =>
    range(from, to, (i) => point(i, i, offset + (i - from) * speedMps, { speedMps }));
  // 100m走り、5分停車し、さらに100m走る。その後、途切れて5km先から走る。
  const route = new RoutePlayback([
    [
      ...go(0, 10, 0),
      ...range(11, 310, (i) => point(i, i, 100, { speedMps: 0 })),
      ...go(311, 320, 110),
    ],
    go(500, 510, 5000),
  ]);

  test('停車を飛ばしても、記録の時間と距離を保つ', () => {
    expect(route.at(0).distanceM).toBe(0);
    expect(route.at(5500).distanceM).toBeCloseTo(55, 0);
    expect(route.at(5500).elapsedMs).toBe(5500);
    expect(route.durationMs).toBeLessThan(40000);
    const end = route.at(route.durationMs);
    expect(end.elapsedMs).toBe(510000);
    expect(end.distanceM).toBeCloseTo(300, 0);
  });

  test('途切れた間は、線のない所を走らない', () => {
    for (let t = 0; t <= route.durationMs; t += 100) {
      const n = north(route.at(t).lat);
      expect(n < 200.5 || n > 4999.5).toBe(true);
    }
  });

  test('記録の時刻から再生する位置を求める (A-45)', () => {
    expect(route.timeAt(0)).toBe(0);
    expect(Math.abs(route.at(route.timeAt(5500)).elapsedMs - 5500)).toBeLessThanOrEqual(1);
    expect(Math.abs(north(route.at(route.timeAt(150000)).lat) - 105)).toBeLessThan(6);
    expect(north(route.at(route.timeAt(400000)).lat)).toBeCloseTo(5000, 0);
    expect(route.timeAt(99999999)).toBe(route.durationMs);
  });

  test('動いていない記録と、点のない記録は再生できない', () => {
    expect(new RoutePlayback([]).isEmpty).toBe(true);
    const still = range(0, 99, (i) => point(i, i, i % 2, { speedMps: 0 }));
    expect(new RoutePlayback([still]).isEmpty).toBe(true);
  });

  test('向きを32方向に丸め、境目では今の向きを保つ (A-37)', () => {
    const d = (degrees: number, current?: number) =>
      directionOf((degrees * Math.PI) / 180, current);
    for (let i = 0; i < 32; i++) {
      for (const shift of [0, -360, 5.5, -5.5]) expect(d(i * 11.25 + shift)).toBe(i);
    }
    expect([d(7, 0), d(8, 0), d(-7, 0), d(-8, 0), d(180, 0)]).toEqual([0, 1, 0, 31, 16]);
  });
});

test('一覧を日付と出発地で絞り、並べ替える (AT-010, AT-011)', () => {
  const item = (id: string, day: number, hour: number, origin: string | null): HistoryItem => ({
    id,
    startedUtcMs: new Date(2026, 4, day, hour).getTime(),
    endedUtcMs: null,
    distanceM: null,
    activeMs: null,
    origin,
    destination: null,
    excluded: false,
  });
  const items = [item('b', 2, 0, '架空県北市'), item('c', 3, 23, '架空県南市'), item('a', 1, 12, null)];
  const ids = (q: object) => applyQuery(items, { ...defaultQuery, ...q }).map((i) => i.id);
  expect(ids({})).toEqual(['a', 'b', 'c']);
  expect(ids({ ascending: false })).toEqual(['c', 'b', 'a']);
  expect(ids({ from: new Date(2026, 4, 2), to: new Date(2026, 4, 3) })).toEqual(['b', 'c']);
  expect(ids({ to: new Date(2026, 4, 1) })).toEqual(['a']);
  expect(ids({ from: new Date(2026, 4, 2), origin: ' 架空県　南市 ' })).toEqual(['c']);
  expect(ids({ origin: '存在しない' })).toEqual([]);
});

test('壊れた設定値は既定値に戻し、正しい値は往復で保つ', () => {
  const broken = { interval_seconds: '7', interval_mode: 'x', accuracy_mode: '' };
  expect(settingsFromMap(broken)).toEqual(defaultSettings);
  const s = { ...defaultSettings, mode: 'distance', meters: 200, showTimeMarks: false } as const;
  expect(settingsFromMap(settingsToMap(s))).toEqual(s);
});
