import { activeExclusions, activeStartSeq } from '../domain/editHistory';
import type { TrackEdit } from '../domain/editHistory';
import type { ElapsedRange, ExcludedSection, TrackPoint } from '../domain/models';
import { analyzeTrack } from '../domain/trackAnalyzer';
import type { TrackSummary } from '../domain/trackAnalyzer';
import { colorStretches, timeMarks } from '../domain/trackView';
import type { RouteStretch, TimeMark } from '../domain/trackView';
import type { AppDatabase, RecordingRow, SpanRow, SummaryRow } from './appDatabase';

export type PlaceNameLookup = (lat: number, lon: number) => Promise<string | null>;

/** 集計方法・しきい値・地名データを変えたら上げる。保存済みの集計が作り直される。 */
export const algoVersion = 2;

export interface LoadedTrack {
  readonly points: TrackPoint[];
  readonly pauses: ElapsedRange[];
  readonly edits: TrackEdit[];
  readonly track: TrackSummary;
  readonly summary: SummaryRow;
}

/** 記録詳細の表示に必要な情報。 */
export interface RecordingDetail extends LoadedTrack {
  readonly recording: RecordingRow;
  /** 採用した開始・終了日時。元の値は recording に残る。 */
  readonly startedUtcMs: number;
  readonly endedUtcMs: number | null;
  readonly stretches: RouteStretch[];
  readonly marks: TimeMark[];
  /** 元に戻せる分割の、後ろの記録。なければ null。 */
  readonly split: RecordingRow | null;
  readonly canUndo: boolean;
}

/** 編集を反映した終了日時。endOffsetMs がなければ、記録を終えた日時のまま。 */
export const adoptedEnd = (r: RecordingRow, endOffsetMs: number | null) =>
  endOffsetMs == null ? r.ended_utc_ms : r.started_utc_ms + endOffsetMs;

/** 保存済みの生データを読み出し、集計結果を作る。 */
export class TrackRepository {
  // 記録中は毎秒呼ばれるため、読み込み済みの点を使い回して増分だけを読む。
  private live: { id: string; points: TrackPoint[] } | null = null;
  private ensuring: Promise<void> | null = null;

  constructor(
    private readonly db: AppDatabase,
    private readonly placeName: PlaceNameLookup = async () => null,
  ) {}

  /** 記録中の集計。 */
  async summarize(id: string, elapsedMs: number): Promise<TrackSummary> {
    if (this.live?.id !== id) this.live = { id, points: [] };
    const { points } = this.live;
    for (const p of await this.db.pointsOf(id, points.at(-1)?.seq)) {
      // 同時に呼ばれても、同じ点を二重に加えない。
      if (p.seq > (points.at(-1)?.seq ?? -1)) points.push(p);
    }
    return analyzeTrack({
      points,
      totalElapsedMs: elapsedMs,
      ...ranges(await this.db.spansOf(id), elapsedMs),
    });
  }

  /** 記録がなければ null。集計結果が古ければ同時に作り直す。 */
  async detail(id: string): Promise<RecordingDetail | null> {
    const recording = await this.db.recordingOf(id);
    if (!recording) return null;
    const loaded = await this.load(recording);
    return {
      ...loaded,
      recording,
      startedUtcMs: recording.started_utc_ms + loaded.track.startOffsetMs,
      endedUtcMs: adoptedEnd(recording, loaded.track.endOffsetMs),
      stretches: colorStretches(loaded.track.segments),
      marks: timeMarks(loaded.track),
      split: await this.db.latestSplitOf(id),
      canUndo: loaded.edits.some((e) => !e.reverted),
    };
  }

  async load(recording: RecordingRow): Promise<LoadedTrack> {
    const { id, elapsed_ms: totalElapsedMs } = recording;
    const points = await this.db.pointsOf(id);
    const { pauses, gaps } = ranges(await this.db.spansOf(id), totalElapsedMs);
    const edits = (await this.db.editsOf(id)).map((e) => ({
      id: e.id,
      kind: e.kind,
      section: { fromSeq: e.from_seq, toSeq: e.to_seq },
      reverted: e.reverted_utc_ms != null,
    }));
    const track = analyzeTrack({
      points,
      totalElapsedMs,
      pauses,
      gaps,
      excluded: activeExclusions(edits),
      startSeq: activeStartSeq(edits),
    });
    return { points, pauses, edits, track, summary: await this.store(recording, track, edits) };
  }

