import type { EditKind } from '../domain/editHistory';
import type { ExcludedSection, TrackPoint } from '../domain/models';
import { Database } from './db';
import type { Driver, Session } from './db';

export const applicationId = 0x444c4f47; // "DLOG"
/** 表の構成の版。Android 版と同じ番号・構成にし、バックアップを相互に使えるようにする。 */
export const schemaVersion = 5;
export const recordFormatVersion = 1;

export interface RecordingRow {
  id: string;
  started_utc_ms: number;
  ended_utc_ms: number | null;
  utc_offset_minutes: number;
  elapsed_ms: number;
  finished: 0 | 1;
  interval_mode: string;
  interval_value: number;
  accuracy_mode: string;
  /** 高度の基準。Android 版は ellipsoid（楕円体高）、iOS 版は msl（平均海面からの高さ）。 */
  altitude_datum: string;
  format_version: number;
  detected_utc_ms: number | null;
  operated_utc_ms: number | null;
  /** 分割でできた記録の、すぐ前にあたる記録。相手が削除されても残る。 */
  split_from_id: string | null;
  /** 分割地点の連番。この点だけは、前後の両方の記録が持つ。 */
  split_seq: number | null;
  /** 前の記録の開始から分割地点までの経過時間。 */
  split_offset_ms: number | null;
  split_utc_ms: number | null;
}

export type SpanKind = 'pause' | 'noSignal' | 'processLost';

export interface SpanRow {
  id: number;
  recording_id: string;
  kind: SpanKind;
  start_ms: number;
  end_ms: number | null;
}

export interface EditRow {
  id: number;
  recording_id: string;
  kind: EditKind;
  from_seq: number;
  to_seq: number;
  created_utc_ms: number;
  reverted_utc_ms: number | null;
}

export interface SummaryRow {
  recording_id: string;
  algo_version: number;
  distance_m: number;
  active_ms: number;
  moving_ms: number;
  moving_distance_m: number;
  origin_name: string | null;
  origin_lat: number | null;
  origin_lon: number | null;
  destination_name: string | null;
  destination_lat: number | null;
  destination_lon: number | null;
  start_offset_ms: number;
  end_offset_ms: number | null;
}

/** excluded は、取り消していない区間の削除があるか。 */
export interface HistoryRow {
  recording: RecordingRow;
  summary: SummaryRow | null;
  excluded: boolean;
}

const reference = 'TEXT NOT NULL REFERENCES recordings (id) ON DELETE CASCADE';
const schema = `
CREATE TABLE "recordings" ("id" TEXT NOT NULL, "started_utc_ms" INTEGER NOT NULL,
  "ended_utc_ms" INTEGER NULL, "utc_offset_minutes" INTEGER NOT NULL,
  "elapsed_ms" INTEGER NOT NULL, "finished" INTEGER NOT NULL CHECK ("finished" IN (0, 1)),
  "interval_mode" TEXT NOT NULL, "interval_value" INTEGER NOT NULL,
  "accuracy_mode" TEXT NOT NULL, "altitude_datum" TEXT NOT NULL,
  "format_version" INTEGER NOT NULL, "detected_utc_ms" INTEGER NULL,
  "operated_utc_ms" INTEGER NULL, "split_from_id" TEXT NULL, "split_seq" INTEGER NULL,
  "split_offset_ms" INTEGER NULL, "split_utc_ms" INTEGER NULL, PRIMARY KEY ("id"));
CREATE TABLE "track_points" ("recording_id" ${reference}, "seq" INTEGER NOT NULL,
  "time_utc_ms" INTEGER NOT NULL, "elapsed_ms" INTEGER NOT NULL, "lat" REAL NOT NULL,
  "lon" REAL NOT NULL, "speed_mps" REAL NULL, "speed_accuracy_mps" REAL NULL,
  "altitude_m" REAL NULL, "vertical_accuracy_m" REAL NULL, "horizontal_accuracy_m" REAL NULL,
  "provider" TEXT NULL, "buffered" INTEGER NOT NULL DEFAULT 0 CHECK ("buffered" IN (0, 1)),
  PRIMARY KEY ("recording_id", "seq"));
CREATE TABLE "spans" ("id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
  "recording_id" ${reference}, "kind" TEXT NOT NULL, "start_ms" INTEGER NOT NULL,
  "end_ms" INTEGER NULL);
CREATE TABLE "edits" ("id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
  "recording_id" ${reference}, "kind" TEXT NOT NULL, "from_seq" INTEGER NOT NULL,
  "to_seq" INTEGER NOT NULL, "created_utc_ms" INTEGER NOT NULL, "reverted_utc_ms" INTEGER NULL);
CREATE TABLE "summaries" ("recording_id" ${reference}, "algo_version" INTEGER NOT NULL,
  "distance_m" REAL NOT NULL, "active_ms" INTEGER NOT NULL, "moving_ms" INTEGER NOT NULL,
  "moving_distance_m" REAL NOT NULL, "origin_name" TEXT NULL, "origin_lat" REAL NULL,
  "origin_lon" REAL NULL, "destination_name" TEXT NULL, "destination_lat" REAL NULL,
  "destination_lon" REAL NULL, "start_offset_ms" INTEGER NOT NULL DEFAULT 0,
  "end_offset_ms" INTEGER NULL, PRIMARY KEY ("recording_id"));
CREATE TABLE "settings" ("key" TEXT NOT NULL, "value" TEXT NOT NULL, PRIMARY KEY ("key"));
`;

