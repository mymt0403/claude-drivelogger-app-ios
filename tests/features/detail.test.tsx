import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';

import { mapCommands } from '../../__mocks__/react-native-maps';
import { ticksOf, verticalScale } from '../../src/features/detail/chartScale';
import { DetailScreen } from '../../src/features/detail/DetailScreen';
import { mapLines, routeRegion } from '../../src/features/route/mapLayout';
import { endMarksOverlap, fitRoute, pathOf } from '../../src/features/route/sketchLayout';
import { addRecording, Workspace } from '../data/support';
import { cruise, point } from '../helpers';
import { answerChoice, answerConfirm, layOut, openApp, press } from './support';
import type { TestApp } from './support';

let mockLandscape = false;
jest.mock('../../src/common/useLandscape', () => ({ useLandscape: () => mockLandscape }));

let space: Workspace;
let app: TestApp;
const opened: string[] = [];
let closed = 0;

beforeEach(async () => {
  space = new Workspace();
  app = await openApp(space);
  opened.length = 0;
  closed = 0;
  mockLandscape = false;
  answerConfirm();
});
afterEach(async () => {
  jest.restoreAllMocks();
  await space.dispose();
});

const show = async (id = 'a') => {
  await render(
    app.wrap(
      <DetailScreen id={id} onClose={() => void closed++} onOpen={(x) => void opened.push(x)} />,
    ),
  );
  await screen.findByText('走行距離');
};

test('集計値と地名を出し、グラフを切り替える (AT-013, AT-019)', async () => {
  await addRecording(app.services.db, 'a');
  await show();
  expect(screen.getByText('0.99 km')).toBeTruthy();
  expect(screen.getByText('00:01:40')).toBeTruthy();
  expect(screen.getByText('架空県南市')).toBeTruthy();
  expect(screen.getByText('架空県北市')).toBeTruthy();
  expect(screen.getByText('50〜50 m')).toBeTruthy();
  await layOut('距離のグラフ');
  const choose = (index: number) =>
    fireEvent(screen.getByTestId('chart-kind'), 'choose', { nativeEvent: { index } });
  expect(screen.getByTestId('chart-kind').props.labels).toEqual(['距離', '速度', '高度']);
  await choose(1);
  expect(screen.getByTestId('chart-kind').props.selectedIndex).toBe(1);
  expect(screen.getByLabelText('速度のグラフ')).toBeTruthy();
  await fireEvent(screen.getByLabelText('速度のグラフ'), 'responderGrant', {
    nativeEvent: { locationX: 150 },
  });
  // 示した点の時刻と値を、指を離すまで出す。
  expect(screen.getByText(/分 36 km\/h/)).toBeTruthy();
  await fireEvent(screen.getByLabelText('速度のグラフ'), 'responderRelease');
  expect(screen.queryByText(/分 36 km/)).toBeNull();
  expect(screen.getByTestId('peak-line')).toBeTruthy();
  expect(screen.getByText('※ 一時停止を除いた経過時間')).toBeTruthy();
  await choose(2);
  expect(screen.getByLabelText('高度のグラフ')).toBeTruthy();
  expect(screen.getByTestId('peak-line')).toBeTruthy();
  await choose(0);
  expect(screen.queryByTestId('peak-line')).toBeNull();
});

test('高度の説明は、見出しを押すと開き、もう一度押すと閉じる', async () => {
  await addRecording(app.services.db, 'a');
  await app.services.db.write(async (tx) => {
    await tx.run("UPDATE recordings SET altitude_datum = 'ellipsoid'");
  });
  await show();
  expect(screen.queryByText(/高度は補正していない/)).toBeNull();
  await press('高度の値について');
  expect(screen.getByText(/高度は補正していない/)).toBeTruthy();
  await press('高度の値について');
  expect(screen.queryByText(/高度は補正していない/)).toBeNull();
});

test('色分けと15分ごとの表示を切り替え、選択を保存する (AT-014, AT-015)', async () => {
  await addRecording(app.services.db, 'a', { seconds: 1000 });
  await show();
  await layOut('走行ルートの図');
  expect(screen.getByLabelText('15分ごとの表示')).toBeSelected();
  expect(screen.queryByText('20〜40')).toBeNull();
  await press('速度による色分け');
  expect(await screen.findByText('20〜40')).toBeTruthy();
  await press('15分ごとの表示');
  await waitFor(async () =>
    expect(await app.services.db.settingValues()).toMatchObject({
      show_speed_colors: 'true',
      show_time_marks: 'false',
    }),
  );
});

