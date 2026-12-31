const two = (v: number) => String(v).padStart(2, '0');

export function formatDuration(ms: number): string {
  const s = Math.trunc(ms / 1000);
  return `${two(Math.trunc(s / 3600))}:${two(Math.trunc(s / 60) % 60)}:${two(s % 60)}`;
}

export const formatDistance = (m: number | null) =>
  m == null ? '--' : `${(m / 1000).toFixed(2)} km`;

export const formatSpeed = (mps: number | null) =>
  mps == null ? '--' : `${(mps * 3.6).toFixed(1)} km/h`;

export const formatMeters = (m: number | null) => (m == null ? '--' : `${Math.round(m)} m`);

export function formatDateTime(utcMs: number): string {
  const t = new Date(utcMs);
  return `${t.getFullYear()}/${two(t.getMonth() + 1)}/${two(t.getDate())} ${two(t.getHours())}:${two(t.getMinutes())}`;
}

/** 近い点を区別できるよう、秒まで表示する。 */
export const formatClock = (utcMs: number) =>
  `${formatDateTime(utcMs)}:${two(new Date(utcMs).getSeconds())}`;

/** 一覧で使う、短い時間の表示。 */
export function formatShortDuration(ms: number): string {
  const minutes = Math.trunc(ms / 60000);
  return minutes < 60 ? `${minutes}分` : `${Math.trunc(minutes / 60)}時間${minutes % 60}分`;
}

export const formatDate = (d: Date) => `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;

export const formatBytes = (bytes: number) =>
  bytes < 1000000 ? `${(bytes / 1000).toFixed(0)} KB` : `${(bytes / 1000000).toFixed(1)} MB`;

/** 書き出すファイル名の先頭。後から見分けられるよう日時を入れる。 */
export function exportStamp(t: Date): string {
  return (
    `drivelogger_${t.getFullYear()}${two(t.getMonth() + 1)}${two(t.getDate())}_` +
    `${two(t.getHours())}${two(t.getMinutes())}${two(t.getSeconds())}`
  );
}
