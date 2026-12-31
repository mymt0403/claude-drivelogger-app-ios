/** 市区町村の境界。環は [経度, 緯度, 経度, 緯度, ...] を 1/100000 度単位で持つ。 */
export interface Municipality {
  readonly name: string;
  readonly rings: readonly Int32Array[];
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
}

export function municipality(name: string, rings: readonly Int32Array[]): Municipality {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const r of rings) {
    for (let i = 0; i < r.length; i += 2) {
      minX = Math.min(minX, r[i]);
      maxX = Math.max(maxX, r[i]);
      minY = Math.min(minY, r[i + 1]);
      maxY = Math.max(maxY, r[i + 1]);
    }
  }
  return { name, rings, minX, maxX, minY, maxY };
}

const scale = 100000;
const magic = 0x444c4731; // "DLG1"
/** 簡略化で境界に生じる隙間を埋めるための許容距離（m）。 */
const toleranceM = 300;

/** 座標から市区町村名を端末内だけで求める。外部通信はしない。 */
export class MunicipalityIndex {
  constructor(readonly items: readonly Municipality[]) {}

  /** 該当がなければ null。呼び出し側で座標を代わりに表示する。 */
  lookup(lat: number, lon: number): string | null {
    const x = lon * scale;
    const y = lat * scale;
    for (const m of this.items) {
      if (x >= m.minX && x <= m.maxX && y >= m.minY && y <= m.maxY && contains(m, x, y)) {
        return m.name;
      }
    }
    return this.nearest(x, y, Math.cos((lat * Math.PI) / 180));
  }

  private nearest(x: number, y: number, cosLat: number): string | null {
    const metersPerUnit = 111195.08 / scale;
    const limitY = toleranceM / metersPerUnit;
    const limitX = limitY / Math.max(cosLat, 0.1);
    let best = toleranceM;
    let name: string | null = null;
    for (const m of this.items) {
      if (
        x < m.minX - limitX ||
        x > m.maxX + limitX ||
        y < m.minY - limitY ||
        y > m.maxY + limitY
      ) {
        continue;
      }
      for (const r of m.rings) {
        for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
          const ax = (r[j] - x) * cosLat;
          const ay = r[j + 1] - y;
          const dx = (r[i] - r[j]) * cosLat;
          const dy = r[i + 1] - r[j + 1];
          const len = dx * dx + dy * dy;
          const t = len === 0 ? 0 : Math.min(1, Math.max(0, -(ax * dx + ay * dy) / len));
          const d = Math.hypot(ax + dx * t, ay + dy * t) * metersPerUnit;
          if (d < best) {
            best = d;
            name = m.name;
          }
        }
      }
    }
    return name;
  }

  static decode(bytes: Uint8Array): MunicipalityIndex {
    let at = 0;
    const uint = () => {
      let v = 0;
      let factor = 1;
      // 32ビットを超えても壊れないよう、ビット演算ではなく掛け算で組み立てる。
      while (true) {
        if (at >= bytes.length) throw new Error('地名データが途中で切れている');
        const b = bytes[at++];
        v += (b & 0x7f) * factor;
        if (b < 0x80) return v;
        factor *= 128;
      }
    };
    const sint = () => {
      const v = uint();
      return v % 2 === 0 ? v / 2 : -(v + 1) / 2;
    };
    if (uint() !== magic) throw new Error('地名データの形式が違う');
    const decoder = new TextDecoder();
    const items: Municipality[] = [];
    for (let n = uint(); n > 0; n--) {
      const length = uint();
      const name = decoder.decode(bytes.subarray(at, at + length));
      at += length;
      const rings: Int32Array[] = [];
      for (let count = uint(); count > 0; count--) {
        const ring = new Int32Array(uint() * 2);
        let x = 0;
        let y = 0;
        for (let i = 0; i < ring.length; i += 2) {
          ring[i] = x += sint();
          ring[i + 1] = y += sint();
        }
        rings.push(ring);
      }
      items.push(municipality(name, rings));
    }
    return new MunicipalityIndex(items);
  }
}

/** 偶奇規則。飛び地と穴も同じ計算で扱える。 */
function contains(m: Municipality, x: number, y: number): boolean {
  let inside = false;
  for (const r of m.rings) {
    for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
      const yi = r[i + 1];
      const yj = r[j + 1];
      if (yi > y !== yj > y && x < ((r[j] - r[i]) * (y - yi)) / (yj - yi) + r[i]) {
        inside = !inside;
      }
    }
  }
  return inside;
}
