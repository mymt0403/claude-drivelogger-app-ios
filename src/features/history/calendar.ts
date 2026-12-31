/** その月の日付を、日曜始まりの週に分ける。月の外は null。 */
export function weeksOf(year: number, month: number): (Date | null)[][] {
  const blank = new Date(year, month, 1).getDay();
  const days = new Date(year, month + 1, 0).getDate();
  const cells = Array.from({ length: Math.ceil((blank + days) / 7) * 7 }, (_, i) => {
    const day = i - blank + 1;
    return day >= 1 && day <= days ? new Date(year, month, day) : null;
  });
  return Array.from({ length: cells.length / 7 }, (_, w) => cells.slice(w * 7, w * 7 + 7));
}

export interface DateRange {
  readonly from: Date;
  readonly to: Date;
}

/** 1回目で1日だけ、2回目で範囲にする。前の日を選ぶか、範囲ができた後は選び直す。 */
export const pickDay = (range: DateRange | null, day: Date): DateRange =>
  range && +range.from === +range.to && day > range.from
    ? { from: range.from, to: day }
    : { from: day, to: day };
