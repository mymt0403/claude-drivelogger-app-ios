import { filterFixes, initialFilterState } from '../domain/fixFilter';
import type { FilterState } from '../domain/fixFilter';
import type { TrackPoint } from '../domain/models';
import type { AccuracyMode, IntervalMode } from '../domain/recordingSettings';
import { insertPoint, insertSpan, putSetting, recordFormatVersion } from './appDatabase';
import type { AppDatabase } from './appDatabase';

/** 記録モジュール（Swift）とのやり取り。Swift 側は受信した点を間引かずに一時保管する。 */
export type SessionState = 'recording' | 'paused' | 'interrupted' | 'finished';

export interface RecorderConfig {
  intervalMode: IntervalMode;
  intervalValue: number;
  accuracyMode: AccuracyMode;
}

export interface NativeSession extends RecorderConfig {
  id: string;
  state: SessionState;
  startedUtcMs: number;
  endedUtcMs: number | null;
  utcOffsetMinutes: number;
  elapsedMs: number;
  /** 一時保管へ書いた最後の連番。 */
  lastSeq: number;
}

/** 受信した点。測れなかった値は null。 */
export type NativeFix = Omit<TrackPoint, 'buffered' | 'provider'>;

/** 位置情報を受信していなかった区間。続いている間は endMs が null。 */
export interface NativeBreak {
  kind: 'pause' | 'processLost';
  startMs: number;
  endMs: number | null;
}

export interface RecorderStore {
  listSessions(): Promise<NativeSession[]>;
  fetchFixes(sessionId: string, afterSeq: number, limit: number): Promise<NativeFix[]>;
  fetchBreaks(sessionId: string): Promise<NativeBreak[]>;
  /** 本体での保存が確定した点を、一時保管から消す。 */
  acknowledge(sessionId: string, upToSeq: number): Promise<void>;
  /** 終了済みの記録を、一時保管から消す。 */
  closeSession(sessionId: string): Promise<void>;
}

const stateKey = (id: string) => `import_state:${id}`;

/**
 * 記録モジュールの一時保管から、アプリ本体のDBへ記録を移す。
 *
 * 点と途中経過を1つのトランザクションで保存し、確定してから一時保管を消す。
 * そのため、どの時点で中断しても再実行できる。
 */
export class RecorderImporter {
  private running: Promise<void> | null = null;

  constructor(
    private readonly store: RecorderStore,
    private readonly db: AppDatabase,
    private readonly batchSize = 500,
  ) {}

  /** 実行中に呼ばれた場合は、進行中の取り込みの完了を待つ。 */
  run(): Promise<void> {
    this.running ??= this.importAll().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async importAll(): Promise<void> {
    for (const session of await this.store.listSessions()) await this.importOne(session);
  }

  private async importOne(s: NativeSession): Promise<void> {
    // 取り込みを終えた記録は、分割で点の数が変わっていることがあるため、触れない。
    if ((await this.db.recordingOf(s.id))?.finished) {
      await this.store.closeSession(s.id);
      return;
    }
    // 一覧を得た後に届いた点は、次の回に回す。中断の区間を先に読み、点との前後を保つ。
    const breaks = (await this.store.fetchBreaks(s.id)).map((b) => ({
      ...b,
      endMs: b.endMs ?? Math.max(b.startMs, s.elapsedMs),
    }));
    const finished = s.state === 'finished';
    let state = await this.stateOf(s.id);
    for (let done = false; !done; ) {
      const batch = (await this.store.fetchFixes(s.id, state.cursor, this.batchSize)).filter(
        (f) => f.seq <= s.lastSeq,
      );
      done = batch.length < this.batchSize;
      const reached = batch.at(-1)?.seq ?? state.cursor;
      if (done && finished && reached !== s.lastSeq) {
        throw new Error(`記録 ${s.id} の点が足りない: 読めた連番=${reached} 元=${s.lastSeq}`);
      }
      state = await this.save(s, state, batch, breaks, done && finished);
      if (batch.length > 0) await this.store.acknowledge(s.id, state.cursor);
    }
    if (finished) await this.store.closeSession(s.id);
  }

  private async stateOf(id: string): Promise<FilterState> {
    const [row] = await this.db.sql.all<{ value: string }>(
      'SELECT value FROM settings WHERE key = ?',
      stateKey(id),
    );
    return row ? (JSON.parse(row.value) as FilterState) : initialFilterState;
  }

  private save(
    s: NativeSession,
    before: FilterState,
    batch: readonly NativeFix[],
    breaks: readonly (NativeBreak & { endMs: number })[],
    last: boolean,
  ): Promise<FilterState> {
    return this.db.write(async (tx) => {
      const { state, saved, gaps } = filterFixes(
        before,
        batch.map((f) => ({ ...f, provider: 'corelocation', buffered: false })),
        breaks,
        s.intervalMode,
        s.intervalValue,
        last ? s.elapsedMs : null,
      );
      await tx.run(
        `INSERT INTO recordings (id, started_utc_ms, ended_utc_ms, utc_offset_minutes, elapsed_ms,
           finished, interval_mode, interval_value, accuracy_mode, altitude_datum, format_version)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'msl', ?)
         ON CONFLICT (id) DO UPDATE SET ended_utc_ms = excluded.ended_utc_ms,
           elapsed_ms = excluded.elapsed_ms, finished = excluded.finished`,
        s.id,
        s.startedUtcMs,
        s.endedUtcMs,
        s.utcOffsetMinutes,
        s.elapsedMs,
        last ? 1 : 0,
        s.intervalMode,
        s.intervalValue,
        s.accuracyMode,
        recordFormatVersion,
      );
      for (const p of saved) await insertPoint(tx, s.id, p);
      for (const g of gaps) await insertSpan(tx, s.id, { kind: 'noSignal', ...g });
      await tx.run("DELETE FROM spans WHERE recording_id = ? AND kind <> 'noSignal'", s.id);
      for (const b of breaks) await insertSpan(tx, s.id, b);
      if (last) await tx.run('DELETE FROM settings WHERE key = ?', stateKey(s.id));
      else await putSetting(tx, stateKey(s.id), JSON.stringify(state));
      return state;
    });
  }
}
