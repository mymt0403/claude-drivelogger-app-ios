import fs from 'node:fs';

import { insertSpan } from '../../src/data/appDatabase';
import type { AppDatabase } from '../../src/data/appDatabase';
import { BackupError, ExportService } from '../../src/data/exportService';
import { algoVersion, TrackRepository } from '../../src/data/trackRepository';
import { addRecording, startedUtcMs, testPlace, Workspace } from './support';

let space: Workspace;
let db: AppDatabase;
let tracks: TrackRepository;
let service: ExportService;

beforeEach(async () => {
  space = new Workspace();
  db = await space.open('app.db');
  tracks = new TrackRepository(db, testPlace);
  service = new ExportService(db, tracks, space.files('export'));
});
afterEach(() => space.dispose());

const cut = (fromSeq: number, toSeq: number) => ({ fromSeq, toSeq });
const contents = async (id: string) => ({
  recording: await db.recordingOf(id),
  points: await db.pointsOf(id),
  spans: (await db.spansOf(id)).map((s) => [s.kind, s.start_ms, s.end_ms]),
  edits: await db.editsOf(id),
});

test('集計して地名を付け、開き直しても参照できる (AT-019, AT-020)', async () => {
  await addRecording(db, 'a');
  await addRecording(db, 'recording', { finished: false });
  await tracks.ensureSummaries();
  await db.sql.close();
  db = await space.open('app.db');
  const rows = await db.history();
  expect(rows.map((r) => r.recording.id)).toEqual(['a']);
  expect(rows[0].summary!.distance_m).toBeCloseTo(990, 1);
  expect(rows[0].summary!.origin_name).toBe('架空県南市');
  expect(rows[0].summary!.destination_name).toBe('架空県北市');
});

test('古い版の集計結果は作り直す', async () => {
  await addRecording(db, 'a');
  await tracks.ensureSummaries();
  await db.sql.run('UPDATE summaries SET algo_version = 0, distance_m = 1');
  await tracks.ensureSummaries();
  const s = (await db.history())[0].summary!;
  expect(s.algo_version).toBe(algoVersion);
  expect(s.distance_m).toBeCloseTo(990, 1);
});

test('区間削除を日時に反映し、新しい順に何度でも取り消せる (AT-016, AT-017, A-46)', async () => {
  await addRecording(db, 'a');
  await tracks.exclude('a', cut(1, 20));
  await tracks.exclude('a', cut(91, 100));
  let d = (await tracks.detail('a'))!;
  expect(d.startedUtcMs).toBe(startedUtcMs + 21000);
  expect(d.endedUtcMs).toBe(startedUtcMs + 90000);
  expect(d.track.activeMs).toBe(69000);
  expect((await db.history())[0]).toMatchObject({
    excluded: true,
    summary: { start_offset_ms: 21000, end_offset_ms: 90000 },
  });
  // 元の日時と点は変えない。
  expect(d.recording.started_utc_ms).toBe(startedUtcMs);
  expect(await db.countPoints('a')).toBe(100);

  expect(await tracks.undo('a')).toBe(true);
  expect(await tracks.undo('a')).toBe(true);
  expect(await tracks.undo('a')).toBe(false);
  d = (await tracks.detail('a'))!;
  expect(d.track.distanceM).toBeCloseTo(990, 1);
  expect([d.canUndo, d.endedUtcMs]).toEqual([false, startedUtcMs + 100000]);
});

test('集計中に編集された場合、古い結果を保存しない', async () => {
  await addRecording(db, 'a');
  let edited = false;
  const racing = new TrackRepository(db, async () => {
    if (!edited) {
      edited = true;
      await db.addEdit('a', 'exclude', cut(1, 50), 0);
    }
    return null;
  });
  await racing.detail('a');
  expect((await db.history())[0].summary).toBeNull();
  await tracks.ensureSummaries();
  expect((await db.history())[0].summary!.distance_m).toBeCloseTo(490, 1);
});

test('トランザクションの途中に、ほかの処理が混ざらない', async () => {
  await addRecording(db, 'a');
  const failing = db.write(async (tx) => {
    await tx.run("UPDATE recordings SET interval_value = 9 WHERE id = 'a'");
    await new Promise((r) => setTimeout(r, 20));
    throw new Error('中止');
  });
  // 同時に始めた書き込みは、取り消しに巻き込まれない。
  const other = db.putSettings({ k: 'v' });
  await expect(failing).rejects.toThrow('中止');
  await other;
  expect(await db.settingValues()).toEqual({ k: 'v' });
  expect((await db.recordingOf('a'))!.interval_value).toBe(1);
});