test('同意した後は Apple の地図に、始点・終点と15分ごとの印を出す', async () => {
  await addRecording(app.services.db, 'a', { seconds: 1000 });
  await show();
  expect(screen.queryByTestId('map')).toBeNull();
  await fireEvent.press(await screen.findByText('地図を表示'));
  const map = await screen.findByTestId('map');
  expect(map.props.showsUserLocation).toBe(false);
  expect(screen.getAllByTestId('marker')).toHaveLength(3);
  expect(screen.getAllByText('15分')).toHaveLength(1);
  expect(screen.getAllByTestId('line')[0].props.strokeColor).toBe('#ff6d00');
  await press('速度による色分け');
  await waitFor(() =>
    expect(screen.getAllByTestId('line')[0].props.strokeColor).not.toBe('#ff6d00'),
  );
});

const withRecorder = async (status: object) => {
  const recorder = { requestPermission: jest.fn(async () => status) };
  await space.dispose();
  space = new Workspace();
  app = await openApp(space, { recorder: recorder as never });
  await addRecording(app.services.db, 'a');
  return recorder;
};
const granted = { permission: 'granted', precise: true, servicesEnabled: true };

test('現在地をルートに重ねて追い、触れたら止め、オフでルート全体に戻す (A-50)', async () => {
  Object.values(mapCommands).forEach((f) => f.mockReset());
  const recorder = await withRecorder(granted);
  const alert = answerConfirm();
  await show();
  expect(screen.getByLabelText('現在地の表示')).not.toBeSelected();
  expect(recorder.requestPermission).not.toHaveBeenCalled();
  // 地図と位置情報の、両方の同意を得てから始める。
  await press('現在地の表示');
  await waitFor(() => expect(screen.getByLabelText('現在地の表示')).toBeSelected());
  expect(alert.mock.calls.map((c) => c[0])).toEqual(['地図の表示について', '位置情報の利用について']);
  const map = await screen.findByTestId('map');
  expect(map.props.showsUserLocation).toBe(true);
  await fireEvent(map, 'mapReady');
  const move = (latitude: number) =>
    fireEvent(map, 'userLocationChange', {
      nativeEvent: { coordinate: { latitude, longitude: 139, accuracy: 5 } },
    });
  await move(34);
  expect(mapCommands.animateToRegion).toHaveBeenLastCalledWith(
    expect.objectContaining({ latitude: 34, latitudeDelta: 0.01 }),
    0,
  );
  await fireEvent(screen.getByTestId('map-surface'), 'touchStart', {
    nativeEvent: { pageX: 0, pageY: 0, touches: [{}] },
  });
  await move(34.1);
  expect(mapCommands.animateCamera).not.toHaveBeenCalled();
  await press('現在地を追う');
  expect(mapCommands.animateCamera).toHaveBeenLastCalledWith({
    center: { latitude: 34.1, longitude: 139 },
  });
  mapCommands.animateToRegion.mockClear();
  await press('現在地の表示');
  expect(screen.getByTestId('map').props.showsUserLocation).toBe(false);
  expect(mapCommands.animateToRegion).toHaveBeenCalledTimes(1);
  expect(mapCommands.animateToRegion.mock.lastCall![0].latitude).not.toBeCloseTo(34.1);
});

test('位置情報に同意しないか、許可がなければ、現在地を示さない (A-50)', async () => {
  const recorder = await withRecorder({ ...granted, permission: 'denied' });
  await app.services.db.putSettings({ map_notice_accepted: 'true' });
  answerConfirm(false);
  await show();
  await press('現在地の表示');
  expect(recorder.requestPermission).not.toHaveBeenCalled();
  answerConfirm();
  await press('現在地の表示');
  expect(await screen.findByText(/位置情報の使用が許可されていません/)).toBeTruthy();
  expect(screen.getByTestId('map').props.showsUserLocation).toBe(false);
});

test('横向きでは、操作の帯を値の上に置き、地図の側を広く使う (A-51)', async () => {
  await addRecording(app.services.db, 'a');
  await show();
  const inValues = () => within(screen.getByTestId('values')).queryByLabelText('記録を分割') != null;
  expect(inValues()).toBe(false);
  mockLandscape = true;
  await press('速度による色分け');
  await waitFor(() => expect(inValues()).toBe(true));
  expect(screen.getAllByLabelText('記録を分割')).toHaveLength(1);

  // 編集の画面でも、操作をすべて使える。
  await press('不要な区間を削除');
  expect(await screen.findByText('この区間を削除')).toBeTruthy();
});

