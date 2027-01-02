import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { SegmentedControlProps } from '../../modules/segmented-control';
import { useColors } from '../common/theme';

/** Expo Go で使う、標準の切り替えの代わり。見た目は本物と少し違う。 */
export function PreviewSegmentedControl({ labels, selectedIndex, onChoose, style, ...rest }: SegmentedControlProps) {
  const colors = useColors();
  return (
    <View {...rest} style={[styles.bar, { backgroundColor: colors.surface }, style]}>
      {labels.map((label, index) => (
        <Pressable
          key={label}
          accessibilityRole="button"
          accessibilityState={{ selected: index === selectedIndex }}
          onPress={() => onChoose({ nativeEvent: { index } })}
          style={[styles.part, index === selectedIndex && { backgroundColor: colors.background }]}
        >
          <Text style={{ color: colors.text }}>{label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', borderRadius: 18, padding: 2 },
  part: { flex: 1, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
});
