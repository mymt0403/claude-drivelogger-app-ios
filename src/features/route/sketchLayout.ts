import type { TrackPoint } from '../../domain/models';
import { distanceBetween } from '../../domain/trackAnalyzer';
import type { RouteStretch } from '../../domain/trackView';

export interface Size {
  readonly width: number;
  readonly height: number;
}
export type Project = (p: { lat: number; lon: number }) => { x: number; y: number };

/** ルート全体が余白を残して収まる投影を作る。 */
export function fitRoute(stretches: readonly RouteStretch[], size: Size): Project {
  let south = 90;
  let north = -90;
  let west = 180;
  let east = -180;
  for (const s of stretches) {
    for (const p of s.points) {
      south = Math.min(south, p.lat);
      north = Math.max(north, p.lat);
      west = Math.min(west, p.lon);
      east = Math.max(east, p.lon);
    }
  }
  const midLat = (south + north) / 2;
  const midLon = (west + east) / 2;
  const cosLat = Math.cos((midLat * Math.PI) / 180);
  // 停車だけの記録でも拡大しすぎないよう、最小の表示範囲を約200mにする。
  const width = Math.max((east - west) * cosLat, 0.002);
  const height = Math.max(north - south, 0.002);
  const margin = 32;
  const scale = Math.min(
    Math.max(size.width - margin * 2, 1) / width,
    Math.max(size.height - margin * 2, 1) / height,
  );
  return ({ lat, lon }) => ({
    x: size.width / 2 + (lon - midLon) * cosLat * scale,
    y: size.height / 2 - (lat - midLat) * scale,
  });
}

/** SVG の線。見た目に影響しない近さの点は省き、端点は必ず残す。 */
export function pathOf(points: readonly TrackPoint[], project: Project): string {
  const parts: string[] = [];
  let last: { x: number; y: number } | null = null;
  points.forEach((p, i) => {
    const o = project(p);
    if (last && i < points.length - 1 && Math.hypot(o.x - last.x, o.y - last.y) < 0.1) return;
    parts.push(`${last ? 'L' : 'M'}${o.x.toFixed(2)} ${o.y.toFixed(2)}`);
    last = o;
  });
  return parts.join('');
}

/** 始点と終点が近く、印が重なるか。出発地へ戻る走行では、左右に並べて両方を見せる。 */
export function endMarksOverlap(stretches: readonly RouteStretch[]): boolean {
  const start = stretches[0].points[0];
  const finish = stretches.at(-1)!.points.at(-1)!;
  let farthest = 200;
  for (const s of stretches) {
    for (const p of s.points) farthest = Math.max(farthest, distanceBetween(start, p));
  }
  return distanceBetween(start, finish) < farthest * 0.1;
}
