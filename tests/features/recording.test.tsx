import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';

import type { LiveSession } from '../../modules/drive-recorder';
import type { Services } from '../../src/common/services';
import { ExportService } from '../../src/data/exportService';
import { RecorderImporter } from '../../src/data/recorder';
import { TrackRepository } from '../../src/data/trackRepository';
import { healthOf } from '../../src/domain/recorderHealth';
import { RecordingScreen } from '../../src/features/recording/RecordingScreen';
import { cruise } from '../helpers';
import { startedUtcMs, Workspace } from '../data/support';

let space: Workspace;
let services: Services;
let session: LiveSession | null;
let permission: 'granted' | 'denied';
const shared: string[] = [];

/** Swift の記録モジュールの代わり。開始すると、架空の点を100件受信した状態になる。 */
const recorder: Services['recorder'] = {
  dataDirectory: () => '',
  status: async () => ({ permission, precise: true, servicesEnabled: true }),
  requestPermission: async () => ({ permission, precise: true, servicesEnabled: true }),
  start: async (config) => {
    session = {
      ...config,
      id: 'a',
      state: 'recording',
      startedUtcMs,
      endedUtcMs: null,
      utcOffsetMinutes: 540,
      elapsedMs: 100000,
      lastSeq: 100,
      writeFailed: false,
      receivingFromMs: 0,
      latestFix: cruise(100, 100)[0],
    };
  },
  pause: async () => {
    session!.state = 'paused';
  },
  resume: async () => {
    session!.state = 'recording';
  },
  finish: async () => {
    Object.assign(session!, { state: 'finished', endedUtcMs: startedUtcMs + 100000 });
  },
  listSessions: async () => (session ? [{ ...session }] : []),
  fetchFixes: async (_id, after, limit) =>
    cruise(1, 100)
      .filter((f) => f.seq > after)
      .slice(0, limit),
  fetchBreaks: async () => [],
  acknowledge: async () => {},
  shareFiles: async () => {},
  closeSession: async () => {
    session = null;
  },
};

beforeEach(async () => {
  space = new Workspace();
  session = null;
  permission = 'granted';
  shared.length = 0;
  const db = await space.open('app.db');
  const tracks = new TrackRepository(db);
  services = {
    recorder,
    db,
    tracks,
    importer: new RecorderImporter(recorder, db),
    exporter: new ExportService(db, tracks, space.files('export')),
    share: async (paths) => void shared.push(...paths),
    version: '0',
    pickBackup: async () => null,
  };
  // 確認には、必ず最後のボタン（同意・終了する）を押す。
  jest.spyOn(Alert, 'alert').mockImplementation((_t, _m, buttons) => buttons?.at(-1)?.onPress?.());
});
afterEach(async () => {
  jest.restoreAllMocks();
  await space.dispose();
});

const press = async (label: string) => {
  await fireEvent.press(await screen.findByText(label));
};

test('同意を得て開始し、一時停止・再開・終了の後に結果を出して共有する', async () => {
  await render(<RecordingScreen services={services} />);
  await press('記録を開始');
  expect(await screen.findByText('記録中')).toBeTruthy();
  expect(Alert.alert).toHaveBeenCalledTimes(1);
  expect(await screen.findByText('0.99 km')).toBeTruthy();
  expect(screen.getByText('GPSを受信しています')).toBeTruthy();

  await press('一時停止');
  expect(await screen.findByText('一時停止中')).toBeTruthy();
  await press('再開');
  await press('終了');
  expect(await screen.findByText('未記録')).toBeTruthy();
  expect(screen.getByText('100 件')).toBeTruthy();

  await press('GPXを共有');
  await waitFor(() => expect(shared).toHaveLength(1));
});

test('確認で取り消したら、開始しない', async () => {
  jest.mocked(Alert.alert).mockImplementation((_t, _m, buttons) => buttons?.[0]?.onPress?.());
  await render(<RecordingScreen services={services} />);
  await press('記録を開始');
  await act(async () => {});
  expect(session).toBeNull();
});

test('権限がなければ開始せず、設定へ案内する', async () => {
  permission = 'denied';
  await render(<RecordingScreen services={services} />);
  await press('記録を開始');
  expect(await screen.findByText('設定を開く')).toBeTruthy();
  expect(session).toBeNull();
});

test('中断した記録は、再開か終了を選べる', async () => {
  await recorder.start({ intervalMode: 'time', intervalValue: 1, accuracyMode: 'high' });
  session!.state = 'interrupted';
  await render(<RecordingScreen services={services} />);
  expect(await screen.findByText(/記録が中断しています/)).toBeTruthy();
  expect(screen.getByText('再開')).toBeTruthy();
  expect(screen.getByText('終了')).toBeTruthy();
});

test('GPSの状態を、対処が必要なものから順に判断する', () => {
  const status = { permission: 'granted', precise: true, servicesEnabled: true };
  const s = {
    elapsedMs: 40000,
    receivingFromMs: 0,
    writeFailed: false,
    intervalMode: 'time' as const,
    intervalValue: 1,
    latestFix: { elapsedMs: 39000, horizontalAccuracyM: 5 },
  };
  expect(healthOf(status, s)).toBe('ok');
  expect(healthOf(status, { ...s, latestFix: { elapsedMs: 39000, horizontalAccuracyM: 51 } })).toBe('lowAccuracy');
  expect(healthOf(status, { ...s, latestFix: { elapsedMs: 9999, horizontalAccuracyM: 5 } })).toBe('noSignal');
  expect(healthOf(status, { ...s, latestFix: null })).toBe('noSignal');
  expect(healthOf(status, { ...s, latestFix: null, receivingFromMs: 30000 })).toBe('waitingFirstFix');
  expect(healthOf({ ...status, precise: false }, s)).toBe('imprecise');
  expect(healthOf({ ...status, permission: 'denied' }, s)).toBe('permissionDenied');
  expect(healthOf({ ...status, servicesEnabled: false }, s)).toBe('locationDisabled');
  expect(healthOf(status, { ...s, writeFailed: true })).toBe('writeFailed');
});
