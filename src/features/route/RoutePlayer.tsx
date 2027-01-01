import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useEffect, useEffectEvent, useImperativeHandle, useMemo, useRef, useState } from 'react';
import type { ReactNode, Ref } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { GestureResponderEvent } from 'react-native';
import Svg, { Circle, G, Path } from 'react-native-svg';

import { choose, confirm } from '../../common/dialogs';
import { carIcon } from '../../common/icons';
import { playbackNotice } from '../../common/notices';
import { useServices, useSettings } from '../../common/ServicesContext';
import { useColors } from '../../common/theme';
import { useNotice } from '../../common/ui';
import { formatDistance, formatDuration, formatSpeed } from '../../domain/format';
import { clamp } from '../../domain/models';
import { vehicles } from '../../domain/recordingSettings';
import type { PlaybackVehicle } from '../../domain/recordingSettings';
import { directionOf, directionStepRad, RoutePlayback } from '../../domain/routePlayback';
import { activeAt } from '../../domain/trackAnalyzer';
import type { TrackSummary } from '../../domain/trackAnalyzer';
import { drawCar } from './carModel';

export const playbackSpeeds = [5, 10, 30, 60, 120];
/** 車の吹き出しの言葉。10文字以内にする。 */
export const departures = ['しゅっぱつ！', 'いってきます！', 'レッツゴー！', 'ブーン♪', 'わくわく♪'];
export const arrivals = ['到着！', 'ついたよ〜！', 'ゴール！', 'おつかれさま！', 'やったね！'];

const startZoom = 17;
const minZoom = 10;
const maxZoom = 20;
const keepAwakeTag = 'playback';
const carSize = 96;

/** 広い範囲を表示する時は、地図の側で傾きが制限されるため、浅くする。 */
const tiltOf = (zoom: number) => clamp(15 + (zoom - minZoom) * 7.5, 15, 45);

export interface PlayerCamera {
  lat: number;
  lon: number;
  /** 地図の縮尺。1増えると2倍に拡大する。 */
  zoom: number;
  tiltDegrees: number;
}

export interface RoutePlayerHandle {
  /** 記録開始から elapsedMs の地点から再生する。再生中なら、その地点へ移る。 */
  playFrom: (elapsedMs: number) => void;
}

interface Props {
  ref?: Ref<RoutePlayerHandle>;
  track: TrackSummary;
  onCamera: (camera: PlayerCamera) => void;
  /** 再生を開いた時と閉じた時。 */
  onActive: (active: boolean) => void;
  /** 再生中に、地図の上を押した時。再生中は地図が操作を受け取らないため、位置を渡す。 */
  onTap: (x: number, y: number) => void;
}

/** 画面に出す値。毎フレーム描き直さないよう、変わった時だけ更新する。 */
interface Shown {
  direction: number;
  distance: string;
  time: string;
  speed: string;
  finished: boolean;
}
const same = (a: Shown, b: Shown) =>
  (Object.keys(a) as (keyof Shown)[]).every((k) => a[k] === b[k]);

