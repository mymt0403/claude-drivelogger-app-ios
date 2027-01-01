import { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useColors } from '../../common/theme';
import { Button, IconButton, Note } from '../../common/ui';
import { formatDate } from '../../domain/format';
import { pickDay, weeksOf } from './calendar';
import type { DateRange } from './calendar';

/** 開始日の範囲を、カレンダーから選ぶ。 */
export function DateRangePicker({
  initial,
  onDone,
  onCancel,
}: {
  initial: DateRange | null;
  onDone: (range: DateRange) => void;
  onCancel: () => void;
}) {
  const colors = useColors();
  const [range, setRange] = useState(initial);
  const [month, setMonth] = useState(() => {
    const d = initial?.from ?? new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const turn = (n: number) => setMonth(new Date(month.getFullYear(), month.getMonth() + n, 1));
  return (
    <Modal visible animationType="slide" onRequestClose={onCancel}>
      <SafeAreaView style={[styles.page, { backgroundColor: colors.background }]}>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
          開始日の範囲
        </Text>
        <Note>
          {range ? `${formatDate(range.from)} 〜 ${formatDate(range.to)}` : '最初の日と最後の日を押してください。'}
        </Note>
        <View style={styles.month}>
          <IconButton icon="chevron_left" label="前の月" onPress={() => turn(-1)} />
          <Text style={{ color: colors.text, fontSize: 17 }}>
            {month.getFullYear()}年{month.getMonth() + 1}月
          </Text>
          <IconButton icon="chevron_right" label="次の月" onPress={() => turn(1)} />
        </View>
        <View style={styles.week}>
          {[...'日月火水木金土'].map((d) => (
            <Text key={d} style={[styles.day, { color: colors.muted }]}>
              {d}
            </Text>
          ))}
        </View>
        {weeksOf(month.getFullYear(), month.getMonth()).map((week, w) => (
          <View key={w} style={styles.week}>
            {week.map((day, i) => {
              if (!day) return <View key={i} style={styles.cell} />;
              const selected = range != null && day >= range.from && day <= range.to;
              return (
                <Pressable
                  key={i}
                  accessibilityRole="button"
                  accessibilityLabel={formatDate(day)}
                  accessibilityState={{ selected }}
                  onPress={() => setRange(pickDay(range, day))}
                  style={[styles.cell, selected && { backgroundColor: colors.primary }]}
                >
                  <Text style={{ color: selected ? colors.onPrimary : colors.text }}>
                    {day.getDate()}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        ))}
        <View style={styles.actions}>
          <Button label="キャンセル" onPress={onCancel} />
          <Button primary label="決定" disabled={!range} onPress={() => onDone(range!)} />
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, padding: 16, gap: 12 },
  title: { fontSize: 20, fontWeight: '600', paddingHorizontal: 16 },
  month: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  week: { flexDirection: 'row' },
  day: { flex: 1, textAlign: 'center' },
  cell: { flex: 1, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 8 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 12 },
});
