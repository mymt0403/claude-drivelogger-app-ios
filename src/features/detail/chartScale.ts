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

export function verticalScale(lines: readonly (readonly ChartPoint[])[], kind: ChartKind): Scale {
  let low = Infinity;
  let high = -Infinity;
  for (const p of lines.flat()) {
    low = Math.min(low, p.y);
    high = Math.max(high, p.y);
  }
  if (kind !== 'altitude') low = 0;
  // 変化がない記録でも、目盛りが成り立つ幅を確保する。
  high = Math.max(high, low + (kind === 'distance' ? 0.1 : 10));
  return ticksOf(low, high + (high - low) * 0.05);
}

/** 横の位置に最も近い点。 */
export const nearestPoint = (lines: readonly (readonly ChartPoint[])[], x: number) =>
  lines
    .flat()
    .reduce<ChartPoint | null>(
      (best, p) => (best && Math.abs(best.x - x) <= Math.abs(p.x - x) ? best : p),
      null,
    );
