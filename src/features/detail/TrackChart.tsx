import { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { GestureResponderEvent } from 'react-native';
import Svg, { Circle, Line, Path, Text as SvgText } from 'react-native-svg';

import { useColors } from '../../common/theme';
import { Center, Segmented } from '../../common/ui';
import { clamp } from '../../domain/models';
import type { TrackSummary } from '../../domain/trackAnalyzer';
import { chartSeries } from '../../domain/trackView';
import type { ChartKind, ChartPoint } from '../../domain/trackView';
import { labelHeight, nearestPoint, ticksOf, verticalScale } from './chartScale';

const units: Record<ChartKind, { label: string; unit: string; digits: number }> = {
  distance: { label: '距離', unit: 'km', digits: 2 },
  speed: { label: '速度', unit: 'km/h', digits: 0 },
  altitude: { label: '高度', unit: 'm', digits: 0 },
};
const kinds = Object.keys(units) as ChartKind[];
const choices = kinds.map((value) => ({ value, label: units[value].label }));
const height = 200;
const left = 48;
const plotHeight = height - 28;
/** 指からこれより横に離れた点は示さない。 */
const reach = 10;
const tip = { width: 104, height: 52, margin: 16, dot: 10 };

/** 距離・速度・高度を切り替えて表示する。途切れた区間は線でつながない。 */
export function TrackChart({ track }: { track: TrackSummary }) {
  const colors = useColors();
  const [kind, setKind] = useState<ChartKind>('distance');
  const [width, setWidth] = useState(0);
  /** 指で示している点。指を離すと消す。 */
  const [picked, setPicked] = useState<ChartPoint | null>(null);
  const lines = useMemo(() => chartSeries(track, kind), [track, kind]);
  const { label, unit, digits } = units[kind];

  const end = track.activeMs > 0 ? track.activeMs / 60000 : 1;
  const vertical = lines.length > 0 ? verticalScale(lines, kind, plotHeight) : null;
  const plotWidth = Math.max(1, width - left);
  const px = (x: number) => left + (x / end) * plotWidth;
  const py = (y: number) =>
    plotHeight * (1 - (y - vertical!.low) / (vertical!.high - vertical!.low));
  const peak = vertical?.peak ?? null;
  const pick = (e: GestureResponderEvent) => {
    const x = e.nativeEvent.locationX;
    const near = nearestPoint(lines, ((x - left) / plotWidth) * end);
    setPicked(near && Math.abs(px(near.x) - x) <= reach ? near : null);
  };
  const release = () => setPicked(null);

  const axisText = { fill: colors.muted, fontSize: 12 };
  return (
    <View>
      <Segmented
        testID="chart-kind"
        choices={choices}
        value={kind}
        onChange={(value) => {
          setKind(value);
          setPicked(null);
        }}
      />
      {/* 縦の軸の上に、その単位を書く。 */}
      <Text allowFontScaling={false} style={[styles.unit, { color: colors.muted }]}>
        {unit}
      </Text>
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={`${label}のグラフ`}
        accessibilityHint={`縦は${unit}、横は分`}
        style={{ height }}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        onStartShouldSetResponder={() => vertical != null}
        onResponderGrant={pick}
        onResponderMove={pick}
        onResponderRelease={release}
        // 画面の縦の送りが始まった時。
        onResponderTerminate={release}
      >
        {!vertical ? (
          <Center>表示できるデータがありません</Center>
        ) : (
          width > 0 && (
            <Svg pointerEvents="none" width={width} height={height}>
              {vertical.ticks
                // 「最大値」の文字に重なる、点線より上の線は引かない。
                .filter((t) => peak == null || t <= peak)
                .map((t) => (
                  <Line key={`g${t}`} x1={left} x2={width} y1={py(t)} y2={py(t)} stroke={colors.muted} strokeOpacity={0.3} />
                ))}
              <Path
                d={`M${left} 0V${plotHeight}H${width}`}
                stroke={colors.muted}
                fill="none"
              />
              {vertical.labels.map((t) => (
                <SvgText key={t} {...axisText} x={left - 6} y={py(t) + 4} textAnchor="end">
                  {t.toFixed(vertical.digits)}
                </SvgText>
              ))}
              {ticksOf(0, end)
                // 右端に単位を書くため、重なる目盛りは出さない。
                .ticks.filter((t) => width - px(t) >= labelHeight * 2)
                .map((t) => (
                  <SvgText key={t} {...axisText} x={px(t)} y={height - 8} textAnchor="middle">
                    {t.toFixed(end < 5 ? 1 : 0)}
                  </SvgText>
                ))}
              <SvgText {...axisText} x={width} y={height - 8} textAnchor="end">
                分
              </SvgText>
              {lines.map((line, i) =>
                line.length === 1 ? (
                  <Circle key={i} cx={px(line[0].x)} cy={py(line[0].y)} r={4} fill={colors.primary} />
                ) : (
                  <Path
                    key={i}
                    d={line.map((p, n) => `${n ? 'L' : 'M'}${px(p.x).toFixed(1)} ${py(p.y).toFixed(1)}`).join('')}
                    stroke={colors.primary}
                    strokeWidth={2}
                    fill="none"
                  />
                ),
              )}
              {peak != null && (
                <>
                  <Line
                    testID="peak-line"
                    x1={left}
                    x2={width}
                    y1={py(peak)}
                    y2={py(peak)}
                    stroke={colors.error}
                    strokeWidth={1.5}
                    strokeDasharray="4 4"
                  />
                  <SvgText x={width - 2} y={py(peak) - 4} fill={colors.error} fontSize={11} textAnchor="end">
                    最大値
                  </SvgText>
                  <SvgText
                    x={left - 6}
                    y={py(peak) + 4}
                    fill={colors.error}
                    fontSize={12}
                    fontWeight="bold"
                    textAnchor="end"
                  >
                    {peak.toFixed(0)}
                  </SvgText>
                </>
              )}
              {picked && (
                <>
                  <Line
                    x1={px(picked.x)}
                    x2={px(picked.x)}
                    y1={plotHeight}
                    y2={py(picked.y)}
                    stroke={colors.primary}
                    strokeWidth={4}
                  />
                  <Circle cx={px(picked.x)} cy={py(picked.y)} r={tip.dot} fill={colors.primary} />
                </>
              )}
            </Svg>
          )
        )}
        {vertical && picked && (
          <View
            pointerEvents="none"
            style={[
              styles.tip,
              {
                backgroundColor: colors.text,
                // グラフの外へはみ出さない位置に収める。
                left: clamp(px(picked.x) - tip.width / 2, 0, Math.max(0, width - tip.width)),
                top: Math.max(0, py(picked.y) - tip.dot - tip.margin - tip.height),
              },
            ]}
          >
            <Text allowFontScaling={false} style={[styles.tipText, { color: colors.background }]}>
              {`${picked.x.toFixed(1)}分\n${picked.y.toFixed(digits)} ${unit}`}
            </Text>
          </View>
        )}
      </View>
      <Text style={[styles.note, { color: colors.muted }]}>※ 一時停止を除いた経過時間</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  unit: { width: left - 6, marginTop: 12, marginBottom: 2, fontSize: 12, textAlign: 'right' },
  note: { fontSize: 10, textAlign: 'right' },
  tip: {
    position: 'absolute',
    width: tip.width,
    height: tip.height,
    borderRadius: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tipText: { fontSize: 14, lineHeight: 20, textAlign: 'center' },
});