test('記録を2件に分割し、元と同じ内容に戻せる (A-39)', async () => {
  await addRecording(db, 'a');
  await db.write(async (tx) => {
    await insertSpan(tx, 'a', { kind: 'pause', startMs: 20500, endMs: 25500 });
    await insertSpan(tx, 'a', { kind: 'noSignal', startMs: 39000, endMs: 45000 });
    await insertSpan(tx, 'a', { kind: 'processLost', startMs: 95000, endMs: null });
  });
  await tracks.exclude('a', cut(5, 9));
  await tracks.exclude('a', cut(60, 65));
  const original = await contents('a');
  const before = (await tracks.detail('a'))!;

  const b = await tracks.split('a', 40);
  expect(b).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  const front = (await tracks.detail('a'))!;
  const back = (await tracks.detail(b))!;
  expect([await db.countPoints('a'), await db.countPoints(b)]).toEqual([40, 61]);
  expect(front.endedUtcMs).toBe(back.startedUtcMs);
  expect(front.track.distanceM + back.track.distanceM).toBeCloseTo(before.track.distanceM, 2);
  expect(front.track.activeMs + back.track.activeMs).toBe(before.track.activeMs);
  expect([front.split!.id, back.split!.id]).toEqual([b, b]);

  expect(await tracks.join(back.split!)).toBe('a');
  expect(await contents('a')).toEqual(original);
  expect(await db.recordingOf(b)).toBeNull();
});

test('何度分割しても、どの順で戻しても元の内容になる', async () => {
  await addRecording(db, 'a');
  await db.write((tx) => insertSpan(tx, 'a', { kind: 'noSignal', startMs: 15000, endMs: 85000 }));
  const original = await contents('a');
  const d = await tracks.split('a', 80);
  const b = await tracks.split('a', 20);
  const c = await tracks.split(b, 50);
  expect((await db.history()).map((h) => h.recording.id)).toEqual(['a', b, c, d]);
  expect((await db.latestSplitOf('a'))!.id).toBe(b);
  expect((await db.latestSplitOf(d))!.id).toBe(d);
  expect(await tracks.join((await db.recordingOf(b))!)).toBe('a');
  expect(await tracks.join((await db.recordingOf(d))!)).toBe(c);
  expect(await tracks.join((await db.recordingOf(c))!)).toBe('a');
  expect(await contents('a')).toEqual(original);
});

test('分割後の編集は戻しても残り、後ろの開始地点は区間の削除に置き換わる', async () => {
  await addRecording(db, 'a');
  const b = await tracks.split('a', 40);
  await tracks.exclude('a', cut(10, 19));
  await tracks.exclude(b, cut(80, 100));
  await db.addEdit(b, 'start', cut(61, 61), 0);
  const parts =
    (await tracks.detail('a'))!.track.distanceM + (await tracks.detail(b))!.track.distanceM;
  await tracks.join((await db.recordingOf(b))!);
  const joined = (await tracks.detail('a'))!;
  expect(joined.track.startOffsetMs).toBe(0);
  expect(joined.track.distanceM).toBeCloseTo(parts, 2);
  expect(joined.edits.every((e) => e.kind === 'exclude')).toBe(true);
});

test('片方を削除したら分割を戻せず、途中で失敗した分割は元のまま残す', async () => {
  await addRecording(db, 'a');
  await expect(tracks.split('a', 999)).rejects.toThrow();
  await tracks.exclude('a', cut(60, 65));
  await db.sql.exec(
    "CREATE TRIGGER stop BEFORE UPDATE ON edits BEGIN SELECT RAISE(ABORT, 'x'); END",
  );
  const original = await contents('a');
  await expect(tracks.split('a', 40)).rejects.toThrow();
  expect(await contents('a')).toEqual(original);
  await db.sql.exec('DROP TRIGGER stop');

  const b = await tracks.split('a', 40);
  const back = (await db.recordingOf(b))!;
  await db.deleteRecordings(['a']);
  expect(await db.latestSplitOf(b)).toBeNull();
  expect(await tracks.join(back)).toBeNull();
  expect(await db.countPoints(b)).toBe(61);
});

test('同じ開始日時の記録も、別の名前の GPX にする', async () => {
  await addRecording(db, 'a', { seconds: 5 });
  await addRecording(db, 'b', { seconds: 5 });
  const files = await service.writeGpx(['a', 'b', 'missing']);
  expect(files).toHaveLength(2);
  expect(files[1]).toBe(files[0].replace('.gpx', '_2.gpx'));
  await service.writeCsv(['a']);
  expect(fs.readdirSync(space.file('export')).sort()).toEqual(['points.csv', 'recordings.csv']);
});

