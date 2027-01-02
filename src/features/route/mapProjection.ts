import type { LatLng } from 'react-native-maps';

import { halfViewRad } from './mapLayout';
import type { MapLine } from './mapLayout';

/** 再生中の地図のカメラと、地図の大きさ（ポイント）。北を上にする。 */
export interface Viewpoint {
  readonly lat: number;
  readonly lon: number;
  readonly zoom: number;
  readonly tiltDegrees: number;
  readonly width: number;
  readonly height: number;
}

interface Ground {
  readonly x: number;
  readonly y: number;
}

/** 地球の1周を1とした位置。東と南が正。 */
function world({ latitude, longitude }: LatLng): Ground {
  const sin = Math.sin((latitude * Math.PI) / 180);
  return { x: longitude / 360 + 0.5, y: 0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI) };
}

/**
 * 地上の位置を、地図の画面の位置に変える。cameraAltitude と同じ計算の逆で、Apple の地図の線に頼らずに、
 * 再生中の線と印を車と同時に動かすために使う。
 */
export class MapProjection {
  private readonly center: Ground;
  private readonly scale: number;
  /** カメラから画面の中央までの距離（ポイント）。 */
  private readonly focal: number;
  private readonly sin: number;
  private readonly cos: number;
  /** 画面に入る地上の範囲に、線の太さの分の余白を加えたもの。中央からのポイント。 */
  private readonly edge: { x: number; top: number; bottom: number };

  constructor(private readonly view: Viewpoint) {
    const tilt = (view.tiltDegrees * Math.PI) / 180;
    this.center = world({ latitude: view.lat, longitude: view.lon });
    this.scale = 256 * 2 ** view.zoom;
    this.focal = view.height / 2 / Math.tan(halfViewRad);
    this.sin = Math.sin(tilt);
    this.cos = Math.cos(tilt);
    const half = view.height / 2 + 10;
    const top = (half * this.focal) / (this.focal * this.cos - half * this.sin);
    const bottom = (-half * this.focal) / (this.focal * this.cos + half * this.sin);
    this.edge = {
      // 遠い側ほど、画面に入る幅が広い。
      x: ((view.width / 2 + 10) * (this.focal + top * this.sin)) / this.focal,
      top,
      bottom,
    };
  }

  /** 中央からの東と北への距離（ポイント）。傾ける前の位置。 */
  private ground(at: Ground): Ground {
    return { x: (at.x - this.center.x) * this.scale, y: (this.center.y - at.y) * this.scale };
  }

  private screen({ x, y }: Ground): Ground {
    const ratio = this.focal / (this.focal + y * this.sin);
    return { x: this.view.width / 2 + x * ratio, y: this.view.height / 2 - y * this.cos * ratio };
  }

  /** 画面の位置。画面の外なら null。 */
  point(at: LatLng): Ground | null {
    const g = this.ground(world(at));
    const { x, top, bottom } = this.edge;
    return Math.abs(g.x) > x || g.y > top || g.y < bottom ? null : this.screen(g);
  }

  /** 線のうち、画面に入る部分。SVG の道筋で返し、なければ空にする。 */
  path(line: ProjectedLine): string {
    const { x, top, bottom } = this.edge;
    const a = this.ground({ x: line.west, y: line.south });
    const b = this.ground({ x: line.east, y: line.north });
    if (a.x > x || b.x < -x || a.y > top || b.y < bottom) return '';
    let d = '';
    let from = this.ground(line.points[0]);
    /** 最後に描いた画面の位置。線が画面の外へ出たら null にする。 */
    let pen: Ground | null = null;
    for (let i = 1; i < line.points.length; i++) {
      const to = this.ground(line.points[i]);
      const part = clip(from, to, x, bottom, top);
      from = to;
      if (!part) {
        pen = null;
        continue;
      }
      if (!pen || part.start > 0) {
        pen = this.screen(at(part, part.start));
        d += `M${pen.x.toFixed(1)} ${pen.y.toFixed(1)}`;
      }
      const next = this.screen(at(part, part.end));
      // 縮小した時に、見分けられない細かい点を省く。線の端と、画面の外へ出る所は省かない。
      const last = i === line.points.length - 1 || part.end < 1;
      if (!last && Math.hypot(next.x - pen.x, next.y - pen.y) < 1) continue;
      d += `L${next.x.toFixed(1)} ${next.y.toFixed(1)}`;
      pen = part.end < 1 ? null : next;
    }
    return d;
  }
}

interface Part {
  readonly from: Ground;
  readonly to: Ground;
  /** 範囲に入る部分の、始まりと終わりの割合。 */
  readonly start: number;
  readonly end: number;
}

const at = ({ from, to }: Part, t: number): Ground => ({
  x: from.x + (to.x - from.x) * t,
  y: from.y + (to.y - from.y) * t,
});

/** from から to の線のうち、範囲に入る部分。 */
function clip(from: Ground, to: Ground, x: number, bottom: number, top: number): Part | null {
  let start = 0;
  let end = 1;
  const limit = (value: number, step: number, low: number, high: number) => {
    if (step === 0) return value >= low && value <= high;
    const [a, b] = [(low - value) / step, (high - value) / step];
    start = Math.max(start, Math.min(a, b));
    end = Math.min(end, Math.max(a, b));
    return start <= end;
  };
  const inside = limit(from.x, to.x - from.x, -x, x) && limit(from.y, to.y - from.y, bottom, top);
  return inside ? { from, to, start, end } : null;
}

/** 毎フレームの計算を減らすため、先に位置を求めた線。範囲は、画面に入らない線を飛ばすために使う。 */
export interface ProjectedLine {
  readonly key: string;
  readonly color: string;
  readonly width: number;
  readonly points: readonly Ground[];
  readonly west: number;
  readonly east: number;
  readonly north: number;
  readonly south: number;
}

export function projectedLine({ key, color, width, coordinates }: MapLine): ProjectedLine {
  const points = coordinates.map(world);
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  return {
    key,
    color,
    width,
    points,
    west: Math.min(...xs),
    east: Math.max(...xs),
    north: Math.min(...ys),
    south: Math.max(...ys),
  };
}
