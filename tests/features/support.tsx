import { act, fireEvent, screen } from '@testing-library/react-native';
import { ActionSheetIOS, Alert } from 'react-native';
import type { ReactElement } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import type { Services } from '../../src/common/services';
import { ServicesContext } from '../../src/common/ServicesContext';
import { ExportService } from '../../src/data/exportService';
import { RecorderImporter } from '../../src/data/recorder';
import { TrackRepository } from '../../src/data/trackRepository';
import { testPlace } from '../data/support';
import type { Workspace } from '../data/support';

/** 下の 83 は、タブとホームバーの分。 */
export const metrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 0, right: 0, bottom: 83 },
};

export interface TestApp {
  services: Services;
  /** 共有画面へ渡したファイル。 */
  shared: string[][];
  wrap: (screen: ReactElement) => ReactElement;
}

/** 記録モジュール以外は本物を使い、OS の画面だけを置き換える。 */
export async function openApp(space: Workspace, more: Partial<Services> = {}): Promise<TestApp> {
  const db = await space.open('app.db');
  const tracks = new TrackRepository(db, testPlace);
  const shared: string[][] = [];
  const recorder = more.recorder ?? ({} as Services['recorder']);
  const services: Services = {
    recorder,
    db,
    tracks,
    importer: new RecorderImporter(recorder, db),
    exporter: new ExportService(db, tracks, space.files('export')),
    version: '9.8.7',
    share: async (paths) => void shared.push([...paths]),
    pickBackup: async () => null,
    ...more,
  };
  return {
    services,
    shared,
    wrap: (s) => (
      <SafeAreaProvider initialMetrics={metrics}>
        <ServicesContext value={services}>{s}</ServicesContext>
      </SafeAreaProvider>
    ),
  };
}

/** 確認の画面で最後のボタン（実行）を押す。accept が false なら閉じる。 */
export const answerConfirm = (accept = true) =>
  jest
    .spyOn(Alert, 'alert')
    .mockImplementation((_t, _m, buttons) => buttons?.at(accept ? -1 : 0)?.onPress?.());

/** 選択肢から、名前が text で始まるものを選ぶ。 */
export const answerChoice = (text: string) =>
  jest
    .spyOn(ActionSheetIOS, 'showActionSheetWithOptions')
    .mockImplementation((options, done) =>
      done(options.options.findIndex((o) => o.startsWith(text))),
    );

export const press = async (label: string) => {
  await fireEvent.press(await screen.findByLabelText(label));
};

/** 図の大きさを伝え、線を描かせる。 */
export const layOut = async (label: string) => {
  await act(async () => {
    await fireEvent(screen.getByLabelText(label), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 200 } },
    });
  });
};