test('地図の線は切れ目なく分け、範囲はルート全体を含む', () => {
  const points = Array.from({ length: 251 }, (_, i) => point(i, i, i * 10));
  const stretch = { band: null, points };
  const lines = mapLines([stretch], [], false);
  expect(lines.map((l) => l.coordinates.length)).toEqual([100, 100, 53]);
  expect(lines[1].coordinates[0]).toEqual(lines[0].coordinates.at(-1));
  // 点が増えても、できあがった線は変わらない。
  const more = [...points, point(251, 251, 2510)];
  expect(mapLines([{ band: null, points: more }], [], false).slice(0, 2)).toEqual(lines.slice(0, 2));
  // 3m より近い点は省くが、最後の点は残す。
  const near = [0, 1, 2, 2.5].map((m, i) => point(i, i, m));
  expect(mapLines([{ band: null, points: near }], [], false)[0].coordinates).toHaveLength(2);
  const r = routeRegion([stretch]);
  expect(r.latitude - r.latitudeDelta / 2).toBeLessThan(points[0].lat);
  expect(r.latitude + r.latitudeDelta / 2).toBeGreaterThan(points[250].lat);
  expect(routeRegion([{ band: null, points: [points[0]] }]).latitudeDelta).toBeCloseTo(0.0028);
});

test('区間をつまみと矢印で選んで削除し、取り消す (AT-016, AT-017)', async () => {
  await addRecording(app.services.db, 'a');
  await show();
  await press('不要な区間を削除');
  expect(screen.getByText(/始点 00:00:01/)).toBeTruthy();
  // 始点の矢印は、終点の手前で止まる。
  await press('始点を後へ');
  expect(screen.getByText(/始点 00:00:10/)).toBeTruthy();
  const slider = screen.getByTestId('slider', { includeHiddenElements: true });
  await fireEvent(slider, 'layout', { nativeEvent: { layout: { width: 127 } } });
  // 幅127・つまみ14なら、1点が1。終点に触れて50番目まで動かす。
  await fireEvent(slider, 'responderGrant', { nativeEvent: { locationX: 26 } });
  await fireEvent(slider, 'responderMove', { nativeEvent: { locationX: 64 } });
  expect(screen.getByText(/終点 00:00:51/)).toBeTruthy();
  await press('この区間を削除');

  expect(await screen.findByText('区間を削除しました')).toBeTruthy();
  expect((await app.services.db.editsOf('a'))[0]).toMatchObject({ from_seq: 10, to_seq: 51 });
  expect(screen.queryByText('0.99 km')).toBeNull();
  await press('直前の編集を取り消す');
  expect(await screen.findByText('0.99 km')).toBeTruthy();
  expect(screen.queryByText('直前の編集を取り消す')).toBeNull();
});

test('分割し、前の記録から元に戻す', async () => {
  await addRecording(app.services.db, 'a');
  await show();
  await press('記録を分割');
  await press('この地点で分割する');
  expect(await screen.findByText('分割しました。2件目は一覧にあります')).toBeTruthy();
  expect(await app.services.db.history()).toHaveLength(2);
  await press('分割を元に戻す');
  expect(await screen.findByText('0.99 km')).toBeTruthy();
  expect(await app.services.db.history()).toHaveLength(1);
});

test('後ろの記録から分割を戻したら、まとめた記録を開く', async () => {
  await addRecording(app.services.db, 'a');
  const back = await app.services.tracks.split('a', 40);
  await show(back);
  await press('分割を元に戻す');
  await waitFor(() => expect(opened).toEqual(['a']));
});

test('GPX で書き出し、確認してから削除する (AT-012, AT-021)', async () => {
  answerChoice('GPX');
  await addRecording(app.services.db, 'a');
  await show();
  await press('記録を書き出す（CSV・GPX）');
  await waitFor(() => expect(app.shared[0]?.[0]).toMatch(/\.gpx$/));
  await press('この記録を削除');
  await waitFor(() => expect(closed).toBe(1));
  expect(await app.services.db.history()).toEqual([]);
});

