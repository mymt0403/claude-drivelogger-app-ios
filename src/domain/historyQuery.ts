/** 一覧の1件。集計前は distanceM などが null になる。 */
export interface HistoryItem {
  readonly id: string;
  readonly startedUtcMs: number;
  readonly endedUtcMs: number | null;
  readonly distanceM: number | null;
  readonly activeMs: number | null;
  /** 地名。求められない場合は座標の文字列。 */
  readonly origin: string | null;
  readonly destination: string | null;
  /** 不要区間の削除を行い、取り消していないか。 */
  readonly excluded: boolean;
}

export interface HistoryQuery {
  /** 開始日の範囲（端末の現地日付、両端を含む）。 */
  readonly from: Date | null;
  readonly to: Date | null;
  readonly origin: string;
  readonly ascending: boolean;
}

export const defaultQuery: HistoryQuery = { from: null, to: null, origin: '', ascending: true };

export const isFiltered = (q: HistoryQuery) =>
  q.from != null || q.to != null || q.origin.trim() !== '';

/** 条件はすべて満たすもの（AND）を残し、開始日時で並べる。 */
export function applyQuery(items: readonly HistoryItem[], q: HistoryQuery): HistoryItem[] {
  // 夏時間でも日付境界がずれないよう、加算ではなく翌日の日付を作る。
  const midnight = (d: Date, addDays: number) =>
    new Date(d.getFullYear(), d.getMonth(), d.getDate() + addDays).getTime();
  const start = q.from == null ? -Infinity : midnight(q.from, 0);
  const end = q.to == null ? Infinity : midnight(q.to, 1);
  const words = q.origin.trim().split(/\s+/);
  return items
    .filter(
      (i) =>
        i.startedUtcMs >= start &&
        i.startedUtcMs < end &&
        words.every((w) => (i.origin ?? '').includes(w)),
    )
    .sort((a, b) => (a.startedUtcMs - b.startedUtcMs) * (q.ascending ? 1 : -1));
}

export function placeLabel(name: string | null, lat: number | null, lon: number | null): string {
  if (name != null) return name;
  return lat == null || lon == null ? '不明' : `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
}
