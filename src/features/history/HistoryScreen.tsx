import { useCallback, useEffect, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { confirm } from '../../common/dialogs';
import { useLive, useServices, useSettings } from '../../common/ServicesContext';
import { exportRecordings } from '../../common/sharing';
import { useColors } from '../../common/theme';
import { Button, Center, Icon, IconButton, useNotice } from '../../common/ui';
import { toHistoryItem } from '../../data/historyItems';
import { algoVersion } from '../../data/trackRepository';
import { formatDate, formatDateTime, formatDistance, formatShortDuration } from '../../domain/format';
import { applyQuery, isFiltered } from '../../domain/historyQuery';
import type { HistoryItem } from '../../domain/historyQuery';
import type { DateRange } from './calendar';
import { DateRangePicker } from './DateRangePicker';

const nothing: HistoryItem[] = [];

export function HistoryScreen({ onOpen }: { onOpen: (id: string) => void }) {
  const services = useServices();
  const { db, tracks, exporter } = services;
  const colors = useColors();
  const { settings } = useSettings(db);
  const [notice, notify] = useNotice(useSafeAreaInsets().bottom);
  const [origin, setOrigin] = useState('');
  const [dates, setDates] = useState<DateRange | null>(null);
  const [picking, setPicking] = useState(false);
  const [ascending, setAscending] = useState(true);
  /** null は通常表示、それ以外は選択中の記録。 */
  const [selected, setSelected] = useState<ReadonlySet<string> | null>(null);

  const load = useCallback(async () => {
    const rows = await db.history();
    return {
      items: rows.map(toHistoryItem),
      // 集計していない記録。失敗した記録を毎回やり直さないよう、変わった時だけ集計する。
      pending: rows
        .filter((h) => h.summary?.algo_version !== algoVersion)
        .map((h) => h.recording.id)
        .join(),
    };
  }, [db]);
  const { value, failed } = useLive(db, load);
  const pending = value?.pending;
  useEffect(() => {
    if (pending) void tracks.ensureSummaries().catch(() => {});
  }, [pending, tracks]);

  const all = value?.items ?? nothing;
  const query = { from: dates?.from ?? null, to: dates?.to ?? null, origin, ascending };
  const items = applyQuery(all, query);

  const toggle = (id: string) =>
    setSelected((s) => {
      const next = new Set(s);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const remove = async () => {
    const ids = [...selected!];
    try {
      // 分割した2件の片方だけを消すと、1件に戻せなくなる。
      let breaksSplit = false;
      for (const id of ids) {
        const back = await db.latestSplitOf(id);
        breaksSplit ||= back != null && !(ids.includes(back.id) && ids.includes(back.split_from_id!));
      }
      const accepted = await confirm(
        `${ids.length}件の記録を削除しますか？`,
        'ルートと集計結果も端末から消えます。元に戻せません。' +
          (breaksSplit ? '\n分割した記録の片方だけを削除すると、1件には戻せなくなります。' : ''),
        '削除する',
      );
      if (!accepted) return;
      await db.deleteRecordings(ids);
      await exporter.clear();
      setSelected(null);
    } catch {
      notify('削除できませんでした');
    }
  };

  const tile = (item: HistoryItem) => {
    const checked = selected?.has(item.id) ?? false;
    return (
      <Pressable
        accessibilityRole={selected ? 'checkbox' : 'button'}
        accessibilityState={selected ? { checked } : undefined}
        onPress={() => (selected ? toggle(item.id) : onOpen(item.id))}
        onLongPress={() => toggle(item.id)}
        style={({ pressed }) => [
          styles.tile,
          { borderColor: colors.surface, backgroundColor: pressed || checked ? colors.surface : undefined },
        ]}
      >
        {selected && (
          <Text style={{ color: colors.primary, fontSize: 22 }}>{checked ? '☑' : '☐'}</Text>
        )}
        <View style={styles.fill}>
          <Text style={{ color: colors.text, fontSize: 16 }}>
            {item.origin ?? '集計中'} → {item.destination ?? '集計中'}
          </Text>
          <Text style={{ color: colors.muted }}>
            {formatDateTime(item.startedUtcMs)} 〜{' '}
            {item.endedUtcMs == null ? '--' : formatDateTime(item.endedUtcMs)}
          </Text>
          <Text style={{ color: colors.muted }}>
            {formatDistance(item.distanceM)}・
            {item.activeMs == null ? '--' : formatShortDuration(item.activeMs)}
          </Text>
          {item.excluded && (settings?.showExcludedMark ?? true) && (
            <Text style={[styles.mark, { color: colors.text, backgroundColor: colors.recording }]}>
              不要区間削除済み
            </Text>
          )}
        </View>
      </Pressable>
    );
  };

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={[styles.fill, { backgroundColor: colors.background }]}>
      <View style={styles.header}>
        {selected && <IconButton icon="close" label="選択をやめる" onPress={() => setSelected(null)} />}
        <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
          {selected ? `${selected.size}件を選択中` : '記録一覧'}
        </Text>
        {selected ? (
          <>
            <IconButton
              icon="select_all"
              label="すべて選択"
              onPress={() => setSelected(new Set(items.map((i) => i.id)))}
            />
            <IconButton
              icon="share"
              label="記録を書き出す（CSV・GPX）"
              disabled={selected.size === 0}
              onPress={() =>
                void exportRecordings(
                  services,
                  items.filter((i) => selected.has(i.id)).map((i) => i.id),
                  notify,
                )
              }
            />
            <IconButton icon="delete" label="削除" disabled={selected.size === 0} onPress={() => void remove()} />
          </>
        ) : (
          <>
            <IconButton
              icon={ascending ? 'arrow_upward' : 'arrow_downward'}
              label={ascending ? '新しい順にする' : '古い順にする'}
              onPress={() => setAscending(!ascending)}
            />
            <IconButton
              icon="checklist"
              label="選択"
              disabled={items.length === 0}
              onPress={() => setSelected(new Set())}
            />
          </>
        )}
      </View>
      {!selected && (
        // 選択中に条件を変えると、見えない記録まで選ばれたままになるため隠す。
        <>
          <View style={[styles.search, { backgroundColor: colors.surface }]}>
            <Icon name="search" color={colors.muted} />
            <TextInput
              accessibilityLabel="出発地で検索"
              placeholder="出発地で検索"
              placeholderTextColor={colors.muted}
              clearButtonMode="while-editing"
              autoCorrect={false}
              value={origin}
              onChangeText={setOrigin}
              style={[styles.input, { color: colors.text }]}
            />
          </View>
          <View style={styles.row}>
            <Button
              icon="date_range"
              label={dates ? `${formatDate(dates.from)} 〜 ${formatDate(dates.to)}` : '日付の範囲'}
              onPress={() => setPicking(true)}
            />
            {isFiltered(query) && (
              <Button
                label="条件を消す"
                onPress={() => {
                  setOrigin('');
                  setDates(null);
                }}
              />
            )}
          </View>
        </>
      )}
      <View style={styles.fill}>
        {failed ? (
          <Center>記録を読み込めませんでした</Center>
        ) : !value ? (
          <Center>読み込んでいます</Center>
        ) : items.length === 0 ? (
          <Center>{all.length === 0 ? 'まだ記録がありません' : '条件に合う記録がありません'}</Center>
        ) : (
          <FlatList
            // 最後の記録が、重なっているタブに隠れないようにする。
            contentInsetAdjustmentBehavior="automatic"
            data={items}
            keyExtractor={(i) => i.id}
            renderItem={({ item }) => tile(item)}
            keyboardDismissMode="on-drag"
          />
        )}
        {notice}
      </View>
      {picking && (
        <DateRangePicker
          initial={dates}
          onCancel={() => setPicking(false)}
          onDone={(r) => {
            setDates(r);
            setPicking(false);
          }}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingVertical: 8 },
  title: { flex: 1, fontSize: 22, fontWeight: 'bold' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 16, paddingBottom: 8 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 16, marginBottom: 8, borderRadius: 10, paddingHorizontal: 12 },
  input: { flex: 1, minHeight: 44, fontSize: 16 },
  tile: { flexDirection: 'row', gap: 12, paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1 },
  mark: { alignSelf: 'flex-start', marginTop: 4, borderRadius: 8, overflow: 'hidden', paddingHorizontal: 8, paddingVertical: 2, fontSize: 13 },
});
