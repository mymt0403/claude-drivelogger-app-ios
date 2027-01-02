import fs from 'node:fs';

import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { LegalScreen } from '../../src/features/settings/LegalScreen';
import { SettingsScreen } from '../../src/features/settings/SettingsScreen';
import { addRecording, Workspace } from '../data/support';
import { answerChoice, answerConfirm, openApp } from './support';
import type { TestApp } from './support';

let space: Workspace;
let app: TestApp;
const legal: string[] = [];
let picked: { path: string; discard(): void } | null;

beforeEach(async () => {
  space = new Workspace();
  picked = null;
  legal.length = 0;
  app = await openApp(space, { pickBackup: async () => picked });
  answerConfirm();
});
afterEach(async () => {
  jest.restoreAllMocks();
  await space.dispose();
});

const show = () => render(app.wrap(<SettingsScreen onOpenLegal={(id) => void legal.push(id)} />));
const tap = async (text: string) => fireEvent.press(await screen.findByText(text));

test('記録の間隔と精度を保存する', async () => {
  await show();
  answerChoice('5 秒');
  await tap('記録間隔（時間）');
  expect(await screen.findByText('5 秒')).toBeTruthy();
  expect(screen.getAllByText('使わない')).toHaveLength(1);
  // 選ばずに閉じたら、使う方は変わらない。
  answerChoice('キャンセル');
  await tap('記録間隔（距離）');
  expect(screen.getByText('5 秒')).toBeTruthy();
  // 確認で取り消した時も、変わらない。
  answerChoice('100 m');
  const alert = answerConfirm(false);
  await tap('記録間隔（距離）');
  await waitFor(() =>
    expect(alert).toHaveBeenLastCalledWith(
      '記録間隔（距離）を 100 mにしますか？',
      expect.stringContaining('時間の間隔は使いません'),
      expect.anything(),
    ),
  );
  expect(screen.getByText('5 秒')).toBeTruthy();
  // 距離に変えると、時間は使わなくなる。
  answerConfirm();
  await tap('記録間隔（距離）');
  expect(await screen.findByText('100 m')).toBeTruthy();
  expect(screen.queryByText('5 秒')).toBeNull();
  expect(screen.getAllByText('使わない')).toHaveLength(1);
  answerChoice('標準');
  await tap('GPS精度');
  expect(await screen.findByText('標準')).toBeTruthy();
  expect(await app.services.db.settingValues()).toMatchObject({
    interval_mode: 'distance',
    interval_seconds: '5',
    interval_meters: '100',
    accuracy_mode: 'standard',
  });
});

test('地図は説明に同意した時だけオンにし、いつでもオフにできる', async () => {
  await show();
  const flip = async (on: boolean) =>
    fireEvent(await screen.findByLabelText('Apple の地図を表示'), 'valueChange', on);
  const saved = async () => (await app.services.db.settingValues()).map_notice_accepted ?? 'false';
  await screen.findByText('1 秒');
  answerConfirm(false);
  await flip(true);
  expect(await saved()).toBe('false');
  answerConfirm();
  await flip(true);
  await waitFor(async () => expect(await saved()).toBe('true'));
  await flip(false);
  await waitFor(async () => expect(await saved()).toBe('false'));
});

test('バックアップを作り、別の端末で復元する', async () => {
  await addRecording(app.services.db, 'a');
  await show();
  expect(await screen.findByText('終了済みの記録 1件')).toBeTruthy();
  await tap('バックアップを作成');
  await waitFor(() => expect(app.shared).toHaveLength(1));
  const file = space.file('picked.dlbackup');
  fs.copyFileSync(app.shared[0][0], file);

  await tap('すべての記録を削除');
  expect(await screen.findByText('終了済みの記録 0件')).toBeTruthy();
  const discard = jest.fn();
  picked = { path: file, discard };
  await tap('バックアップから復元');
  expect(await screen.findByText('1件の記録を復元しました')).toBeTruthy();
  expect(await screen.findByText('終了済みの記録 1件')).toBeTruthy();
  expect(discard).toHaveBeenCalledTimes(1);
});

test('違うファイルを選んだら理由を示し、写しを消す', async () => {
  const file = space.file('x.txt');
  fs.writeFileSync(file, 'これはテキストです');
  const discard = jest.fn();
  picked = { path: file, discard };
  await show();
  await tap('バックアップから復元');
  expect(await screen.findByText('このアプリのバックアップファイルではありません。')).toBeTruthy();
  expect(discard).toHaveBeenCalledTimes(1);
});

test('版と規約を開ける', async () => {
  await show();
  expect(await screen.findByText('9.8.7')).toBeTruthy();
  await tap('プライバシーポリシー');
  expect(legal).toEqual(['privacy']);
  await screen.unmount();
  await render(<LegalScreen id="privacy" />);
  expect(screen.getByText('下書きです。公開前に内容を確定します。')).toBeTruthy();
});
