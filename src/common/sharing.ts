import { BackupError } from '../data/exportService';
import { exportStamp } from '../domain/format';
import { choose, confirm } from './dialogs';
import { exportNotice } from './notices';
import type { Services } from './services';

type Notify = (message: string) => void;

async function shareCreated(services: Services, notify: Notify, create: () => Promise<string[]>) {
  try {
    await services.share(await create());
  } catch {
    notify('書き出せませんでした');
  }
}

/** 形式を選んでもらい、iOS の共有画面へ渡す。「ファイルに保存」もそこから選べる。 */
export async function exportRecordings(services: Services, ids: readonly string[], notify: Notify) {
  const format = await choose(
    `${ids.length}件の記録を書き出しますか？`,
    [
      { label: 'CSV（表計算ソフト用。2つのファイル）', value: 'csv' as const },
      { label: 'GPX（地図アプリ用。1件に1つのファイル）', value: 'gpx' as const },
    ],
    exportNotice,
  );
  if (!format) return;
  await shareCreated(services, notify, () =>
    format === 'csv'
      ? services.exporter.writeCsv(ids, `${exportStamp(new Date())}_`)
      : services.exporter.writeGpx(ids),
  );
}

export async function exportBackup(services: Services, notify: Notify) {
  if (!(await confirm('バックアップを作成しますか？', exportNotice, '保存先を選ぶ'))) return;
  await shareCreated(services, notify, async () => [
    await services.exporter.writeBackup(new Date()),
  ]);
}

export async function restoreBackup(services: Services, notify: Notify) {
  try {
    const file = await services.pickBackup();
    if (!file) return;
    try {
      const count = await services.exporter.restore(file.path);
      notify(count === 0 ? '追加する記録はありませんでした' : `${count}件の記録を復元しました`);
    } finally {
      file.discard();
    }
  } catch (e) {
    notify(e instanceof BackupError ? e.message : 'ファイルを読み込めませんでした');
  }
}
