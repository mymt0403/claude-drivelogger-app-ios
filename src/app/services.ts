import { Asset } from 'expo-asset';
import { File, FileMode, Paths, Directory } from 'expo-file-system';
import { shareAsync } from 'expo-sharing';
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
  share(path: string): Promise<void>;
}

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
  const recorder = loadDriveRecorder();
  const db = await AppDatabase.open(await openDriver(recorder.dataDirectory()));
  const tracks = new TrackRepository(db, placeLookup());
  return {
    recorder,
    db,
    tracks,
    importer: new RecorderImporter(recorder, db),
    exporter: new ExportService(db, tracks, exportFiles),
    share: (path) => shareAsync(toUri(path)),
  };
}
