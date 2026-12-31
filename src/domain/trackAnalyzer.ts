import { clamp, mergeRanges, rangeContains } from './models';
import type { ElapsedRange, ExcludedSection, TrackPoint } from './models';

/** 集計のしきい値。Android 版と同じ値を使う。 */
export const defaultConfig = {
  maxHorizontalAccuracyM: 50,
  maxImpliedSpeedMps: 200 / 3.6,
  stopSpeedMps: 3 / 3.6,
  stopHoldMs: 5000,
  moveSpeedMps: 5 / 3.6,
  moveHoldMs: 3000,
};
export type AnalyzerConfig = typeof defaultConfig;

export type PointQuality =
  | 'valid'
  | 'lowAccuracy'
  | 'jump'
  | 'excludedByUser'
  | 'paused'
  | 'beforeStart';

export interface TrackSummary {
  readonly distanceM: number;
  /** 採用した開始の経過時間。始点を含む区間の削除や、開始地点の変更がなければ 0。 */
  readonly startOffsetMs: number;
  /** 採用した終了の経過時間。終点を含む区間を削除していなければ null。 */
  readonly endOffsetMs: number | null;
  /** 一時停止、削除区間、開始地点より前を除いた走行時間。停車時間は含む。 */
  readonly activeMs: number;
  readonly movingMs: number;
  readonly movingDistanceM: number;
  /** 連続した有効点のまとまり。異なるまとまり同士は線で結ばない。 */
  readonly segments: readonly (readonly TrackPoint[])[];
  /** 連番ごとの判定結果。生データには書き戻さない。 */
  readonly quality: ReadonlyMap<number, PointQuality>;
  /** 走行時間から除いた区間。昇順で重ならない。 */
  readonly removed: readonly ElapsedRange[];
}

/** 経過時間を、除いた区間を引いた走行時間に直す。 */
export function activeAt(summary: TrackSummary, elapsedMs: number): number {
  let active = elapsedMs;
  for (const r of summary.removed) {
    if (r.startMs >= elapsedMs) break;
    active -= Math.min(r.endMs, elapsedMs) - r.startMs;
  }
  return active;
}

export const averageSpeedMps = (s: TrackSummary) =>
  s.activeMs > 0 ? s.distanceM / (s.activeMs / 1000) : null;

export const movingAverageSpeedMps = (s: TrackSummary) =>
  s.movingMs > 0 ? s.movingDistanceM / (s.movingMs / 1000) : null;

type LatLon = Pick<TrackPoint, 'lat' | 'lon'>;

