import { Alert, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { locationNotice } from '../../app/notices';
import type { Services } from '../../app/services';
import { useColors } from '../../app/theme';
import type { RecordingDetail } from '../../data/trackRepository';
import { formatDateTime, formatDistance, formatDuration, formatMeters, formatSpeed } from '../../domain/format';
import { healthOf, healthText, needsAction } from '../../domain/recorderHealth';
import { averageSpeedMps } from '../../domain/trackAnalyzer';
import { useRecorder } from './useRecorder';

const confirm = (title: string, message: string, action: string) =>
  new Promise<boolean>((resolve) =>
    Alert.alert(title, message, [
      { text: 'キャンセル', style: 'cancel', onPress: () => resolve(false) },
      { text: action, onPress: () => resolve(true) },
    ]),
  );

const labels = {
  loading: '準備中',
  idle: '未記録',
  recording: '記録中',
  paused: '一時停止中',
  interrupted: '中断',
};

/** 最小の記録画面。実機で裏での記録を確かめるためのもので、地図は手順4で加える。 */
export function RecordingScreen({ services }: { services: Services }) {
  const colors = useColors();
  const r = useRecorder(services);
  const { state, status, session, summary, last } = r.view;
  const health = state === 'recording' && status && session ? healthOf(status, session) : null;

  const start = async () => {
    if (!(await r.noticeAccepted())) {
      if (!(await confirm('位置情報の利用について', locationNotice, '同意して続ける'))) return;
      await r.acceptNotice();
    }
    await r.start();
  };
  const finish = async () => {
    if (await confirm('記録を終了しますか？', '終了した記録は再開できません。', '終了する')) {
      await r.finish();
    }
  };

  const button = (label: string, onPress: () => void, primary = true) => (
    <Pressable
      key={label}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor: primary ? colors.primary : 'transparent',
          borderColor: colors.primary,
          opacity: pressed ? 0.6 : 1,
        },
      ]}
    >
      <Text style={[styles.buttonText, { color: primary ? colors.onPrimary : colors.primary }]}>
        {label}
      </Text>
    </Pressable>
  );
  const metric = (label: string, value: string, large = false) => (
    <View key={label} accessible style={styles.metric}>
      <Text style={{ color: colors.muted }}>{label}</Text>
      <Text
        adjustsFontSizeToFit
        numberOfLines={1}
        style={[large ? styles.large : styles.value, { color: colors.text }]}
      >
        {value}
      </Text>
    </View>
  );

  const fix = session?.latestFix;
  return (
    <SafeAreaView style={[styles.page, { backgroundColor: colors.background }]}>
      <ScrollView contentContainerStyle={styles.content}>
        {r.error != null && (
          <View style={[styles.card, { backgroundColor: colors.surface }]}>
            <Text style={{ color: colors.error }}>{r.error}</Text>
            {button('設定を開く', () => void Linking.openSettings(), false)}
          </View>
        )}
        {state === 'interrupted' && (
          <Text style={{ color: colors.error }}>
            記録が中断しています。保存済みのデータは残っています。再開するか、終了してください。
          </Text>
        )}
        {health && (
          <Text style={{ color: needsAction(health) ? colors.error : colors.muted }}>
            {healthText[health]}
          </Text>
        )}
        {session && (
          <View style={styles.grid}>
            {metric('走行距離', formatDistance(summary?.distanceM ?? null), true)}
            {metric('走行時間', summary ? formatDuration(summary.activeMs) : '--', true)}
            {metric('現在速度', formatSpeed(fix?.speedMps ?? null))}
            {metric('平均速度', formatSpeed(summary && averageSpeedMps(summary)))}
            {metric('高度', formatMeters(fix?.altitudeM ?? null))}
            {metric('位置の精度', formatMeters(fix?.horizontalAccuracyM ?? null))}
          </View>
        )}
        {last && (
          <LastRecording
            detail={last}
            metric={metric}
            share={button(
              'GPXを共有',
              () =>
                void r.act(async () => {
                  const [path] = await services.exporter.writeGpx([last.recording.id]);
                  await services.share(path);
                }),
              false,
            )}
          />
        )}
      </ScrollView>
      <View
        style={[
          styles.bar,
          { backgroundColor: state === 'recording' ? colors.recording : colors.surface },
        ]}
      >
        <Text style={{ color: colors.text }}>{labels[state]}</Text>
        {state === 'idle' && button('記録を開始', () => void start())}
        {state === 'recording' && button('一時停止', () => void r.pause())}
        {(state === 'paused' || state === 'interrupted') && button('再開', () => void r.resume())}
        {session && button('終了', () => void finish(), false)}
      </View>
    </SafeAreaView>
  );
}

/** 裏での記録が途切れていないかを、その場で確かめられる値を出す。 */
function LastRecording({
  detail,
  metric,
  share,
}: {
  detail: RecordingDetail;
  metric: (label: string, value: string) => React.ReactElement;
  share: React.ReactElement;
}) {
  const colors = useColors();
  const { points, track, startedUtcMs } = detail;
  const longest = points.reduce(
    (max, p, i) => (i === 0 ? max : Math.max(max, p.elapsedMs - points[i - 1].elapsedMs)),
    0,
  );
  return (
    <View style={[styles.card, { backgroundColor: colors.surface }]}>
      <Text style={{ color: colors.text }}>直前の記録 {formatDateTime(startedUtcMs)}</Text>
      <View style={styles.grid}>
        {metric('走行距離', formatDistance(track.distanceM))}
        {metric('走行時間', formatDuration(track.activeMs))}
        {metric('保存した点', `${points.length} 件`)}
        {metric('点の間隔の最大', `${(longest / 1000).toFixed(0)} 秒`)}
      </View>
      {share}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  content: { padding: 16, gap: 12, flexGrow: 1 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 12 },
  metric: { width: '50%', paddingRight: 8 },
  large: { fontSize: 36, fontWeight: 'bold', fontVariant: ['tabular-nums'] },
  value: { fontSize: 20, fontVariant: ['tabular-nums'] },
  card: { borderRadius: 12, padding: 12, gap: 12 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12 },
  button: {
    flex: 1,
    minHeight: 48,
    borderRadius: 24,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  buttonText: { fontSize: 16, fontWeight: '600' },
});
