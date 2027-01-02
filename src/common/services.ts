import { Asset } from 'expo-asset';
import { isRunningInExpoGo } from 'expo';
import Constants from 'expo-constants';
import { getDocumentAsync } from 'expo-document-picker';
import { File, FileMode, Paths, Directory } from 'expo-file-system';
import { openDatabaseAsync } from 'expo-sqlite';

import { loadDriveRecorder } from '../../modules/drive-recorder';
import type { DriveRecorder } from '../../modules/drive-recorder';
import { AppDatabase } from '../data/appDatabase';
import type { Driver, Row } from '../data/db';
import { ExportService } from '../data/exportService';
import type { ExportFiles } from '../data/exportService';
import { MunicipalityIndex } from '../data/geo/municipalityIndex';
import { RecorderImporter } from '../data/recorder';
import { TrackRepository } from '../data/trackRepository';

/** 画面が使う部品。テストでは差し替える。 */
export interface Services {
  readonly recorder: DriveRecorder;
  readonly db: AppDatabase;
  readonly importer: RecorderImporter;
  readonly tracks: TrackRepository;
  readonly exporter: ExportService;
  readonly version: string;
  /** iOS の共有画面を開く。送り先は利用者が選ぶ。 */
  share(paths: readonly string[]): Promise<void>;
  /** 復元するファイルを選ぶ。取り消した場合は null。使い終えたら discard で写しを消す。 */
  pickBackup(): Promise<{ path: string; discard(): void } | null>;
}

const pickBackup: Services['pickBackup'] = async () => {
  const picked = await getDocumentAsync({ copyToCacheDirectory: true });
  if (picked.canceled) return null;
  const { uri } = picked.assets[0];
  return { path: toPath(uri), discard: () => new File(uri).delete() };
};

async function openDriver(directory: string): Promise<Driver> {
  const db = await openDatabaseAsync('app.db', { useNewConnection: true }, directory);
  return {
    exec: (sql) => db.execAsync(sql),
    run: (sql, params) => db.runAsync(sql, params),
    all: (sql, params) => db.getAllAsync<Row>(sql, params),
    close: () => db.closeAsync(),
  };
}

const toUri = (path: string) =>
  path.startsWith('file:') ? path : `file://${path.split('/').map(encodeURIComponent).join('/')}`;
/** SQLite に渡せる、file:// を外した場所。 */
export const toPath = (uri: string) =>
  uri.startsWith('file:') ? decodeURIComponent(uri.replace(/^file:\/\//, '')) : uri;

const exportFiles: ExportFiles = {
  clear: async () => {
    const dir = new Directory(Paths.cache, 'export');
    if (dir.exists) dir.delete();
  },
  pathOf: (name) => toPath(new File(Paths.cache, 'export', name).uri),
  append: async (name, text) => {
    new Directory(Paths.cache, 'export').create({ intermediates: true, idempotent: true });
    const file = new File(Paths.cache, 'export', name);
    if (!file.exists) file.create();
    await file.write(text, { append: true });
  },
  readHead: async (path, length) => {
    const handle = new File(toUri(path)).open(FileMode.ReadOnly);
    try {
      return String.fromCharCode(...(await handle.readBytes(length)));
    } finally {
      handle.close();
    }
  },
};

/** 境界データは約3MBあるため、初めて地名が必要になった時に読み込む。 */
function placeLookup() {
  let index: Promise<MunicipalityIndex> | null = null;
  const load = async () => {
    const asset = await Asset.fromModule(
      // Metro が素材として扱うのは require だけ。
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      require('../../assets/geo/municipalities.bin') as number,
    ).downloadAsync();
    return MunicipalityIndex.decode(await new File(asset.localUri!).bytes());
  };
  return async (lat: number, lon: number) => {
    index ??= load().catch((e: unknown) => {
      index = null;
      throw e;
    });
    return (await index).lookup(lat, lon);
  };
}

export async function openServices(): Promise<Services> {
  // 開発中に Expo Go で開いた時だけ、架空の走行に置き換える。製品版のまとめには入らない。
  const preview =
    __DEV__ && isRunningInExpoGo()
      ? // eslint-disable-next-line @typescript-eslint/no-require-imports
        (require('../preview/expoGo') as typeof import('../preview/expoGo'))
      : null;
  const recorder = preview ? preview.previewRecorder() : loadDriveRecorder();
  const db = await AppDatabase.open(await openDriver(recorder.dataDirectory()));
  const tracks = new TrackRepository(db, placeLookup());
  const services: Services = {
    recorder,
    db,
    tracks,
    importer: new RecorderImporter(recorder, db),
    exporter: new ExportService(db, tracks, exportFiles),
    version: Constants.expoConfig?.version ?? '--',
    share: (paths) => recorder.shareFiles([...paths]),
    pickBackup,
  };
  await preview?.preparePreview(services);
  return services;
}
