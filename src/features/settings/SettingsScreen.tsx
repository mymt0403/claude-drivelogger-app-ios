import { useCallback } from 'react';
import type { ReactNode } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { choose, confirm } from '../../common/dialogs';
import { useLive, useServices, useSettings } from '../../common/ServicesContext';
import { exportBackup, restoreBackup } from '../../common/sharing';
import type { IconName } from '../../common/icons';
import { useColors } from '../../common/theme';
import { Icon, Note, useNotice } from '../../common/ui';
import { formatBytes } from '../../domain/format';
import { meterChoices, secondChoices } from '../../domain/recordingSettings';
import type { AccuracyMode } from '../../domain/recordingSettings';
import { confirmMapNotice } from '../route/RouteMap';
import { legalDocuments } from './legalText';
import type { LegalId } from './legalText';

const accuracies: { value: AccuracyMode; label: string }[] = [
  { value: 'low', label: '低（省電力）' },
  { value: 'standard', label: '標準' },
  { value: 'high', label: '高' },
];

export function SettingsScreen({ onOpenLegal }: { onOpenLegal: (id: LegalId) => void }) {
  const services = useServices();
  const { db, exporter, version } = services;
  const colors = useColors();
  const { settings: s, save } = useSettings(db);
  const [notice, notify] = useNotice(useSafeAreaInsets().bottom);
  const load = useCallback(
    async () => ({ count: (await db.history()).length, bytes: await db.sizeBytes() }),
    [db],
  );
  const { value: storage } = useLive(db, load);
  const count = storage?.count ?? 0;

  const pick = async <T,>(
    title: string,
    choices: { value: T; label: string }[],
    apply: (v: T) => Promise<void>,
  ) => {
    const v = await choose(title, choices);
    if (v != null) await apply(v);
  };
  const deleteAll = async () => {
    const accepted = await confirm(
      'すべての記録を削除しますか？',
      `終了済みの記録 ${count}件を端末から消します。元に戻せません。\n記録中のものは消えません。`,
      'すべて削除する',
    );
    if (!accepted) return;
    try {
      await db.deleteAllFinished();
      await exporter.clear();
      notify('記録を削除しました');
    } catch {
      notify('削除できませんでした');
    }
  };

  const header = (text: string) => (
    <Text accessibilityRole="header" style={[styles.header, { color: colors.primary }]}>
      {text}
    </Text>
  );
  const row = (
    title: string,
    options: { icon?: IconName; note?: string; value?: string; onPress?: () => void; disabled?: boolean; side?: ReactNode },
  ) => (
    <Pressable
      accessible={!options.side || options.onPress != null}
      accessibilityRole={options.onPress ? 'button' : undefined}
      accessibilityState={{ disabled: options.disabled }}
      disabled={!options.onPress || options.disabled}
      onPress={options.onPress}
      style={({ pressed }) => [styles.row, { opacity: options.disabled ? 0.4 : pressed ? 0.6 : 1 }]}
    >
      {options.icon && <Icon name={options.icon} color={colors.muted} />}
      <View style={styles.fill}>
        <Text style={[styles.text, { color: colors.text }]}>{title}</Text>
        {options.note && <Note>{options.note}</Note>}
      </View>
      {options.value && <Text style={[styles.text, { color: colors.muted }]}>{options.value}</Text>}
      {options.side}
    </Pressable>
  );

  /** 時間と距離は、値を選んだ方だけを使う。使っていない方の current は null。 */
  const interval = (
    kind: string,
    other: string,
    current: number | null,
    choices: number[],
    unit: string,
    apply: (value: number) => Promise<void>,
  ) => {
    const title = `記録間隔（${kind}）`;
    const change = async (value: number) => {
      if (value === current) return;
      const accepted = await confirm(
        `${title}を ${value} ${unit}にしますか？`,
        `記録間隔は、時間と距離のどちらか一方だけを使います。変更すると${kind}の間隔で記録し、${other}の間隔は使いません。\n次に始める記録から反映します。`,
        '変更する',
      );
      if (accepted) await apply(value);
    };
    return row(title, {
      value: current == null ? '使わない' : `${current} ${unit}`,
      onPress: () =>
        void pick(
          title,
          choices.map((value) => ({ value, label: `${value} ${unit}` })),
          change,
        ),
    });
  };

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={[styles.fill, { backgroundColor: colors.background }]}>
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.content}>
        {header('記録')}
        {s && (
          <>
            {interval('時間', '距離', s.mode === 'time' ? s.seconds : null, secondChoices, '秒', (seconds) =>
              save({ mode: 'time', seconds }),
            )}
            {interval('距離', '時間', s.mode === 'distance' ? s.meters : null, meterChoices, 'm', (meters) =>
              save({ mode: 'distance', meters }),
            )}
            {row('GPS精度', {
              value: accuracies.find((a) => a.value === s.accuracy)!.label,
              onPress: () => void pick('GPS精度', accuracies, (accuracy) => save({ accuracy })),
            })}
          </>
        )}
        <Note>
          次に始める記録から反映します。間隔と精度は目標で、端末や受信状況により変わります。精度が高いほど、電池を多く使います。
        </Note>
        {row('端末の位置情報の設定を開く', {
          note: '「正確な位置情報」がオフの場合は、経路を記録できません',
          side: <Icon name="open_in_new" color={colors.muted} />,
          onPress: () => void Linking.openSettings(),
        })}
        {header('記録一覧')}
        {row('「不要区間削除済み」を表示', {
          side: (
            <Switch
              accessibilityLabel="「不要区間削除済み」を表示"
              value={s?.showExcludedMark ?? true}
              disabled={!s}
              onValueChange={(showExcludedMark) => void save({ showExcludedMark })}
            />
          ),
        })}
        {header('地図')}
        {row('Apple の地図を表示', {
          note: 'オフにすると、通信せずにルートの線だけを表示します',
          side: (
            <Switch
              accessibilityLabel="Apple の地図を表示"
              value={s?.mapNoticeAccepted ?? false}
              disabled={!s}
              onValueChange={async (on) => {
                if (!on || (await confirmMapNotice())) await save({ mapNoticeAccepted: on });
              }}
            />
          ),
        })}
        {header('データ')}
        {row('使用量', {
          note: `終了済みの記録 ${count}件`,
          value: storage ? formatBytes(storage.bytes) : '--',
        })}
        {row('バックアップを作成', {
          icon: 'backup',
          note: 'すべての記録を1つのファイルにします。共有画面の「ファイルに保存」で端末に残せます',
          disabled: count === 0,
          onPress: () => void exportBackup(services, notify),
        })}
        {row('バックアップから復元', {
          icon: 'restore',
          note: '端末にない記録だけを追加します。Android 版のバックアップも使えます',
          onPress: () => void restoreBackup(services, notify),
        })}
        {row('すべての記録を削除', { icon: 'delete_forever', disabled: count === 0, onPress: () => void deleteAll() })}
        {header('このアプリについて')}
        {row('バージョン', { value: version })}
        {(Object.keys(legalDocuments) as LegalId[]).map((id) => (
          <View key={id}>
            {row(legalDocuments[id].title, { onPress: () => onOpenLegal(id) })}
          </View>
        ))}
      </ScrollView>
      {notice}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { paddingHorizontal: 16, paddingBottom: 48 },
  header: { fontSize: 14, fontWeight: '600', paddingTop: 24, paddingBottom: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, paddingVertical: 8 },
  text: { fontSize: 16 },
});
