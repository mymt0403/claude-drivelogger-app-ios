import { rangeContains } from './models';
import type { ElapsedRange, TrackPoint } from './models';
import type { IntervalMode } from './recordingSettings';
import { distanceBetween } from './trackAnalyzer';

const stopMps = 3 / 3.6;

/** 取り込みの途中経過。点と同じトランザクションで保存し、中断しても続きから再開する。 */
export interface FilterState {
  /** ここまでの連番を処理した。 */
  readonly cursor: number;
  readonly lastSaved: TrackPoint | null;
  /** 間引いた最後の点。一時停止や終了の時は、これを保存する。 */
  readonly pending: TrackPoint | null;
  readonly stopped: boolean;
  /** 最後に受信した時点。受信途絶の判定に使う。 */
  readonly lastFixMs: number;
}

export const initialFilterState: FilterState = {
  cursor: 0,
  lastSaved: null,
  pending: null,
  stopped: false,
  lastFixMs: 0,
};

export interface FilterResult {
  readonly state: FilterState;
  readonly saved: TrackPoint[];
  /** 受信が途絶していた区間。 */
  readonly gaps: ElapsedRange[];
}

export const gapThresholdMs = (mode: IntervalMode, value: number) =>
  mode === 'time' ? Math.max(30000, value * 3000) : 30000;

/**
 * 受信した位置情報のうち、どれを保存するかを決める。
 *
 * breaks は、一時停止とアプリの終了で受信していなかった区間。その前後では間引きをやり直す。
 * finishedAtMs を渡すと、最後の点を残して締めくくる。
 */
export function filterFixes(
  start: FilterState,
  fixes: readonly TrackPoint[],
  breaks: readonly ElapsedRange[],
  mode: IntervalMode,
  value: number,
  finishedAtMs: number | null = null,
): FilterResult {
  const saved: TrackPoint[] = [];
  const gaps: ElapsedRange[] = [];
  const ordered = [...breaks].sort((a, b) => a.startMs - b.startMs);
  let { cursor, lastSaved, pending, stopped, lastFixMs } = start;

  const flush = () => {
    if (pending) saved.push(pending);
    pending = null;
  };
  const closeGap = (untilMs: number) => {
    if (untilMs - lastFixMs > gapThresholdMs(mode, value)) {
      gaps.push({ startMs: lastFixMs, endMs: untilMs });
    }
  };
  /** untilMs までに始まった中断を処理する。 */
  const passBreaks = (untilMs: number) => {
    for (const b of ordered) {
      if (b.endMs <= lastFixMs || b.startMs > untilMs) continue;
      closeGap(b.startMs);
      flush();
      lastSaved = null;
      stopped = false;
      lastFixMs = Math.max(lastFixMs, b.endMs);
    }
  };

  for (const fix of fixes) {
    if (fix.seq <= cursor) continue;
    cursor = fix.seq;
    // 一時停止の操作と行き違いで届いた点。
    if (ordered.some((b) => rangeContains(b, fix.elapsedMs))) continue;
    passBreaks(fix.elapsedMs);
    const newest = (pending ?? lastSaved) as TrackPoint | null;
    if (newest && fix.elapsedMs <= newest.elapsedMs) continue;

    const threshold = gapThresholdMs(mode, value);
    if (fix.elapsedMs - lastFixMs > threshold) {
      closeGap(fix.elapsedMs);
      flush();
      lastSaved = null;
      stopped = false;
    }
    lastFixMs = Math.max(lastFixMs, fix.elapsedMs);

    const last = lastSaved as TrackPoint | null;
    const nowStopped = (fix.speedMps ?? Infinity) < stopMps;
    let keep: boolean;
    if (last == null) {
      keep = true;
    } else if (mode === 'time') {
      // OSの配信時刻は揺れるため、1割の余裕を持たせる。
      keep = fix.elapsedMs - last.elapsedMs >= value * 900;
    } else if (stopped && !nowStopped) {
      // 停車中は距離が伸びない。停車時間を後から判定できるよう、停車と発進の時点を残す。
      flush();
      keep = true;
    } else {
      keep = (nowStopped && !stopped) || distanceBetween(last, fix) >= value;
    }
    stopped = nowStopped;
    if (keep) {
      saved.push(fix);
      lastSaved = fix;
      pending = null;
    } else {
      pending = fix;
    }
  }
  if (finishedAtMs != null) {
    passBreaks(finishedAtMs);
    closeGap(finishedAtMs);
    flush();
  }
  return { state: { cursor, lastSaved, pending, stopped, lastFixMs }, saved, gaps };
}
