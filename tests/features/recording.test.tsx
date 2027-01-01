import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { useState } from 'react';
import { Alert, StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import type { LiveSession } from '../../modules/drive-recorder';
import type { Services } from '../../src/common/services';
import { ServicesContext } from '../../src/common/ServicesContext';
import { ExportService } from '../../src/data/exportService';
import { RecorderImporter } from '../../src/data/recorder';
import { TrackRepository } from '../../src/data/trackRepository';
import { healthOf } from '../../src/domain/recorderHealth';
import { RecordingScreen } from '../../src/features/recording/RecordingScreen';
import { mapCommands } from '../../__mocks__/react-native-maps';
import { cruise } from '../helpers';
import { startedUtcMs, Workspace } from '../data/support';
import { metrics } from './support';

let space: Workspace;
let services: Services;
let session: LiveSession | null;
let permission: 'granted' | 'denied';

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
  jest.clearAllMocks();
  const db = await space.open('app.db');
  const tracks = new TrackRepository(db);
  services = {
    recorder,
    db,
    tracks,
    importer: new RecorderImporter(recorder, db),
    exporter: new ExportService(db, tracks, space.files('export')),
    share: async () => {},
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

function Screen() {
  const [expanded, setExpanded] = useState(false);
  return (
    <SafeAreaProvider initialMetrics={metrics}>
      <ServicesContext value={services}>
        <RecordingScreen expanded={expanded} onExpand={setExpanded} />
      </ServicesContext>
    </SafeAreaProvider>
  );
}
const show = () => render(<Screen />);

test('開始・終了のボタンを、重なっているタブより上に置く', async () => {
  await show();
  const button = await screen.findByLabelText('記録を開始');
  const bar = button.parent!.parent!;
  expect(StyleSheet.flatten(bar.props.style).paddingBottom).toBeGreaterThan(metrics.insets.bottom);
});

const press = async (label: string) => {
  await fireEvent.press(await screen.findByText(label));
};

test('同意を得て開始し、一時停止・再開・終了の後に結果を出す', async () => {
  await show();
  await press('記録を開始');
  expect(await screen.findByText('記録中')).toBeTruthy();
  expect(Alert.alert).toHaveBeenCalledTimes(1);
  expect(await screen.findByText('0.99 km')).toBeTruthy();
  expect(screen.getByLabelText('GPSを受信しています')).toBeTruthy();

  await press('一時停止');
  expect(await screen.findByText('一時停止中')).toBeTruthy();
  await press('再開');
  await press('終了');
  expect(await screen.findByText('未記録')).toBeTruthy();
  expect(await screen.findByText(/直前の記録：100 件/)).toBeTruthy();
  expect(screen.getByText('点の間隔の最大：1 秒')).toBeTruthy();
  // 記録していない間は、すべて0に戻る (A-10)。
  expect(screen.getByText('0.00 km')).toBeTruthy();
  expect(screen.getByText('00:00:00')).toBeTruthy();
});

test('確認で取り消したら、開始しない', async () => {
  jest.mocked(Alert.alert).mockImplementation((_t, _m, buttons) => buttons?.[0]?.onPress?.());
  await show();
  await press('記録を開始');
  await act(async () => {});
  expect(session).toBeNull();
});

test('権限がなければ開始せず、設定へ案内する', async () => {
  permission = 'denied';
  await show();
  await press('記録を開始');
  expect(await screen.findByText('設定を開く')).toBeTruthy();
  expect(session).toBeNull();
});

test('中断した記録は、再開か終了を選べる', async () => {
  await recorder.start({ intervalMode: 'time', intervalValue: 1, accuracyMode: 'high' });
  session!.state = 'interrupted';
  await show();
  expect(await screen.findByText(/記録が中断しています/)).toBeTruthy();
  expect(screen.getByText('再開')).toBeTruthy();
  expect(screen.getByText('終了')).toBeTruthy();
});

test('地図は同意するまで読み込まず、現在地も許可を得てから示す (A-10)', async () => {
  await show();
  await screen.findByText('地図を表示');
  expect(screen.queryByTestId('map')).toBeNull();
  await press('地図を表示');
  const map = await screen.findByTestId('map');
  expect(map.props.showsUserLocation).toBe(false);
  await press('現在地を表示');
  await waitFor(() => expect(screen.getByTestId('map').props.showsUserLocation).toBe(true));
  expect(Alert.alert).toHaveBeenCalledTimes(2);
  expect(screen.queryByText('現在地を表示')).toBeNull();
  // 記録は始まらない。
  expect(session).toBeNull();
});

test('現在地を追い、地図に触れたら止め、ボタンで戻す', async () => {
  await services.db.putSettings({ map_notice_accepted: 'true', ios_location_notice_2_accepted: 'true' });
  await show();
  const map = await screen.findByTestId('map');
  const move = (latitude: number, accuracy = 5) =>
    fireEvent(map, 'userLocationChange', {
      nativeEvent: { coordinate: { latitude, longitude: 139, accuracy } },
    });
  await move(0, -1);
  await move(34);
  // 地図の準備ができるまでは動かさない。
  expect(mapCommands.animateToRegion).not.toHaveBeenCalled();
  await fireEvent(map, 'mapReady');
  // 次の現在地に打ち消されないよう、動きを付けずに拡大する。
  expect(mapCommands.animateToRegion).toHaveBeenCalledWith(
    expect.objectContaining({ latitude: 34, latitudeDelta: 0.01 }),
    0,
  );
  await move(35);
  expect(mapCommands.animateToRegion).toHaveBeenCalledTimes(1);
  await move(35.1);
  expect(mapCommands.animateCamera).toHaveBeenLastCalledWith({
    center: { latitude: 35.1, longitude: 139 },
  });
  await fireEvent(map, 'touchStart');
  await move(35.2);
  expect(mapCommands.animateCamera).toHaveBeenCalledTimes(2);
  await fireEvent.press(await screen.findByLabelText('現在地を追う'));
  expect(mapCommands.animateCamera).toHaveBeenLastCalledWith({
    center: { latitude: 35.2, longitude: 139 },
  });
});

test('記録中は線を1色で描き、地図を広げても操作できる (A-11, A-35)', async () => {
  await services.db.putSettings({ map_notice_accepted: 'true', ios_location_notice_2_accepted: 'true' });
  await show();
  await press('記録を開始');
  const line = await screen.findByTestId('line');
  expect(line.props.strokeColor).toBe('#ff6d00');
  expect(screen.queryAllByTestId('marker')).toHaveLength(0);
  const map = screen.getByTestId('map');
  await fireEvent.press(await screen.findByLabelText('地図を拡大'));
  expect(screen.getByText('現在速度（平均）')).toBeTruthy();
  expect(screen.queryByText('水平精度')).toBeNull();
  // 広げても、地図を作り直さない。
  expect(screen.getByTestId('map')).toBe(map);
  await press('終了');
  expect(await screen.findByText('水平精度')).toBeTruthy();
  expect(screen.queryAllByTestId('line')).toHaveLength(0);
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
