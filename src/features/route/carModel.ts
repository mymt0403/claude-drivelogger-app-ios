import { clamp } from '../../domain/models';
import type { PlaybackVehicle } from '../../domain/recordingSettings';

/** 車の座標（m）。x は右、y は前、z は上。原点は、車の中心の真下の地面。 */
type Vertex = readonly [x: number, y: number, z: number];
type Color = readonly [r: number, g: number, b: number];
interface Face {
  readonly color: Color;
  readonly vertices: readonly Vertex[];
}
/**
 * 立体の車。各部品は出っ張りだけの形（凸）にし、灯火などの飾りは、付ける部品の面のすぐ外に置く。
 * 種類を増やす時は、同じ形のデータと PlaybackVehicle を加える。
 */
interface Model {
  readonly parts: readonly (readonly Face[])[];
  /** 影の大きさ（m）。 */
  readonly halfWidth: number;
  readonly halfLength: number;
  /** 小さい車種を見やすくするための拡大率。 */
  readonly scale: number;
}

const rgb = (hex: number): Color => [hex >> 16, (hex >> 8) & 255, hex & 255];
const tire = rgb(0x212121);
const glass = rgb(0x37474f);

/** 後端、前端、幅の半分。 */
type Ring = readonly [back: number, front: number, halfWidth: number];

/** 同じ数の頂点を持つ輪を順につなぎ、最後の輪でふたをする。 */
function loft(rings: readonly (readonly Vertex[])[], color: Color, cap: Color): Face[] {
  const faces: Face[] = [];
  for (let r = 1; r < rings.length; r++) {
    const [low, high] = [rings[r - 1], rings[r]];
    high.forEach((v, i) => {
      const next = (i + 1) % high.length;
      faces.push({ color, vertices: [low[i], low[next], high[next], v] });
    });
  }
  return [...faces, { color: cap, vertices: rings[rings.length - 1] }];
}

/** 左右対称な、上下の面と4つの側面からなる箱。 */
function box(
  [bottom, top]: readonly [number, number],
  low: Ring,
  high: Ring,
  color: Color,
  { roof = color, x = 0 }: { roof?: Color; x?: number } = {},
): Face[] {
  const ring = ([back, front, half]: Ring, z: number): Vertex[] => [
    [x - half, back, z],
    [x + half, back, z],
    [x + half, front, z],
    [x - half, front, z],
  ];
  return loft([ring(low, bottom), ring(high, top)], color, roof);
}

const circle = (x: number, y: number, radius: number): Vertex[] =>
  Array.from({ length: 12 }, (_, i) => [
    x,
    y + radius * Math.cos((i * Math.PI) / 6),
    radius + radius * Math.sin((i * Math.PI) / 6),
  ]);

function wheel(y: number): Face[] {
  const left = circle(-0.07, y, 0.32);
  return [{ color: tire, vertices: left }, ...loft([left, circle(0.07, y, 0.32)], tire, tire)];
}

const ball = (y: number, z: number, radius: number, color: Color): Face[] =>
  loft(
    [-60, -20, 20, 60].map((degrees) => {
      const a = (degrees * Math.PI) / 180;
      return Array.from({ length: 8 }, (_, i): Vertex => [
        radius * Math.cos(a) * Math.cos((i * Math.PI) / 4),
        y + radius * Math.cos(a) * Math.sin((i * Math.PI) / 4),
        z + radius * Math.sin(a),
      ]);
    }),
    color,
    color,
  );

