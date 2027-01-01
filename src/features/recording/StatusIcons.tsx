import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

import { useColors } from '../../common/theme';
import { healthText } from '../../domain/recorderHealth';
import type { Health } from '../../domain/recorderHealth';
import type { RecordingView } from './useRecorder';

const size = 28;
const body =
  'M3 20V12L5.3 6.2Q5.8 5 7 5H17Q18.2 5 18.7 6.2L21 12V20H18V18H6V20ZM5.6 11H18.4L16.8 7H7.2ZM5 14.5A1.5 1.5 0 1 0 8 14.5A1.5 1.5 0 1 0 5 14.5ZM16 14.5A1.5 1.5 0 1 0 19 14.5A1.5 1.5 0 1 0 16 14.5Z';

/** 記録の状態を示す車の印（A-18）。未記録は白黒の輪郭、記録中は赤い点を添える。 */
export function StateIcon({ state }: { state: RecordingView['state'] }) {
  const colors = useColors();
  const idle = state === 'idle' || state === 'loading';
  const fill = state === 'interrupted' ? colors.error : state === 'paused' ? colors.muted : colors.primary;
  return (
    <Svg width={44} height={40} viewBox="0 0 44 40" accessible={false}>
      <Circle
        cx={20}
        cy={20}
        r={19}
        fill={idle ? 'none' : fill}
        stroke={idle ? colors.muted : 'none'}
        strokeWidth={2}
      />
      <Path
        d={body}
        transform="translate(8 7)"
        fill={idle ? colors.muted : colors.background}
        fillRule="evenodd"
      />
      {!idle && <Circle cx={34} cy={31} r={8.5} fill="#ffffff" stroke="#424242" />}
      {state === 'recording' && <Circle cx={34} cy={31} r={5} fill="#e53935" />}
      {state === 'paused' && <Path d="M32 27.5V34.5M36 27.5V34.5" stroke="#424242" strokeWidth={2.2} />}
      {state === 'interrupted' && <Path d="M34 26.5V32M34 34V36" stroke="#424242" strokeWidth={2.4} />}
    </Svg>
  );
}

/** GPSの状態を示す印（A-17）。色だけに頼らず、形でも区別する。説明は読み上げで伝える。 */
export function GpsIcon({ health }: { health: Health }) {
  const colors = useColors();
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={healthText[health]}
      style={styles.gps}
    >
      {health === 'waitingFirstFix' ? (
        <ActivityIndicator style={styles.icon} color={colors.primary} />
      ) : (
        <Svg width={size} height={size} viewBox="0 0 28 28">
          {health === 'ok' ? (
            <>
              <Circle cx={14} cy={14} r={12} fill="#2e7d32" />
              <Path d="M8.5 14.5L12.5 18.5L20 10.5" stroke="#ffffff" strokeWidth={2.6} fill="none" />
            </>
          ) : health === 'lowAccuracy' ? (
            <>
              <Path d="M14 3L27 25H1Z" fill="#ffc107" />
              <Path d="M14 11V18M14 20.5V23" stroke="#212121" strokeWidth={2.6} />
            </>
          ) : health === 'noSignal' ? (
            <Path
              d="M4.5 4.5L23.5 23.5M14 3A11 11 0 1 0 14 25A11 11 0 1 0 14 3"
              stroke={colors.error}
              strokeWidth={2.6}
              fill="none"
            />
          ) : (
            <>
              <Circle cx={14} cy={14} r={12} fill={colors.error} />
              <Path d="M14 7.5V15.5M14 18V21" stroke={colors.background} strokeWidth={2.8} />
            </>
          )}
        </Svg>
      )}
      <Text allowFontScaling={false} style={[styles.gpsText, { color: colors.text }]}>
        GPS
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  gps: { alignItems: 'center' },
  icon: { width: size, height: size },
  gpsText: { fontSize: 11 },
});
