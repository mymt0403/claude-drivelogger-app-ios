import { roundAway } from './models';
import type { TrackPoint } from './models';
import { distanceBetween } from './trackAnalyzer';
import { smoothedSpeeds } from './trackView';

/** 再生中の車の位置と、その時の記録の値。 */
export interface CarPose {
  readonly lat: number;
  readonly lon: number;
  /** 北を0とし、時計回りに増える。 */
  readonly headingRad: number;
  /** 記録開始からの経過時間。 */
  readonly elapsedMs: number;
  /** 始点からの走行距離。 */
  readonly distanceM: number;
  readonly speedMps: number;
}

interface Stop {
  readonly timeMs: number;
  readonly pose: CarPose;
}

/** 車の向きが定まるよう、これより近い点は省く。 */
const minGapM = 5;
/** これより遅い移動は、停車を挟んだものとして早送りする。 */
const slowestMps = 2;
/** 平滑化した速度がこれより遅い間は、停車中のGPSの揺れとみなす。 */
const stoppedMps = 1;

/** 車の向きの数。 */
export const directions = 32;
export const directionStepRad = (2 * Math.PI) / directions;

const wrap = (r: number) => r - 2 * Math.PI * roundAway(r / (2 * Math.PI));

/**
 * 記録した線の上を、走った時と同じ速さの配分で動く車の位置を求める。
 *
 * 停車中と、一時停止などで線が途切れた間は飛ばす。
 */
export class RoutePlayback {
  private readonly stops: Stop[] = [];

  constructor(segments: readonly (readonly TrackPoint[])[]) {
    let timeMs = 0;
    let segmentStartM = 0;
    for (const segment of segments) {
      // 省いた点の分も含め、記録の走行距離と同じ数え方にする。
      const distances = [segmentStartM];
      for (let i = 1; i < segment.length; i++) {
        distances.push(distances[i - 1] + distanceBetween(segment[i - 1], segment[i]));
      }
      segmentStartM = distances[distances.length - 1];
      const speeds = smoothedSpeeds(segment, 5000);
      const indexes = movingPath(segment, speeds);
      if (indexes.length < 2) continue;
      const path = indexes.map((i) => segment[i]);
      path.forEach((p, i) => {
        if (i > 0) {
          const before = path[i - 1];
          timeMs += Math.min(
            p.elapsedMs - before.elapsedMs,
            (distanceBetween(before, p) / slowestMps) * 1000,
          );
        }
        this.stops.push({
          timeMs,
          pose: {
            lat: p.lat,
            lon: p.lon,
            // 前後の点を結ぶ向きにして、位置の揺れで車が首を振らないようにする。
            headingRad: heading(
              path[Math.max(0, i - 1)],
              path[Math.min(path.length - 1, i + 1)],
            ),
            elapsedMs: p.elapsedMs,
            distanceM: distances[indexes[i]],
            speedMps: p.speedMps ?? speeds[Math.max(1, indexes[i])] ?? 0,
          },
        });
      });
    }
  }

  get isEmpty(): boolean {
    return this.stops.length === 0;
  }

  /** 1倍で再生した時の長さ。 */
  get durationMs(): number {
    return this.stops.at(-1)?.timeMs ?? 0;
  }

  /** timeMs の位置。範囲の外では、始点か終点を返す。 */
  at(timeMs: number): CarPose {
    let low = 0;
    let high = this.stops.length - 1;
    // timeMs 以前の、最後の点を探す。
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (this.stops[middle].timeMs <= timeMs) low = middle;
      else high = middle - 1;
    }
    const from = this.stops[low];
    const a = from.pose;
    if (low === this.stops.length - 1 || timeMs <= from.timeMs) return a;
    const to = this.stops[low + 1];
    const b = to.pose;
    const t = (timeMs - from.timeMs) / (to.timeMs - from.timeMs);
    const mix = (x: number, y: number) => x + (y - x) * t;
    return {
      lat: mix(a.lat, b.lat),
      lon: mix(a.lon, b.lon),
      // 北をまたぐ時も、近い側へ回す。
      headingRad: wrap(a.headingRad + wrap(b.headingRad - a.headingRad) * t),
      elapsedMs: a.elapsedMs + Math.round((b.elapsedMs - a.elapsedMs) * t),
      distanceM: mix(a.distanceM, b.distanceM),
      speedMps: mix(a.speedMps, b.speedMps),
    };
  }

  /**
   * 記録開始から elapsedMs の時の、再生する位置。
   *
   * 停車中なら止まっていた所、線が途切れた間なら再開した所にする。
   */
  timeAt(elapsedMs: number): number {
    const next = this.stops.findIndex((s) => s.pose.elapsedMs >= elapsedMs);
    if (next < 0) return this.durationMs;
    if (next === 0) return 0;
    const from = this.stops[next - 1];
    const to = this.stops[next];
    const t = (elapsedMs - from.pose.elapsedMs) / (to.pose.elapsedMs - from.pose.elapsedMs);
    return from.timeMs + (to.timeMs - from.timeMs) * t;
  }
}

/**
 * 車の向きを、32方向（北が0で時計回り）のどれで示すか。
 *
 * 境目の近くで2つの向きを行き来しないよう、current から2度の余裕を持たせる。
 */
export function directionOf(headingRad: number, current?: number): number {
  if (
    current != null &&
    Math.abs(wrap(headingRad - current * directionStepRad)) <=
      directionStepRad / 2 + (2 * Math.PI) / 180
  ) {
    return current;
  }
  const d = roundAway(headingRad / directionStepRad) % directions;
  return d < 0 ? d + directions : d + 0;
}

/** 車を通す点の、segment の中での番号。 */
function movingPath(segment: readonly TrackPoint[], speeds: readonly (number | null)[]): number[] {
  if (segment.length === 0) return [];
  const path = [0];
  for (let i = 1; i < segment.length; i++) {
    if (
      (speeds[i] ?? stoppedMps) >= stoppedMps &&
      distanceBetween(segment[path[path.length - 1]], segment[i]) >= minGapM
    ) {
      path.push(i);
    }
  }
  return path;
}

function heading(a: TrackPoint, b: TrackPoint): number {
  const dLon = b.lon - a.lon;
  const wrapped = dLon - 360 * roundAway(dLon / 360);
  return Math.atan2(
    wrapped * Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180),
    b.lat - a.lat,
  );
}
