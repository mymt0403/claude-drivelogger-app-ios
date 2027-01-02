import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { choose, confirm } from '../../common/dialogs';
import { useColors } from '../../common/theme';
import { Button, IconButton, Note } from '../../common/ui';
import { useLandscape } from '../../common/useLandscape';
import type { RecordingDetail } from '../../data/trackRepository';
import { formatClock, formatDuration } from '../../domain/format';
import { clamp } from '../../domain/models';
import type { ExcludedSection, TrackPoint } from '../../domain/models';
import { stepByTime } from '../../domain/timeStep';
import { activeAt } from '../../domain/trackAnalyzer';
import { RouteMap } from '../route/RouteMap';
import { PointSlider } from './PointSlider';

interface Props<T> {
  detail: RecordingDetail;
  onDone: (value: T) => void;
  onCancel: () => void;
}

const stepChoices = [1, 5, 10, 30, 60, 300].map((value) => ({
  value,
  label: value < 300 ? `${value}秒` : `${value / 60}分`,
}));

function Frame({
  title,
  detail,
  highlight,
  onCancel,
  children,
}: {
  title: string;
  detail: RecordingDetail;
  highlight: TrackPoint[][];
  onCancel: () => void;
  children: ReactNode;
}) {
  const colors = useColors();
  const landscape = useLandscape();
  return (
    <SafeAreaView style={[styles.page, { backgroundColor: colors.background }]}>
      <View style={styles.header}>
        <IconButton icon="close" label="キャンセル" onPress={onCancel} />
        <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
          {title}
        </Text>
      </View>
      <View style={[styles.page, landscape && styles.sides]}>
        <View style={styles.page}>
          <RouteMap stretches={detail.stretches} highlight={highlight} />
        </View>
        {landscape ? (
          // 高さが足りない端末では、操作の側だけを送れるようにする。
          <ScrollView style={styles.page} contentContainerStyle={styles.panel}>
            {children}
          </ScrollView>
        ) : (
          <View style={styles.panel}>{children}</View>
        )}
      </View>
    </SafeAreaView>
  );
}

function Stepper({
  label,
  value,
  onMove,
}: {
  label: string;
  value: string;
  onMove: (direction: 1 | -1) => void;
}) {
  const colors = useColors();
  return (
    <View style={styles.stepper}>
      <Text style={{ color: colors.text, fontVariant: ['tabular-nums'] }}>
        {label} {value}
      </Text>
      <View style={styles.row}>
        <IconButton icon="chevron_left" label={`${label}を前へ`} onPress={() => onMove(-1)} />
        <IconButton icon="chevron_right" label={`${label}を後へ`} onPress={() => onMove(1)} />
      </View>
    </View>
  );
}

function StepPicker({ seconds, onChange }: { seconds: number; onChange: (v: number) => void }) {
  const label = stepChoices.find((c) => c.value === seconds)!.label;
  return (
    <Button
      label={`矢印で動かす幅：${label}`}
      onPress={async () => {
        const picked = await choose('矢印で動かす幅', stepChoices);
        if (picked) onChange(picked);
      }}
    />
  );
}

/** 連番が条件に合う点だけを、線の切れ目を保って取り出す。 */
const slice = (detail: RecordingDetail, keep: (seq: number) => boolean) =>
  detail.track.segments
    .map((s) => s.filter((p) => keep(p.seq)))
    .filter((s) => s.length > 0);