/** 2点間の大円距離（m）。 */
export function distanceBetween(a: LatLon, b: LatLon): number {
  const rad = Math.PI / 180;
  const sinLat = Math.sin(((b.lat - a.lat) * rad) / 2);
  const sinLon = Math.sin(((b.lon - a.lon) * rad) / 2);
  const h = sinLat * sinLat + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * (sinLon * sinLon);
  return 2 * 6371008.8 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export interface AnalyzeInput {
  points: readonly TrackPoint[];
  totalElapsedMs: number;
  pauses?: readonly ElapsedRange[];
  gaps?: readonly ElapsedRange[];
  excluded?: readonly ExcludedSection[];
  /** この点より前を記録に含めない。 */
  startSeq?: number | null;
  config?: AnalyzerConfig;
}

/** 生データから距離・時間・区間を再計算する。入力は変更しない。 */
export function analyzeTrack({
  points,
  totalElapsedMs,
  pauses = [],
  gaps = [],
  excluded = [],
  startSeq = null,
  config = defaultConfig,
}: AnalyzeInput): TrackSummary {
  const sorted = [...points].sort((a, b) => a.seq - b.seq);
  const quality = new Map<number, PointQuality>();
  const segments: TrackPoint[][] = [];
  const breaks = [...pauses, ...gaps].filter((r) => r.endMs > r.startMs);
  const inSection = (e: ExcludedSection, seq: number) => seq >= e.fromSeq && seq <= e.toSeq;

  let previous: TrackPoint | null = null;
  // 位置飛びと判定した点。次の点がこれと整合すれば、こちらを正とみなす。
  let suspect: TrackPoint | null = null;
  let forceBreak = false;

  const plausible = (a: TrackPoint, b: TrackPoint) => {
    const dt = (b.elapsedMs - a.elapsedMs) / 1000;
    return dt > 0 && distanceBetween(a, b) / dt <= config.maxImpliedSpeedMps;
  };
  const accept = (p: TrackPoint, startNew: boolean) => {
    quality.set(p.seq, 'valid');
    if (startNew || segments.length === 0) segments.push([]);
    segments[segments.length - 1].push(p);
    previous = p;
    suspect = null;
    forceBreak = false;
  };

  for (const p of sorted) {
    if (startSeq != null && p.seq < startSeq) {
      quality.set(p.seq, 'beforeStart');
      continue;
    }
    if (excluded.some((e) => inSection(e, p.seq))) {
      quality.set(p.seq, 'excludedByUser');
      forceBreak = true;
      suspect = null;
      continue;
    }
    if (pauses.some((r) => rangeContains(r, p.elapsedMs))) {
      quality.set(p.seq, 'paused');
      continue;
    }
    if (p.horizontalAccuracyM != null && p.horizontalAccuracyM > config.maxHorizontalAccuracyM) {
      quality.set(p.seq, 'lowAccuracy');
      continue;
    }
    // 代入が関数の中で起きるため、型を明示して読み直す。
    const prev = previous as TrackPoint | null;
    const seen = suspect as TrackPoint | null;
    if (prev == null) {
      accept(p, true);
    } else if (
      forceBreak ||
      breaks.some((r) => r.startMs < p.elapsedMs && r.endMs > prev.elapsedMs)
    ) {
      accept(p, true);
    } else if (plausible(prev, p)) {
      accept(p, false);
    } else if (seen != null && plausible(seen, p)) {
      // 2点続けて新しい位置を示したので、直前の有効点側が外れていたとみなす。
      // どちらが実経路か断定できないため、線では結ばず新しい区間にする。
      accept(seen, true);
      accept(p, false);
    } else {
      quality.set(p.seq, 'jump');
      suspect = p;
    }
  }

  let distanceM = 0;
  let movingMs = 0;
  let movingDistanceM = 0;
  for (const segment of segments) {
    const moving = movingFlags(segment, config);
    for (let i = 1; i < segment.length; i++) {
      const d = distanceBetween(segment[i - 1], segment[i]);
      distanceM += d;
      if (moving[i]) {
        movingMs += segment[i].elapsedMs - segment[i - 1].elapsedMs;
        movingDistanceM += d;
      }
    }
  }

  // 始点・終点を含む区間を削除したら、残った最初・最後の点を開始・終了とする。
  const first = segments.at(0)?.[0];
  const last = segments.at(-1)?.at(-1);
  const removedAny = (where: (p: TrackPoint) => boolean) =>
    sorted.some((p) => where(p) && quality.get(p.seq) === 'excludedByUser');
  const within = (ms: number) => clamp(ms, 0, totalElapsedMs);
  const startOffsetMs =
    first && removedAny((p) => p.seq < first.seq)
      ? within(first.elapsedMs)
      : startSeq == null
        ? 0
        : within(sorted.find((p) => p.seq >= startSeq)?.elapsedMs ?? 0);
  const endOffsetMs =
    last && removedAny((p) => p.seq > last.seq) ? within(last.elapsedMs) : null;

  const removed: ElapsedRange[] = [...pauses, { startMs: 0, endMs: startOffsetMs }];
  if (endOffsetMs != null) removed.push({ startMs: endOffsetMs, endMs: totalElapsedMs });
  for (const e of excluded) {
    const inside = sorted.filter((p) => inSection(e, p.seq));
    if (inside.length > 0) {
      removed.push({ startMs: inside[0].elapsedMs, endMs: inside[inside.length - 1].elapsedMs });
    }
  }
  const merged = mergeRanges(
    removed.map((r) => ({ startMs: within(r.startMs), endMs: within(r.endMs) })),
  );
  return {
    distanceM,
    activeMs: Math.max(
      0,
      totalElapsedMs - merged.reduce((sum, r) => sum + r.endMs - r.startMs, 0),
    ),
    removed: merged,
    startOffsetMs,
    endOffsetMs,
    movingMs,
    movingDistanceM,
    segments,
    quality,
  };
}

/**
 * i 番目の要素は、点 i-1 から点 i までの区間が移動中かどうかを表す。
 *
 * 速度が保持時間だけ続いた時点で切り替え、続き始めた区間まで遡って適用する。
 */
function movingFlags(segment: readonly TrackPoint[], config: AnalyzerConfig): boolean[] {
  const flags: boolean[] = new Array(segment.length).fill(false);
  if (segment.length < 2) return flags;

  const speedAt = (i: number) => {
    const a = segment[i - 1];
    const b = segment[i];
    if (b.speedMps != null) return b.speedMps;
    const dt = (b.elapsedMs - a.elapsedMs) / 1000;
    return dt > 0 ? distanceBetween(a, b) / dt : 0;
  };

  let moving = speedAt(1) >= config.moveSpeedMps;
  let candidate: number | null = null;
  for (let i = 1; i < segment.length; i++) {
    const speed = speedAt(i);
    const opposes = moving ? speed < config.stopSpeedMps : speed >= config.moveSpeedMps;
    flags[i] = moving;
    if (!opposes) {
      candidate = null;
      continue;
    }
    candidate ??= i;
    const held = segment[i].elapsedMs - segment[candidate - 1].elapsedMs;
    if (held >= (moving ? config.stopHoldMs : config.moveHoldMs)) {
      moving = !moving;
      flags.fill(moving, candidate, i + 1);
      candidate = null;
    }
  }
  return flags;
}
