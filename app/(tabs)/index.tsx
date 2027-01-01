import { useNavigation } from 'expo-router';
import { useEffect, useState } from 'react';

import { useColors } from '../../src/common/theme';
import { RecordingScreen } from '../../src/features/recording/RecordingScreen';

export default function Recording() {
  const navigation = useNavigation();
  const { background } = useColors();
  const [expanded, setExpanded] = useState(false);
  // 地図を広げている間は、下のタブも隠す。
  useEffect(() => {
    navigation.setOptions({
      tabBarStyle: expanded ? { display: 'none' } : { backgroundColor: background },
    });
  }, [navigation, expanded, background]);
  return <RecordingScreen expanded={expanded} onExpand={setExpanded} />;
}
