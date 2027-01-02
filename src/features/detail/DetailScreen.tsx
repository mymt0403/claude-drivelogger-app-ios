import { useCallback, useEffect, useRef, useState } from 'react';
import { Modal, ScrollView, StyleSheet, View } from 'react-native';
import type { ScrollViewInstance } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { confirm, confirmLocationNotice } from '../../common/dialogs';
import { useServices, useSettings } from '../../common/ServicesContext';
import { exportRecordings } from '../../common/sharing';
import { useColors } from '../../common/theme';
import { Button, Center, Fold, Grid, IconButton, Metric, useNotice } from '../../common/ui';
import { useLandscape } from '../../common/useLandscape';
import type { RecordingRow } from '../../data/appDatabase';
import type { RecordingDetail } from '../../data/trackRepository';
import { formatDateTime, formatDistance, formatDuration, formatSpeed } from '../../domain/format';
import { placeLabel } from '../../domain/historyQuery';
import type { ExcludedSection } from '../../domain/models';
import { averageSpeedMps, movingAverageSpeedMps } from '../../domain/trackAnalyzer';
import { confirmMapNotice, RouteMap } from '../route/RouteMap';
import { SpeedLegend } from '../route/RouteSketch';
import { SectionEdit, SplitPick } from './EditScreens';
import { TrackChart } from './TrackChart';

interface Props {
  id: string;
  /** 記録を削除して、開くものがなくなった。 */
  onClose: () => void;
  /** 分割を戻して残った、別の記録を開く。 */
  onOpen: (id: string) => void;
}