export const pointColumns =
  'recording_id, seq, time_utc_ms, elapsed_ms, lat, lon, speed_mps, speed_accuracy_mps, ' +
  'altitude_m, vertical_accuracy_m, horizontal_accuracy_m, provider, buffered';

/** 端末の記録と同じ形式（UUID 版4）のID。部品がない環境でも動くよう、乱数だけで作る。 */
export function newId(): string {
  const hex = Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16));
  hex[12] = '4';
  hex[16] = '89ab'[Math.floor(Math.random() * 4)];
  const s = hex.join('');
  return [s.slice(0, 8), s.slice(8, 12), s.slice(12, 16), s.slice(16, 20), s.slice(20)].join('-');
}

/** 記録を保存するDB。生データは追記だけで、集計や編集では書き換えない。 */
export class AppDatabase {
  private constructor(readonly sql: Database) {}

  static async open(driver: Driver): Promise<AppDatabase> {
    const sql = new Database(driver);
    // 削除した位置情報を、ファイルの空き領域にも残さない。
    await sql.exec('PRAGMA foreign_keys = ON; PRAGMA secure_delete = ON;');
    const [{ user_version: version }] = await sql.all<{ user_version: number }>(
      'PRAGMA user_version',
    );
    if (version > schemaVersion) {
      throw new Error('新しい版のアプリで作られたデータのため、開けません。');
    }
    if (version === 0) {
      await sql.transaction((tx) =>
        tx.exec(
          `${schema} PRAGMA application_id = ${applicationId}; PRAGMA user_version = ${schemaVersion};`,
        ),
      );
    } else if (version < schemaVersion) {
      // iOS 版は版5から始まるため、古い版の本体は存在しない。
      throw new Error(`想定していないデータの版: ${version}`);
    }
    return new AppDatabase(sql);
  }

  async recordingOf(id: string, s: Session = this.sql): Promise<RecordingRow | null> {
    return (await s.all<RecordingRow>('SELECT * FROM recordings WHERE id = ?', id))[0] ?? null;
  }

  async lastSeq(id: string, s: Session = this.sql): Promise<number> {
    const rows = await s.all<{ n: number | null }>(
      'SELECT max(seq) AS n FROM track_points WHERE recording_id = ?',
      id,
    );
    return rows[0].n ?? 0;
  }

  async countPoints(id: string): Promise<number> {
    const rows = await this.sql.all<{ n: number }>(
      'SELECT count(*) AS n FROM track_points WHERE recording_id = ?',
      id,
    );
    return rows[0].n;
  }

  async pointsOf(id: string, after = -1): Promise<TrackPoint[]> {
    const rows = await this.sql.all<Omit<TrackPoint, 'buffered'> & { buffered: number }>(
      `SELECT seq, time_utc_ms AS timeUtcMs, elapsed_ms AS elapsedMs, lat, lon,
         speed_mps AS speedMps, speed_accuracy_mps AS speedAccuracyMps,
         altitude_m AS altitudeM, vertical_accuracy_m AS verticalAccuracyM,
         horizontal_accuracy_m AS horizontalAccuracyM, provider, buffered
       FROM track_points WHERE recording_id = ? AND seq > ? ORDER BY seq`,
      id,
      after,
    );
    return rows.map((r) => ({ ...r, buffered: r.buffered === 1 }));
  }

