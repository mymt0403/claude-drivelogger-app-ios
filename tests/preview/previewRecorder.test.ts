import { RecorderImporter } from '../../src/data/recorder';
import { TrackRepository } from '../../src/data/trackRepository';
import { createPreviewRecorder } from '../../src/preview/previewRecorder';
import { Workspace } from '../data/support';

test('試用モードの架空の走行を、一時停止を除いて記録する', async () => {
  const space = new Workspace();
  let now = 1700000000000;
  jest.spyOn(Date, 'now').mockImplementation(() => now);
  try {
    const db = await space.open('app.db');
    const recorder = createPreviewRecorder(space.dir, async () => {});
    const importer = new RecorderImporter(recorder, db);
    const pass = async (seconds: number) => {
      for (let i = 0; i < seconds; i++) {
        now += 1000;
        await importer.run();
      }
    };
    await recorder.start({ intervalMode: 'time', intervalValue: 1, accuracyMode: 'high' });
    await pass(60);
    await recorder.pause();
    await pass(30);
    await recorder.resume();
    await pass(60);
    await recorder.finish();
    await importer.run();
    expect(await recorder.listSessions()).toEqual([]);
    const [row] = await db.history();
    const detail = await new TrackRepository(db, async () => null).detail(row.recording.id);
    expect(detail!.track.activeMs).toBe(120000);
    expect(detail!.track.segments).toHaveLength(2);
    // 秒速10〜20 m で、120秒。
    expect(detail!.track.distanceM).toBeGreaterThan(1200);
    expect(detail!.track.distanceM).toBeLessThan(2400);
  } finally {
    jest.restoreAllMocks();
    await space.dispose();
  }
});
