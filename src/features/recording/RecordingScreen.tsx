import { useMemo } from 'react';
import { Linking, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { confirm } from '../../common/dialogs';
import { locationNotice } from '../../common/notices';
import { useServices, useSettings } from '../../common/ServicesContext';
import { useColors } from '../../common/theme';
import { Button, Grid, IconButton, Metric, Note } from '../../common/ui';
import { useLandscape } from '../../common/useLandscape';
import type { RecordingDetail } from '../../data/trackRepository';
import { formatDistance, formatDuration, formatMeters, formatSpeed } from '../../domain/format';
import { healthOf, healthText, needsAction } from '../../domain/recorderHealth';
import type { RecordingSettings } from '../../domain/recordingSettings';
import { averageSpeedMps, movingAverageSpeedMps } from '../../domain/trackAnalyzer';
import type { RouteStretch } from '../../domain/trackView';
import { RouteMap } from '../route/RouteMap';
import { GpsIcon, StateIcon } from './StatusIcons';
import { useRecorder } from './useRecorder';

const labels = {
  loading: '準備中',
  idle: '未記録',
  recording: '記録中',
  paused: '一時停止中',
  interrupted: '中断',
};
const accuracyLabels = { low: '低', standard: '標準', high: '高' };
const describe = (s: RecordingSettings) =>
  `記録の設定：${s.mode === 'time' ? `${s.seconds} 秒` : `${s.meters} m`}ごと・精度 ${accuracyLabels[s.accuracy]}`;

interface Props {
  /** 地図を画面いっぱいに広げているか。下のタブを隠すため、外側で持つ。 */
  expanded: boolean;
  onExpand: (expanded: boolean) => void;
}

export function RecordingScreen({ expanded, onExpand }: Props) {
  const services = useServices();
  const colors = useColors();
  const { settings } = useSettings(services.db);
  const r = useRecorder(services);
  const { state, status, session, summary, last } = r.view;
  const health = state === 'recording' && status && session ? healthOf(status, session) : null;
  const landscape = useLandscape();
  const { bottom } = useSafeAreaInsets();
  const split = landscape && !expanded;

  const stretches = useMemo<RouteStretch[]>(
    () => (session && summary ? summary.segments.map((points) => ({ band: null, points })) : []),
    [session, summary],
  );
  const canLocate = settings?.locationNoticeAccepted === true && status?.permission === 'granted';

  const accept = async () => {
    if (await r.noticeAccepted()) return true;
    if (!(await confirm('位置情報の利用について', locationNotice, '同意して続ける'))) return false;
    await r.acceptNotice();
    return true;
  };
  const start = async () => {
    if (await accept()) await r.start();
  };
  const showCurrent = async () => {
    if (await accept()) await r.allowLocation();
  };
  const finish = async () => {
    if (await confirm('記録を終了しますか？', '終了した記録は再開できません。', '終了する')) {
      await r.finish();
      onExpand(false);
    }
  };

  const fix = session?.latestFix;
  // 記録していない間は、現在地を受信していても、すべて0を示す（A-10）。
  const empty = session ? null : 0;
  const distance = formatDistance(summary?.distanceM ?? empty);
  const activeMs = session ? summary?.activeMs : 0;
  const duration = activeMs == null ? '--' : formatDuration(activeMs);
  const speed = formatSpeed(session ? (fix?.speedMps ?? null) : 0);
  const average = formatSpeed((summary && averageSpeedMps(summary)) ?? empty);

  const warning =
    state === 'interrupted'
      ? '記録が中断しています。保存済みのデータは残っています。再開するか、終了してください。'
      : health && needsAction(health)
        ? healthText[health]
        : state === 'idle' && canLocate && !status?.servicesEnabled
          ? healthText.locationDisabled
          : null;
  const buttons = (
    <>
      {state === 'idle' && wide(<Button primary icon="fiber_manual_record" label="記録を開始" onPress={() => void start()} />)}
      {state === 'recording' &&
        wide(<Button primary icon="pause" label="一時停止" onPress={() => void r.pause()} />)}
      {(state === 'paused' || state === 'interrupted') &&
        wide(<Button primary icon="play_arrow" label="再開" onPress={() => void r.resume()} />)}
      {session && wide(<Button icon="stop" label="終了" onPress={() => void finish()} />)}
    </>
  );
  const bar = { backgroundColor: state === 'recording' ? colors.recording : colors.surface };
  return (
    <SafeAreaView
      edges={['top', 'left', 'right']}
      style={[styles.fill, { backgroundColor: colors.background }]}
    >
      <View style={[styles.fill, split && styles.row]}>
        {/* 開始・警告・拡大で地図を作り直さないよう、いつも同じ場所に置く。 */}
        <View style={styles.fill}>
          <RouteMap live stretches={stretches} showsCurrent={canLocate} />
          <View style={styles.expand}>
            <IconButton
              raised
              icon={expanded ? 'fullscreen_exit' : 'fullscreen'}
              label={expanded ? '地図を元の大きさに戻す' : '地図を拡大'}
              onPress={() => onExpand(!expanded)}
            />
          </View>
          {settings?.mapNoticeAccepted && status && !canLocate && (
            <View style={styles.locate}>
              <Button primary icon="my_location" label="現在地を表示" onPress={() => void showCurrent()} />
            </View>
          )}
        </View>
        {/* ふだんは1画面に収まる。警告が出た時や、文字が大きい時だけ送れる。 */}
        <ScrollView
          alwaysBounceVertical={false}
          style={split ? styles.side : styles.below}
          contentContainerStyle={!expanded || r.error || warning ? styles.content : undefined}
        >
          {r.error != null && (
            <View style={[styles.card, { backgroundColor: colors.surface }]}>
              <Text style={{ color: colors.error }}>{r.error}</Text>
              <Button label="設定を開く" onPress={() => void Linking.openSettings()} />
            </View>
          )}
          {warning && <Text style={{ color: colors.error }}>{warning}</Text>}
          {!expanded && (
            <>
              <Grid>
                <Metric large label="走行距離" value={distance} />
                <Metric large label="走行時間" value={duration} />
                <Metric width="33%" label="現在速度" value={speed} />
                <Metric width="33%" label="平均速度" value={average} />
                <Metric
                  width="33%"
                  label="移動平均速度"
                  value={formatSpeed((summary && movingAverageSpeedMps(summary)) ?? empty)}
                />
                <Metric
                  width="33%"
                  label="高度（GPS）"
                  value={formatMeters(session ? (fix?.altitudeM ?? null) : 0)}
                />
                <Metric
                  width="33%"
                  label="水平精度"
                  value={formatMeters(session ? (fix?.horizontalAccuracyM ?? null) : 0)}
                />
                <Metric width="33%" label="保存した点" value={`${session?.lastSeq ?? 0}`} />
              </Grid>
              {state === 'idle' && settings && <Note>{describe(settings)}</Note>}
              {last && <LastRecording detail={last} />}
            </>
          )}
        </ScrollView>
      </View>
      {expanded && (
        <View style={[styles.figures, bar]}>
          <Metric width="33%" label="走行時間" value={duration} />
          <Metric width="33%" label="走行距離" value={distance} />
          <Metric
            width="33%"
            label="現在速度（平均）"
            value={`${speed}（${average.replace(' km/h', '')}）`}
          />
        </View>
      )}
      {/* 帯の色をタブの後ろまで伸ばし、ボタンはタブの上に置く。 */}
      <View style={[styles.bar, bar, { paddingBottom: bottom + 8 }]}>
        {!expanded && (
          <View style={styles.state}>
            <StateIcon state={state} />
            <Text
              adjustsFontSizeToFit
              numberOfLines={1}
              style={[styles.stateText, { color: colors.text }]}
            >
              {labels[state]}
            </Text>
          </View>
        )}
        {health && <GpsIcon health={health} />}
        {buttons}
      </View>
    </SafeAreaView>
  );
}

const wide = (button: React.ReactElement) => <View style={styles.fill}>{button}</View>;

/** 裏での記録が途切れていないかを、その場で確かめるための値。実機での確認が済んだら外す。 */
function LastRecording({ detail: { points } }: { detail: RecordingDetail }) {
  const longest = points.reduce(
    (max, p, i) => (i === 0 ? max : Math.max(max, p.elapsedMs - points[i - 1].elapsedMs)),
    0,
  );
  return (
    <View style={styles.row}>
      <Note>{`直前の記録：${points.length} 件　`}</Note>
      <Note>{`点の間隔の最大：${(longest / 1000).toFixed(0)} 秒`}</Note>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  row: { flexDirection: 'row' },
  // ScrollView は flexGrow: 1 を持つため、中身の高さに合わせるには 0 にする。
  below: { flexGrow: 0, flexShrink: 1, maxHeight: '70%' },
  side: { width: '50%', flexGrow: 0 },
  content: { paddingHorizontal: 16, paddingVertical: 10, gap: 10 },
  expand: { position: 'absolute', right: 8, top: 8 },
  locate: { position: 'absolute', right: 8, bottom: 8 },
  card: { borderRadius: 12, padding: 12, gap: 12 },
  figures: { flexDirection: 'row', paddingHorizontal: 12, paddingTop: 6 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingTop: 8 },
  state: { width: 64, alignItems: 'center', gap: 2 },
  stateText: { fontSize: 12 },
});
