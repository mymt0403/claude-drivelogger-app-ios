import type { TrackPoint } from './models';
import { speedBandOf } from './speedBand';
import type { SpeedBand } from './speedBand';
import { activeAt, distanceBetween } from './trackAnalyzer';
import type { TrackSummary } from './trackAnalyzer';

/** 同じ速度帯が続く線。band が null なら速度を算出できない区間。 */
export interface RouteStretch {
  readonly band: SpeedBand | null;
  readonly points: readonly TrackPoint[];
}

/** 前後 windowMs の移動量で平滑化した速度により、ルートを色分けする。 */
export function colorStretches(
  segments: TrackSummary['segments'],
  windowMs = 10000,
): RouteStretch[] {
  const result: { band: SpeedBand | null; points: TrackPoint[] }[] = [];
  for (const segment of segments) {
    const speeds = smoothedSpeeds(segment, windowMs);
    let current: (typeof result)[number] | null = null;
    for (let i = 1; i < segment.length; i++) {
      const speed = speeds[i];
      const band = speed == null ? null : speedBandOf(speed * 3.6);
      if (current == null || band !== current.band) {
        current = { band, points: [segment[i - 1]] };
        result.push(current);
      }
      current.points.push(segment[i]);
    }
  }
  return result;
}

/**
 * i 番目は点 i-1 から点 i までの平滑化速度（m/s）。0 番目は常に null。
 *
 * 停車中のGPSの揺れを走行とみなさないよう、道のりではなく端末の測定速度を
 * 優先し、なければ窓の両端までの道のりから求める。
 */
export function smoothedSpeeds(
  segment: readonly TrackPoint[],
  windowMs = 10000,
): (number | null)[] {
  const n = segment.length;
  const result: (number | null)[] = new Array(n).fill(null);
  if (n < 2) return result;
  // 区間ごとの「速度×時間」の累積。測定速度がなければ距離で代える。
  const distance: number[] = new Array(n).fill(0);
  for (let i = 1; i < n; i++) {
    const a = segment[i - 1];
    const b = segment[i];
    const seconds = (b.elapsedMs - a.elapsedMs) / 1000;
    // 間隔が長いと両端の速度では代表できないため、距離を使う。
    distance[i] =
      distance[i - 1] +
      (a.speedMps != null && b.speedMps != null && seconds <= 5
        ? ((a.speedMps + b.speedMps) / 2) * seconds
        : distanceBetween(a, b));
  }
  let from = 0;
  let to = 0;
  for (let i = 1; i < n; i++) {
    const middle = (segment[i - 1].elapsedMs + segment[i].elapsedMs) / 2;
    while (from < i - 1 && segment[from].elapsedMs < middle - windowMs) from++;
    to = Math.max(to, i);
    while (to + 1 < n && segment[to + 1].elapsedMs <= middle + windowMs) to++;
    const ms = segment[to].elapsedMs - segment[from].elapsedMs;
    if (ms > 0) result[i] = (distance[to] - distance[from]) / (ms / 1000);
  }
  return result;
}

export interface TimeMark {
  readonly minutes: number;
  readonly point: TrackPoint;
}

/** 走行時間で stepMinutes ごとの地点。近くに有効点がない時刻は省く。 */
export function timeMarks(
  summary: TrackSummary,
  stepMinutes = 15,
  toleranceMs = 60000,
): TimeMark[] {
  const points = summary.segments.flat();
  const marks: TimeMark[] = [];
  if (points.length === 0) return marks;
  let at = 0;
  for (let minutes = stepMinutes; minutes * 60000 <= summary.activeMs; minutes += stepMinutes) {
    const distance = (i: number) =>
      Math.abs(activeAt(summary, points[i].elapsedMs) - minutes * 60000);
    while (at + 1 < points.length && distance(at + 1) <= distance(at)) at++;
    if (distance(at) <= toleranceMs) marks.push({ minutes, point: points[at] });
  }
  return marks;
}

export type ChartKind = 'distance' | 'speed' | 'altitude';

/** グラフの点。x は走行時間（分）、y は km・km/h・m。 */
export interface ChartPoint {
  readonly x: number;
  readonly y: number;
}

/** 途切れた区間は別の線に分ける。描画用に各線の点を間引く。 */
export function chartSeries(
  summary: TrackSummary,
  kind: ChartKind,
  maxPoints = 600,
  maxVerticalAccuracyM = 30,
): ChartPoint[][] {
  const lines: ChartPoint[][] = [];
  let total = 0;
  for (const segment of summary.segments) {
    const speeds = kind === 'speed' ? smoothedSpeeds(segment) : [];
    let line: ChartPoint[] = [];
    segment.forEach((p, i) => {
      if (i > 0) total += distanceBetween(segment[i - 1], p);
      let y: number | null;
      if (kind === 'distance') {
        y = total / 1000;
      } else if (kind === 'speed') {
        const mps = segment.length === 1 ? p.speedMps : speeds[i === 0 ? 1 : i];
        y = mps == null ? null : mps * 3.6;
      } else {
        const unreliable = p.verticalAccuracyM != null && p.verticalAccuracyM > maxVerticalAccuracyM;
        y = unreliable ? null : p.altitudeM;
      }
      if (y != null) {
        line.push({ x: activeAt(summary, p.elapsedMs) / 60000, y });
      } else if (kind === 'altitude' && line.length > 0) {
        lines.push(line);
        line = [];
      }
    });
    if (line.length > 0) lines.push(line);
  }
  const count = lines.reduce((n, l) => n + l.length, 0);
  if (count <= maxPoints) return lines;
  return lines.map((l) =>
    downsample(l, Math.max(2, Math.floor((l.length * maxPoints) / count))),
  );
}

/** 山と谷を残して間引く。両端は必ず残す。 */
export function downsample(points: ChartPoint[], maxPoints: number): ChartPoint[] {
  if (points.length <= maxPoints || points.length < 3) return points;
  const buckets = Math.max(1, Math.trunc((maxPoints - 2) / 2));
  const inner = points.length - 2;
  const result = [points[0]];
  if (maxPoints > 3) {
    for (let b = 0; b < buckets; b++) {
      const start = 1 + Math.trunc((inner * b) / buckets);
      const end = 1 + Math.trunc((inner * (b + 1)) / buckets);
      if (start >= end) continue;
      let low = start;
      let high = start;
      for (let i = start; i < end; i++) {
        if (points[i].y < points[low].y) low = i;
        if (points[i].y > points[high].y) high = i;
      }
      result.push(points[Math.min(low, high)]);
      if (low !== high) result.push(points[Math.max(low, high)]);
    }
  }
  result.push(points[points.length - 1]);
  return result;
}
