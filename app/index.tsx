import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { openServices } from '../src/app/services';
import type { Services } from '../src/app/services';
import { useColors } from '../src/app/theme';
import { RecordingScreen } from '../src/features/recording/RecordingScreen';

export default function Index() {
  const colors = useColors();
  const [services, setServices] = useState<Services | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    openServices().then(setServices, (e: unknown) =>
      setError(e instanceof Error ? e.message : String(e)),
    );
  }, []);
  if (services) return <RecordingScreen services={services} />;
  return (
    <View style={[styles.center, { backgroundColor: colors.background }]}>
      <Text style={{ color: error ? colors.error : colors.muted }}>
        {error ? `データを開けませんでした（${error}）。` : '準備中'}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
});
