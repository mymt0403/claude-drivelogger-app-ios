import { gapThresholdMs } from './fixFilter';
import type { IntervalMode } from './recordingSettings';
import { defaultConfig } from './trackAnalyzer';

export type Health =
  | 'ok'
  | 'waitingFirstFix'
  | 'noSignal'
  | 'lowAccuracy'
  | 'imprecise'
  | 'permissionDenied'
  | 'locationDisabled'
  | 'writeFailed';

export const healthText: Record<Health, string> = {
  ok: 'GPSを受信しています',
  waitingFirstFix: 'GPSの受信を待っています',
  noSignal: 'GPSを受信できていません。この間の経路は記録されません',
  lowAccuracy: 'GPSの精度が低下しています',
  imprecise: '「正確な位置情報」がオフのため、経路を記録できません。設定からオンにしてください',
  permissionDenied: '位置情報の権限がないため記録できていません',
  locationDisabled: '端末の位置情報がオフです',
  writeFailed: '保存に失敗しています。端末の空き容量を確認してください',
};

/** 利用者の対処が必要な状態か。 */
export const needsAction = (h: Health) =>
  h === 'imprecise' || h === 'permissionDenied' || h === 'locationDisabled' || h === 'writeFailed';

export function healthOf(
  status: { permission: string; precise: boolean; servicesEnabled: boolean },
  s: {
    elapsedMs: number;
    receivingFromMs: number;
    writeFailed: boolean;
    intervalMode: IntervalMode;
    intervalValue: number;
    latestFix: { elapsedMs: number; horizontalAccuracyM: number | null } | null;
  },
): Health {
  if (s.writeFailed) return 'writeFailed';
  if (!status.servicesEnabled) return 'locationDisabled';
  if (status.permission !== 'granted') return 'permissionDenied';
  if (!status.precise) return 'imprecise';
  const fix = s.latestFix;
  const silentMs = s.elapsedMs - (fix?.elapsedMs ?? s.receivingFromMs);
  if (silentMs > gapThresholdMs(s.intervalMode, s.intervalValue)) return 'noSignal';
  if (!fix) return 'waitingFirstFix';
  return (fix.horizontalAccuracyM ?? 0) > defaultConfig.maxHorizontalAccuracyM ? 'lowAccuracy' : 'ok';
}
