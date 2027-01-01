import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { GestureResponderEvent } from 'react-native';

import { useColors } from '../../common/theme';
import { clamp } from '../../domain/models';

const radius = 14;

/**
 * 整数の位置を選ぶつまみ。values が2つなら範囲になり、触れた所に近い方を動かす。
 * 読み上げでは使わず、隣にある前後のボタンで操作する。
 */
export function PointSlider({
  min,
  max,
  values,
  onChange,
}: {
  min: number;
  max: number;
  values: readonly number[];
  onChange: (index: number, value: number) => void;
}) {
  const colors = useColors();
  const [width, setWidth] = useState(0);
  const active = useRef(0);
  const span = Math.max(1, max - min);
  const length = Math.max(1, width - radius * 2);
  const at = (value: number) => radius + ((value - min) / span) * length;
  const move = (e: GestureResponderEvent) => {
    const value = Math.round(min + ((e.nativeEvent.locationX - radius) / length) * span);
    onChange(active.current, clamp(value, min, max));
  };
  const begin = (e: GestureResponderEvent) => {
    const x = e.nativeEvent.locationX;
    const distance = values.map((v) => Math.abs(at(v) - x));
    // 2つが重なっている時は、触れた側へ動かせる方を選ぶ。
    const [a, b] = distance;
    active.current = b == null || a < b || (a === b && x < at(values[0])) ? 0 : 1;
    move(e);
  };
  const from = values.length > 1 ? at(values[0]) : radius;
  return (
    <View
      testID="slider"
      accessibilityElementsHidden
      style={styles.track}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      onStartShouldSetResponder={() => max > min}
      onResponderTerminationRequest={() => false}
      onResponderGrant={begin}
      onResponderMove={move}
    >
      <View pointerEvents="none" style={[styles.line, { left: radius, width: length, backgroundColor: colors.muted }]} />
      <View
        pointerEvents="none"
        style={[styles.line, { left: from, width: Math.max(0, at(values.at(-1)!) - from), backgroundColor: colors.primary }]}
      />
      {values.map((v, i) => (
        <View
          key={i}
          pointerEvents="none"
          style={[styles.thumb, { left: at(v) - radius, backgroundColor: colors.primary }]}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  track: { height: 44, justifyContent: 'center' },
  line: { position: 'absolute', height: 4, borderRadius: 2 },
  thumb: { position: 'absolute', width: radius * 2, height: radius * 2, borderRadius: radius },
});