  spansOf(id: string, s: Session = this.sql) {
    return s.all<SpanRow>('SELECT * FROM spans WHERE recording_id = ? ORDER BY start_ms, id', id);
  }

  editsOf(id: string, s: Session = this.sql) {
    return s.all<EditRow>('SELECT * FROM edits WHERE recording_id = ? ORDER BY id', id);
  }

  /** 終了済みの記録と集計結果。集計前の記録は summary が null になる。 */
  async history(): Promise<HistoryRow[]> {
    return this.sql.transaction(async (tx) => {
      const recordings = await tx.all<RecordingRow>(
        'SELECT * FROM recordings WHERE finished = 1 ORDER BY started_utc_ms, id',
      );
      const summaries = await tx.all<SummaryRow>('SELECT * FROM summaries');
      const edited = await tx.all<{ id: string }>(
        `SELECT DISTINCT recording_id AS id FROM edits
         WHERE kind = 'exclude' AND reverted_utc_ms IS NULL`,
      );
      const byId = new Map(summaries.map((x) => [x.recording_id, x]));
      const excluded = new Set(edited.map((e) => e.id));
      return recordings.map((recording) => ({
        recording,
        summary: byId.get(recording.id) ?? null,
        excluded: excluded.has(recording.id),
      }));
    });
  }

  /** 書き込みを1つにまとめて行い、終わったら画面へ知らせる。 */
  async write<T>(body: (tx: Session) => Promise<T>): Promise<T> {
    const value = await this.sql.transaction(body);
    this.sql.notify();
    return value;
  }

  /** 編集と同時に古い集計結果を捨て、途中で落ちても食い違いを残さない。 */
  addEdit(id: string, kind: EditKind, section: ExcludedSection, nowUtcMs: number) {
    return this.write(async (tx) => {
      await tx.run(
        'INSERT INTO edits (recording_id, kind, from_seq, to_seq, created_utc_ms) VALUES (?, ?, ?, ?, ?)',
        id,
        kind,
        section.fromSeq,
        section.toSeq,
        nowUtcMs,
      );
      await dropSummary(tx, id);
    });
  }

  /** 直前の有効な編集を取り消す。対象がなければ false。 */
  undoLastEdit(id: string, nowUtcMs: number): Promise<boolean> {
    return this.write(async (tx) => {
      const last = (await this.editsOf(id, tx)).findLast((e) => e.reverted_utc_ms == null);
      if (!last) return false;
      await tx.run('UPDATE edits SET reverted_utc_ms = ? WHERE id = ?', nowUtcMs, last.id);
      await dropSummary(tx, id);
      return true;
    });
  }

