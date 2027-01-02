import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { Alert } from 'react-native';

import { mapCommands } from '../../__mocks__/react-native-maps';
import type { TrackPoint } from '../../src/domain/models';
import { analyzeTrack } from '../../src/domain/trackAnalyzer';
import { DetailScreen } from '../../src/features/detail/DetailScreen';
import { drawCar } from '../../src/features/route/carModel';
import { cameraAltitude, tappedBubble } from '../../src/features/route/mapLayout';
import { arrivals, departures, RoutePlayer } from '../../src/features/route/RoutePlayer';
import { MapProjection, projectedLine } from '../../src/features/route/mapProjection';
import type { PlayerCamera, RoutePlayerHandle } from '../../src/features/route/RoutePlayer';
import { addRecording, Workspace } from '../data/support';
import { answerChoice, answerConfirm, openApp, press } from './support';
import type { TestApp } from './support';

jest.mock('expo-keep-awake', () => ({
  activateKeepAwakeAsync: jest.fn(async () => {}),
  deactivateKeepAwake: jest.fn(async () => {}),
}));

/** 地図は、画面の上から100の所にある。 */
jest.mock('../../src/common/pageOrigin', () => ({ pageOrigin: async () => ({ x: 0, y: 100 }) }));

const metersPerDegree = 111195.08;
/** 10 m/s で100秒、赤道から進む。north と east は、進む向きの割合。 */
const drive = (north = 1, east = 0): TrackPoint[] =>
  Array.from({ length: 101 }, (_, i) => ({
    seq: i,
    timeUtcMs: 0,
    elapsedMs: i * 1000,
    lat: (i * 10 * north) / metersPerDegree,
    lon: (i * 10 * east) / metersPerDegree,
    horizontalAccuracyM: null,
    altitudeM: null,
    verticalAccuracyM: null,
    speedMps: 10,
    speedAccuracyMps: null,
    bearingDeg: null,
    bearingAccuracyDeg: null,
  })) as unknown as TrackPoint[];

let space: Workspace;
let app: TestApp;
let cameras: PlayerCamera[];
let active: boolean[];
let taps: number[][];
let frames: Map<number, (now: number) => void>;
let now: number;
const player: { current: RoutePlayerHandle | null } = { current: null };

beforeEach(async () => {
  space = new Workspace();
  app = await openApp(space);
  [cameras, active, taps, frames, now] = [[], [], [], new Map(), 0];
  let id = 0;
  jest.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((f) => {
    frames.set(++id, f);
    return id;
  });
  jest.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation((n) => void frames.delete(n ?? 0));
  jest.mocked(activateKeepAwakeAsync).mockClear();
  jest.mocked(deactivateKeepAwake).mockClear();
  Object.values(mapCommands).forEach((f) => f.mockReset());
});
afterEach(async () => {
  jest.useRealTimers();
  jest.restoreAllMocks();
  await space.dispose();
});

/** 画面の更新を、100ミリ秒ごとに進める。 */
const run = (ms: number) =>
  act(async () => {
    for (let t = 0; t <= ms; t += 100) {
      const due = [...frames.values()];
      frames.clear();
      due.forEach((f) => f(now));
      now += 100;
    }
    // 最初の1回は、時刻を覚えるだけで進まない。
    now -= 100;
  });

