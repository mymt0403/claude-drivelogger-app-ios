/**
 * 時刻が stepMs だけ離れた点の番号。times は昇順、stepMs は負なら前へ動く。
 *
 * ちょうどの時刻に点がなければ最も近い点を選ぶ。点の間隔が stepMs より
 * 広くても必ず1つは動き、端を越える場合は端の点を返す。
 */
export function stepByTime(times: readonly number[], from: number, stepMs: number): number {
  const direction = Math.sign(stepMs);
  const inside = (i: number) => i >= 0 && i < times.length;
  let best = from + direction;
  if (direction === 0 || !inside(best)) return from;
  const target = times[from] + stepMs;
  const gap = (i: number) => Math.abs(times[i] - target);
  while (inside(best + direction) && gap(best + direction) <= gap(best)) best += direction;
  return best;
}