test('バックアップから、編集と分割を含めて別の端末へ復元できる', async () => {
  await addRecording(db, 'a');
  await addRecording(db, 'both', { seconds: 50 });
  await addRecording(db, 'open', { finished: false });
  await tracks.exclude('a', cut(1, 20));
  const b = await tracks.split('a', 40);
  const backup = await service.writeBackup(new Date(2026, 4, 1, 2, 3, 4));
  expect(backup).toMatch(/drivelogger_20260501_020304\.dlbackup$/);

  const other = await space.open('other.db');
  await addRecording(other, 'both', { seconds: 5 });
  const there = new TrackRepository(other);
  const restore = new ExportService(other, there, space.files('other'));
  expect(await restore.restore(backup)).toBe(2);
  expect(await other.countPoints('both')).toBe(5); // 既存の記録は変えない
  expect(await other.recordingOf('open')).toBeNull();
  expect((await there.detail('a'))!.canUndo).toBe(true);
  expect(await restore.restore(backup)).toBe(0);
  // 戻した後の端末へ、分割中のバックアップを二重に入れない。
  await there.join((await other.recordingOf(b))!);
  expect(await restore.restore(backup)).toBe(0);
  expect(await other.history()).toHaveLength(2);
});

test('別のファイル・新しい版・壊れた内容は復元せず、既存の記録を保つ', async () => {
  await addRecording(db, 'keep');
  const rejects = async (file: string) => {
    await expect(service.restore(file)).rejects.toBeInstanceOf(BackupError);
    expect(await db.countPoints('keep')).toBe(100);
    expect(await db.history()).toHaveLength(1);
  };
  fs.writeFileSync(space.file('x.txt'), 'これはテキスト');
  await rejects(space.file('x.txt'));
  const changes: Record<string, string> = {
    app_id: 'PRAGMA application_id = 1',
    newer: 'PRAGMA user_version = 99',
    range: 'UPDATE track_points SET lat = 999 WHERE seq = 1',
    type: "UPDATE track_points SET elapsed_ms = 'x' WHERE seq = 1",
    kind: "INSERT INTO edits (recording_id, kind, from_seq, to_seq, created_utc_ms) VALUES ('bad', 'x', 1, 1, 1)",
    missing: 'DROP TABLE spans',
    cut: '',
  };
  for (const [name, sql] of Object.entries(changes)) {
    const other = await space.open(`${name}.db`);
    await addRecording(other, 'bad');
    if (sql) await other.sql.exec(sql);
    await other.sql.close();
    const file = space.file(`${name}.db`);
    if (name === 'cut') fs.truncateSync(file, fs.statSync(file).size / 2);
    await rejects(file);
  }
});

test('復元の途中で空き容量がなくなったら、既存の記録だけの状態に戻す', async () => {
  const from = await space.open('from.db');
  await addRecording(from, 'big', { seconds: 3000 });
  const backup = await new ExportService(
    from,
    new TrackRepository(from),
    space.files('from'),
  ).writeBackup(new Date());
  await addRecording(db, 'keep', { seconds: 10 });
  const [{ page_count: pages }] = await db.sql.all<{ page_count: number }>('PRAGMA page_count');
  await db.sql.all(`PRAGMA max_page_count = ${pages + 10}`);
  await expect(service.restore(backup)).rejects.toThrow();
  expect(await db.recordingOf('big')).toBeNull();
  expect(await db.countPoints('keep')).toBe(10);
  await db.sql.all('PRAGMA max_page_count = 1000000');
  expect(await service.restore(backup)).toBe(1);
});

test('全件削除は記録中のものを残し、位置情報をファイルに残さない (AT-021)', async () => {
  await addRecording(db, 'a');
  await addRecording(db, 'now', { finished: false, seconds: 5 });
  await tracks.exclude('a', cut(1, 2));
  await tracks.ensureSummaries();
  expect(await db.deleteAllFinished()).toBe(1);
  expect(await db.countPoints('a')).toBe(0);
  expect(await db.editsOf('a')).toEqual([]);
  expect(await db.countPoints('now')).toBe(5);
});

test.each([
  [2, ['detected_utc_ms', 'operated_utc_ms', 'split_from_id', 'split_seq', 'split_offset_ms', 'split_utc_ms']],
  [3, ['split_from_id', 'split_seq', 'split_offset_ms', 'split_utc_ms']],
  [4, []],
])('Android 版の古いバックアップ（版%i）を復元できる', async (version, missing) => {
  const old = await space.open('old.db');
  await addRecording(old, 'a');
  // その版にまだなかった列を除き、古いファイルの形にする。
  for (const c of missing) await old.sql.exec(`ALTER TABLE recordings DROP COLUMN ${c}`);
  if (version < 3) await old.sql.exec('ALTER TABLE track_points DROP COLUMN buffered');
  await old.sql.exec(`PRAGMA user_version = ${version}`);
  await old.sql.close();
  expect(await service.restore(space.file('old.db'))).toBe(1);
  expect((await tracks.detail('a'))!.track.distanceM).toBeCloseTo(990, 1);
  expect(await db.recordingOf('a')).toMatchObject({ split_from_id: null, detected_utc_ms: null });
});