const show = async (points: TrackPoint[], accepted = true) => {
  if (accepted) await app.services.db.putSettings({ playback_notice_accepted: 'true' });
  const track = analyzeTrack({ points, totalElapsedMs: 105000 });
  await render(
    app.wrap(
      <RoutePlayer
        ref={player}
        track={track}
        onCamera={(c) => void cameras.push(c)}
        onActive={(a) => void active.push(a)}
        onTap={(x, y) => void taps.push([x, y])}
      />,
    ),
  );
  await waitFor(() => expect(screen.getByLabelText('走行を再生')).toBeEnabled());
};
const play = async () => {
  await press('走行を再生');
  await screen.findByLabelText('再生を閉じる');
};
const meters = () => cameras.at(-1)!.lat * metersPerDegree;
const values = () => screen.getByLabelText(/^再生中の値/).props.accessibilityLabel as string;
const said = (words: string[]) => words.some((w) => screen.queryByText(w) != null);
const touch = (type: string, ...xs: number[]) =>
  fireEvent(screen.getByTestId('player'), type, {
    nativeEvent: {
      touches: xs.map((x) => ({ locationX: x, locationY: 100, pageX: x, pageY: 100 })),
    },
  });

test('初回だけ注意を示し、車を中心に10倍で進む', async () => {
  const alert = answerConfirm(false);
  await show(drive(), false);
  await press('走行を再生');
  expect(alert.mock.calls[0][1]).toContain('自宅や勤務先');
  expect(cameras).toEqual([]);
  answerConfirm();
  await play();
  expect(cameras[0]).toMatchObject({ lat: 0, zoom: 17, tiltDegrees: 45 });
  expect(screen.getByTestId('car-sedan-0')).toBeTruthy();
  expect(values()).toBe('再生中の値 走行距離 0.00 km、走行時間 00:00:00、移動速度 36.0 km/h');
  expect(screen.getByText(/^0\.00 km\s00:00:00\s36\.0 km\/h$/)).toBeTruthy();
  expect(activateKeepAwakeAsync).toHaveBeenCalledTimes(1);
  await run(1000);
  // 10 m/s の走行を、1秒で100 m 進める。
  expect(meters()).toBeCloseTo(100, 0);

  await press('再生を閉じる');
  expect(screen.queryByTestId('player')).toBeNull();
  expect(active.at(-1)).toBe(false);
  expect(deactivateKeepAwake).toHaveBeenCalledTimes(1);
  expect(frames.size).toBe(0);
  const asked = jest.mocked(Alert.alert).mock.calls.length;
  await play();
  expect(jest.mocked(Alert.alert).mock.calls).toHaveLength(asked);
  // 再生したまま画面を離れても、画面の消灯を妨げ続けない。
  await screen.unmount();
  expect(deactivateKeepAwake).toHaveBeenCalledTimes(2);
  expect(frames.size).toBe(0);
});

test('一時停止し、速さを変え、終点では記録全体の値になり、やり直せる', async () => {
  await show(drive());
  await play();
  await run(1000);
  await press('再生を一時停止');
  const paused = meters();
  await run(1000);
  expect(meters()).toBe(paused);
  expect(values()).toBe('再生中の値 走行距離 0.10 km、走行時間 00:00:10、移動速度 36.0 km/h');

  answerChoice('120倍');
  await press('再生の速さ');
  expect(await screen.findByText('120倍')).toBeTruthy();
  await press('再生を続ける');
  await run(1500);
  expect(meters()).toBeCloseTo(1000, 0);
  expect(values()).toContain('走行距離 1.00 km、走行時間 00:01:45');
  expect(deactivateKeepAwake).toHaveBeenCalledTimes(2);
  await press('最初から再生');
  expect(meters()).toBe(0);
});

test('長く止まった後は、飛ばさずに続きから進む', async () => {
  await show(drive());
  await play();
  await run(500);
  const before = meters();
  now += 60000;
  await run(0);
  expect(meters() - before).toBeCloseTo(10, 0);
});