test('点のない記録や、存在しない記録でも落ちない', async () => {
  await addRecording(app.services.db, 'empty', { seconds: 0 });
  await show('empty');
  expect(screen.getByText('表示できるルートがありません')).toBeTruthy();
  expect(screen.getByText('表示できるデータがありません')).toBeTruthy();
  await press('不要な区間を削除');
  expect(screen.queryByText('この区間を削除')).toBeNull();
  await screen.unmount();
  await render(app.wrap(<DetailScreen id="none" onClose={() => {}} onOpen={() => {}} />));
  expect(await screen.findByText('記録が見つかりません')).toBeTruthy();
});

test('2点だけの記録でも、区間を選べる', async () => {
  await addRecording(app.services.db, 'two', { seconds: 2 });
  await show('two');
  await press('不要な区間を削除');
  await press('始点を後へ');
  await press('終点を前へ');
  expect(screen.getByText(/始点 00:00:01/)).toBeTruthy();
  expect(screen.getByText(/終点 00:00:02/)).toBeTruthy();
});

test('2本の指で図を拡大し、1本の指で動かす', async () => {
  await addRecording(app.services.db, 'a');
  await show();
  await layOut('走行ルートの図');
  const map = screen.getByLabelText('走行ルートの図');
  const touch = (type: string, ...xs: number[]) =>
    fireEvent(map, type, {
      nativeEvent: { touches: xs.map((locationX) => ({ locationX, locationY: 100 })) },
    });
  // 拡大率と、横・縦のずれ。図の大きさは 300×200。
  const transform = () => {
    const matrix = JSON.stringify(screen.toJSON()).match(/"matrix":\[([^\]]+)\]/)![1];
    const [scale, , , , x, y] = matrix.split(',').map(Number);
    return [scale, x, y].map((v) => Math.round(v * 100) / 100);
  };
  await touch('responderGrant', 140);
  await touch('responderMove', 140, 160);
  await touch('responderMove', 120, 180);
  // 中央（150, 100）を動かさずに3倍になる。
  expect(transform()).toEqual([3, -300, -200]);
  expect(map.props.accessibilityValue).toEqual({ text: '3.0倍' });
  await touch('responderRelease');
  await touch('responderGrant', 200);
  await touch('responderMove', 100);
  expect(transform()).toEqual([3, -400, -200]);
});

test('図の位置と、目盛り', () => {
  const line = [{ band: null, points: cruise(0, 100) }];
  const project = fitRoute(line, { width: 300, height: 200 });
  expect(project(line[0].points[0]).y).toBeCloseTo(168);
  expect(project(line[0].points[100]).y).toBeCloseTo(32);
  expect(project(line[0].points[0]).x).toBeCloseTo(150);
  // 動いていない点は省き、端は残す。
  const still = [point(0, 0, 0), point(1, 1, 0), point(2, 2, 0)];
  expect(pathOf(still, project).match(/[ML]/g)).toEqual(['M', 'L']);
  expect(endMarksOverlap(line)).toBe(false);
  expect(endMarksOverlap([{ band: null, points: [...cruise(0, 100), point(101, 101, 5)] }])).toBe(true);

  expect(ticksOf(0, 10)).toMatchObject({ ticks: [0, 5, 10], digits: 0 });
  expect(ticksOf(0, 0.1).ticks.map((t) => t.toFixed(2))).toEqual(['0.00', '0.05', '0.10']);
  expect(ticksOf(33, 47).ticks).toEqual([35, 40, 45]);
});

test('グラフの縦の軸は、最高値の点線と重なる目盛りを書かない', () => {
  const scale = (kind: 'distance' | 'speed' | 'altitude', ...ys: number[]) =>
    verticalScale([ys.map((y, x) => ({ x, y }))], kind, 172);
  // 速度は0から。最高値のすぐ下の60は書かない。
  const speed = scale('speed', 10, 62);
  expect(speed).toMatchObject({ low: 0, peak: 62, digits: 0, labels: [0, 20, 40] });
  // 点線の上に、文字1行分が空く。
  expect(((speed.high - 62) / speed.high) * 172).toBeCloseTo(16);
  // 高度は最も低い値を下端に書き、それと重なる目盛りは書かない。
  expect(scale('altitude', 19, 52)).toMatchObject({ low: 19, peak: 52, labels: [19, 30, 40] });
  expect(scale('distance', 0, 0.9)).toMatchObject({ peak: null, digits: 2 });
  // 変化がなくても幅を取り、点線は実際の値に引く。
  expect(scale('altitude', 50, 50)).toMatchObject({ low: 50, peak: 50, labels: [55, 60] });
});
