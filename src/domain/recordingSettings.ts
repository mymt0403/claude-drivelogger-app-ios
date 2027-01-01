export type IntervalMode = 'time' | 'distance';
export type AccuracyMode = 'low' | 'standard' | 'high';

/** 走行の再生で走らせる車の種類。 */
export const vehicles = {
  sedan: 'セダン',
  kei: '軽自動車',
  compact: 'コンパクトカー',
  motorcycle: 'バイク',
} as const;
export type PlaybackVehicle = keyof typeof vehicles;

export const secondChoices = [1, 2, 3, 5, 10, 15, 30, 60];
export const meterChoices = [5, 10, 20, 50, 100, 200, 500];

/** 次回の記録から適用する設定（要件4.5）。記録忘れ防止は今の版にない。 */
export interface RecordingSettings {
  readonly mode: IntervalMode;
  readonly seconds: number;
  readonly meters: number;
  readonly accuracy: AccuracyMode;
  /** 位置情報の利用目的の説明に同意したか。 */
  readonly locationNoticeAccepted: boolean;
  /** オンライン地図の通信について同意したか。false の間は地図を読み込まない。 */
  readonly mapNoticeAccepted: boolean;
  /** 走行の再生の前に出す、録画と公開の注意を読んだか。 */
  readonly playbackNoticeAccepted: boolean;
  readonly playbackVehicle: PlaybackVehicle;
  readonly showExcludedMark: boolean;
  readonly showTimeMarks: boolean;
  readonly showSpeedColors: boolean;
}

export const defaultSettings: RecordingSettings = {
  mode: 'time',
  seconds: 1,
  meters: 10,
  accuracy: 'high',
  locationNoticeAccepted: false,
  mapNoticeAccepted: false,
  playbackNoticeAccepted: false,
  playbackVehicle: 'sedan',
  showExcludedMark: true,
  showTimeMarks: true,
  showSpeedColors: false,
};

/** 説明の内容（取得する場面）を変えたら番号を上げ、改めて同意を得る。 */
const locationNoticeKey = 'ios_location_notice_2_accepted';

/** 保存値が壊れているか選択肢にない場合は、既定値を使う。 */
export function settingsFromMap(map: Readonly<Record<string, string>>): RecordingSettings {
  const d = defaultSettings;
  const pick = <T>(key: string, choices: readonly T[], fallback: T): T =>
    choices.find((c) => String(c) === map[key]) ?? fallback;
  return {
    mode: pick<IntervalMode>('interval_mode', ['time', 'distance'], d.mode),
    seconds: pick('interval_seconds', secondChoices, d.seconds),
    meters: pick('interval_meters', meterChoices, d.meters),
    accuracy: pick<AccuracyMode>('accuracy_mode', ['low', 'standard', 'high'], d.accuracy),
    locationNoticeAccepted: map[locationNoticeKey] === 'true',
    mapNoticeAccepted: map.map_notice_accepted === 'true',
    playbackNoticeAccepted: map.playback_notice_accepted === 'true',
    playbackVehicle: pick(
      'playback_vehicle',
      Object.keys(vehicles) as PlaybackVehicle[],
      d.playbackVehicle,
    ),
    showExcludedMark: map.show_excluded_mark !== 'false',
    showTimeMarks: map.show_time_marks !== 'false',
    showSpeedColors: map.show_speed_colors === 'true',
  };
}

export const settingsToMap = (s: RecordingSettings): Record<string, string> => ({
  interval_mode: s.mode,
  interval_seconds: String(s.seconds),
  interval_meters: String(s.meters),
  accuracy_mode: s.accuracy,
  [locationNoticeKey]: String(s.locationNoticeAccepted),
  map_notice_accepted: String(s.mapNoticeAccepted),
  playback_notice_accepted: String(s.playbackNoticeAccepted),
  playback_vehicle: s.playbackVehicle,
  show_excluded_mark: String(s.showExcludedMark),
  show_time_marks: String(s.showTimeMarks),
  show_speed_colors: String(s.showSpeedColors),
});

export const intervalValue = (s: RecordingSettings) => (s.mode === 'time' ? s.seconds : s.meters);
