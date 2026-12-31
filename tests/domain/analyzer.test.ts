import { activeExclusions, activeStartSeq } from '../../src/domain/editHistory';
import { speedBandOf } from '../../src/domain/speedBand';
import { stepByTime } from '../../src/domain/timeStep';
import {
  activeAt,
  analyzeTrack,
  averageSpeedMps,
  movingAverageSpeedMps,
} from '../../src/domain/trackAnalyzer';
import { cruise, point, range } from '../helpers';

describe('距離と時間', () => {
  test('等速走行の距離と平均速度', () => {
    const s = analyzeTrack({ points: cruise(0, 100), totalElapsedMs: 100000 });
    expect(s.distanceM).toBeCloseTo(1000, 2);
    expect(averageSpeedMps(s)).toBeCloseTo(10, 3);
    expect(movingAverageSpeedMps(s)).toBeCloseTo(10, 3);
    expect(s.segments).toHaveLength(1);
  });

  test('点がない・0秒の記録では速度を算出しない', () => {
    const s = analyzeTrack({ points: [], totalElapsedMs: 0 });
    expect(s.distanceM).toBe(0);
    expect(averageSpeedMps(s)).toBeNull();
    expect(movingAverageSpeedMps(s)).toBeNull();
  });

  test('信号待ちは走行時間に含み、移動時間には含まない (AT-008)', () => {
    const points = [
      ...cruise(0, 50),
      ...range(51, 110, (i) => point(i, i, 500, { speedMps: 0 })),
      ...range(111, 160, (i) => point(i, i, 500 + (i - 110) * 10, { speedMps: 10 })),
    ];
    const s = analyzeTrack({ points, totalElapsedMs: 160000 });
    expect(s.activeMs).toBe(160000);
    expect(s.movingMs).toBe(100000);
    expect(averageSpeedMps(s)).toBeCloseTo(1000 / 160, 2);
    expect(movingAverageSpeedMps(s)).toBeCloseTo(10, 2);
  });

  test('一時停止は走行時間から除き、前後を結ばない (AT-009)', () => {
    const points = [
      ...cruise(0, 10),
      ...range(11, 20, (i) => point(i, i + 100, 5000 + (i - 11) * 10, { speedMps: 10 })),
    ];
    const s = analyzeTrack({
      points,
      totalElapsedMs: 120000,
      pauses: [{ startMs: 10500, endMs: 110500 }],
    });
    expect(s.activeMs).toBe(20000);
    expect(s.segments).toHaveLength(2);
    expect(s.distanceM).toBeCloseTo(190, 2);
  });

  test('重なる一時停止と記録範囲外の一時停止を二重に引かない', () => {
    const s = analyzeTrack({
      points: [],
      totalElapsedMs: 100000,
      pauses: [
        { startMs: 10000, endMs: 30000 },
        { startMs: 20000, endMs: 40000 },
        { startMs: 90000, endMs: 200000 },
      ],
    });
    expect(s.activeMs).toBe(60000);
  });
});

describe('品質', () => {
  test('受信途絶をまたいで結ばず、時間には含める', () => {
    const s = analyzeTrack({
      points: [...cruise(0, 10), ...cruise(60, 70)],
      totalElapsedMs: 70000,
      gaps: [{ startMs: 10000, endMs: 60000 }],
    });
    expect(s.segments).toHaveLength(2);
    expect(s.distanceM).toBeCloseTo(200, 2);
    expect(s.activeMs).toBe(70000);
  });

  test('精度不良の点を除く。境界値の50mは有効 (AT-007)', () => {
    const s = analyzeTrack({
      points: [
        point(0, 0, 0),
        point(1, 1, 10, { horizontalAccuracyM: 50 }),
        point(2, 2, 60, { horizontalAccuracyM: 50.1 }),
        point(3, 3, 30),
      ],
      totalElapsedMs: 3000,
    });
    expect(s.quality.get(1)).toBe('valid');
    expect(s.quality.get(2)).toBe('lowAccuracy');
    expect(s.distanceM).toBeCloseTo(30, 2);
  });

  test('単発の位置飛びを除き、経路は続ける', () => {
    const points = cruise(0, 10);
    points[5] = point(5, 5, 5000);
    const s = analyzeTrack({ points, totalElapsedMs: 10000 });
    expect(s.quality.get(5)).toBe('jump');
    expect(s.segments).toHaveLength(1);
    expect(s.distanceM).toBeCloseTo(100, 2);
  });

  test('最初の点が外れていても、以降の全点を失わない', () => {
    const points = cruise(0, 10);
    points[0] = point(0, 0, 90000);
    const s = analyzeTrack({ points, totalElapsedMs: 10000 });
    expect(s.distanceM).toBeCloseTo(90, 2);
    expect(s.quality.get(1)).toBe('valid');
  });

  test('同時刻の重複点でゼロ除算しない', () => {
    const s = analyzeTrack({
      points: [point(0, 0, 0), point(1, 0, 0), point(2, 1, 10)],
      totalElapsedMs: 1000,
    });
    expect(s.distanceM).toBeCloseTo(10, 2);
  });
});