function car(c: {
  paint: Color;
  halfWidth: number;
  halfLength: number;
  waist: number;
  height: number;
  cabinLow: readonly [number, number];
  cabinHigh: readonly [number, number];
  wheelY: number;
}): Model {
  const { paint, halfWidth, halfLength, waist } = c;
  const lamp = (x: number, y: number, color: Color): Face => ({
    color,
    vertices: [
      [x - 0.22, y, waist - 0.3],
      [x + 0.22, y, waist - 0.3],
      [x + 0.22, y, waist - 0.1],
      [x - 0.22, y, waist - 0.1],
    ],
  });
  const lampX = halfWidth - 0.3;
  return {
    parts: [
      [
        ...box(
          [0.25, waist],
          [-halfLength, halfLength, halfWidth],
          [-halfLength + 0.05, halfLength - 0.1, halfWidth - 0.04],
          paint,
        ),
        ...[-halfWidth - 0.01, halfWidth + 0.01].flatMap((x) =>
          [-c.wheelY, c.wheelY].map((y) => ({ color: tire, vertices: circle(x, y, 0.36) })),
        ),
        ...[-lampX, lampX].flatMap((x) => [
          lamp(x, halfLength + 0.01, rgb(0xfff59d)),
          lamp(x, -halfLength - 0.01, rgb(0x7f0000)),
        ]),
      ],
      box(
        [waist, c.height],
        [...c.cabinLow, halfWidth - 0.08],
        [...c.cabinHigh, halfWidth - 0.2],
        glass,
        { roof: paint },
      ),
    ],
    halfWidth: halfWidth + 0.1,
    halfLength: halfLength + 0.15,
    scale: 1,
  };
}

/** 人が乗ったバイク。 */
function motorcycle(paint: Color): Model {
  const jacket = rgb(0x3949ab);
  return {
    parts: [
      wheel(-0.7),
      wheel(0.7),
      // 車体と燃料タンク、後部。
      box([0.3, 0.7], [-0.35, 0.35, 0.16], [-0.4, 0.4, 0.16], rgb(0x546e7a)),
      box([0.7, 1.0], [-0.1, 0.5, 0.17], [0.0, 0.42, 0.13], paint),
      [
        ...box([0.7, 0.85], [-0.95, -0.1, 0.14], [-1.0, -0.1, 0.14], paint, { roof: tire }),
        {
          color: rgb(0xb71c1c),
          vertices: [
            [-0.1, -1.01, 0.72],
            [0.1, -1.01, 0.72],
            [0.1, -1.01, 0.83],
            [-0.1, -1.01, 0.83],
          ],
        },
      ],
      // 前の覆いとハンドル。
      [
        ...box([0.7, 1.05], [0.5, 0.8, 0.16], [0.5, 0.62, 0.14], paint),
        {
          color: rgb(0xfff59d),
          vertices: [
            [-0.1, 0.79, 0.76],
            [0.1, 0.79, 0.76],
            [0.1, 0.73, 0.9],
            [-0.1, 0.73, 0.9],
          ],
        },
      ],
      box([1.02, 1.08], [0.42, 0.5, 0.4], [0.42, 0.5, 0.4], tire),
      // 乗る人。
      ...[-0.24, 0.24].flatMap((x) => [
        box([0.35, 0.95], [-0.2, 0.0, 0.08], [-0.3, 0.25, 0.08], rgb(0x455a64), { x }),
        box([1.08, 1.42], [0.32, 0.46, 0.06], [-0.1, 0.06, 0.06], jacket, { x: x * 1.3 }),
      ]),
      box([0.88, 1.5], [-0.42, -0.1, 0.18], [-0.2, 0.1, 0.23], jacket),
      ball(0.05, 1.66, 0.17, rgb(0xfafafa)),
    ],
    halfWidth: 0.35,
    halfLength: 1.05,
    scale: 1.6,
  };
}

