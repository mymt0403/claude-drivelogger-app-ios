import { useCallback, useEffect, useState } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, Text, View } from 'react-native';
import type { ReactNode } from 'react';

import { useColors } from './theme';

interface ButtonProps {
  label: string;
  onPress: () => void;
  primary?: boolean;
  disabled?: boolean;
  /** 短い文字だけでは分からない時の、読み上げ用の名前。 */
  hint?: string;
  /** 切り替えボタンの、オン・オフ。 */
  selected?: boolean;
}

export function Button({ label, onPress, primary, disabled, hint, selected }: ButtonProps) {
  const colors = useColors();
  const filled = primary || selected;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={hint ?? label}
      accessibilityState={{ disabled, selected }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor: filled ? colors.primary : 'transparent',
          borderColor: colors.primary,
          opacity: disabled ? 0.35 : pressed ? 0.6 : 1,
        },
      ]}
    >
      <Text style={[styles.buttonText, { color: filled ? colors.onPrimary : colors.primary }]}>
        {label}
      </Text>
    </Pressable>
  );
}

/** 横に並べて1つを選ぶ。 */
export function Segmented<T extends string>({
  choices,
  value,
  onChange,
}: {
  choices: readonly { label: string; value: T }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <View style={styles.row}>
      {choices.map((c) => (
        <View key={c.value} style={styles.fill}>
          <Button label={c.label} selected={c.value === value} onPress={() => onChange(c.value)} />
        </View>
      ))}
    </View>
  );
}

/** 見出しの下に値を置いた欄。 */
export function Metric({
  label,
  value,
  width = '50%',
  large,
  wrap,
}: {
  label: string;
  value: string;
  width?: '50%' | '33%';
  large?: boolean;
  /** 地名のような長い値を、縮めずに折り返す。 */
  wrap?: boolean;
}) {
  const colors = useColors();
  return (
    <View accessible style={{ width, paddingRight: 8 }}>
      <Text style={[styles.small, { color: colors.muted }]}>{label}</Text>
      <Text
        adjustsFontSizeToFit={!wrap}
        numberOfLines={wrap ? undefined : 1}
        style={[
          styles.tabular,
          { color: colors.text, fontSize: large ? 32 : wrap ? 15 : 17 },
          large && styles.bold,
        ]}
      >
        {value}
      </Text>
    </View>
  );
}

export const Grid = ({ children }: { children: ReactNode }) => (
  <View style={styles.grid}>{children}</View>
);

export function Note({ children }: { children: ReactNode }) {
  return <Text style={[styles.small, { color: useColors().muted }]}>{children}</Text>;
}

export function Center({ children }: { children: ReactNode }) {
  return (
    <View style={styles.center}>
      <Text style={{ color: useColors().muted, textAlign: 'center' }}>{children}</Text>
    </View>
  );
}

/** 操作の結果を、少しの間だけ出す。 */
export function useNotice() {
  const colors = useColors();
  const [notice, setNotice] = useState<{ text: string } | null>(null);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(timer);
  }, [notice]);
  const notify = useCallback((text: string) => {
    setNotice({ text });
    AccessibilityInfo.announceForAccessibility(text);
  }, []);
  const element = notice && (
    <View pointerEvents="none" style={[styles.notice, { backgroundColor: colors.text }]}>
      <Text style={{ color: colors.background }}>{notice.text}</Text>
    </View>
  );
  return [element, notify] as const;
}

const styles = StyleSheet.create({
  button: {
    minHeight: 44,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  buttonText: { fontSize: 15, fontWeight: '600' },
  row: { flexDirection: 'row', gap: 8 },
  fill: { flex: 1 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 10 },
  small: { fontSize: 13 },
  tabular: { fontVariant: ['tabular-nums'] },
  bold: { fontWeight: 'bold' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  notice: { position: 'absolute', left: 12, right: 12, bottom: 12, borderRadius: 8, padding: 12 },
});
