import { csvLine, csvSeconds, csvTime, pointCsvColumns, recordingCsvColumns, utf8Bom } from '../domain/csvExport';
import type { Fields } from '../domain/csvExport';
import { exportStamp } from '../domain/format';
import { gpxLines, gpxToCsv } from '../domain/gpx';
import { placeLabel } from '../domain/historyQuery';
import { rangeContains } from '../domain/models';
import { averageSpeedMps, movingAverageSpeedMps } from '../domain/trackAnalyzer';
import { applicationId, schemaVersion } from './appDatabase';
import type { AppDatabase, RecordingRow } from './appDatabase';
import type { Session } from './db';
import { adoptedEnd } from './trackRepository';
import type { LoadedTrack, TrackRepository } from './trackRepository';

/** 書き出し用の一時フォルダ。共有が済むまで残し、次の書き出しや削除の時に空にする。 */
export interface ExportFiles {
  clear(): Promise<void>;
  /** 一時フォルダの中の、ファイルの場所（SQLite に渡せる形）。 */
  pathOf(name: string): string;
  append(name: string, text: string): Promise<void>;
  /** 先頭の length バイトを、1バイト1文字の文字列で返す。 */
  readHead(path: string, length: number): Promise<string>;
}

/** 利用者にそのまま見せられる、復元の失敗。 */
export class BackupError extends Error {}

const broken = 'バックアップが壊れているため、復元できませんでした。';
const foreign = 'このアプリのバックアップファイルではありません。';

const columns: Record<string, string> = {
  recordings:
    'id, started_utc_ms, ended_utc_ms, utc_offset_minutes, elapsed_ms, finished, ' +
    'interval_mode, interval_value, accuracy_mode, altitude_datum, format_version',
  track_points:
    'recording_id, seq, time_utc_ms, elapsed_ms, lat, lon, speed_mps, speed_accuracy_mps, ' +
    'altitude_m, vertical_accuracy_m, horizontal_accuracy_m, provider',
  spans: 'recording_id, kind, start_ms, end_ms',
  edits: 'recording_id, kind, from_seq, to_seq, created_utc_ms, reverted_utc_ms',
};
/** 版3・4で加わった列。Android 版の古いバックアップでは既定値のままにする。 */
const columnsV3: Record<string, string> = {
  recordings: ', detected_utc_ms, operated_utc_ms',
  track_points: ', buffered',
};
const columnsV4: Record<string, string> = {
  recordings: ', split_from_id, split_seq, split_offset_ms, split_utc_ms',
};

/** GPX・CSV・バックアップの書き出しと、バックアップからの復元。 */
export class ExportService {
  constructor(
    private readonly db: AppDatabase,
    private readonly tracks: TrackRepository,
    private readonly files: ExportFiles,
  ) {}

  /** 選択した記録を、1件につき1つの GPX に書き出す。編集後の内容だけを含める。 */
  async writeGpx(ids: readonly string[]): Promise<string[]> {
    await this.files.clear();
    const names = new Set<string>();
    for (const id of ids) {
      const gpx = await this.gpxOf(id);
      if (!gpx) continue;
      let name = gpx.name;
      for (let i = 2; names.has(name); i++) name = `${gpx.name}_${i}`;
      names.add(name);
      await this.files.append(`${name}.gpx`, `${gpx.lines.join('\n')}\n`);
    }
    return [...names].map((n) => this.files.pathOf(`${n}.gpx`));
  }

  /**
   * 選択した記録を GPX にしてから、recordings.csv と points.csv に変換する。
   * prefix は、保存先に溜まっても2つのファイルの組が分かるように付ける。
   */
  async writeCsv(ids: readonly string[], prefix = ''): Promise<string[]> {
    const names = ['recordings.csv', 'points.csv'].map((n) => prefix + n);
    await this.files.clear();
    await this.files.append(names[0], utf8Bom + csvLine(recordingCsvColumns));
    await this.files.append(names[1], utf8Bom + csvLine(pointCsvColumns));
    for (const id of ids) {
      const gpx = await this.gpxOf(id);
      if (!gpx) continue;
      const csv = gpxToCsv(gpx.lines);
      await this.files.append(names[0], csv.recording);
      await this.files.append(names[1], csv.points.join(''));
    }
    return names.map((n) => this.files.pathOf(n));
  }

