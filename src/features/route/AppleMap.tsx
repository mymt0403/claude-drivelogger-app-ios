import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import type { ComponentRef } from 'react';
import { AppState, StyleSheet, Text, View } from 'react-native';
import type { GestureResponderEvent } from 'react-native';
import MapView, { Marker, Polyline } from 'react-native-maps';
import type { LatLng } from 'react-native-maps';

import { pageOrigin } from '../../common/pageOrigin';
import { IconButton } from '../../common/ui';
import type { TrackPoint } from '../../domain/models';
import type { TrackSummary } from '../../domain/trackAnalyzer';
import type { RouteStretch, TimeMark } from '../../domain/trackView';
import { cameraAltitude, japan, mapLines, regionAround, routeRegion, tappedBubble } from './mapLayout';
import type { MapLine } from './mapLayout';
import { PlaybackRoute } from './PlaybackRoute';
import type { PlaybackMark, PlaybackRouteHandle } from './PlaybackRoute';
import { RoutePlayer } from './RoutePlayer';
import type { PlayerCamera, RoutePlayerHandle } from './RoutePlayer';
import { finishColor, startColor } from './routeColors';
import { endMarksOverlap } from './sketchLayout';

const markSize = 26;
const bubbleHeight = 31;
/** 再生中に、吹き出しを中央に置くための幅。文字が収まればよい。 */
const bubbleWidth = 80;

const latLng = (p: TrackPoint): LatLng => ({ latitude: p.lat, longitude: p.lon });

const noLines: readonly MapLine[] = [];
const noMarks: readonly PlaybackMark[] = [];

export interface AppleMapProps {
  stretches: readonly RouteStretch[];
  marks: readonly TimeMark[];
  highlight: readonly (readonly TrackPoint[])[];
  speedColors: boolean;
  /** 記録画面。現在地を追いかけ、始点・終点の印を出さない。 */
  live: boolean;
  /** 現在地を示して追いかけるか。位置情報の同意と許可がある時だけ true にする。 */
  showsCurrent: boolean;
  /** 走行を再生する記録。詳細画面だけで渡す。 */
  playback?: TrackSummary;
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
  playback,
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
  const player = useRef<RoutePlayerHandle>(null);
  const playbackRoute = useRef<PlaybackRouteHandle>(null);
  const size = useRef({ width: 0, height: 0 });
  const camera = useRef<PlayerCamera | null>(null);
  const [playing, setPlaying] = useState(false);

  const [shown, setShown] = useState(showsCurrent);
  // 現在地の表示を切り替えたら、追いかける所から始める。
  if (shown !== showsCurrent) {
    setShown(showsCurrent);
    setFollowing(true);
  }
  useEffect(
    () => () => {
      // 次にオンにした時、前に受信した古い現在地へ動かさない。
      current.current = null;
      zoomed.current = false;
    },
    [showsCurrent],
  );
  /** 初めての時だけ拡大し、その後は利用者が選んだ拡大率を保つ。 */
  const center = () => {
    // 準備ができる前に動かすと、後から最初の範囲に戻される。
    if (!current.current || !ready.current) return;
    if (zoomed.current) map.current?.animateCamera({ center: current.current });
    // 動きを付けると、終わる前に次の現在地が届き、拡大が途中で止まる。
    else map.current?.animateToRegion(regionAround(current.current), 0);
    zoomed.current = true;
  };
  /** 詳細画面の普段の範囲。現在地を追っていればその周り、そうでなければルート全体。 */
  const home = () => {
    zoomed.current = false;
    if (following && current.current) center();
    else map.current?.animateToRegion(routeRegion(stretches), 0);
  };
  const settle = useEffectEvent(() => {
    map.current?.setCamera({ pitch: 0 });
    home();
  });
  /** 変わったら、普段の範囲に戻す。 */
  const scene = useMemo(() => ({ stretches, showsCurrent }), [stretches, showsCurrent]);
  // 最初の範囲は initialRegion で決める。
  const settled = useRef<object | null>(scene);
  useEffect(() => {
    if (live) return;
    if (playing) {
      settled.current = null;
      return;
    }
    // 編集した後、再生を閉じた後、現在地の表示を切り替えた後に動く。
    if (settled.current !== scene) settle();
    settled.current = scene;
  }, [live, playing, scene]);

  const showCamera = (next: PlayerCamera) => {
    camera.current = next;
    const { lat, lon, zoom, tiltDegrees } = next;
    map.current?.setCamera({
      center: { latitude: lat, longitude: lon },
      pitch: tiltDegrees,
      heading: 0,
      altitude: cameraAltitude(zoom, lat, tiltDegrees, size.current.height),
    });
    playbackRoute.current?.move({ ...next, ...size.current });
  };
  /** 端末の向きなどで大きさが変わったら、見えている範囲を合わせ直す。 */
  const resize = ({ width, height }: { width: number; height: number }) => {
    const before = size.current;
    size.current = { width, height };
    if (live || before.height === 0 || (before.width === width && before.height === height)) return;
    if (!playing) home();
    else if (camera.current) showCamera(camera.current);
  };
  /** 押した位置の吹き出しを探し、その時点から再生する。 */
  const tapMark = async (x: number, y: number) => {
    try {
      const places = await Promise.all(
        marks.map((m) =>
          map.current!.pointForCoordinate({ latitude: m.point.lat, longitude: m.point.lon }),
        ),
      );
      const found = marks[tappedBubble(x, y, places)];
      if (found) player.current?.playFrom(found.point.elapsedMs);
    } catch {
      // 地図の準備や破棄の途中。もう一度押せばよい。
    }
  };
  /**
   * 印の onPress は、地図の側の「押した」の判定に負けて届かないことがあるため、指の動きから判定する。
   * 2本目の指か、10を超える移動があれば、地図の操作とみなす。
   */
  const surface = useRef<ComponentRef<typeof View>>(null);
  const press = useRef<{ x: number; y: number } | null>(null);
  const touchStart = ({ nativeEvent: e }: GestureResponderEvent) => {
    press.current = e.touches.length === 1 ? { x: e.pageX, y: e.pageY } : null;
  };
  const touchEnd = async ({ nativeEvent: e }: GestureResponderEvent) => {
    const from = press.current;
    press.current = null;
    if (!from || !surface.current || Math.hypot(e.pageX - from.x, e.pageY - from.y) > 10) return;
    const origin = await pageOrigin(surface.current);
    await tapMark(from.x - origin.x, from.y - origin.y);
  };