/** 削除する区間を選ぶ。 */
export function SectionEdit({ detail, onDone, onCancel }: Props<ExcludedSection>) {
  const { track, recording } = detail;
  const points = useMemo(() => track.segments.flat(), [track]);
  // 画面に出す時刻と同じ、走行時間を基準に動かす。
  const times = useMemo(() => points.map((p) => activeAt(track, p.elapsedMs)), [points, track]);
  const end = points.length - 1;
  const [[from, to], setRange] = useState([0, Math.ceil(end / 10)]);
  const [step, setStep] = useState(10);
  const highlight = useMemo(
    () => slice(detail, (seq) => seq >= points[from].seq && seq <= points[to].seq),
    [detail, points, from, to],
  );

  /** 始点と終点は入れ替わらず、隣の点で止まる。 */
  const place = (index: number, value: number) =>
    setRange(([a, b]) => (index === 0 ? [Math.min(value, b - 1), b] : [a, Math.max(value, a + 1)]));
  const time = (i: number) => formatDuration(times[i]);

  const submit = async () => {
    const first = from === 0;
    const last = to === end;
    let note = '';
    if (first !== last) {
      const edge = points[first ? to + 1 : from - 1];
      const at = formatClock(recording.started_utc_ms + edge.elapsedMs);
      note = `\n${first ? '開始' : '終了'}日時は ${at} に変わります。`;
    }
    const accepted = await confirm(
      '選んだ区間を削除しますか？',
      `${time(from)} 〜 ${time(to)} の区間を、距離・時間・ルートから除きます。後から取り消せます。${note}`,
      '削除する',
    );
    if (accepted) onDone({ fromSeq: points[from].seq, toSeq: points[to].seq });
  };

  return (
    <Frame title="削除する区間を選ぶ" detail={detail} highlight={highlight} onCancel={onCancel}>
      <Note>紫色の部分を削除します。時刻は出発からの走行時間です。</Note>
      <PointSlider min={0} max={end} values={[from, to]} onChange={place} />
      <View style={styles.row}>
        <Stepper label="始点" value={time(from)} onMove={(d) => place(0, stepByTime(times, from, d * step * 1000))} />
        <Stepper label="終点" value={time(to)} onMove={(d) => place(1, stepByTime(times, to, d * step * 1000))} />
      </View>
      <StepPicker seconds={step} onChange={setStep} />
      <Button primary icon="content_cut" label="この区間を削除" onPress={() => void submit()} />
    </Frame>
  );
}

/** 分割する地点を、取得済みの点から選ぶ。有効な点が3つ以上あること。 */
export function SplitPick({ detail, onDone, onCancel }: Props<number>) {
  const points = useMemo(() => detail.track.segments.flat(), [detail]);
  const times = useMemo(() => points.map((p) => p.elapsedMs), [points]);
  // 1点だけの記録にならないよう、最初と最後の点は選べない。
  const min = 1;
  const max = points.length - 2;
  const [index, setIndex] = useState(clamp(Math.trunc(points.length / 2), min, max));
  const [step, setStep] = useState(10);
  const highlight = useMemo(
    () => slice(detail, (seq) => seq <= points[index].seq),
    [detail, points, index],
  );
  const select = (i: number) => setIndex(clamp(i, min, max));
  const time = formatClock(detail.recording.started_utc_ms + points[index].elapsedMs);

  const submit = async () => {
    const accepted = await confirm(
      '記録を2件に分割しますか？',
      `${time} の地点で2件の記録に分け、距離・時間・平均速度をそれぞれ計算し直します。後から記録の詳細画面で元に戻せます。`,
      '分割する',
    );
    if (accepted) onDone(points[index].seq);
  };

  return (
    <Frame title="分割する地点を選ぶ" detail={detail} highlight={highlight} onCancel={onCancel}>
      <Note>紫色の部分が1件目、残りが2件目になります。GPSの点がない時間帯は選べません。</Note>
      <PointSlider min={min} max={max} values={[index]} onChange={(_, v) => select(v)} />
      <View style={styles.row}>
        <Stepper label="分割" value={time} onMove={(d) => select(stepByTime(times, index, d * step * 1000))} />
      </View>
      <StepPicker seconds={step} onChange={setStep} />
      <Button primary icon="call_split" label="この地点で分割する" onPress={() => void submit()} />
    </Frame>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  sides: { flexDirection: 'row' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 8 },
  title: { fontSize: 17, fontWeight: '600', flexShrink: 1 },
  panel: { padding: 16, gap: 8 },
  row: { flexDirection: 'row', gap: 8 },
  stepper: { flex: 1, alignItems: 'center', gap: 4 },
});
