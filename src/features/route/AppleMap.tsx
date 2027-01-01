import { useEffect, useMemo, useRef, useState } from 'react';
import { AppState, StyleSheet, Text, View } from 'react-native';
import MapView, { Marker, Polyline } from 'react-native-maps';
import type { LatLng } from 'react-native-maps';

import { Button } from '../../common/ui';
import type { TrackPoint } from '../../domain/models';
import type { RouteStretch, TimeMark } from '../../domain/trackView';
import { japan, mapLines, regionAround, routeRegion } from './mapLayout';
import { finishColor, startColor } from './routeColors';
import { endMarksOverlap } from './sketchLayout';

const markSize = 26;
const bubbleHeight = 31;

export interface AppleMapProps {
  stretches: readonly RouteStretch[];
  marks: readonly TimeMark[];
  highlight: readonly (readonly TrackPoint[])[];
  speedColors: boolean;
  /** 記録画面。現在地を追いかけ、始点・終点の印を出さない。 */
  live: boolean;
  /** 現在地を示すか。位置情報の同意と許可がある時だけ true にする。 */
  showsCurrent: boolean;
}

/** アプリが裏にある間は、地図のために現在地を受信しない。 */
function useForeground() {
  const [foreground, setForeground] = useState(AppState.currentState !== 'background');
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (s) =>
      setForeground(s !== 'background'),
    );
    return () => subscription.remove();
  }, []);
  return foreground;
}

/** Apple の地図に、端末の中で線と印を重ねる。 */
export function AppleMap({
  stretches,
  marks,
  highlight,
  speedColors,
  live,
  showsCurrent,
}: AppleMapProps) {
  const map = useRef<MapView>(null);
  const foreground = useForeground();
  /** 利用者が地図に触れるまで、現在地を追いかける。 */
  const [following, setFollowing] = useState(true);
  const current = useRef<LatLng | null>(null);
  const ready = useRef(false);
  const zoomed = useRef(false);

  // 記録中は線が毎秒変わるため、最初の範囲だけを決めて、後は現在地を追う。
  const [initial] = useState(() => {
    const last = stretches.at(-1)?.points.at(-1);
    if (!live) return routeRegion(stretches);
    return last ? regionAround({ latitude: last.lat, longitude: last.lon }) : japan;
  });
  const fitted = useRef(stretches);
  useEffect(() => {
    if (live || fitted.current === stretches) return;
    fitted.current = stretches;
    map.current?.animateToRegion(routeRegion(stretches), 0);
  }, [live, stretches]);

  const locate = (at: LatLng & { accuracy?: number }) => {
    // 位置が決まる前の、無効な値は使わない。
    if (!(at.accuracy == null || at.accuracy > 0)) return;
    current.current = { latitude: at.latitude, longitude: at.longitude };
    if (live && following) center();
  };
  /** 初めての時だけ拡大し、その後は利用者が選んだ拡大率を保つ。 */
  const center = () => {
    // 準備ができる前に動かすと、後から最初の範囲に戻される。
    if (!current.current || !ready.current) return;
    if (zoomed.current) map.current?.animateCamera({ center: current.current });
    // 動きを付けると、終わる前に次の現在地が届き、拡大が途中で止まる。
    else map.current?.animateToRegion(regionAround(current.current), 0);
    zoomed.current = true;
  };
  const follow = () => {
    setFollowing(true);
    center();
  };

  const lines = useMemo(
    () => mapLines(stretches, highlight, speedColors),
    [stretches, highlight, speedColors],
  );
  const overlap = useMemo(
    () => !live && stretches.length > 0 && endMarksOverlap(stretches),
    [live, stretches],
  );
  const endMark = (p: TrackPoint, label: string, color: string, shift: number) => (
    <Marker
      key={label}
      coordinate={{ latitude: p.lat, longitude: p.lon }}
      centerOffset={{ x: overlap ? shift : 0, y: 0 }}
      zIndex={1}
    >
      <View style={[styles.end, { backgroundColor: color }]}>
        <Text allowFontScaling={false} style={styles.endText}>
          {label}
        </Text>
      </View>
    </Marker>
  );

  return (
    <View style={styles.fill} onTouchStart={live ? () => setFollowing(false) : undefined}>
      <MapView
        ref={map}
        testID="map"
        accessibilityLabel="地図"
        style={styles.fill}
        initialRegion={initial}
        onMapReady={() => {
          ready.current = true;
          if (live && following) center();
        }}
        showsUserLocation={showsCurrent && foreground}
        onUserLocationChange={(e) => e.nativeEvent.coordinate && locate(e.nativeEvent.coordinate)}
        rotateEnabled={false}
        pitchEnabled={false}
        showsCompass={false}
      >
        {lines.map((l) => (
          <Polyline
            key={l.key}
            coordinates={l.coordinates}
            strokeColor={l.color}
            strokeWidth={l.width}
            lineCap="round"
            lineJoin="round"
          />
        ))}
        {!live &&
          marks.map((m) => (
            <Marker
              key={m.minutes}
              coordinate={{ latitude: m.point.lat, longitude: m.point.lon }}
              // 吹き出しの先を、地点に合わせる。
              centerOffset={{ x: 0, y: -bubbleHeight / 2 }}
            >
              <View style={styles.bubble}>
                <View style={styles.bubbleBody}>
                  <Text allowFontScaling={false} style={styles.bubbleText}>{`${m.minutes}分`}</Text>
                </View>
                <View style={styles.bubbleTip} />
              </View>
            </Marker>
          ))}
        {!live && stretches.length > 0 && (
          endMark(stretches.at(-1)!.points.at(-1)!, 'F', finishColor, markSize / 2)
        )}
        {!live && stretches.length > 0 && (
          endMark(stretches[0].points[0], 'S', startColor, -markSize / 2)
        )}
      </MapView>
      {live && showsCurrent && !following && (
        <View style={styles.follow}>
          <Button primary label="現在地を追う" onPress={follow} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  end: {
    width: markSize,
    height: markSize,
    borderRadius: markSize / 2,
    borderWidth: 2,
    borderColor: '#ffffff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  endText: { color: '#ffffff', fontSize: 14, fontWeight: 'bold' },
  bubble: { height: bubbleHeight, alignItems: 'center' },
  bubbleBody: {
    height: 24,
    borderRadius: 6,
    paddingHorizontal: 7,
    justifyContent: 'center',
    backgroundColor: '#263238',
  },
  bubbleText: { color: '#ffffff', fontSize: 14, fontWeight: '600' },
  bubbleTip: {
    borderLeftWidth: 6,
    borderRightWidth: 6,
    borderTopWidth: 7,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
    borderTopColor: '#263238',
  },
  // 記録画面の、地図を広げるボタンの下に置く。
  follow: { position: 'absolute', right: 8, top: 60 },
});