  const locate = (at: LatLng & { accuracy?: number }) => {
    // 位置が決まる前の、無効な値は使わない。
    if (!(at.accuracy == null || at.accuracy > 0)) return;
    current.current = { latitude: at.latitude, longitude: at.longitude };
    // 再生中は、車を中心にした表示を保つ。
    if (following && !playing) center();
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
  const ends = useMemo(() => {
    if (live || stretches.length === 0) return [];
    // 始点を上に重ねる。
    return [
      { label: 'F', point: stretches.at(-1)!.points.at(-1)!, color: finishColor, shift: markSize / 2 },
      { label: 'S', point: stretches[0].points[0], color: startColor, shift: -markSize / 2 },
    ].map((e) => ({ ...e, shift: overlap ? e.shift : 0 }));
  }, [live, stretches, overlap]);
  /** 再生中に、線の上に置く印。 */
  const playbackMarks = useMemo<PlaybackMark[]>(
    () => [
      ...marks.map((m) => ({
        key: `${m.minutes}`,
        at: latLng(m.point),
        width: bubbleWidth,
        anchor: { x: bubbleWidth / 2, y: bubbleHeight },
        body: <TimeBubble minutes={m.minutes} />,
      })),
      ...ends.map((e) => ({
        key: e.label,
        at: latLng(e.point),
        width: markSize,
        anchor: { x: markSize / 2 - e.shift, y: markSize / 2 },
        body: <EndMark label={e.label} color={e.color} />,
      })),
    ],
    [marks, ends],
  );

  return (
    <View
      testID="map-area"
      style={styles.fill}
      onLayout={(e) => resize(e.nativeEvent.layout)}
    >
      <View
        ref={surface}
        testID="map-surface"
        style={styles.fill}
        onTouchStart={(e) => {
          setFollowing(false);
          if (playback) touchStart(e);
        }}
        onTouchEnd={playback && ((e) => void touchEnd(e))}
        onTouchCancel={() => {
          press.current = null;
        }}
      >
        <MapView
          ref={map}
          testID="map"
          accessibilityLabel="地図"
          style={styles.fill}
          initialRegion={initial}
          onMapReady={() => {
            ready.current = true;
            if (following) center();
          }}
          showsUserLocation={showsCurrent && foreground}
          onUserLocationChange={(e) => e.nativeEvent.coordinate && locate(e.nativeEvent.coordinate)}
          rotateEnabled={false}
          // 切ると、再生中の傾きも無視される。
          pitchEnabled={playing}
          showsCompass={false}
        >
          {/* 再生中の線と印は、PlaybackRoute が地図に重ねて描く。 */}
          {!playing &&
            lines.map((l) => (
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
            !playing &&
            marks.map((m) => (
              <Marker
                key={m.minutes}
                coordinate={latLng(m.point)}
                // 吹き出しの先を、地点に合わせる。
                centerOffset={{ x: 0, y: -bubbleHeight / 2 }}
              >
                <TimeBubble minutes={m.minutes} />
              </Marker>
            ))}
          {!playing &&
            ends.map((e) => (
              <Marker
                key={e.label}
                coordinate={latLng(e.point)}
                centerOffset={{ x: e.shift, y: 0 }}
                zIndex={1}
              >
                <EndMark label={e.label} color={e.color} />
              </Marker>
            ))}
        </MapView>
      </View>
      {playback && (
        <PlaybackRoute
          ref={playbackRoute}
          lines={playing ? lines : noLines}
          marks={playing ? playbackMarks : noMarks}
        />
      )}
      {playback && (
        <RoutePlayer
          ref={player}
          track={playback}
          onCamera={showCamera}
          onActive={setPlaying}
          onTap={(x, y) => void tapMark(x, y)}
        />
      )}
      {showsCurrent && !following && !playing && (
        <View style={styles.follow}>
          <IconButton raised icon="my_location" label="現在地を追う" onPress={follow} />
        </View>
      )}
    </View>
  );
}

/** 経過時間の吹き出し。 */
function TimeBubble({ minutes }: { minutes: number }) {
  return (
    <View style={styles.bubble}>
      <View style={styles.bubbleBody}>
        <Text allowFontScaling={false} style={styles.bubbleText}>{`${minutes}分`}</Text>
      </View>
      <View style={styles.bubbleTip} />
    </View>
  );
}

/** 始点と終点の印。 */
function EndMark({ label, color }: { label: string; color: string }) {
  return (
    <View style={[styles.end, { backgroundColor: color }]}>
      <Text allowFontScaling={false} style={styles.endText}>
        {label}
      </Text>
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
  // 地図を広げるボタンや、再生のボタンの下に置く。
  follow: { position: 'absolute', right: 8, top: 60 },
});