test('2本の指で縮尺を変えても車は中心のままで、1本の指では動かない', async () => {
  await show(drive());
  await play();
  await press('再生を一時停止');
  await touch('responderGrant', 100);
  await touch('responderMove', 100, 200);
  await touch('responderMove', 50, 250);
  await touch('responderRelease');
  expect(cameras.at(-1)).toMatchObject({ lat: 0, lon: 0, zoom: 18 });
  const count = cameras.length;
  await touch('responderGrant', 100);
  await touch('responderMove', 180);
  await touch('responderRelease');
  expect(cameras).toHaveLength(count);
  expect(taps).toEqual([]);
  // 縮小しすぎない。傾きは浅くなる。
  await touch('responderGrant', 0, 300);
  await touch('responderMove', 0, 300);
  await touch('responderMove', 149, 150);
  expect(cameras.at(-1)).toMatchObject({ zoom: 10, tiltDegrees: 15 });
  await touch('responderGrant', 70);
  await touch('responderRelease');
  expect(taps).toEqual([[70, 100]]);
});

test('出発と到着で、吹き出しを3秒だけ出す', async () => {
  for (const words of [departures, arrivals]) {
    expect(new Set(words).size).toBe(5);
    expect(words.every((w) => w.length <= 10)).toBe(true);
  }
  await show(drive());
  await play();
  expect(said(departures)).toBe(true);
  // 3秒の待ち時間だけを進める。
  const pass = async (ms: number) => act(async () => jest.advanceTimersByTime(ms));
  await press('再生を閉じる');
  expect(said(departures)).toBe(false);
  jest.useFakeTimers({ doNotFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'nextTick', 'setImmediate'] });
  await play();
  await pass(2900);
  expect(said(departures)).toBe(true);
  await pass(200);
  expect(said(departures)).toBe(false);
  await run(10000);
  expect(said(arrivals)).toBe(true);
  await pass(3100);
  expect(said(arrivals)).toBe(false);
});

test('途中の時点から再生し、再生中や終わった後も移れる', async () => {
  await show(drive());
  await act(async () => player.current!.playFrom(50000));
  await screen.findByLabelText('再生を一時停止');
  expect(meters()).toBeCloseTo(500, 0);
  // 始点から走り出した時だけ、出発の言葉を出す。
  expect(said(departures)).toBe(false);
  await act(async () => player.current!.playFrom(20000));
  expect(meters()).toBeCloseTo(200, 0);
  await run(9000);
  expect(screen.getByLabelText('最初から再生')).toBeTruthy();
  await act(async () => player.current!.playFrom(10000));
  expect(screen.getByLabelText('再生を一時停止')).toBeTruthy();
  expect(meters()).toBeCloseTo(100, 0);
});

test('車の種類を選んで保存し、進む方向に最も近い32方向を向く', async () => {
  // 北から東へ30度の道。最も近いのは33.75度で、3番目。
  await show(drive(0.866, 0.5));
  await play();
  expect(screen.getByTestId('car-sedan-3')).toBeTruthy();
  answerChoice('バイク');
  await press('車の種類');
  expect(await screen.findByTestId('car-motorcycle-3')).toBeTruthy();
  expect(await app.services.db.settingValues()).toMatchObject({ playback_vehicle: 'motorcycle' });
});

test('動いていない記録では、再生できないことを伝える', async () => {
  await show(drive().slice(0, 1));
  await press('走行を再生');
  expect(await screen.findByText(/再生できません/)).toBeTruthy();
  expect(cameras).toEqual([]);
});

test('車は、前を画面の上に向けて描き、見える面だけを出す', () => {
  const top = (d: string) => Math.min(...[...d.matchAll(/ (-?[\d.]+)/g)].map((m) => Number(m[1])));
  for (const v of ['sedan', 'kei', 'compact', 'motorcycle'] as const) {
    const north = drawCar(v, 0, 0);
    expect(north.faces.length).toBeGreaterThan(3);
    expect(JSON.stringify(north)).not.toMatch(/NaN|Infinity/);
  }
  // 真上から見ると、灯火は前後とも見えない。傾けると、後ろの赤い灯火だけが見える。
  const red = (c: string) => /^rgb\(\d+,0,0\)$/.test(c);
  expect(drawCar('sedan', 0, 0).faces.some((f) => red(f.color))).toBe(false);
  expect(drawCar('sedan', 0, 0.7).faces.filter((f) => red(f.color))).toHaveLength(2);
  expect(drawCar('sedan', Math.PI, 0.7).faces.some((f) => red(f.color))).toBe(false);
  // 影の長さは 2.25 m、1 m は13ポイント。
  expect(top(drawCar('sedan', 0, 0).shadow)).toBeCloseTo(-29.25);
  expect(top(drawCar('sedan', Math.PI / 2, 0).shadow)).toBeCloseTo(-13);
});

