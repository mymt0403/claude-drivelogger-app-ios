import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';

import { toHistoryItem } from '../../src/data/historyItems';
import { pickDay, weeksOf } from '../../src/features/history/calendar';
import { HistoryScreen } from '../../src/features/history/HistoryScreen';
import { addRecording, startedUtcMs, Workspace } from '../data/support';
import { answerChoice, answerConfirm, openApp, press } from './support';
import type { TestApp } from './support';

let space: Workspace;
let app: TestApp;
const opened: string[] = [];
const day = 86400000;

beforeEach(async () => {
  space = new Workspace();
  app = await openApp(space);
  opened.length = 0;
  await addRecording(app.services.db, 'a');
  await addRecording(app.services.db, 'b', { seconds: 30 });
  await app.services.db.sql.run('UPDATE recordings SET started_utc_ms = ? WHERE id = ?', startedUtcMs + day, 'b');
  await app.services.db.sql.run("UPDATE track_points SET lat = lat + 0.02 WHERE recording_id = 'b'");
});
afterEach(async () => {
  jest.restoreAllMocks();
  await space.dispose();
});

const show = () => render(app.wrap(<HistoryScreen onOpen={(id) => void opened.push(id)} />));
const south = '架空県南市 → 架空県北市';
const north = '架空県北市 → 架空県北市';
const order = () => screen.getAllByText(/→/).map((e) => [e.props.children].flat().join(''));

test('集計して一覧に出し、出発地で絞り、並べ替え、開く (AT-010, AT-011)', async () => {
  await show();
  expect(await screen.findByText(south)).toBeTruthy();
  expect(order()).toEqual([south, north]);
  await press('新しい順にする');
  expect(order()).toEqual([north, south]);

  await fireEvent.changeText(screen.getByLabelText('出発地で検索'), '南市');
  expect(order()).toEqual([south]);
  await fireEvent.changeText(screen.getByLabelText('出発地で検索'), '存在しない');
  expect(screen.getByText('条件に合う記録がありません')).toBeTruthy();
  await press('条件を消す');
  expect(order()).toHaveLength(2);
  await fireEvent.press(screen.getByText(south));
  expect(opened).toEqual(['a']);
});

test('日付の範囲で絞る (AT-010)', async () => {
  await show();
  await screen.findByText(south);
  await press('日付の範囲');
  const start = new Date(startedUtcMs);
  const months =
    (new Date().getFullYear() - start.getFullYear()) * 12 + new Date().getMonth() - start.getMonth();
  for (let i = 0; i < months; i++) await press('前の月');
  await press(`${start.getFullYear()}/${start.getMonth() + 1}/${start.getDate()}`);
  await press('決定');
  expect(order()).toEqual([south]);
});

test('選んだ記録だけを、CSV の2つのファイルで書き出す (AT-012)', async () => {
  answerChoice('CSV');
  await show();
  await screen.findByText(south);
  await press('選択');
  await fireEvent.press(screen.getByText(north));
  expect(screen.getByText('1件を選択中')).toBeTruthy();
  await press('記録を書き出す（CSV・GPX）');
  await waitFor(() => expect(app.shared).toHaveLength(1));
  expect(app.shared[0]).toHaveLength(2);
  expect(app.shared[0][0]).toMatch(/drivelogger_\d{8}_\d{6}_recordings\.csv$/);
});

test('確認してから、選んだ記録を削除する (AT-021)', async () => {
  const alert = answerConfirm(false);
  await show();
  await screen.findByText(south);
  await press('選択');
  await fireEvent.press(screen.getByText(south));
  await press('削除');
  await waitFor(() => expect(alert).toHaveBeenCalled());
  expect(await app.services.db.history()).toHaveLength(2);

  answerConfirm();
  await press('削除');
  await waitFor(() => expect(screen.queryByText(south)).toBeNull());
  expect(await app.services.db.recordingOf('a')).toBeNull();
});

test('分割した片方だけの削除では、戻せなくなると知らせる', async () => {
  await app.services.tracks.split('a', 50);
  answerConfirm(false);
  await show();
  await screen.findByText(south);
  await press('選択');
  await fireEvent.press(screen.getByText(south));
  await press('削除');
  await waitFor(() => expect(Alert.alert).toHaveBeenCalled());
  expect(jest.mocked(Alert.alert).mock.calls[0][1]).toContain('1件には戻せなくなります');
});

test('削除した区間の印は、設定で消せる', async () => {
  await app.services.tracks.exclude('a', { fromSeq: 1, toSeq: 10 });
  await show();
  expect(await screen.findByText('不要区間削除済み')).toBeTruthy();
  await app.services.db.putSettings({ show_excluded_mark: 'false' });
  await waitFor(() => expect(screen.queryByText('不要区間削除済み')).toBeNull());
});

test('編集後の開始・終了を一覧に出す', async () => {
  await app.services.tracks.exclude('a', { fromSeq: 1, toSeq: 20 });
  await app.services.tracks.ensureSummaries();
  const [row] = await app.services.db.history();
  expect(toHistoryItem(row).startedUtcMs).toBe(startedUtcMs + 21000);
  expect(toHistoryItem({ ...row, summary: null }).origin).toBeNull();
});

test('カレンダーの週と、範囲の選び方', () => {
  const weeks = weeksOf(2027, 1); // 2027年2月は月曜始まりの28日
  expect(weeks).toHaveLength(5);
  expect(weeks[0].map((d) => d?.getDate() ?? 0)).toEqual([0, 1, 2, 3, 4, 5, 6]);
  expect(weeks[4].map((d) => d?.getDate() ?? 0)).toEqual([28, 0, 0, 0, 0, 0, 0]);
  const d = (n: number) => new Date(2027, 1, n);
  const one = pickDay(null, d(5));
  expect(one).toEqual({ from: d(5), to: d(5) });
  expect(pickDay(one, d(9))).toEqual({ from: d(5), to: d(9) });
  expect(pickDay(one, d(2))).toEqual({ from: d(2), to: d(2) });
  expect(pickDay({ from: d(5), to: d(9) }, d(7))).toEqual({ from: d(7), to: d(7) });
});