describe('区間削除と開始地点', () => {
  test('前後を結ばず、時間も除く (AT-016)', () => {
    const s = analyzeTrack({
      points: cruise(0, 100),
      totalElapsedMs: 100000,
      excluded: [{ fromSeq: 40, toSeq: 60 }],
    });
    expect(s.segments).toHaveLength(2);
    expect(s.distanceM).toBeCloseTo(780, 2);
    expect(s.activeMs).toBe(80000);
    expect(s.quality.get(40)).toBe('excludedByUser');
    expect(s.quality.get(60)).toBe('excludedByUser');
  });

  test('始点・終点を含む削除で、開始と終了を残った点の時刻にする (A-46)', () => {
    const points = cruise(0, 100);
    points[0] = point(0, 0, 0, { horizontalAccuracyM: 500 });
    const without = (excluded: { fromSeq: number; toSeq: number }[]) =>
      analyzeTrack({ points, totalElapsedMs: 105000, excluded });
    const head = { fromSeq: 1, toSeq: 20 };
    const tail = { fromSeq: 81, toSeq: 100 };
    const s = without([head, tail]);
    expect(s.startOffsetMs).toBe(21000);
    expect(s.endOffsetMs).toBe(80000);
    expect(s.activeMs).toBe(59000);
    expect(activeAt(s, 21000)).toBe(0);
    expect(activeAt(s, 105000)).toBe(59000);
    expect(without([head]).endOffsetMs).toBeNull();
    expect(without([tail]).startOffsetMs).toBe(0);
    // すべて削除した時は、元の日時のままにする。
    const none = without([{ fromSeq: 0, toSeq: 100 }]);
    expect(none.segments).toHaveLength(0);
    expect([none.startOffsetMs, none.endOffsetMs]).toEqual([0, null]);
  });

  test('以前に開始地点を変えた記録は、前の点を除いて計算する (AT-025)', () => {
    const s = analyzeTrack({
      points: cruise(0, 100),
      totalElapsedMs: 100000,
      startSeq: 41,
      excluded: [{ fromSeq: 30, toSeq: 60 }],
      pauses: [{ startMs: 10000, endMs: 20000 }],
    });
    expect(s.segments[0][0].seq).toBe(61);
    expect(s.startOffsetMs).toBe(61000);
    expect(s.activeMs).toBe(39000);
    expect(s.quality.get(40)).toBe('beforeStart');
  });

  test('有効な編集だけを使う', () => {
    const edit = (id: number, kind: 'exclude' | 'start', seq: number, reverted = false) => ({
      id,
      kind,
      reverted,
      section: { fromSeq: seq, toSeq: seq },
    });
    const edits = [edit(1, 'start', 5), edit(2, 'start', 9, true), edit(3, 'exclude', 7)];
    expect(activeStartSeq(edits)).toBe(5);
    expect(activeExclusions(edits)).toEqual([{ fromSeq: 7, toSeq: 7 }]);
    expect(activeStartSeq([])).toBeNull();
  });
});

test('速度帯の境界値 (AT-014)', () => {
  expect([19.99, 20, 40, 60, 79.99, 80].map(speedBandOf)).toEqual([
    'under20',
    'from20',
    'from40',
    'from60',
    'from60',
    'over80',
  ]);
});

test('編集の矢印は、時刻に最も近い点へ動き、必ず1つは動く', () => {
  const uneven = [0, 1003, 1998, 3001, 3999, 5002, 6000];
  expect(stepByTime(uneven, 1, 1000)).toBe(2);
  expect(stepByTime(uneven, 0, 5000)).toBe(5);
  expect(stepByTime(uneven, 6, -5000)).toBe(1);
  const sparse = [0, 60000, 120000];
  expect(stepByTime(sparse, 0, 1000)).toBe(1);
  expect(stepByTime(sparse, 1, -1000)).toBe(0);
  expect(stepByTime(sparse, 0, 300000)).toBe(2);
  expect(stepByTime(sparse, 2, 1000)).toBe(2);
  expect(stepByTime(sparse, 0, -1000)).toBe(0);
});
