import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import type { LiveSession, LocationStatus } from '../../../modules/drive-recorder';
import type { Services } from '../../common/services';
import type { SessionState } from '../../data/recorder';
import type { RecordingDetail } from '../../data/trackRepository';
import { intervalValue, settingsFromMap, settingsToMap } from '../../domain/recordingSettings';
import type { TrackSummary } from '../../domain/trackAnalyzer';

export interface RecordingView {
  state: 'loading' | 'idle' | Exclude<SessionState, 'finished'>;
  status: LocationStatus | null;
  session: LiveSession | null;
  summary: TrackSummary | null;
  /** 記録していない時に出す、直前の記録。 */
  last: RecordingDetail | null;
}

const messages: Record<string, string> = {
  permission: '位置情報の使用が許可されていません。設定から許可してください。',
  disabled: '端末の位置情報がオフです。設定からオンにしてください。',
};
const messageOf = (e: unknown) =>
  messages[(e as { code?: string } | null)?.code ?? ''] ??
  `処理に失敗しました（${e instanceof Error ? e.message : String(e)}）。`;

/** 記録の状態を毎秒読み、画面に出す値を作る。記録そのものは Swift 側が続ける。 */
export function useRecorder({ recorder, db, importer, tracks }: Services) {
  const [view, setView] = useState<RecordingView>({
    state: 'loading',
    status: null,
    session: null,
    summary: null,
    last: null,
  });
  /** 操作の失敗は、毎秒の更新で消えないよう、次の操作まで残す。 */
  const [actionError, setActionError] = useState<string | null>(null);
  const [refreshError, setRefreshError] = useState<string | null>(null);

  const refreshing = useRef<Promise<void> | null>(null);
  const summary = useRef<{ key: string; value: TrackSummary; at: number; cost: number } | null>(
    null,
  );
  const last = useRef<{ key: string; detail: RecordingDetail | null } | null>(null);

  const summarize = useCallback(
    async (s: LiveSession) => {
      const key = `${s.id}/${s.state}`;
      const old = summary.current;
      // 長い記録で集計が重くなったら、処理時間に応じて再計算の間隔を空ける。
      if (old?.key === key && Date.now() - old.at < old.cost * 20) return old.value;
      const began = Date.now();
      const value = await tracks.summarize(s.id, s.elapsedMs);
      summary.current = { key, value, at: Date.now(), cost: Date.now() - began };
      return value;
    },
    [tracks],
  );

  const lastRecording = useCallback(async () => {
    const row = (await db.history()).at(-1);
    // 編集・分割すると集計の値が変わるため、変わった時だけ読み直す。
    const key = JSON.stringify(row ?? null);
    if (key !== last.current?.key) {
      last.current = { key, detail: row ? await tracks.detail(row.recording.id) : null };
    }
    return last.current.detail;
  }, [db, tracks]);

  const refresh = useCallback(() => {
    const run = async () => {
      try {
        await importer.run();
        const [status, sessions] = await Promise.all([recorder.status(), recorder.listSessions()]);
        const session = sessions.find((s) => s.state !== 'finished') ?? null;
        setView({
          state: session ? (session.state as RecordingView['state']) : 'idle',
          status,
          session,
          summary: session && (await summarize(session)),
          last: session ? null : await lastRecording(),
        });
        setRefreshError(null);
      } catch (e) {
        // 直前の表示を残したまま、エラーだけを加える。
        setRefreshError(messageOf(e));
      }
    };
    refreshing.current ??= run().finally(() => {
      refreshing.current = null;
    });
    return refreshing.current;
  }, [importer, lastRecording, recorder, summarize]);

  // アプリを表示している間だけ更新する。
  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | null = null;
    const stop = () => {
      if (timer) clearInterval(timer);
      timer = null;
    };
    const start = () => {
      stop();
      // 端末の設定で許可して戻った後に、古い警告を残さない。
      setActionError(null);
      timer = setInterval(() => void refresh(), 1000);
      void refresh();
    };
    if (AppState.currentState !== 'background') start();
    const subscription = AppState.addEventListener('change', (s) => {
      if (s === 'active') start();
      else if (s === 'background') stop();
    });
    return () => {
      subscription.remove();
      stop();
    };
  }, [refresh]);

  const act = useCallback(
    async (action: () => Promise<void>) => {
      setActionError(null);
      try {
        await action();
      } catch (e) {
        setActionError(messageOf(e));
      }
      // 進行中の更新は操作の前の状態を読んでいることがあるため、終わってから読み直す。
      await refreshing.current;
      await refresh();
    },
    [refresh],
  );

  const allowed = useCallback(async () => {
    if ((await recorder.requestPermission()).permission !== 'granted') {
      throw Object.assign(new Error('権限がない'), { code: 'permission' });
    }
  }, [recorder]);

  return {
    view,
    error: actionError ?? refreshError,
    noticeAccepted: async () => settingsFromMap(await db.settingValues()).locationNoticeAccepted,
    acceptNotice: async () => {
      const s = settingsFromMap(await db.settingValues());
      await db.putSettings(settingsToMap({ ...s, locationNoticeAccepted: true }));
    },
    /** 記録を始めずに、地図へ現在地を示すための許可を得る。 */
    allowLocation: () => act(allowed),
    start: () =>
      act(async () => {
        await allowed();
        const s = settingsFromMap(await db.settingValues());
        await recorder.start({
          intervalMode: s.mode,
          intervalValue: intervalValue(s),
          accuracyMode: s.accuracy,
        });
      }),
    pause: () => act(() => recorder.pause()),
    resume: () =>
      act(async () => {
        await allowed();
        await recorder.resume();
      }),
    finish: () => act(() => recorder.finish()),
    act,
  };
}