test('地図のカメラの高さと、押した吹き出しの判定', () => {
  const height = cameraAltitude(17, 0, 0, 400);
  expect(height).toBeCloseTo(891.5, 0);
  expect(cameraAltitude(18, 0, 0, 400)).toBeCloseTo(height / 2);
  expect(cameraAltitude(17, 60, 0, 400)).toBeCloseTo(height / 2);
  expect(cameraAltitude(17, 0, 60, 400)).toBeCloseTo(height / 2);
  const places = [{ x: 100, y: 100 }, { x: 120, y: 100 }];
  expect(tappedBubble(105, 80, places)).toBe(0);
  expect(tappedBubble(116, 80, places)).toBe(1);
  expect(tappedBubble(105, 120, places)).toBe(-1);
});

test('再生中の線と印の位置を、地図のカメラから求める', () => {
  const at = (latitude: number, longitude: number) => ({ latitude, longitude });
  const view = { lat: 0, lon: 0, zoom: 17, tiltDegrees: 0, width: 400, height: 300 };
  // 縮尺17では、赤道の経度0.001度が約93ポイント。
  const step = (256 * 2 ** 17) / 360 / 1000;
  const flat = new MapProjection(view);
  expect(flat.point(at(0, 0))).toEqual({ x: 200, y: 150 });
  expect(flat.point(at(0.001, 0.001))!.x).toBeCloseTo(200 + step);
  expect(flat.point(at(0.001, 0.001))!.y).toBeCloseTo(150 - step);
  expect(flat.point(at(0, 0.01))).toBeNull();
  // 傾けると、奥は小さく、手前は大きく見える。
  const tilted = new MapProjection({ ...view, tiltDegrees: 45 });
  const far = tilted.point(at(0.001, 0.001))!;
  const near = tilted.point(at(-0.001, 0.001))!;
  expect(far.x).toBeLessThan(200 + step);
  expect(near.x).toBeGreaterThan(200 + step);
  expect(150 - far.y).toBeLessThan(near.y - 150);

  const draw = (p: MapProjection, ...coordinates: { latitude: number; longitude: number }[]) =>
    p.path(projectedLine({ key: 'a', color: '#000000', width: 5, coordinates }));
  expect(draw(flat, at(0, 0), at(0, 0.001))).toBe(`M200.0 150.0L${(200 + step).toFixed(1)} 150.0`);
  // 画面の外の点をつなぐ線も、横切る部分だけを描く。見えない線は描かない。
  expect(draw(flat, at(0, -1), at(0, 1))).toBe('M-10.0 150.0L410.0 150.0');
  expect(draw(flat, at(1, -1), at(1, 1))).toBe('');
  expect(draw(flat, at(0, -1), at(0, 0), at(1, 0), at(1, 1), at(0, 1), at(0, 0)).match(/M/g)).toHaveLength(2);
  // カメラの後ろまで続く線でも、値が壊れない。
  expect(draw(tilted, at(-1, 0), at(1, 0))).toMatch(/^M200\.0 310\.0L200\.0 -10\.0$/);
});

