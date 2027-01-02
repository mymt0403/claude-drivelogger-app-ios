import { Asset } from 'expo-asset';
import { Directory, Paths } from 'expo-file-system';
import { Alert, Share } from 'react-native';

import type { Services } from '../common/services';
import { createPreviewRecorder } from './previewRecorder';

const pathOf = (uri: string) => decodeURIComponent(uri.replace(/^file:\/\//, ''));

/** Expo Go には Swift の部品が入らないため、代わりを渡す。データは専用のフォルダに置く。 */
export function previewRecorder() {
  const directory = new Directory(Paths.document, 'preview');
  directory.create({ intermediates: true, idempotent: true });
  return createPreviewRecorder(pathOf(directory.uri), async (paths) => {
    // 標準の部品では1つずつしか渡せない。
    for (const path of paths) await Share.share({ url: `file://${encodeURI(path)}` });
  });
}

/** 初めての時だけ、架空の記録を入れる。 */
export async function preparePreview({ db, exporter }: Services) {
  if ((await db.history()).length === 0) {
    const sample = await Asset.fromModule(
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      require('../../tests/fixtures/reference.dlbackup') as number,
    ).downloadAsync();
    await exporter.restore(pathOf(sample.localUri!));
  }
  Alert.alert(
    '試用モード（Expo Go）',
    '画面の操作を試すためのモードです。実際の位置は記録せず、「記録を開始」を押すと架空の走行を記録します。',
  );
}
