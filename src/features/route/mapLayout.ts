import type { LatLng, Region } from 'react-native-maps';

import type { TrackPoint } from '../../domain/models';
import { distanceBetween } from '../../domain/trackAnalyzer';
import type { RouteStretch } from '../../domain/trackView';
import { highlightColor, plainRouteColor, speedColor } from './routeColors';

export interface MapLine {
  readonly key: string;
  readonly coordinates: LatLng[];
  readonly color: string;
  readonly width: number;
}

/** 記録中は毎秒更新されるため、変化のない部分を描き直さないよう線を分ける。 */
const chunkPoints = 100;
/** これより近い点は、見た目に影響しないため省く。 */
const minGapM = 3;

const toLatLng = (p: { lat: number; lon: number }): LatLng => ({
  latitude: p.lat,
  longitude: p.lon,
});

/** ルートと強調する線を、地図へ渡す線に変える。 */
export function mapLines(
  stretches: readonly RouteStretch[],
  highlight: readonly (readonly TrackPoint[])[],
  speedColors: boolean,
): MapLine[] {
  const lines: MapLine[] = [];
  const add = (id: string, points: readonly TrackPoint[], color: string, width: number) => {
    let path: LatLng[] = [];
    let last: TrackPoint | null = null;
    let part = 0;
    const flush = () => {
      if (path.length > 1) lines.push({ key: `${id}-${part++}`, coordinates: path, color, width });
    };
    points.forEach((p, i) => {
      if (last && i < points.length - 1 && distanceBetween(last, p) < minGapM) return;
      path.push(toLatLng(p));
      last = p;
      if (path.length === chunkPoints) {
        flush();
        // 次の線は、切れ目ができないよう同じ点から始める。
        path = path.slice(-1);
      }
    });
    flush();
  };
  stretches.forEach((s, i) =>
    add(`route${i}`, s.points, speedColors ? speedColor(s.band) : plainRouteColor, 5),
  );
  highlight.forEach((h, i) => add(`cut${i}`, h, highlightColor, 9));
  return lines;
}

/** 位置の手がかりがない場合に表示する、日本の全体。 */
export const japan: Region = { latitude: 37, longitude: 137.5, latitudeDelta: 18, longitudeDelta: 18 };

/** 1つの地点の周り、約1kmの範囲。 */
export const regionAround = (at: LatLng): Region => ({
  latitude: at.latitude,
  longitude: at.longitude,
  latitudeDelta: 0.01,
  longitudeDelta: 0.01,
});

/** Apple の地図の、縦の視野の半分。 */
export const halfViewRad = (15 * Math.PI) / 180;

/** 縮尺 zoom の地図で、1ポイントが表す地上の長さ（m）。 */
const metersPerPoint = (zoom: number, lat: number) =>
  (156543.034 * Math.cos((lat * Math.PI) / 180)) / 2 ** zoom;

/**
 * 高さ height の地図で、縮尺 zoom（1増えると2倍に拡大）に見えるカメラの高さ（m）。
 * 縮尺は Android 版の地図と同じ数え方で、0 の時に地球の1周が256ポイントになる。
 */
export function cameraAltitude(zoom: number, lat: number, tiltDegrees: number, height: number): number {
  const distance = (metersPerPoint(zoom, lat) * height) / 2 / Math.tan(halfViewRad);
  return distance * Math.cos((tiltDegrees * Math.PI) / 180);
}

/** 先の位置が places の吹き出しのうち、(x, y) を含む最も近いもの。なければ -1。 */
export function tappedBubble(x: number, y: number, places: readonly { x: number; y: number }[]): number {
  let found = -1;
  let nearest = Infinity;
  places.forEach((p, i) => {
    // 指で押しやすいよう、見た目より少し広く取る。
    if (Math.abs(x - p.x) > 30 || y < p.y - 38 || y > p.y + 8) return;
    const distance = Math.abs(x - p.x);
    if (distance < nearest) [found, nearest] = [i, distance];
  });
  return found;
}

/** ルート全体が、印の分の余白を残して収まる範囲。 */
export function routeRegion(stretches: readonly RouteStretch[]): Region {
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
  if (south > north) return japan;
  // 停車だけの記録でも拡大しすぎないよう、約200mの範囲を確保する。
  return {
    latitude: (south + north) / 2,
    longitude: (west + east) / 2,
    latitudeDelta: Math.max(north - south, 0.002) * 1.4,
    longitudeDelta: Math.max(east - west, 0.002) * 1.4,
  };
}
