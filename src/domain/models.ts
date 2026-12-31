/** 端末から取得した位置情報の生データ。集計や編集で書き換えない。 */
export interface TrackPoint {
  /** 記録内の連番。昇順だが、間引いた点の分だけ飛ぶことがある。 */
  readonly seq: number;
  readonly timeUtcMs: number;
  /** 記録開始からの単調増加時間。端末の時刻変更の影響を受けない。 */
  readonly elapsedMs: number;
  readonly lat: number;
  readonly lon: number;
  readonly speedMps: number | null;
  readonly speedAccuracyMps: number | null;
  readonly altitudeM: number | null;
  readonly verticalAccuracyM: number | null;
  readonly horizontalAccuracyM: number | null;
  readonly provider: string | null;
  /** 記録開始の操作より前に、一時バッファで取得した点か。Android 版の記録だけが持つ。 */
  readonly buffered: boolean;
}

/** 記録開始からの経過時間で表した半開区間 [startMs, endMs)。 */
export interface ElapsedRange {
  readonly startMs: number;
  readonly endMs: number;
}

export const rangeContains = (r: ElapsedRange, ms: number) => ms >= r.startMs && ms < r.endMs;

/** 重なりと隣接をまとめ、昇順に並べる。 */
export function mergeRanges(ranges: readonly ElapsedRange[]): ElapsedRange[] {
  const result: { startMs: number; endMs: number }[] = [];
  for (const r of ranges.filter((x) => x.endMs > x.startMs).sort((a, b) => a.startMs - b.startMs)) {
    const last = result.at(-1);
    if (last && r.startMs <= last.endMs) last.endMs = Math.max(last.endMs, r.endMs);
    else result.push({ ...r });
  }
  return result;
}

/** ユーザーが削除した区間。両端の点を含む。 */
export interface ExcludedSection {
  readonly fromSeq: number;
  readonly toSeq: number;
}

export const clamp = (v: number, low: number, high: number) => Math.min(Math.max(v, low), high);

/** 0.5 を0から遠い側へ丸める。Android 版（Dart の round）と結果をそろえる。 */
export const roundAway = (v: number) => Math.sign(v) * Math.round(Math.abs(v));
