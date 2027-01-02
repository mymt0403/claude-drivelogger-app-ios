import { useImperativeHandle, useMemo, useState } from 'react';
import type { ReactNode, Ref } from 'react';
import { StyleSheet, View } from 'react-native';
import type { LatLng } from 'react-native-maps';
import Svg, { Path } from 'react-native-svg';

import type { MapLine } from './mapLayout';
import { MapProjection, projectedLine } from './mapProjection';
import type { Viewpoint } from './mapProjection';

export interface PlaybackRouteHandle {
  move: (view: Viewpoint) => void;
}

/** 線の上に置く印。anchor は、地点に合わせる印の中の位置（左上からのポイント）。 */
export interface PlaybackMark {
  readonly key: string;
  readonly at: LatLng;
  readonly width: number;
  readonly anchor: { readonly x: number; readonly y: number };
  readonly body: ReactNode;
}

interface Props {
  ref?: Ref<PlaybackRouteHandle>;
  lines: readonly MapLine[];
  /** 後のものほど上に重ねる。 */
  marks: readonly PlaybackMark[];
}

/**
 * 再生中の線と印。Apple の地図の線は、動いている間に二重に見えたり途切れたりするため、地図に重ねて描く。
 * 毎フレーム動くため、地図の部品とは別に描き直す。
 */
export function PlaybackRoute({ ref, lines, marks }: Props) {
  const [view, setView] = useState<Viewpoint | null>(null);
  useImperativeHandle(ref, () => ({ move: setView }), []);
  const routes = useMemo(() => lines.map(projectedLine), [lines]);
  if (!view || view.height === 0) return null;
  const projection = new MapProjection(view);
  return (
    <View testID="playback-route" pointerEvents="none" style={[StyleSheet.absoluteFill, styles.clip]}>
      <Svg width={view.width} height={view.height}>
        {routes.map((l) => {
          const d = projection.path(l);
          return d === '' ? null : (
            <Path
              key={l.key}
              testID="playback-line"
              d={d}
              fill="none"
              stroke={l.color}
              strokeWidth={l.width}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          );
        })}
      </Svg>
      {marks.map((m) => {
        const p = projection.point(m.at);
        return (
          p && (
            <View
              key={m.key}
              style={[styles.mark, { left: p.x - m.anchor.x, top: p.y - m.anchor.y, width: m.width }]}
            >
              {m.body}
            </View>
          )
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  clip: { overflow: 'hidden' },
  mark: { position: 'absolute', alignItems: 'center' },
});
