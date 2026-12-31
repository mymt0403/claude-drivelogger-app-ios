import { filterFixes, initialFilterState } from '../../src/domain/fixFilter';
import type { FilterState } from '../../src/domain/fixFilter';
import type { ElapsedRange, TrackPoint } from '../../src/domain/models';
import { cruise, point, range } from '../helpers';

const seqs = (points: readonly TrackPoint[]) => points.map((p) => p.seq);

test('時間間隔で間引き、終了時に最後の点を残す', () => {
  const r = filterFixes(initialFilterState, cruise(1, 13), [], 'time', 5, 13000);
  expect(seqs(r.saved)).toEqual([1, 6, 11, 13]);
  expect(r.gaps).toEqual([]);
});

test('距離間隔では、停車と発進の時点を残す', () => {
  const fixes = [
    ...cruise(1, 12),
    ...range(13, 60, (i) => point(i, i, 120, { speedMps: 0 })),
    ...range(61, 70, (i) => point(i, i, 120 + (i - 60) * 10, { speedMps: 10 })),
  ];
  const r = filterFixes(initialFilterState, fixes, [], 'distance', 50, 70000);
  // 60は発進の直前、61は発進の時点。
  expect(seqs(r.saved)).toEqual(expect.arrayContaining([1, 13, 60, 61, 70]));
  expect(r.saved.length).toBeLessThan(10);
});

test('受信途絶を区間として残し、直前と直後の点を保存する', () => {
  const r = filterFixes(
    initialFilterState,
    [...cruise(1, 7), ...cruise(60, 62)],
    [],
    'time',
    5,
    62000,
  );
  expect(seqs(r.saved)).toEqual([1, 6, 7, 60, 62]);
  expect(r.gaps).toEqual([{ startMs: 7000, endMs: 60000 }]);
});

test('最初の受信が遅れた時と、受信できないまま終えた時も途絶を残す', () => {
  const r = filterFixes(initialFilterState, cruise(50, 52), [], 'time', 1, 120000);
  expect(r.gaps).toEqual([
    { startMs: 0, endMs: 50000 },
    { startMs: 52000, endMs: 120000 },
  ]);
  const none = filterFixes(initialFilterState, [], [], 'time', 1, 40000);
  expect(none.gaps).toEqual([{ startMs: 0, endMs: 40000 }]);
});

test('一時停止の直前と再開直後の点を残し、停止中は途絶とみなさない', () => {
  const pause: ElapsedRange = { startMs: 8500, endMs: 100500 };
  const fixes = [...cruise(1, 8), point(9, 9, 90), ...cruise(101, 103)];
  const r = filterFixes(initialFilterState, fixes, [pause], 'time', 5, 103000);
  expect(seqs(r.saved)).toEqual([1, 6, 8, 101, 103]);
  expect(r.gaps).toEqual([]);
});

test('古い時刻の点は使わない', () => {
  const fixes = [point(1, 5, 0), point(2, 3, 500), point(3, 6, 10)];
  expect(seqs(filterFixes(initialFilterState, fixes, [], 'time', 1).saved)).toEqual([1, 3]);
});

test.each([['time', 5] as const, ['distance', 50] as const])(
  '何回に分けて取り込んでも、途中でやり直しても、同じ結果になる (%s)',
  (mode, value) => {
    const fixes = [
      ...cruise(1, 40),
      ...range(41, 70, (i) => point(i, i, 400, { speedMps: 0 })),
      ...cruise(71, 90),
      ...cruise(150, 200),
      ...cruise(300, 340),
    ];
    const breaks = [{ startMs: 200500, endMs: 299500 }];
    const whole = filterFixes(initialFilterState, fixes, breaks, mode, value, 345000);
    expect(whole.gaps).toEqual([{ startMs: 90000, endMs: 150000 }]);
    for (const size of [1, 7, 30]) {
      let state: FilterState = initialFilterState;
      const saved: TrackPoint[] = [];
      const gaps: ElapsedRange[] = [];
      for (let i = 0; i <= fixes.length; i += size) {
        // 前回と重なる範囲を渡しても、二重に保存しない。保存した途中経過は JSON で往復する。
        const batch = fixes.slice(Math.max(0, i - 3), i + size);
        const done = i + size > fixes.length;
        // 一時停止は、始まるまで分からない。
        const known = breaks.filter((b) => done || b.startMs <= batch.at(-1)!.elapsedMs);
        const r = filterFixes(state, batch, known, mode, value, done ? 345000 : null);
        state = JSON.parse(JSON.stringify(r.state));
        saved.push(...r.saved);
        gaps.push(...r.gaps);
      }
      expect(seqs(saved)).toEqual(seqs(whole.saved));
      expect(gaps).toEqual(whole.gaps);
    }
  },
);
