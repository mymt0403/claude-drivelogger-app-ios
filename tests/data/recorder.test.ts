import type { AppDatabase } from '../../src/data/appDatabase';
import { RecorderImporter } from '../../src/data/recorder';
import type { NativeBreak, NativeFix, NativeSession, RecorderStore } from '../../src/data/recorder';
import { TrackRepository } from '../../src/data/trackRepository';
import { cruise } from '../helpers';
import { startedUtcMs, Workspace } from './support';

/** Swift 側の一時保管の代わり。 */
class FakeStore implements RecorderStore {
  session: NativeSession | null = {
    id: 'a',
    state: 'recording',
    startedUtcMs,
    endedUtcMs: null,
    utcOffsetMinutes: 540,
    elapsedMs: 0,
    lastSeq: 0,
    intervalMode: 'time',
    intervalValue: 5,
    accuracyMode: 'high',
  };
  fixes: NativeFix[] = [];
  breaks: NativeBreak[] = [];
  failAfter = Infinity;

  receive(from: number, to: number) {
    this.fixes.push(...cruise(from, to));
    this.session!.lastSeq = to;
    this.session!.elapsedMs = to * 1000;
  }
  finish(atSecond: number) {
    Object.assign(this.session!, {
      state: 'finished',
      elapsedMs: atSecond * 1000,
      endedUtcMs: startedUtcMs + atSecond * 1000,
    });
  }

  listSessions = async () => (this.session ? [{ ...this.session }] : []);
  fetchBreaks = async () => this.breaks;
  fetchFixes = async (_: string, after: number, limit: number) => {
    if (this.failAfter-- <= 0) throw new Error('中断');
    return this.fixes.filter((f) => f.seq > after).slice(0, limit);
  };
  acknowledge = async (_: string, upTo: number) => {
    this.fixes = this.fixes.filter((f) => f.seq > upTo);
  };
  closeSession = async () => {
    this.session = null;
  };
}

let space: Workspace;
let db: AppDatabase;
let store: FakeStore;
beforeEach(async () => {
  space = new Workspace();
  db = await space.open('app.db');
  store = new FakeStore();
});
afterEach(() => space.dispose());

const seqs = async () => (await db.pointsOf('a')).map((p) => p.seq);

test('記録中から少しずつ移し、終了したら一時保管と途中経過を消す', async () => {
  const importer = new RecorderImporter(store, db, 10);
  store.receive(1, 13);
  await importer.run();
  expect(await seqs()).toEqual([1, 6, 11]);
  expect((await db.recordingOf('a'))!.finished).toBe(0);
  expect(store.fixes).toEqual([]);

  store.receive(14, 23);
  store.finish(25);
  await importer.run();
  expect(await seqs()).toEqual([1, 6, 11, 16, 21, 23]);
  expect(await db.recordingOf('a')).toMatchObject({
    finished: 1,
    elapsed_ms: 25000,
    ended_utc_ms: startedUtcMs + 25000,
    altitude_datum: 'msl',
  });
  expect(store.session).toBeNull();
  expect(await db.settingValues()).toEqual({});
});

test('途中で失敗しても、再実行で欠落も重複もなく完了する (AT-020)', async () => {
  store.receive(1, 57);
  store.finish(57);
  store.failAfter = 3;
  await expect(new RecorderImporter(store, db, 10).run()).rejects.toThrow('中断');
  expect(store.session).not.toBeNull();
  expect((await db.recordingOf('a'))!.finished).toBe(0);

  store.failAfter = Infinity;
  // アプリの再起動に当たるよう、新しく作り直す。
  await new RecorderImporter(store, db, 10).run();
  expect(await seqs()).toEqual([1, 6, 11, 16, 21, 26, 31, 36, 41, 46, 51, 56, 57]);
});

test('点が足りなければ、一時保管を消さず完了扱いにしない', async () => {
  store.receive(1, 5);
  store.finish(6);
  store.session!.lastSeq = 6;
  await expect(new RecorderImporter(store, db).run()).rejects.toThrow('足りない');
  expect(store.session).not.toBeNull();
  expect((await db.recordingOf('a'))?.finished ?? 0).toBe(0);
});

test('一時停止とアプリの終了を区間として残し、走行時間から一時停止だけを除く', async () => {
  const importer = new RecorderImporter(store, db);
  const tracks = new TrackRepository(db);
  store.receive(1, 20);
  store.breaks = [{ kind: 'pause', startMs: 20500, endMs: null }];
  store.session!.elapsedMs = 30000;
  await importer.run();
  expect((await tracks.summarize('a', 30000)).activeMs).toBe(20500);

  store.breaks = [
    { kind: 'pause', startMs: 20500, endMs: 40500 },
    { kind: 'processLost', startMs: 60500, endMs: 90500 },
  ];
  store.receive(41, 60);
  store.receive(91, 100);
  store.finish(100);
  await importer.run();
  expect((await db.spansOf('a')).map((s) => [s.kind, s.start_ms, s.end_ms])).toEqual([
    ['pause', 20500, 40500],
    ['processLost', 60500, 90500],
  ]);
  const d = (await tracks.detail('a'))!;
  expect(d.track.activeMs).toBe(80000);
  expect(d.track.segments).toHaveLength(3);
});

test('取り込み済みの記録が一時保管に残っていても、分割した内容を変えない', async () => {
  store.receive(1, 50);
  store.finish(50);
  const left = { ...store.session! };
  const importer = new RecorderImporter(store, db);
  await importer.run();
  await db.splitRecording('a', 21, 1);
  const before = await seqs();
  store.session = left;
  await importer.run();
  expect(await seqs()).toEqual(before);
  expect(store.session).toBeNull();
});

test('点が1つもない記録も終了でき、空き容量の不足では一時保管を残す', async () => {
  store.finish(10);
  await new RecorderImporter(store, db).run();
  expect((await db.recordingOf('a'))!.finished).toBe(1);

  const big = new FakeStore();
  big.session!.id = 'big';
  big.session!.intervalValue = 1;
  big.receive(1, 3000);
  big.finish(3000);
  const [{ page_count: pages }] = await db.sql.all<{ page_count: number }>('PRAGMA page_count');
  await db.sql.all(`PRAGMA max_page_count = ${pages + 10}`);
  await expect(new RecorderImporter(big, db).run()).rejects.toThrow();
  expect(big.session).not.toBeNull();
  await db.sql.all('PRAGMA max_page_count = 1000000');
  await new RecorderImporter(big, db).run();
  expect(await db.countPoints('big')).toBe(3000);
});
