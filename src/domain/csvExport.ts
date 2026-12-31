import type { TrackPoint } from './models';
import type { PointQuality } from './trackAnalyzer';

/** CSVの仕様は docs/reference/CSV_FORMAT.md。Android 版と同じ版にそろえる。 */
export const csvFormatVersion = 3;

/** Excelで文字化けしないよう、ファイルの先頭に付ける。 */
export const utf8Bom = '\uFEFF';

export const recordingCsvColumns = [
  'format_version',
  'recording_id',
  'started_at',
  'ended_at',
  'utc_offset_minutes',
  'active_time_s',
  'distance_m',
  'average_speed_mps',
  'moving_average_speed_mps',
  'origin',
  'destination',
  'interval_mode',
  'interval_value',
  'accuracy_mode',
  'altitude_datum',
  'original_started_at',
  'detected_at',
  'operated_at',
];

export const pointCsvColumns = [
  'format_version',
  'recording_id',
  'point_id',
  'time',
  'elapsed_s',
  'latitude',
  'longitude',
  'speed_mps',
  'speed_accuracy_mps',
  'altitude_m',
  'vertical_accuracy_m',
  'horizontal_accuracy_m',
  'provider',
  'recording_state',
  'edit_state',
  'quality',
];

export type Fields = Record<string, string | number | null | undefined>;

/** カンマ・引用符・改行を含む値だけを引用符で囲む（RFC 4180）。 */
export const csvLine = (values: readonly Fields[string][]) =>
  `${values
    .map((v) => {
      const s = v == null ? '' : String(v);
      return /[,"\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
    })
    .join(',')}\r\n`;

export const csvTime = (utcMs: number) => new Date(utcMs).toISOString();

export const csvSeconds = (ms: number) => (ms / 1000).toFixed(3);

/** 小数の値。整数でも「139.0」と書き、Android 版の出力と一致させる。 */
export function decimalText(v: number): string {
  if (Object.is(v, -0)) return '-0.0';
  const s = String(v);
  return /^-?\d+$/.test(s) ? `${s}.0` : s;
}

/** 編集で除いた点は書き出さない。 */
export const isExported = (q: PointQuality) => q !== 'excludedByUser' && q !== 'beforeStart';

/**
 * 点の値。名前は pointCsvColumns と同じで、記録に共通の列は含めない。
 *
 * startOffsetMs は、採用した開始地点の経過時間。
 */
export function pointFields(
  p: TrackPoint,
  quality: PointQuality,
  paused: boolean,
  startOffsetMs: number,
): Fields {
  const decimal = (v: number | null) => (v == null ? null : decimalText(v));
  // 集計対象外の点は、品質を判定していない。
  const judged: Partial<Record<PointQuality, string>> = {
    valid: 'valid',
    lowAccuracy: 'low_accuracy',
    jump: 'jump',
  };
  return {
    point_id: p.seq,
    time: csvTime(p.timeUtcMs),
    elapsed_s: csvSeconds(p.elapsedMs - startOffsetMs),
    latitude: decimal(p.lat),
    longitude: decimal(p.lon),
    speed_mps: decimal(p.speedMps),
    speed_accuracy_mps: decimal(p.speedAccuracyMps),
    altitude_m: decimal(p.altitudeM),
    vertical_accuracy_m: decimal(p.verticalAccuracyM),
    horizontal_accuracy_m: decimal(p.horizontalAccuracyM),
    provider: p.provider,
    recording_state: p.buffered ? 'buffer' : paused ? 'paused' : 'recording',
    edit_state: 'active',
    quality: judged[quality],
  };
}