test('詳細画面の地図で再生し、吹き出しから始め、閉じるとルート全体に戻す (A-36, A-45)', async () => {
  await addRecording(app.services.db, 'a', { seconds: 2000 });
  await app.services.db.putSettings({ playback_notice_accepted: 'true', map_notice_accepted: 'true' });
  await render(app.wrap(<DetailScreen id="a" onClose={() => {}} onOpen={() => {}} />));
  const map = await screen.findByTestId('map');
  expect(map.props.pitchEnabled).toBe(false);
  expect(screen.queryAllByTestId('line')).not.toHaveLength(0);
  // 端末の向きが変わったら、範囲を合わせ直す。
  const layout = (width: number, height: number) =>
    fireEvent(screen.getByTestId('map-area'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width, height } } });
  await layout(400, 300);
  expect(mapCommands.animateToRegion).not.toHaveBeenCalled();
  await layout(430, 200);
  await layout(430, 200);
  expect(mapCommands.animateToRegion).toHaveBeenCalledTimes(1);
  mapCommands.animateToRegion.mockClear();
  await waitFor(() => expect(screen.getByLabelText('走行を再生')).toBeEnabled());
  // 15分と30分の吹き出し。離した位置が遠いか、指が2本なら、地図の操作とみなす。
  mapCommands.pointForCoordinate.mockReset();
  const finger = (pageX: number, pageY: number) => ({ pageX, pageY });
  const touchMap = async (to: number, fingers = 1) => {
    const surface = screen.getByTestId('map-surface');
    const touches = [finger(250, 210), finger(300, 210)].slice(0, fingers);
    await fireEvent(surface, 'touchStart', { nativeEvent: { ...touches[0], touches } });
    await fireEvent(surface, 'touchEnd', { nativeEvent: { ...finger(to, 210), touches: [] } });
  };
  await touchMap(280);
  await touchMap(250, 2);
  expect(mapCommands.pointForCoordinate).not.toHaveBeenCalled();
  mapCommands.pointForCoordinate.mockResolvedValueOnce({ x: 100, y: 120 });
  mapCommands.pointForCoordinate.mockResolvedValueOnce({ x: 250, y: 120 });
  await touchMap(252);
  await screen.findByLabelText('再生を閉じる');
  // 切ったままだと、傾きが無視される。
  expect(screen.getByTestId('map').props.pitchEnabled).toBe(true);
  // 再生中の線は、地図の部品に描かせず、上に重ねる。
  expect(screen.queryAllByTestId('line')).toHaveLength(0);
  const drawn = () => screen.getAllByTestId('playback-line').map((l) => l.props.d).join();
  const before = drawn();
  expect(mapCommands.setCamera).toHaveBeenCalledWith(expect.objectContaining({ pitch: 45, heading: 0 }));
  expect(values()).toContain('走行時間 00:30:00');

  // 再生中は、押した位置の吹き出しへ移る。
  mapCommands.pointForCoordinate.mockResolvedValueOnce({ x: 100, y: 120 });
  mapCommands.pointForCoordinate.mockResolvedValueOnce({ x: 250, y: 120 });
  await touch('responderGrant', 100);
  await touch('responderRelease');
  await waitFor(() => expect(values()).toContain('走行時間 00:15:00'));
  expect(drawn()).not.toBe(before);

  await press('再生を一時停止');
  const { altitude } = mapCommands.setCamera.mock.lastCall![0];
  await layout(400, 400);
  expect(mapCommands.setCamera.mock.lastCall![0].altitude).toBeCloseTo(altitude * 2);
  expect(mapCommands.animateToRegion).not.toHaveBeenCalled();
  await press('再生を閉じる');
  expect(mapCommands.setCamera).toHaveBeenLastCalledWith({ pitch: 0 });
  expect(screen.queryAllByTestId('line')).not.toHaveLength(0);
  expect(screen.queryAllByTestId('playback-line')).toHaveLength(0);
  expect(mapCommands.animateToRegion).toHaveBeenCalledTimes(1);

  // 編集の画面を開いたら、裏で再生を続けない。
  await play();
  await press('不要な区間を削除');
  expect(frames.size).toBe(0);
});