const models: Record<PlaybackVehicle, Model> = {
  sedan: car({
    paint: rgb(0xe53935),
    halfWidth: 0.9,
    halfLength: 2.1,
    waist: 0.85,
    height: 1.4,
    cabinLow: [-1.6, 0.95],
    cabinHigh: [-1.0, 0.25],
    wheelY: 1.3,
  }),
  // 背が高く、前が短い箱形。
  kei: car({
    paint: rgb(0x26a69a),
    halfWidth: 0.74,
    halfLength: 1.7,
    waist: 1.0,
    height: 1.8,
    cabinLow: [-1.66, 1.1],
    cabinHigh: [-1.55, 0.6],
    wheelY: 1.2,
  }),
  // 後ろが切り立ったハッチバック。
  compact: car({
    paint: rgb(0x1e88e5),
    halfWidth: 0.85,
    halfLength: 1.95,
    waist: 0.92,
    height: 1.52,
    cabinLow: [-1.88, 1.0],
    cabinHigh: [-1.45, 0.2],
    wheelY: 1.25,
  }),
  motorcycle: motorcycle(rgb(0xfdd835)),
};

const pointsPerMeter = 13;

function center(vertices: readonly Vertex[]): Vertex {
  const sum = [0, 0, 0];
  for (const v of vertices) v.forEach((n, i) => (sum[i] += n));
  const n = vertices.length;
  return [sum[0] / n, sum[1] / n, sum[2] / n];
}

function normal([a, b, c]: readonly Vertex[]): Vertex {
  const [ux, uy, uz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const [wx, wy, wz] = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const n = [uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx];
  const length = Math.hypot(...n);
  return [n[0] / length, n[1] / length, n[2] / length];
}

export interface CarDrawing {
  readonly shadow: string;
  /** 遠い面から順に並ぶ。 */
  readonly faces: readonly { readonly d: string; readonly color: string }[];
}

/** 車を、地図と同じ傾きから見た形。原点は車の中心。tiltRad は真上から見た時が 0。 */
export function drawCar(vehicle: PlaybackVehicle, headingRad: number, tiltRad: number): CarDrawing {
  const model = models[vehicle];
  const [sinH, cosH] = [Math.sin(headingRad), Math.cos(headingRad)];
  const [sinT, cosT] = [Math.sin(tiltRad), Math.cos(tiltRad)];
  const scale = pointsPerMeter * model.scale;
  // 地図の座標（東、北、上）へ回してから、画面へ投影する。
  const world = ([x, y, z]: Vertex): Vertex => [x * cosH + y * sinH, y * cosH - x * sinH, z];
  const outline = (vertices: readonly Vertex[]) =>
    `M${vertices
      .map(world)
      .map(([x, y, z]) => `${(x * scale).toFixed(2)} ${((-y * cosT - z * sinT) * scale).toFixed(2)}`)
      .join('L')}Z`;
  // 見る人に近いほど大きい。
  const nearness = ([, y, z]: Vertex) => z * cosT - y * sinT;

  const { halfWidth: w, halfLength: l } = model;
  // 遠い部品から順に描く。
  const parts = model.parts
    .map((faces) => ({ faces, middle: center(faces.flatMap((f) => f.vertices)) }))
    .sort((a, b) => nearness(world(a.middle)) - nearness(world(b.middle)));
  return {
    shadow: outline([
      [-w, -l, 0],
      [w, -l, 0],
      [w, l, 0],
      [-w, l, 0],
    ]),
    faces: parts.flatMap(({ faces, middle }) =>
      faces.flatMap((face) => {
        const n = normal(face.vertices);
        const c = center(face.vertices);
        // 頂点の並ぶ向きによらず、外側を表とする。
        const outward = n.reduce((sum, v, i) => sum + v * (c[i] - middle[i]), 0) < 0 ? -1 : 1;
        const [x, y, z] = world([n[0] * outward, n[1] * outward, n[2] * outward]);
        if (nearness([x, y, z]) <= 0) return []; // 裏側
        // 光は、左上（北西の上空）から当てる。
        const light = clamp(0.72 + 0.28 * (z * 0.8 - x * 0.45 + y * 0.4), 0.4, 1);
        const color = `rgb(${face.color.map((v) => Math.round(v * light)).join(',')})`;
        return [{ d: outline(face.vertices), color }];
      }),
    ),
  };
}