  /** 終了済みで集計がない、または古い版の記録をすべて集計する。 */
  ensureSummaries(): Promise<void> {
    this.ensuring ??= this.ensure().finally(() => {
      this.ensuring = null;
    });
    return this.ensuring;
  }

  private async ensure(): Promise<void> {
    // 1件の失敗で残りを止めない。失敗分は未集計のまま一覧に残り、次回に再試行する。
    const failed = new Set<string>();
    while (true) {
      const next = (await this.db.history()).filter(
        (h) => h.summary?.algo_version !== algoVersion && !failed.has(h.recording.id),
      );
      if (next.length === 0) return;
      for (const { recording } of next) {
        try {
          await this.load(recording);
        } catch {
          failed.add(recording.id);
        }
      }
    }
  }

  private async store(
    source: RecordingRow,
    track: TrackSummary,
    edits: readonly TrackEdit[],
  ): Promise<SummaryRow> {
    const first = track.segments.at(0)?.[0];
    const last = track.segments.at(-1)?.at(-1);
    const row: SummaryRow = {
      recording_id: source.id,
      algo_version: algoVersion,
      distance_m: track.distanceM,
      active_ms: track.activeMs,
      moving_ms: track.movingMs,
      moving_distance_m: track.movingDistanceM,
      origin_name: first ? await this.placeName(first.lat, first.lon) : null,
      origin_lat: first?.lat ?? null,
      origin_lon: first?.lon ?? null,
      destination_name: last ? await this.placeName(last.lat, last.lon) : null,
      destination_lat: last?.lat ?? null,
      destination_lon: last?.lon ?? null,
      start_offset_ms: track.startOffsetMs,
      end_offset_ms: track.endOffsetMs,
    };
    const activeIds = (list: readonly { id: number }[]) => list.map((e) => e.id).join();
    const changed = await this.db.sql.transaction(async (tx) => {
      // 計算中に編集・分割・削除された場合は、古い結果を保存しない。
      const now = await this.db.recordingOf(source.id, tx);
      const active = (await this.db.editsOf(source.id, tx)).filter((e) => e.reverted_utc_ms == null);
      if (
        !same(now, source) ||
        activeIds(active) !== activeIds(edits.filter((e) => !e.reverted))
      ) {
        return false;
      }
      const [old] = await tx.all<SummaryRow>(
        'SELECT * FROM summaries WHERE recording_id = ?',
        source.id,
      );
      if (same(old, row)) return false;
      const columns = Object.keys(row) as (keyof SummaryRow)[];
      await tx.run(
        `INSERT OR REPLACE INTO summaries (${columns.join(', ')})
         VALUES (${columns.map(() => '?').join(', ')})`,
        ...columns.map((c) => row[c]),
      );
      return true;
    });
    if (changed) this.db.sql.notify();
    return row;
  }

  exclude(id: string, section: ExcludedSection) {
    return this.db.addEdit(id, 'exclude', section, Date.now());
  }

  undo(id: string) {
    return this.db.undoLastEdit(id, Date.now());
  }

  split(id: string, seq: number) {
    return this.db.splitRecording(id, seq, Date.now());
  }

  /** 分割を元に戻し、back を消す。残した記録のIDを返す。戻せなければ null。 */
  join(back: RecordingRow) {
    return this.db.joinRecording(back.id, Date.now());
  }
}

/** 列の並びに関係なく、同じ値の行か。 */
function same<T extends object>(a: T | null | undefined, b: T): boolean {
  return a != null && (Object.keys(b) as (keyof T)[]).every((k) => a[k] === b[k]);
}

function ranges(spans: readonly SpanRow[], elapsedMs: number) {
  const pick = (paused: boolean): ElapsedRange[] =>
    spans
      .filter((s) => (s.kind === 'pause') === paused)
      .map((s) => ({ startMs: s.start_ms, endMs: Math.max(s.start_ms, s.end_ms ?? elapsedMs) }));
  return { pauses: pick(true), gaps: pick(false) };
}