/** 地図に重ねる、走行の再生。車は画面の中央に固定し、地図の側を動かす。 */
export function RoutePlayer({ ref, track, onCamera, onActive, onTap }: Props) {
  const colors = useColors();
  const { settings, save } = useSettings(useServices().db);
  const [notice, notify] = useNotice();
  const [session, setSession] = useState<{ track: TrackSummary; route: RoutePlayback } | null>(null);
  // 編集で経路が変わったら、古い経路の再生を続けない。
  const route = session?.track === track ? session.route : null;
  const [playing, setPlaying] = useState(false);
  const running = playing && route != null;
  const [speed, setSpeed] = useState(10);
  const [zoom, setZoom] = useState(startZoom);
  const [words, setWords] = useState<{ text: string } | null>(null);
  const [shown, setShown] = useState<Shown | null>(null);
  const timeMs = useRef(0);

  /** 今の時点を、地図と画面に反映する。 */
  const show = (on: RoutePlayback, atZoom: number, turn: boolean) => {
    const pose = on.at(timeMs.current);
    const finished = timeMs.current >= on.durationMs;
    // 終点では、詳細画面の値と一致させる。
    const distance = finished ? track.distanceM : pose.distanceM;
    const active = finished ? track.activeMs : activeAt(track, pose.elapsedMs);
    onCamera({ lat: pose.lat, lon: pose.lon, zoom: atZoom, tiltDegrees: tiltOf(atZoom) });
    setShown((before) => {
      const next = {
        direction: directionOf(pose.headingRad, turn ? before?.direction : undefined),
        distance: formatDistance(distance),
        time: formatDuration(active),
        speed: formatSpeed(pose.speedMps),
        finished,
      };
      return before && same(before, next) ? before : next;
    });
  };
  /** choices のどれかを、3秒だけ車の吹き出しに出す。 */
  const say = (choices: readonly string[]) =>
    setWords({ text: choices[Math.floor(Math.random() * choices.length)] });
  useEffect(() => {
    if (!words) return;
    const timer = setTimeout(() => setWords(null), 3000);
    return () => clearTimeout(timer);
  }, [words]);

  /** elapsedMs がなければ、始点から再生する。 */
  const start = (on: RoutePlayback, atZoom: number, elapsedMs?: number) => {
    timeMs.current = elapsedMs == null ? 0 : on.timeAt(elapsedMs);
    if (elapsedMs == null) say(departures);
    else setWords(null);
    setPlaying(true);
    show(on, atZoom, false);
  };
  const open = async (elapsedMs?: number) => {
    if (!settings) return;
    if (!settings.playbackNoticeAccepted) {
      if (!(await confirm('走行の再生について', playbackNotice, '再生する'))) return;
      await save({ playbackNoticeAccepted: true });
    }
    const on = new RoutePlayback(track.segments);
    if (on.isEmpty) return notify('移動した経路がないため、再生できません');
    setSession({ track, route: on });
    setZoom(startZoom);
    start(on, startZoom, elapsedMs);
  };
  const playFrom = (elapsedMs: number) =>
    route ? start(route, zoom, elapsedMs) : void open(elapsedMs);
  useImperativeHandle(ref, () => ({ playFrom }));

  const advance = useEffectEvent((ms: number) => {
    if (!route) return;
    timeMs.current = Math.min(route.durationMs, timeMs.current + ms * speed);
    show(route, zoom, true);
    if (timeMs.current < route.durationMs) return;
    setPlaying(false);
    say(arrivals);
  });
  useEffect(() => {
    if (!running) return;
    let last: number | null = null;
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      // 画面が隠れていた間などの長い空きは、進めずに続きから再生する。
      advance(last == null ? 0 : Math.min(100, now - last));
      last = now;
    };
    let frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [running]);
  // 見ている間に画面が消えないようにする。
  useEffect(() => {
    if (!running) return;
    activateKeepAwakeAsync(keepAwakeTag).catch(() => {});
    return () => void deactivateKeepAwake(keepAwakeTag).catch(() => {});
  }, [running]);
  const active = route != null;
  useEffect(() => {
    onActive(active);
  }, [active, onActive]);

  /** 指の動き。2本になったら拡大・縮小とし、1本で動かさずに離したら押したとみなす。 */
  const touch = useRef({ x: 0, y: 0, spread: 0, zoom: startZoom, tap: false });
  const follow = (e: GestureResponderEvent, first: boolean) => {
    const [a, b] = e.nativeEvent.touches;
    if (!a || !route) return;
    const t = touch.current;
    if (first) touch.current = { x: a.locationX, y: a.locationY, spread: 0, zoom, tap: !b };
    else if (Math.hypot(a.locationX - t.x, a.locationY - t.y) > 10) t.tap = false;
    if (!b) {
      touch.current.spread = 0;
      return;
    }
    const spread = Math.max(1, Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY));
    if (touch.current.spread === 0) {
      touch.current = { ...touch.current, spread, zoom, tap: false };
      return;
    }
    const next = clamp(touch.current.zoom + Math.log2(spread / touch.current.spread), minZoom, maxZoom);
    setZoom(next);
    show(route, next, true);
  };

  if (!route || !shown) {
    return (
      <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
        <View style={[styles.controls, { backgroundColor: colors.surface }]}>
          <IconButton label="走行を再生" disabled={!settings} onPress={() => void open()}>
            <Path d={playIcon} fill={colors.primary} />
          </IconButton>
        </View>
        {notice}
      </View>
    );
  }
  const vehicle = settings?.playbackVehicle ?? 'sedan';
  const toggle = () => {
    if (running) setPlaying(false);
    else if (shown.finished) start(route, zoom);
    else setPlaying(true);
  };
  const close = () => {
    setPlaying(false);
    setWords(null);
    setSession(null);
  };
  const pickVehicle = async () => {
    const picked = await choose(
      '車の種類',
      (Object.keys(vehicles) as PlaybackVehicle[]).map((value) => ({ value, label: vehicles[value] })),
    );
    if (picked) await save({ playbackVehicle: picked });
  };
  const pickSpeed = async () => {
    const picked = await choose(
      '再生の速さ',
      playbackSpeeds.map((value) => ({ value, label: `${value}倍` })),
    );
    if (picked) setSpeed(picked);
  };
  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      {/* 地図の代わりに操作を受け取り、車を中央に保ったまま拡大・縮小する。 */}
      <View
        testID="player"
        style={StyleSheet.absoluteFill}
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderGrant={(e) => follow(e, true)}
        onResponderMove={(e) => follow(e, false)}
        onResponderRelease={() => {
          if (touch.current.tap) onTap(touch.current.x, touch.current.y);
        }}
      />
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.center]}>
        <Car vehicle={vehicle} direction={shown.direction} tiltDegrees={tiltOf(zoom)} />
      </View>
      {words && (
        <View pointerEvents="none" style={styles.bubble}>
          <View style={styles.bubbleBody}>
            {/* 小さい地図の中で、上の操作に重ならない大きさにとどめる。 */}
            <Text maxFontSizeMultiplier={1.3} style={styles.bubbleText}>
              {words.text}
            </Text>
          </View>
          <View style={styles.bubbleTip} />
        </View>
      )}
      <View pointerEvents="none" style={styles.status}>
        <View
          accessible
          accessibilityLabel={`再生中の値 走行距離 ${shown.distance}、走行時間 ${shown.time}、移動速度 ${shown.speed}`}
          style={[styles.statusBody, { backgroundColor: colors.surface }]}
        >
          {[shown.distance, shown.time, shown.speed].map((value, i) => (
            <Text key={i} maxFontSizeMultiplier={1.3} style={[styles.value, { color: colors.text }]}>
              {value}
            </Text>
          ))}
        </View>
      </View>
      <View style={[styles.controls, { backgroundColor: colors.surface }]}>
        <IconButton
          label={running ? '再生を一時停止' : shown.finished ? '最初から再生' : '再生を続ける'}
          onPress={toggle}
        >
          {!running && shown.finished ? (
            <Path
              d="M7 7.5A7 7 0 1 1 5 13M7 3V8H12"
              stroke={colors.primary}
              strokeWidth={2.2}
              fill="none"
            />
          ) : (
            <Path d={running ? 'M6 5H10V19H6ZM14 5H18V19H14Z' : playIcon} fill={colors.primary} />
          )}
        </IconButton>
        <IconButton label="車の種類" value={vehicles[vehicle]} onPress={() => void pickVehicle()}>
          {vehicle === 'motorcycle' ? (
            <G stroke={colors.primary} strokeWidth={2} fill="none" strokeLinejoin="round">
              <Circle cx={5.5} cy={16} r={3.5} />
              <Circle cx={18.5} cy={16} r={3.5} />
              <Path d="M5.5 16L9 11H15L11.5 16ZM18.5 16L15 7H12M5 10.5H9" />
            </G>
          ) : (
            <Path d={carIcon} fill={colors.primary} fillRule="evenodd" />
          )}
        </IconButton>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="再生の速さ"
          accessibilityValue={{ text: `${speed}倍` }}
          onPress={() => void pickSpeed()}
          style={styles.speed}
        >
          <Text maxFontSizeMultiplier={1.3} style={[styles.speedText, { color: colors.primary }]}>
            {speed}倍
          </Text>
        </Pressable>
        <IconButton label="再生を閉じる" onPress={close}>
          <Path d="M6 6L18 18M18 6L6 18" stroke={colors.primary} strokeWidth={2.2} />
        </IconButton>
      </View>
      {notice}
    </View>
  );
}