  /**
   * 終了済みの記録を連番 seq の点で2件に分け、後ろの記録のIDを返す。
   *
   * 点は複製せずに移す。分割地点の点だけは、線が欠けないよう両方に持たせる。
   */
  splitRecording(id: string, seq: number, nowUtcMs: number): Promise<string> {
    return this.write(async (tx) => {
      const front = await this.recordingOf(id, tx);
      const [point] = await tx.all<{ elapsed_ms: number }>(
        'SELECT elapsed_ms FROM track_points WHERE recording_id = ? AND seq = ?',
        id,
        seq,
      );
      if (!front?.finished || !point) throw new Error('分割できない記録または地点');
      const offset = point.elapsed_ms;
      const backId = newId();
      await insertRecording(tx, {
        ...front,
        id: backId,
        started_utc_ms: front.started_utc_ms + offset,
        elapsed_ms: Math.max(0, front.elapsed_ms - offset),
        detected_utc_ms: null,
        operated_utc_ms: null,
        split_from_id: id,
        split_seq: seq,
        split_offset_ms: offset,
        split_utc_ms: nowUtcMs,
      });
      // これより後ろで既に分割していれば、そのつながりを後ろの記録へ移す。
      await tx.run(
        `UPDATE recordings SET split_from_id = ?, split_offset_ms = split_offset_ms - ?
         WHERE split_from_id = ? AND id <> ?`,
        backId,
        offset,
        id,
        backId,
      );
      await tx.run(
        'UPDATE recordings SET ended_utc_ms = ?, elapsed_ms = ? WHERE id = ?',
        front.started_utc_ms + offset,
        offset,
        id,
      );
      await tx.run(
        `UPDATE track_points SET recording_id = ?, elapsed_ms = elapsed_ms - ?
         WHERE recording_id = ? AND seq > ?`,
        backId,
        offset,
        id,
        seq,
      );
      await tx.run(
        `INSERT INTO track_points (${pointColumns})
         SELECT ?, seq, time_utc_ms, 0, lat, lon, speed_mps, speed_accuracy_mps, altitude_m,
           vertical_accuracy_m, horizontal_accuracy_m, provider, buffered
         FROM track_points WHERE recording_id = ? AND seq = ?`,
        backId,
        id,
        seq,
      );
      for (const s of await this.spansOf(id, tx)) {
        if (s.end_ms != null && s.end_ms <= offset) continue;
        await insertSpan(tx, backId, {
          kind: s.kind,
          startMs: Math.max(0, s.start_ms - offset),
          endMs: s.end_ms == null ? null : s.end_ms - offset,
        });
        if (s.start_ms < offset) {
          await tx.run('UPDATE spans SET end_ms = ? WHERE id = ?', offset, s.id);
        } else {
          await tx.run('DELETE FROM spans WHERE id = ?', s.id);
        }
      }
      // 分割地点には有効な点だけを選ぶため、有効な編集は境目をまたがない。
      await tx.run(
        'UPDATE edits SET recording_id = ? WHERE recording_id = ? AND from_seq > ?',
        backId,
        id,
        seq,
      );
      await dropSummary(tx, id);
      return backId;
    });
  }

  /** id が関わる分割のうち、元に戻せる最も新しいもの。後ろの記録を返す。 */
  async latestSplitOf(id: string): Promise<RecordingRow | null> {
    const candidates = await this.sql.all<RecordingRow>(
      `SELECT * FROM recordings WHERE split_from_id IS NOT NULL AND finished = 1
         AND (id = ? OR split_from_id = ?) ORDER BY split_utc_ms DESC, rowid DESC`,
      id,
      id,
    );
    for (const back of candidates) {
      if (await this.joinable(back, this.sql)) return back;
    }
    return null;
  }

  /** 前の記録が残っていて、分割した時のまま分割地点で終わっているか。 */
  private async joinable(back: RecordingRow, s: Session): Promise<boolean> {
    const front = await this.recordingOf(back.split_from_id!, s);
    return front?.finished === 1 && (await this.lastSeq(front.id, s)) === back.split_seq;
  }

