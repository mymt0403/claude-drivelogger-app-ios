import { useCallback, useEffect, useState } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, Text, View } from 'react-native';
import type { ReactNode } from 'react';
import Svg, { Path } from 'react-native-svg';

import { SegmentedControl } from '../../modules/segmented-control';
import { icons } from './icons';
import type { IconName } from './icons';
import { useColors } from './theme';

export function Icon({ name, color, size = 24 }: { name: IconName; color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" accessible={false}>
      <Path d={icons[name]} fill={color} />
    </Svg>
  );
}

interface IconButtonProps {
  icon: IconName;
  /** 印だけでは読み上げられないため、必ず付ける。 */
  label: string;
  onPress: () => void;
  disabled?: boolean;
  /** 切り替えボタンの、オン・オフ。渡さなければ、押すだけのボタンになる。 */
  selected?: boolean;
  /** 地図の上に置く時の、丸い地。 */
  raised?: boolean;
  /** 読み上げで伝える、今の値。 */
  value?: string;
}

/** 印だけのボタン。 */
export function IconButton({ icon, label, onPress, disabled, selected, raised, value }: IconButtonProps) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled, selected }}
      accessibilityValue={value ? { text: value } : undefined}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.iconButton,
        {
          backgroundColor: selected
            ? colors.primary
            : selected === false || raised
              ? colors.recording
              : undefined,
          opacity: disabled ? 0.35 : pressed ? 0.6 : 1,
        },
      ]}
    >
      <Icon name={icon} color={selected ? colors.onPrimary : colors.primary} />
    </Pressable>
  );
}

interface ButtonProps {
  label: string;
  /** 文字の左に添える印。 */
  icon?: IconName;
  onPress: () => void;
  primary?: boolean;
  disabled?: boolean;
  /** 短い文字だけでは分からない時の、読み上げ用の名前。 */
  hint?: string;
}

export function Button({ label, icon, onPress, primary, disabled, hint }: ButtonProps) {
  const colors = useColors();
  const color = primary ? colors.onPrimary : colors.primary;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={hint ?? label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor: primary ? colors.primary : 'transparent',
          borderColor: colors.primary,
          opacity: disabled ? 0.35 : pressed ? 0.6 : 1,
        },
      ]}
    >
      {icon && <Icon name={icon} color={color} size={20} />}
      <Text style={[styles.buttonText, { color }]}>{label}</Text>
    </Pressable>
  );
}

/** 横に並べて1つを選ぶ、iOS 標準の切り替え。 */
export function Segmented<T extends string>({
  choices,
  value,
  onChange,
  testID,
}: {
  choices: readonly { label: string; value: T }[];
  value: T;
  onChange: (v: T) => void;
  testID: string;
}) {
  return (
    <SegmentedControl
      testID={testID}
      style={styles.segmented}
      labels={choices.map((c) => c.label)}
      selectedIndex={choices.findIndex((c) => c.value === value)}
      onChoose={(e) => onChange(choices[e.nativeEvent.index].value)}
    />
  );
}

/** 見出しの下に値を置いた欄。 */
export function Metric({
  label,
  value,
  width = '50%',
  large,
  size = large ? 32 : 17,
  wrap,
}: {
  label: string;
  value: string;
  width?: '50%' | '33%';
  large?: boolean;
  /** 値の文字の大きさ。欄に入らない時は縮む。 */
  size?: number;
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
          { color: colors.text, fontSize: wrap ? 15 : size },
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

/** 見出しを押すと開く説明。ふだんは閉じておく。 */
export function Fold({ title, children }: { title: string; children: ReactNode }) {
  const colors = useColors();
  const [open, setOpen] = useState(false);
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={title}
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(!open)}
        style={({ pressed }) => [styles.fold, { opacity: pressed ? 0.6 : 1 }]}
      >
        <Note>{title}</Note>
        <Icon name={open ? 'expand_less' : 'expand_more'} color={colors.muted} size={20} />
      </Pressable>
      {open && <Note>{children}</Note>}
    </View>
  );
}

export function Center({ children }: { children: ReactNode }) {
  return (
    <View style={styles.center}>
      <Text style={{ color: useColors().muted, textAlign: 'center' }}>{children}</Text>
    </View>
  );
}

/** 操作の結果を、少しの間だけ出す。bottom は、下に重なるタブなどの高さ。 */
export function useNotice(bottom = 0) {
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
    <View pointerEvents="none" style={[styles.notice, { bottom: bottom + 12, backgroundColor: colors.text }]}>
      <Text style={{ color: colors.background }}>{notice.text}</Text>
    </View>
  );
  return [element, notify] as const;
}

const styles = StyleSheet.create({
  segmented: { height: 36 },
  button: {
    minHeight: 44,
    borderRadius: 22,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 6,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  buttonText: { flexShrink: 1, fontSize: 15, fontWeight: '600' },
  iconButton: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 10 },
  small: { fontSize: 13 },
  fold: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 44 },
  tabular: { fontVariant: ['tabular-nums'] },
  bold: { fontWeight: 'bold' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  notice: { position: 'absolute', left: 12, right: 12, borderRadius: 8, padding: 12 },
});
