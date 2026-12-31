import {
  csvFormatVersion,
  csvLine,
  decimalText,
  isExported,
  pointCsvColumns,
  pointFields,
  recordingCsvColumns,
} from './csvExport';
import type { Fields } from './csvExport';
import type { TrackPoint } from './models';
import type { TrackSummary } from './trackAnalyzer';

/** 仕様は docs/reference/GPX_FORMAT.md。Android 版と同じ版にそろえる。 */
export const gpxFormatVersion = 1;

/** 標準の GPX にない項目を入れる、このアプリの拡張の名前空間。 */
export const gpxNamespace = 'urn:drivelogger:gpx:1';

/** CSVの列のうち、GPXの標準の項目で表すもの。値はその取り出し方。 */
const standard: Record<string, RegExp> = {
  latitude: /<trkpt lat="([^"]*)"/,
  longitude: / lon="([^"]*)"/,
  altitude_m: /<ele>([^<]*)<\/ele>/,
  time: /<time>([^<]*)<\/time>/,
};

/**
 * 1件の記録を GPX 1.1 で表す。1行に1点を書き、gpxToCsv で読み戻せる形にする。
 *
 * ルートには有効な点だけを入れる。精度の低い点などは、ほかのアプリで線が乱れないよう
 * 拡張項目に分ける。編集で除いた点は、どちらにも含めない。
 */
export function gpxLines(input: {
  recording: Fields;
  points: readonly TrackPoint[];
  track: TrackSummary;
  isPaused: (p: TrackPoint) => boolean;
}): string[] {
  const { recording, points, track, isPaused } = input;
  const qualityOf = (p: TrackPoint) => track.quality.get(p.seq) ?? 'valid';
  const fields = (p: TrackPoint) =>
    pointFields(p, qualityOf(p), isPaused(p), track.startOffsetMs);

  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="ドライブ記録" ' +
      `xmlns="http://www.topografix.com/GPX/1/1" xmlns:dl="${gpxNamespace}">`,
    `<metadata><time>${recording.started_at}</time></metadata>`,
    '<trk>',
  ];
  if (recording.origin != null && recording.destination != null) {
    lines.push(`<name>${escape(`${recording.origin} → ${recording.destination}`)}</name>`);
  }
  lines.push(
    '<extensions>',
    `<dl:recording ${attributes({ gpx_format_version: gpxFormatVersion, ...recording })}/>`,
  );
  for (const p of points) {
    if (qualityOf(p) !== 'valid' && isExported(qualityOf(p))) {
      lines.push(`<dl:unusedPoint ${attributes(fields(p))}/>`);
    }
  }
  lines.push('</extensions>');
  for (const segment of track.segments) {
    lines.push('<trkseg>');
    for (const p of segment) {
      const all = fields(p);
      const extra = Object.fromEntries(Object.entries(all).filter(([k]) => !(k in standard)));
      const ele = p.altitudeM == null ? '' : `<ele>${plainDecimal(p.altitudeM)}</ele>`;
      lines.push(
        `<trkpt lat="${plainDecimal(p.lat)}" lon="${plainDecimal(p.lon)}">${ele}` +
          `<time>${all.time}</time>` +
          `<extensions><dl:point ${attributes(extra)}/></extensions></trkpt>`,
      );
    }
    lines.push('</trkseg>');
  }
  lines.push('</trk>', '</gpx>');
  return lines;
}

/** gpxLines で作った GPX を、CSVの行に変換する。ほかのアプリの GPX には対応しない。 */
export function gpxToCsv(lines: readonly string[]): { recording: string; points: string[] } {
  const read = (line: string, tag: string) => {
    const at = line.indexOf(`<dl:${tag} `) + tag.length + 5;
    const values: Record<string, string> = {};
    for (const m of line.slice(at).matchAll(/([a-z_]+)="([^"]*)"/g)) values[m[1]] = unescape(m[2]);
    return values;
  };
  const csv = (columns: readonly string[], values: Record<string, string>) =>
    csvLine(columns.map((c) => (c === 'format_version' ? csvFormatVersion : values[c])));

  let recording: Record<string, string> | null = null;
  const points: Record<string, string>[] = [];
  for (const line of lines) {
    if (line.startsWith('<dl:recording ')) {
      recording = read(line, 'recording');
    } else if (line.startsWith('<dl:unusedPoint ')) {
      points.push(read(line, 'unusedPoint'));
    } else if (line.startsWith('<trkpt ')) {
      const values = read(line, 'point');
      for (const [key, pattern] of Object.entries(standard)) {
        const found = pattern.exec(line)?.[1];
        if (found != null) values[key] = found;
      }
      points.push(values);
    }
  }
  if (recording == null) throw new Error('記録の情報がない GPX');
  const id = recording.recording_id;
  points.sort((a, b) => Number(a.point_id) - Number(b.point_id));
  return {
    recording: csv(recordingCsvColumns, recording),
    points: points.map((p) => csv(pointCsvColumns, { ...p, recording_id: id })),
  };
}

const attributes = (fields: Fields) =>
  Object.entries(fields)
    .filter(([, v]) => v != null)
    .map(([k, v]) => `${k}="${escape(String(v))}"`)
    .join(' ');

/** GPX の数値には指数表記（1e-7 など）を使えない。 */
function plainDecimal(v: number): string {
  const s = decimalText(v);
  return s.includes('e') ? v.toFixed(12) : s;
}

const escapes: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  '\n': '&#10;',
  '\r': '&#13;',
  '\t': '&#9;',
};
const unescapes = Object.fromEntries(Object.entries(escapes).map(([k, v]) => [v, k]));

/** XML で使えない制御文字は除く。 */
const escape = (s: string) =>
  s
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/[&<>"\n\r\t]/g, (c) => escapes[c]);

const unescape = (s: string) => s.replace(/&[a-z0-9#]+;/g, (e) => unescapes[e] ?? e);
