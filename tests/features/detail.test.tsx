import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { ticksOf } from '../../src/features/detail/chartScale';
import { DetailScreen } from '../../src/features/detail/DetailScreen';
import { endMarksOverlap, fitRoute, pathOf } from '../../src/features/route/sketchLayout';
import { addRecording, Workspace } from '../data/support';
import { cruise, point } from '../helpers';
import { answerChoice, answerConfirm, layOut, openApp, press } from './support';
import type { TestApp } from './support';

let space: Workspace;
let app: TestApp;
const opened: string[] = [];
let closed = 0;

beforeEach(async () => {
  space = new Workspace();
  app = await openApp(space);
  opened.length = 0;
  closed = 0;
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
  await press('速度');
  expect(screen.getByLabelText('速度のグラフ')).toBeTruthy();
  await fireEvent(screen.getByLabelText('速度のグラフ'), 'responderGrant', {
    nativeEvent: { locationX: 150 },
  });
  expect(screen.getByText(/36 km\/h/)).toBeTruthy();
  await press('高度');
  expect(screen.getByLabelText('高度のグラフ')).toBeTruthy();
});

test('色分けと15分ごとの表示を切り替え、選択を保存する (AT-014, AT-015)', async () => {
  await addRecording(app.services.db, 'a', { seconds: 1000 });
  await show();
  await layOut('走行ルートの図');
  expect(screen.getByText('15分')).toBeTruthy();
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

test('2本の指で図を拡大し、線の太さは変えない', async () => {
  await addRecording(app.services.db, 'a');
  await show();
  await layOut('走行ルートの図');
  const map = screen.getByLabelText('走行ルートの図');
  const touches = (a: number, b: number) => ({
    nativeEvent: { touches: [a, b].map((locationX) => ({ locationX, locationY: 100 })) },
  });
  const group = () =>
    JSON.stringify(screen.toJSON()).match(/"matrix":\[([\d.]+)/)?.[1] ?? '';
  await act(async () => {
    await fireEvent(map, 'responderGrant', touches(100, 200));
    await fireEvent(map, 'responderMove', touches(50, 250));
  });
  expect(Number(group())).toBeCloseTo(2);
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