const playIcon = 'M8 5V19L19 12Z';

function IconButton({
  label,
  value,
  disabled,
  onPress,
  children,
}: {
  label: string;
  value?: string;
  disabled?: boolean;
  onPress: () => void;
  children: ReactNode;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityValue={value ? { text: value } : undefined}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.icon, { opacity: disabled ? 0.35 : pressed ? 0.6 : 1 }]}
    >
      <Svg width={24} height={24} viewBox="0 0 24 24">
        {children}
      </Svg>
    </Pressable>
  );
}

function Car({
  vehicle,
  direction,
  tiltDegrees,
}: {
  vehicle: PlaybackVehicle;
  direction: number;
  tiltDegrees: number;
}) {
  const { shadow, faces } = useMemo(
    () => drawCar(vehicle, direction * directionStepRad, (tiltDegrees * Math.PI) / 180),
    [vehicle, direction, tiltDegrees],
  );
  const half = carSize / 2;
  return (
    <Svg
      testID={`car-${vehicle}-${direction}`}
      width={carSize}
      height={carSize}
      viewBox={`${-half} ${-half} ${carSize} ${carSize}`}
    >
      {/* 縁をぼかす代わりに、薄い影を重ねる。 */}
      <Path
        d={shadow}
        fill="#000000"
        fillOpacity={0.28}
        stroke="#000000"
        strokeOpacity={0.12}
        strokeWidth={5}
        strokeLinejoin="round"
      />
      {/* 面と面の間に、細い隙間が見えないようにする。 */}
      {faces.map((f, i) => (
        <Path key={i} d={f.d} fill={f.color} stroke={f.color} strokeWidth={0.4} />
      ))}
    </Svg>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
  controls: {
    position: 'absolute',
    top: 8,
    right: 8,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 22,
  },
  icon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  speed: { minWidth: 48, height: 44, alignItems: 'center', justifyContent: 'center' },
  speedText: { fontSize: 15, fontWeight: '600' },
  // 吹き出しの先を、車のすぐ上に合わせる。
  bubble: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: '50%',
    paddingBottom: 30,
    alignItems: 'center',
  },
  bubbleBody: {
    backgroundColor: '#ffffff',
    borderRadius: 10,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  bubbleText: { color: '#d81b60', fontSize: 12, fontWeight: 'bold' },
  bubbleTip: {
    borderLeftWidth: 5,
    borderRightWidth: 5,
    borderTopWidth: 5,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
    borderTopColor: '#ffffff',
  },
  // 地図の下端にある Apple のロゴを隠さないよう、その上に置く。
  status: { position: 'absolute', left: 8, right: 8, bottom: 32, alignItems: 'center' },
  statusBody: {
    flexDirection: 'row',
    gap: 14,
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 5,
    opacity: 0.9,
  },
  value: { fontSize: 14, fontWeight: '600', fontVariant: ['tabular-nums'] },
});
