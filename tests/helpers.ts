import type { TrackPoint } from '../src/domain/models';

export const metersPerDegree = (6371008.8 * Math.PI) / 180;

/** 緯度35度・経度139度から、北と東へ離れた架空の点。 */
export const point = (
  seq: number,
  seconds: number,
  northM: number,
  more: Partial<TrackPoint> & { eastM?: number } = {},
): TrackPoint => {
  const { eastM = 0, ...rest } = more;
  return {
    seq,
    timeUtcMs: 1700000000000 + seconds * 1000,
    elapsedMs: Math.round(seconds * 1000),
    lat: 35 + northM / metersPerDegree,
    lon: 139 + eastM / (metersPerDegree * Math.cos((35 * Math.PI) / 180)),
    speedMps: null,
    speedAccuracyMps: null,
    altitudeM: null,
    verticalAccuracyM: null,
    horizontalAccuracyM: 5,
    provider: null,
    buffered: false,
    ...rest,
  };
};

/** from から to までの整数で作る。 */
export const range = <T>(from: number, to: number, make: (i: number) => T): T[] =>
  Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => make(from + i));

/** 毎秒10mで北へ進む点を、連番と秒を一致させて作る。 */
export const cruise = (from: number, to: number) =>
  range(from, to, (i) => point(i, i, i * 10, { speedMps: 10 }));