export function DetailScreen({ id, onClose, onOpen }: Props) {
  const services = useServices();
  const { db, tracks, exporter, recorder } = services;
  const colors = useColors();
  const { settings, save } = useSettings(db);
  const [notice, notify] = useNotice();
  const landscape = useLandscape();
  /** undefined は読み込み中、null は記録がない。 */
  const [detail, setDetail] = useState<RecordingDetail | null | undefined>();
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState<'exclude' | 'split' | null>(null);
  /** ルートに現在地を重ねる。位置情報を使うため、画面を開くたびにオフから始める。 */
  const [locating, setLocating] = useState(false);
  const scroll = useRef<ScrollViewInstance>(null);
  const chartTop = useRef(0);

  // 記録中は毎秒DBが変わるため、変更の通知では読み直さず、操作の後だけ読み直す。
  const reload = useCallback(
    () => tracks.detail(id).then(setDetail, () => setFailed(true)),
    [id, tracks],
  );
  useEffect(() => {
    void reload();
  }, [reload]);

  if (failed) return <Center>記録を読み込めませんでした</Center>;
  if (detail === undefined) return <Center>読み込んでいます</Center>;
  if (detail === null) return <Center>記録が見つかりません</Center>;

  const run = async (action: () => Promise<string | null>) => {
    try {
      const message = await action();
      if (message == null) return;
      await reload();
      notify(message);
    } catch {
      notify('変更できませんでした。元のまま残っています');
    }
  };
  const exclude = (section: ExcludedSection) => {
    setEditing(null);
    return run(async () => {
      await tracks.exclude(id, section);
      return '区間を削除しました';
    });
  };
  const split = (seq: number) => {
    setEditing(null);
    return run(async () => {
      await tracks.split(id, seq);
      return '分割しました。2件目は一覧にあります';
    });
  };
  const undo = async () => {
    const start = detail.edits.findLast((e) => !e.reverted)?.kind === 'start';
    const accepted = await confirm(
      '直前の編集を取り消しますか？',
      start
        ? '開始地点が、最後に変更する前の位置に戻ります。'
        : '最後に削除した区間が、ルートと集計に戻ります。',
      'はい',
      '閉じる',
    );
    if (!accepted) return;
    await run(async () => {
      await tracks.undo(id);
      return start ? '開始地点の変更を取り消しました' : '区間の削除を取り消しました';
    });
  };
  const join = async (back: RecordingRow) => {
    const accepted = await confirm(
      '分割を元に戻しますか？',
      `分割した2件を1件にまとめ、${formatDateTime(back.started_utc_ms)} からの記録は一覧から消えます。` +
        '分割した後に削除した区間は、削除したままです。',
      'はい',
      '閉じる',
    );
    if (!accepted) return;
    await run(async () => {
      const kept = await tracks.join(back);
      if (kept != null && kept !== id) {
        onOpen(kept);
        return null;
      }
      return kept == null ? '元に戻せませんでした' : '分割を元に戻しました';
    });
  };
  const remove = async () => {
    const accepted = await confirm(
      'この記録を削除しますか？',
      'ルートと集計結果も端末から消えます。元に戻せません。' +
        (detail.split ? '\n分割したもう片方の記録は残りますが、1件には戻せなくなります。' : ''),
      '削除する',
    );
    if (!accepted) return;
    await run(async () => {
      await db.deleteRecordings([id]);
      await exporter.clear();
      onClose();
      return null;
    });
  };

  /** 通ってきた道で帰れるよう、現在地を示す。現在地は Apple の地図の機能で出す。 */
  const toggleLocation = async () => {
    if (locating) return setLocating(false);
    if (!settings) return;
    if (!settings.mapNoticeAccepted) {
      if (!(await confirmMapNotice())) return;
      await save({ mapNoticeAccepted: true });
    }
    if (!settings.locationNoticeAccepted) {
      if (!(await confirmLocationNotice())) return;
      await save({ locationNoticeAccepted: true });
    }
    const status = await recorder.requestPermission();
    if (status.permission !== 'granted') {
      notify('位置情報の使用が許可されていません。端末の設定から許可してください');
      return;
    }
    setLocating(true);
    if (!status.servicesEnabled) notify('端末の位置情報がオフです');
    else if (!status.precise) notify('「正確な位置情報」がオフのため、おおよその位置を示します');
  };

  const { track, summary: s, recording: r, stretches, marks } = detail;
  const points = track.segments.flat();
  const altitudes = points
    .filter((p) => p.altitudeM != null && (p.verticalAccuracyM ?? 0) <= 30)
    .map((p) => p.altitudeM!);
  const range = altitudes.reduce(
    ([low, high], a) => [Math.min(low, a), Math.max(high, a)],
    [Infinity, -Infinity],
  );
  const date = (utcMs: number | null) => (utcMs == null ? '--' : formatDateTime(utcMs));
  const places: [string, string][] = [
    ['開始', date(detail.startedUtcMs)],
    ['終了', date(detail.endedUtcMs)],
    ['出発地', placeLabel(s.origin_name, s.origin_lat, s.origin_lon)],
    ['到着地点', placeLabel(s.destination_name, s.destination_lat, s.destination_lon)],
  ];
  if (track.startOffsetMs > 0) places.push(['変更前の開始', date(r.started_utc_ms)]);
  if (track.endOffsetMs != null) places.push(['変更前の終了', date(r.ended_utc_ms)]);
  if (r.detected_utc_ms != null) places.push(['車での移動の検知', date(r.detected_utc_ms)]);
  if (r.operated_utc_ms != null) places.push(['記録開始の操作', date(r.operated_utc_ms)]);

  const showMarks = settings?.showTimeMarks ?? true;
  const speedColors = settings?.showSpeedColors ?? false;
  /** 地図に重ならないよう、地図の上に置く操作の帯。横向きでは値の上に置く。 */
  const toolbar = (
    <View style={[styles.toolbar, landscape && styles.compact, { backgroundColor: colors.surface }]}>
      <IconButton
        icon="schedule"
        label="15分ごとの表示"
        selected={marks.length > 0 && showMarks}
        // 15分に満たない記録には、切り替える対象がない。
        disabled={marks.length === 0}
        onPress={() => void save({ showTimeMarks: !showMarks })}
      />
      <IconButton
        icon="palette"
        label="速度による色分け"
        selected={speedColors}
        onPress={() => void save({ showSpeedColors: !speedColors })}
      />
      <IconButton
        icon="my_location"
        label="現在地の表示"
        selected={locating}
        disabled={stretches.length === 0}
        onPress={() => void toggleLocation()}
      />
      <IconButton
        icon="call_split"
        label="記録を分割"
        // 2件とも、線になる長さが要る。
        disabled={points.length < 3}
        onPress={() => setEditing('split')}
      />
      <IconButton
        icon="share"
        label="記録を書き出す（CSV・GPX）"
        onPress={() => void exportRecordings(services, [id], notify)}
      />
      <IconButton icon="delete" label="この記録を削除" onPress={() => void remove()} />
      <IconButton
        icon="show_chart"
        label="グラフへ移動"
        onPress={() => scroll.current?.scrollTo({ y: chartTop.current })}
      />
    </View>
  );
  return (
    <SafeAreaView
      edges={['bottom', 'left', 'right']}
      style={[styles.page, { backgroundColor: colors.background }]}
    >
      {!landscape && toolbar}
      <View style={[styles.page, landscape && styles.row]}>
        <View style={landscape ? styles.page : styles.route}>
          <RouteMap
            stretches={stretches}
            marks={showMarks ? marks : undefined}
            speedColors={speedColors}
            // 編集の画面を開いている間は、裏で再生を続けない。
            playback={editing ? undefined : track}
            showsCurrent={locating}
          />
          {notice}
        </View>
        <View testID="values" style={landscape ? styles.page : styles.values}>
          {landscape && toolbar}
          <ScrollView ref={scroll} style={styles.page} contentContainerStyle={styles.content}>
            {speedColors && <SpeedLegend showUnknown={stretches.some((x) => x.band == null)} />}
            <Grid>
              <Metric large label="走行距離" value={formatDistance(track.distanceM)} />
              <Metric large label="走行時間" value={formatDuration(track.activeMs)} />
              <Metric width="33%" label="平均速度" value={formatSpeed(averageSpeedMps(track))} />
              <Metric width="33%" label="移動平均速度" value={formatSpeed(movingAverageSpeedMps(track))} />
              {altitudes.length > 0 && (
                <Metric
                  width="33%"
                  label="高度（GPS）"
                  value={`${Math.round(range[0])}〜${Math.round(range[1])} m`}
                />
              )}
            </Grid>
            <Grid>
              {places.map(([label, value]) => (
                <Metric key={label} wrap label={label} value={value} />
              ))}
            </Grid>
            {altitudes.length > 0 && r.altitude_datum === 'ellipsoid' && (
              <Fold title="高度の値について">
                高度は補正していないGPSの値です。海抜より数十m高く表示される場合があります。
              </Fold>
            )}
            <View
              onLayout={(e) => {
                chartTop.current = e.nativeEvent.layout.y;
              }}
            >
              <TrackChart track={track} />
            </View>
            <Button
              icon="content_cut"
              label="不要な区間を削除"
              disabled={!track.segments.some((x) => x.length > 1)}
              onPress={() => setEditing('exclude')}
            />
            {detail.canUndo && <Button icon="undo" label="直前の編集を取り消す" onPress={() => void undo()} />}
            {detail.split && (
              <Button icon="merge" label="分割を元に戻す" onPress={() => void join(detail.split!)} />
            )}
          </ScrollView>
        </View>
      </View>
      <Modal
        visible={editing != null}
        animationType="slide"
        supportedOrientations={['portrait', 'landscape']}
        onRequestClose={() => setEditing(null)}
      >
        {editing === 'exclude' && (
          <SectionEdit detail={detail} onDone={exclude} onCancel={() => setEditing(null)} />
        )}
        {editing === 'split' && (
          <SplitPick detail={detail} onDone={split} onCancel={() => setEditing(null)} />
        )}
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  row: { flexDirection: 'row' },
  toolbar: { flexDirection: 'row', justifyContent: 'space-evenly', padding: 6 },
  compact: { padding: 2 },
  route: { flex: 5 },
  values: { flex: 6 },
  content: { padding: 16, gap: 16 },
});
