import { useMemo, useState } from 'react';
import { View } from 'react-native';
import type { GestureResponderEvent } from 'react-native';
import Svg, { Circle, Line, Path, Text as SvgText } from 'react-native-svg';

import { SegmentedControl } from '../../../modules/segmented-control';
import { useColors } from '../../common/theme';
import { Center, Note } from '../../common/ui';
import type { TrackSummary } from '../../domain/trackAnalyzer';
import { chartSeries } from '../../domain/trackView';
import type { ChartKind, ChartPoint } from '../../domain/trackView';
import { nearestPoint, ticksOf, verticalScale } from './chartScale';

const units: Record<ChartKind, { label: string; unit: string }> = {
  distance: { label: '距離', unit: 'km' },
  speed: { label: '速度', unit: 'km/h' },
  altitude: { label: '高度', unit: 'm' },
};
const kinds = Object.keys(units) as ChartKind[];
const labels = kinds.map((k) => units[k].label);
const height = 200;
const left = 44;
const bottom = 24;

/** 距離・速度・高度を切り替えて表示する。途切れた区間は線でつながない。 */
export function TrackChart({ track }: { track: TrackSummary }) {
  const colors = useColors();
  const [kind, setKind] = useState<ChartKind>('distance');
  const [width, setWidth] = useState(0);
  const [picked, setPicked] = useState<ChartPoint | null>(null);
  const lines = useMemo(() => chartSeries(track, kind), [track, kind]);
  const { label, unit } = units[kind];

  const end = track.activeMs > 0 ? track.activeMs / 60000 : 1;
  const vertical = lines.length > 0 ? verticalScale(lines, kind) : null;
  const horizontal = ticksOf(0, end);
  const plotWidth = Math.max(1, width - left - 8);
  const plotHeight = height - bottom - 8;
  const px = (x: number) => left + (x / end) * plotWidth;
  const py = (y: number) =>
    8 + plotHeight * (1 - (y - vertical!.low) / (vertical!.high - vertical!.low));
  const pick = (e: GestureResponderEvent) =>
    setPicked(nearestPoint(lines, ((e.nativeEvent.locationX - left) / plotWidth) * end));

  return (
    <View style={{ gap: 8 }}>
      <SegmentedControl
        testID="chart-kind"
        style={{ height: 36 }}
        labels={labels}
        selectedIndex={kinds.indexOf(kind)}
        onChoose={(e) => {
          setKind(kinds[e.nativeEvent.index]);
          setPicked(null);
        }}
      />
      <Note>
        {picked
          ? `${picked.x.toFixed(1)}分　${picked.y.toFixed(kind === 'distance' ? 2 : 0)} ${unit}`
          : `縦：${label}（${unit}）　横：経過時間（分、一時停止を除く）`}
      </Note>
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={`${label}のグラフ`}
        style={{ height }}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        onStartShouldSetResponder={() => vertical != null}
        onResponderGrant={pick}
        onResponderMove={pick}
      >
        {!vertical ? (
          <Center>表示できるデータがありません</Center>
        ) : (
          width > 0 && (
            <Svg pointerEvents="none" width={width} height={height}>
              {vertical.ticks.map((t) => (
                <Line key={`g${t}`} x1={left} x2={left + plotWidth} y1={py(t)} y2={py(t)} stroke={colors.muted} strokeOpacity={0.3} />
              ))}
              {vertical.ticks.map((t) => (
                <SvgText key={t} x={left - 6} y={py(t) + 4} fill={colors.muted} fontSize={12} textAnchor="end">
                  {t.toFixed(vertical.digits)}
                </SvgText>
              ))}
              {horizontal.ticks.map((t) => (
                <SvgText key={t} x={px(t)} y={height - 6} fill={colors.muted} fontSize={12} textAnchor="middle">
                  {t.toFixed(horizontal.digits)}
                </SvgText>
              ))}
              {lines.map((line, i) =>
                line.length === 1 ? (
                  <Circle key={i} cx={px(line[0].x)} cy={py(line[0].y)} r={3} fill={colors.primary} />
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
              {picked && <Circle cx={px(picked.x)} cy={py(picked.y)} r={5} fill={colors.primary} />}
            </Svg>
          )
        )}
      </View>
    </View>
  );
}
