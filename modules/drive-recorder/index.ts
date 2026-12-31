import { requireNativeModule } from 'expo';

import type { NativeSession, RecorderConfig, RecorderStore, NativeFix } from '../../src/data/recorder';

export interface LocationStatus {
  permission: 'notDetermined' | 'denied' | 'granted';
  /** 「正確な位置情報」がオンか。 */
  precise: boolean;
  /** 端末全体の位置情報サービスがオンか。 */
  servicesEnabled: boolean;
}

/** 記録中の画面に使う、保存前の状態を加えた記録。 */
export interface LiveSession extends NativeSession {
  writeFailed: boolean;
  /** 受信を始めた（再開した）時点。 */
  receivingFromMs: number;
  latestFix: NativeFix | null;
}

export interface DriveRecorder extends RecorderStore {
  dataDirectory(): string;
  status(): Promise<LocationStatus>;
  requestPermission(): Promise<LocationStatus>;
  start(config: RecorderConfig): Promise<void>;
  pause(): Promise<void>;
  resume(): Promise<void>;
  finish(): Promise<void>;
  listSessions(): Promise<LiveSession[]>;
  /** 複数のファイルを一度に渡せる、iOS の共有画面を開く。 */
  shareFiles(paths: string[]): Promise<void>;
}

/** Swift の部品は、開発ビルドにだけ含まれる。Expo Go では使えない。 */
export const loadDriveRecorder = () => requireNativeModule<DriveRecorder>('DriveRecorder');