  /**
   * 分割を元に戻す。後ろの記録の中身を前の記録へ移し、後ろの記録を消す。
   * 前の記録のIDを返す。戻せない場合は null。
   */
  joinRecording(backId: string, nowUtcMs: number): Promise<string | null> {
    return this.write(async (tx) => {
      const back = await this.recordingOf(backId, tx);
      if (back?.split_from_id == null || !(await this.joinable(back, tx))) return null;
      const id = back.split_from_id;
      const seq = back.split_seq!;
      const offset = back.split_offset_ms!;

      await tx.run('DELETE FROM track_points WHERE recording_id = ? AND seq = ?', backId, seq);
      await tx.run(
        `UPDATE track_points SET recording_id = ?, elapsed_ms = elapsed_ms + ?
         WHERE recording_id = ?`,
        id,
        offset,
        backId,
      );

      const before = await this.spansOf(id, tx);
      for (const s of await this.spansOf(backId, tx)) {
        const end = s.end_ms == null ? null : s.end_ms + offset;
        const cut =
          s.start_ms > 0
            ? undefined
            : before.find((x) => x.kind === s.kind && x.end_ms === offset);
        if (cut) {
          // 分割で2つに切った区間を、1つに戻す。
          await tx.run('UPDATE spans SET end_ms = ? WHERE id = ?', end, cut.id);
          await tx.run('DELETE FROM spans WHERE id = ?', s.id);
        } else {
          await tx.run(
            'UPDATE spans SET recording_id = ?, start_ms = ?, end_ms = ? WHERE id = ?',
            id,
            s.start_ms + offset,
            end,
            s.id,
          );
        }
      }

      // 後ろの記録で変えた開始地点は、そのまま移すと前の記録まで除いてしまう。
      // 分割地点からその開始地点までの、区間の削除に置き換える。
      const starts = (await this.editsOf(backId, tx)).filter(
        (e) => e.kind === 'start' && e.reverted_utc_ms == null,
      );
      for (const e of starts) {
        if (e === starts.at(-1) && e.from_seq - 1 > seq) {
          await tx.run(
            "UPDATE edits SET kind = 'exclude', from_seq = ?, to_seq = ? WHERE id = ?",
            seq + 1,
            e.from_seq - 1,
            e.id,
          );
        } else {
          await tx.run('UPDATE edits SET reverted_utc_ms = ? WHERE id = ?', nowUtcMs, e.id);
        }
      }
      await tx.run('UPDATE edits SET recording_id = ? WHERE recording_id = ?', id, backId);

      await tx.run(
        `UPDATE recordings SET split_from_id = ?, split_offset_ms = split_offset_ms + ?
         WHERE split_from_id = ?`,
        id,
        offset,
        backId,
      );
      await tx.run(
        'UPDATE recordings SET ended_utc_ms = ?, elapsed_ms = ? WHERE id = ?',
        back.ended_utc_ms,
        offset + back.elapsed_ms,
        id,
      );
      await tx.run('DELETE FROM recordings WHERE id = ?', backId);
      await dropSummary(tx, id);
      return id;
    });
  }

  /** 記録中のものは消さない。点・区間・編集・集計も外部キーの連鎖で消える。 */
  deleteRecordings(ids: readonly string[]): Promise<number> {
    return this.write(async (tx) => {
      let count = 0;
      for (const id of ids) {
        count += await tx.run('DELETE FROM recordings WHERE id = ? AND finished = 1', id);
      }
      return count;
    });
  }

  async deleteAllFinished(): Promise<number> {
    const count = await this.write((tx) => tx.run('DELETE FROM recordings WHERE finished = 1'));
    await this.sql.exec('VACUUM');
    return count;
  }

  async sizeBytes(): Promise<number> {
    const [row] = await this.sql.all<{ size: number }>(
      'SELECT page_count * page_size AS size FROM pragma_page_count(), pragma_page_size()',
    );
    return row.size;
  }

  async settingValues(): Promise<Record<string, string>> {
    const rows = await this.sql.all<{ key: string; value: string }>('SELECT * FROM settings');
    return Object.fromEntries(rows.map((r) => [r.key, r.value]));
  }

  putSettings(values: Readonly<Record<string, string>>) {
    return this.write(async (tx) => {
      for (const [key, value] of Object.entries(values)) await putSetting(tx, key, value);
    });
  }
}

export const putSetting = (s: Session, key: string, value: string) =>
  s.run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', key, value);

export const dropSummary = (s: Session, id: string) =>
  s.run('DELETE FROM summaries WHERE recording_id = ?', id);

export function insertRecording(s: Session, row: RecordingRow) {
  const columns = Object.keys(row) as (keyof RecordingRow)[];
  return s.run(
    `INSERT INTO recordings (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
    ...columns.map((c) => row[c]),
  );
}

export const insertSpan = (
  s: Session,
  id: string,
  span: { kind: SpanKind; startMs: number; endMs: number | null },
) =>
  s.run(
    'INSERT INTO spans (recording_id, kind, start_ms, end_ms) VALUES (?, ?, ?, ?)',
    id,
    span.kind,
    span.startMs,
    span.endMs,
  );

export const insertPoint = (s: Session, id: string, p: TrackPoint) =>
  s.run(
    `INSERT OR IGNORE INTO track_points (${pointColumns}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    p.seq,
    p.timeUtcMs,
    p.elapsedMs,
    p.lat,
    p.lon,
    p.speedMps,
    p.speedAccuracyMps,
    p.altitudeM,
    p.verticalAccuracyM,
    p.horizontalAccuracyM,
    p.provider,
    p.buffered ? 1 : 0,
  );
