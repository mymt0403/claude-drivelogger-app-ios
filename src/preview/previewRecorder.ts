import type { DriveRecorder, LiveSession } from '../../modules/drive-recorder';
import type { NativeBreak, NativeFix, RecorderConfig } from '../data/recorder';

const metersPerDegree = 111195.08;

/** 出発から ms 後までに進む距離。秒速10〜20 m の間で、ゆっくり速さを変える。 */
const distanceAt = (ms: number) => 15 * (ms / 1000) + 50 * (1 - Math.cos(ms / 10000));
const speedAt = (ms: number) => 15 + 5 * Math.sin(ms / 10000);

/** 東京湾の上を、緩く曲がりながら東へ進む架空の位置。 */
function fixAt(seq: number, startedUtcMs: number, elapsedMs: number): NativeFix {
  const east = distanceAt(elapsedMs);
  const lat = 35.45 + (300 * Math.sin(east / 800)) / metersPerDegree;
  return {
    seq,
    timeUtcMs: startedUtcMs + elapsedMs,
    elapsedMs,
    lat,
    lon: 139.8 + east / (metersPerDegree * Math.cos((lat * Math.PI) / 180)),
    speedMps: speedAt(elapsedMs),
    speedAccuracyMps: 0.5,
    altitudeM: 10 + 5 * Math.sin(elapsedMs / 30000),
    verticalAccuracyM: 5,
    horizontalAccuracyM: 5,
  };
}

/**
 * Expo Go で画面を試すための、Swift の記録部品の代わり。位置情報は使わず、架空の走行を1秒ごとに作る。
 * 記録はメモリにだけ持つため、アプリを読み込み直すと途中の記録は失われる。
 */
export function createPreviewRecorder(
  directory: string,
  share: (paths: string[]) => Promise<void>,
): DriveRecorder {
  let session: (Omit<LiveSession, 'elapsedMs'> & { endedMs: number | null }) | null = null;
  let waiting: NativeFix[] = [];
  let breaks: NativeBreak[] = [];
  /** 次に点を作る時点。 */
  let nextMs = 0;

  const elapsed = () => session!.endedMs ?? Date.now() - session!.startedUtcMs;
  const advance = () => {
    if (session?.state !== 'recording') return;
    for (; nextMs <= elapsed(); nextMs += 1000) {
      const fix = fixAt(session.lastSeq + 1, session.startedUtcMs, nextMs);
      session.lastSeq = fix.seq;
      session.latestFix = fix;
      waiting.push(fix);
    }
  };
  const status = async () =>
    ({ permission: 'granted', precise: true, servicesEnabled: true }) as const;

  return {
    dataDirectory: () => directory,
    status,
    requestPermission: status,
    start: async (config: RecorderConfig) => {
      const startedUtcMs = Date.now();
      [waiting, breaks, nextMs] = [[], [], 0];
      session = {
        ...config,
        id: `preview-${startedUtcMs}`,
        state: 'recording',
        startedUtcMs,
        endedUtcMs: null,
        endedMs: null,
        utcOffsetMinutes: -new Date().getTimezoneOffset(),
        lastSeq: -1,
        writeFailed: false,
        receivingFromMs: 0,
        latestFix: null,
      };
    },
    pause: async () => {
      advance();
      breaks.push({ kind: 'pause', startMs: elapsed(), endMs: null });
      session!.state = 'paused';
    },
    resume: async () => {
      const now = elapsed();
      breaks = breaks.map((b) => ({ ...b, endMs: b.endMs ?? now }));
      nextMs = now;
      Object.assign(session!, { state: 'recording', receivingFromMs: now });
    },
    finish: async () => {
      advance();
      const endedMs = elapsed();
      breaks = breaks.map((b) => ({ ...b, endMs: b.endMs ?? endedMs }));
      Object.assign(session!, {
        state: 'finished',
        endedMs,
        endedUtcMs: session!.startedUtcMs + endedMs,
      });
    },
    listSessions: async () => {
      advance();
      if (!session) return [];
      const { endedMs: _, ...rest } = session;
      return [{ ...rest, elapsedMs: elapsed() }];
    },
    fetchFixes: async (_id, afterSeq, limit) =>
      waiting.filter((f) => f.seq > afterSeq).slice(0, limit),
    fetchBreaks: async () => breaks,
    acknowledge: async (_id, upToSeq) => {
      waiting = waiting.filter((f) => f.seq > upToSeq);
    },
    closeSession: async () => {
      session = null;
    },
    shareFiles: share,
  };
}