  private async gpxOf(id: string): Promise<{ name: string; lines: string[] } | null> {
    const r = await this.db.recordingOf(id);
    if (!r) return null;
    const loaded = await this.tracks.load(r);
    return {
      name: exportStamp(new Date(r.started_utc_ms + loaded.track.startOffsetMs)),
      lines: gpxLines({
        recording: recordingFields(r, loaded),
        points: loaded.points,
        track: loaded.track,
        isPaused: (p) => loaded.pauses.some((x) => rangeContains(x, p.elapsedMs)),
      }),
    };
  }

  /** DB全体を、記録中でも整合した1ファイルとして書き出す。 */
  async writeBackup(now: Date): Promise<string> {
    await this.files.clear();
    // フォルダを確実に作っておく。空のファイルなら VACUUM INTO で上書きできる。
    const name = `${exportStamp(now)}.dlbackup`;
    await this.files.append(name, '');
    const path = this.files.pathOf(name);
    await this.db.sql.run('VACUUM INTO ?', path);
    return path;
  }

  /** 端末にない終了済みの記録だけを追加し、追加件数を返す。 */
  async restore(path: string): Promise<number> {
    const magic = 'SQLite format 3\0';
    if ((await this.files.readHead(path, magic.length)) !== magic) throw new BackupError(foreign);
    const count = await this.db.sql.exclusive(async (s) => {
      let attached = false;
      try {
        await s.run('ATTACH DATABASE ? AS src', path);
        attached = true;
        const version = await check(s);
        return await s.transaction((tx) => copy(tx, version));
      } catch (e) {
        throw e instanceof BackupError ? e : new BackupError(broken);
      } finally {
        if (attached) await s.exec('DETACH DATABASE src');
      }
    });
    this.db.sql.notify();
    return count;
  }

  clear() {
    return this.files.clear();
  }
}

/** 記録の値。名前は recordingCsvColumns と同じ。 */
function recordingFields(r: RecordingRow, { track: t, summary: s }: LoadedTrack): Fields {
  const time = (utcMs: number | null) => (utcMs == null ? null : csvTime(utcMs));
  const started = time(r.started_utc_ms + t.startOffsetMs);
  const place = (name: string | null, lat: number | null, lon: number | null) =>
    lat == null ? null : placeLabel(name, lat, lon);
  return {
    recording_id: r.id,
    started_at: started,
    ended_at: time(adoptedEnd(r, t.endOffsetMs)),
    utc_offset_minutes: r.utc_offset_minutes,
    active_time_s: csvSeconds(t.activeMs),
    distance_m: t.distanceM.toFixed(1),
    average_speed_mps: averageSpeedMps(t)?.toFixed(3),
    moving_average_speed_mps: movingAverageSpeedMps(t)?.toFixed(3),
    origin: place(s.origin_name, s.origin_lat, s.origin_lon),
    destination: place(s.destination_name, s.destination_lat, s.destination_lon),
    interval_mode: r.interval_mode,
    interval_value: r.interval_value,
    accuracy_mode: r.accuracy_mode,
    altitude_datum: r.altitude_datum,
    original_started_at: started,
    detected_at: time(r.detected_utc_ms),
    operated_at: time(r.operated_utc_ms),
  };
}

const number = async (s: Session, sql: string) => Object.values((await s.all(sql))[0])[0] as number;

