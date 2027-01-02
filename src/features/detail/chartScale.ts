import type { ChartKind, ChartPoint } from '../../domain/trackView';

export interface Scale {
  readonly low: number;
  readonly high: number;
  readonly ticks: readonly number[];
  readonly digits: number;
}

/** 目盛りが 1・2・5 の倍数になる軸を作る。 */
export function ticksOf(low: number, high: number, count = 4): Scale {
  const raw = (high - low) / count;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * power).find((s) => s >= raw * 0.999)!;
  const ticks: number[] = [];
  // 0 を足して、-0 を 0 に直す。
  for (let i = Math.ceil(low / step - 1e-9) + 0; i * step <= high + step * 1e-9; i++) ticks.push(i * step);
  return { low, high, ticks, digits: Math.max(0, -Math.floor(Math.log10(step) + 1e-9)) };
}

/** 軸に書く文字1行分の高さ。 */
export const labelHeight = 16;

export interface VerticalScale extends Scale {
  /** 点線で示す最高値。距離では終点と同じなので示さない。 */
  readonly peak: number | null;
  /** 数字を書く目盛り。最高値や、下端の数字と重なるものは除く。 */
  readonly labels: readonly number[];
}

export function verticalScale(
  lines: readonly (readonly ChartPoint[])[],
  kind: ChartKind,
  plotHeight: number,
): VerticalScale {
  let low = Infinity;
  let high = -Infinity;
  for (const p of lines.flat()) {
    low = Math.min(low, p.y);
    high = Math.max(high, p.y);
  }
  const peak = kind === 'distance' ? null : high;
  if (kind !== 'altitude') low = 0;
  // 変化がない記録でも、目盛りが成り立つ幅を確保する。
  high = Math.max(high, low + (kind === 'distance' ? 0.1 : 10));
  const range = high - low;
  // 点線の上に「最大値」と書けるだけの余白を、上に取る。
  const top = high + range * (peak == null ? 0.05 : labelHeight / (plotHeight - labelHeight));
  const scale = ticksOf(low, top);
  const gap = (a: number, b: number) => (Math.abs(a - b) / (top - low)) * plotHeight;
  const labels = [low, ...scale.ticks.filter((t) => gap(t, low) >= labelHeight)].filter(
    (t) => peak == null || gap(t, peak) >= labelHeight,
  );
  const digits = range < 1 ? 2 : kind === 'distance' ? 1 : 0;
  return { ...scale, digits, peak, labels };
}

/** 横の位置に最も近い点。 */
export const nearestPoint = (lines: readonly (readonly ChartPoint[])[], x: number) =>
  lines
    .flat()
    .reduce<ChartPoint | null>(
      (best, p) => (best && Math.abs(best.x - x) <= Math.abs(p.x - x) ? best : p),
      null,
    );
