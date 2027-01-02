import { StyleSheet, View } from 'react-native';

import { confirm } from '../../common/dialogs';
import { mapNotice } from '../../common/notices';
import { useServices, useSettings } from '../../common/ServicesContext';
import { useColors } from '../../common/theme';
import { Button, Center } from '../../common/ui';
import type { TrackPoint } from '../../domain/models';
import type { TrackSummary } from '../../domain/trackAnalyzer';
import type { RouteStretch, TimeMark } from '../../domain/trackView';
import { AppleMap } from './AppleMap';
import { RouteSketch } from './RouteSketch';

const noMarks: readonly TimeMark[] = [];
const noLines: readonly (readonly TrackPoint[])[] = [];

export const confirmMapNotice = () => confirm('地図の表示について', mapNotice, '地図を表示する');

interface Props {
  stretches: readonly RouteStretch[];
  marks?: readonly TimeMark[];
  /** 削除や分割の対象として強調する線。 */
  highlight?: readonly (readonly TrackPoint[])[];
  speedColors?: boolean;
  /** 記録画面。線がなくても地図を出し、現在地を追いかける。 */
  live?: boolean;
  /** 現在地を示して追いかける。線だけの図では使わない。 */
  showsCurrent?: boolean;
  /** 走行を再生する記録。Apple の地図を表示している時だけ使える。 */
  playback?: TrackSummary;
}

/** ルートの表示。通信に同意した場合だけ Apple の地図を使い、それまでは線だけを描く。 */
export function RouteMap({
  stretches,
  marks = noMarks,
  highlight = noLines,
  speedColors = true,
  live = false,
  showsCurrent = false,
  playback,
}: Props) {
  const colors = useColors();
  const { settings, save } = useSettings(useServices().db);
  // 設定を読む前に線だけの図を出すと、地図に変わる時にちらつく。
  if (!settings) return <View style={[styles.fill, { backgroundColor: colors.surface }]} />;
  if (settings.mapNoticeAccepted && (live || stretches.length > 0)) {
    return (
      <AppleMap
        stretches={stretches}
        marks={marks}
        highlight={highlight}
        speedColors={speedColors && !live}
        live={live}
        showsCurrent={showsCurrent}
        playback={playback}
      />
    );
  }
  return (
    <View style={styles.fill}>
      {live && stretches.length === 0 ? (
        <View style={[styles.fill, { backgroundColor: colors.surface }]}>
          <Center>地図を表示すると、現在地と走った道を確かめられます</Center>
        </View>
      ) : (
        <RouteSketch
          stretches={stretches}
          marks={marks}
          highlight={highlight}
          speedColors={speedColors && !live}
          live={live}
        />
      )}
      {!settings.mapNoticeAccepted && (
        <View style={styles.accept}>
          <Button
            primary
            icon="map"
            label="地図を表示"
            onPress={() =>
              void confirmMapNotice().then((ok) => (ok ? save({ mapNoticeAccepted: true }) : null))
            }
          />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  accept: { position: 'absolute', right: 8, bottom: 8 },
});