/** 内容を検査し、バックアップの版を返す。読み込めても表示時に失敗する値を、取り込む前に見つける。 */
async function check(s: Session): Promise<number> {
  if ((await number(s, 'PRAGMA src.application_id')) !== applicationId) {
    throw new BackupError(foreign);
  }
  const version = await number(s, 'PRAGMA src.user_version');
  if (version > schemaVersion) {
    throw new BackupError(
      '新しい版のアプリで作られたバックアップです。アプリを更新してください。',
    );
  }
  const result = await s.all('PRAGMA src.integrity_check');
  if (result.length !== 1 || Object.values(result[0])[0] !== 'ok') throw new BackupError(broken);

  const tables = await number(
    s,
    `SELECT count(*) FROM src.sqlite_master WHERE type = 'table'
       AND name IN ('recordings', 'track_points', 'spans', 'edits')`,
  );
  const not = (column: string, ...types: string[]) =>
    `typeof(${column}) NOT IN (${types.map((t) => `'${t}'`).join(', ')})`;
  const v3 = version >= 3;
  const v4 = version >= 4;
  const rules: Record<string, string[]> = {
    recordings: [
      not('id', 'text'),
      not('started_utc_ms', 'integer'),
      not('ended_utc_ms', 'integer', 'null'),
      not('utc_offset_minutes', 'integer'),
      not('elapsed_ms', 'integer'),
      'elapsed_ms < 0',
      not('interval_value', 'integer'),
      ...(v3
        ? [not('detected_utc_ms', 'integer', 'null'), not('operated_utc_ms', 'integer', 'null')]
        : []),
      ...(v4
        ? [
            not('split_from_id', 'text', 'null'),
            not('split_utc_ms', 'integer', 'null'),
            `(split_from_id IS NOT NULL AND (${not('split_seq', 'integer')}
              OR ${not('split_offset_ms', 'integer')}))`,
          ]
        : []),
    ],
    track_points: [
      not('seq', 'integer'),
      not('time_utc_ms', 'integer'),
      not('elapsed_ms', 'integer'),
      not('lat', 'real'),
      'lat NOT BETWEEN -90 AND 90',
      not('lon', 'real'),
      'lon NOT BETWEEN -180 AND 180',
      ...['speed_mps', 'speed_accuracy_mps', 'altitude_m', 'vertical_accuracy_m', 'horizontal_accuracy_m'].map(
        (c) => not(c, 'real', 'null'),
      ),
      ...(v3 ? ['buffered NOT IN (0, 1)'] : []),
    ],
    spans: [
      "kind NOT IN ('pause', 'noSignal', 'processLost')",
      not('start_ms', 'integer'),
      not('end_ms', 'integer', 'null'),
    ],
    edits: [
      not('from_seq', 'integer'),
      not('to_seq', 'integer'),
      "kind NOT IN ('exclude', 'start')",
      'from_seq > to_seq',
      not('created_utc_ms', 'integer'),
      not('reverted_utc_ms', 'integer', 'null'),
    ],
  };
  let invalid = tables !== Object.keys(columns).length;
  for (const [table, conditions] of Object.entries(rules)) {
    invalid ||=
      (await number(s, `SELECT count(*) FROM src.${table} WHERE ${conditions.join(' OR ')}`)) > 0;
  }
  if (invalid) {
    throw new BackupError('バックアップに不正な値があるため、復元できませんでした。');
  }
  return version;
}

async function copy(tx: Session, version: number): Promise<number> {
  // 端末側で分割を元に戻してあり、中身が既に前の記録にあるもの。二重に入れない。
  const joined =
    version >= 4
      ? await tx.all<{ id: string }>(`
WITH RECURSIVE joined(id) AS (
  SELECT r.id FROM src.recordings r WHERE EXISTS (
    SELECT 1 FROM main.track_points p
    WHERE p.recording_id = r.split_from_id AND p.seq > r.split_seq)
  UNION SELECT r.id FROM src.recordings r JOIN joined j ON r.split_from_id = j.id
) SELECT id FROM joined`)
      : [];
  const skip = new Set(joined.map((r) => r.id));
  const fresh = await tx.all<{ id: string }>(
    `SELECT id FROM src.recordings WHERE finished = 1
       AND id NOT IN (SELECT id FROM main.recordings)`,
  );
  const ids = fresh.map((r) => r.id).filter((id) => !skip.has(id));
  for (const id of ids) {
    for (const [table, base] of Object.entries(columns)) {
      const names =
        base +
        (version >= 3 ? (columnsV3[table] ?? '') : '') +
        (version >= 4 ? (columnsV4[table] ?? '') : '');
      await tx.run(
        `INSERT INTO main.${table} (${names}) SELECT ${names} FROM src.${table}
         WHERE ${table === 'recordings' ? 'id' : 'recording_id'} = ?`,
        id,
      );
    }
  }
  return ids.length;
}
