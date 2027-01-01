import { useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { GestureResponderEvent } from 'react-native';
import Svg, { Circle, G, Path, Rect, Text as SvgText } from 'react-native-svg';

import { useColors } from '../../common/theme';
import { Center, Note } from '../../common/ui';
import { clamp } from '../../domain/models';
import type { TrackPoint } from '../../domain/models';
import type { RouteStretch, TimeMark } from '../../domain/trackView';
import { finishColor, highlightColor, plainRouteColor, speedBands, speedColor, startColor } from './routeColors';
import { endMarksOverlap, fitRoute, pathOf } from './sketchLayout';
import type { Size } from './sketchLayout';

const markRadius = 13;
const noMarks: readonly TimeMark[] = [];
const noLines: readonly (readonly TrackPoint[])[] = [];

interface Props {
  stretches: readonly RouteStretch[];
  marks?: readonly TimeMark[];
  /** 削除や分割の対象として強調する線。 */
  highlight?: readonly (readonly TrackPoint[])[];
  speedColors?: boolean;
  /** 記録中。始点・終点の印を出さない。 */
  live?: boolean;
}

/** 通信せずにルートの線だけを描く。2本の指で拡大し、1本の指で動かせる。 */
export function RouteSketch({ stretches, marks = noMarks, highlight = noLines, speedColors = true, live = false }: Props) {
  const colors = useColors();
  const [size, setSize] = useState<Size | null>(null);
  const [view, setView] = useState({ scale: 1, x: 0, y: 0 });
  const gesture = useRef<{ count: number; x: number; y: number; spread: number; view: typeof view } | null>(null);

  const layout = useMemo(() => {
    if (!size || stretches.length === 0) return null;
    const project = fitRoute(stretches, size);
    return {
      project,
      paths: stretches.map((s) => ({ d: pathOf(s.points, project), band: s.band })),
      overlap: endMarksOverlap(stretches),
    };
  }, [size, stretches]);

  const follow = (e: GestureResponderEvent) => {
    const touches = e.nativeEvent.touches.slice(0, 2);
    if (!size || touches.length === 0) return;
    const x = touches.reduce((n, t) => n + t.locationX, 0) / touches.length;
    const y = touches.reduce((n, t) => n + t.locationY, 0) / touches.length;
    const spread =
      touches.length < 2
        ? 1
        : Math.max(1, Math.hypot(touches[0].locationX - touches[1].locationX, touches[0].locationY - touches[1].locationY));
    const from = gesture.current;
    // 指の数が変わったら、そこから動かし直す。
    if (from?.count !== touches.length) {
      gesture.current = { count: touches.length, x, y, spread, view };
      return;
    }
    const scale = clamp((from.view.scale * spread) / from.spread, 1, 30);
    const ratio = scale / from.view.scale;
    setView({
      scale,
      x: clamp(x - (from.x - from.view.x) * ratio, size.width * (1 - scale), 0),
      y: clamp(y - (from.y - from.view.y) * ratio, size.height * (1 - scale), 0),
    });
  };
  const release = () => {
    gesture.current = null;
  };

  if (stretches.length === 0) return <Center>表示できるルートがありません</Center>;

  const onScreen = (p: TrackPoint) => {
    const o = layout!.project(p);
    return { x: o.x * view.scale + view.x, y: o.y * view.scale + view.y };
  };
  const endMark = (p: TrackPoint, label: string, color: string, shift: number) => {
    const o = onScreen(p);
    const x = o.x + shift;
    return (
      <G key={label}>
        <Circle cx={x} cy={o.y} r={markRadius} fill="#ffffff" />
        <Circle cx={x} cy={o.y} r={markRadius - 2} fill={color} />
        <SvgText x={x} y={o.y + 5} fill="#ffffff" fontSize={14} fontWeight="bold" textAnchor="middle">
          {label}
        </SvgText>
      </G>
    );
  };
  const side = layout?.overlap ? markRadius : 0;
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel="走行ルートの図"
      accessibilityValue={{ text: `${view.scale.toFixed(1)}倍` }}
      style={[styles.fill, { backgroundColor: colors.surface }]}
      onLayout={(e) => setSize(e.nativeEvent.layout)}
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderGrant={follow}
      onResponderMove={follow}
      onResponderRelease={release}
      onResponderTerminate={release}
    >
      {size && layout && (
        <Svg pointerEvents="none" width={size.width} height={size.height}>
          {/* 拡大しても、線の太さは変えない。 */}
          <G
            transform={`translate(${view.x} ${view.y}) scale(${view.scale})`}
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            {layout.paths.map((p, i) => (
              <Path key={`o${i}`} d={p.d} stroke={colors.muted} strokeWidth={7 / view.scale} />
            ))}
            {layout.paths.map((p, i) => (
              <Path
                key={i}
                d={p.d}
                stroke={speedColors ? speedColor(p.band) : plainRouteColor}
                strokeWidth={4.5 / view.scale}
              />
            ))}
            {highlight.map((h, i) => (
              <Path
                key={`h${i}`}
                d={pathOf(h, layout.project)}
                stroke={highlightColor}
                strokeWidth={9 / view.scale}
              />
            ))}
          </G>
          {marks.map((m) => {
            const { x, y } = onScreen(m.point);
            const text = `${m.minutes}分`;
            const width = text.length * 9 + 12;
            return (
              <G key={m.minutes}>
                <Path d={`M${x} ${y}L${x - 5} ${y - 11}L${x + 5} ${y - 11}Z`} fill={colors.text} />
                <Rect x={x - width / 2} y={y - 32} width={width} height={22} rx={5} fill={colors.text} />
                <SvgText x={x} y={y - 16} fill={colors.background} fontSize={13} fontWeight="600" textAnchor="middle">
                  {text}
                </SvgText>
              </G>
            );
          })}
          {!live && endMark(stretches.at(-1)!.points.at(-1)!, 'F', finishColor, side)}
          {!live && endMark(stretches[0].points[0], 'S', startColor, -side)}
        </Svg>
      )}
    </View>
  );
}

export function SpeedLegend({ showUnknown }: { showUnknown: boolean }) {
  const colors = useColors();
  return (
    <View style={styles.legend}>
      <Note>km/h</Note>
      {speedBands
        .filter((b) => b.band != null || showUnknown)
        .map((b) => (
          <View key={b.label} style={styles.legendItem}>
            <View style={[styles.swatch, { backgroundColor: b.color, borderColor: colors.muted }]} />
            <Text style={{ color: colors.muted, fontSize: 13 }}>{b.label}</Text>
          </View>
        ))}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, overflow: 'hidden' },
  legend: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 12, rowGap: 4 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  swatch: { width: 18, height: 8, borderWidth: 0.5 },
});
