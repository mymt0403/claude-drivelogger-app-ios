import { createContext, use, useCallback, useEffect, useState } from 'react';

import { settingsFromMap, settingsToMap } from '../domain/recordingSettings';
import type { RecordingSettings } from '../domain/recordingSettings';
import type { AppDatabase } from '../data/appDatabase';
import type { Services } from './services';

export const ServicesContext = createContext<Services | null>(null);

export function useServices(): Services {
  const services = use(ServicesContext);
  if (!services) throw new Error('ServicesContext がない');
  return services;
}

/**
 * DB の内容を読み、書き込みのたびに読み直す。値が同じなら画面を更新しない。
 * load は useCallback などで固定して渡す。
 */
export function useLive<T>(db: AppDatabase, load: () => Promise<T>) {
  const [state, setState] = useState<{ value: T | null; failed: boolean }>({
    value: null,
    failed: false,
  });
  useEffect(() => {
    let open = true;
    let latest = 0;
    let shown: string | null = null;
    const read = async () => {
      const turn = ++latest;
      try {
        const value = await load();
        const text = JSON.stringify(value);
        if (!open || turn !== latest || text === shown) return;
        shown = text;
        setState({ value, failed: false });
      } catch {
        shown = null;
        if (open) setState((s) => ({ ...s, failed: true }));
      }
    };
    void read();
    const stop = db.sql.onChange(() => void read());
    return () => {
      open = false;
      stop();
    };
  }, [db, load]);
  return state;
}

/** 設定と、その一部を変えて保存する関数。読み込むまで settings は null。 */
export function useSettings(db: AppDatabase) {
  const load = useCallback(async () => settingsFromMap(await db.settingValues()), [db]);
  const { value: settings } = useLive(db, load);
  const save = useCallback(
    async (changed: Partial<RecordingSettings>) =>
      db.putSettings(settingsToMap({ ...(await load()), ...changed })),
    [db, load],
  );
  return { settings, save };
}
