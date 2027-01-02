import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { openServices } from '../src/common/services';
import type { Services } from '../src/common/services';
import { ServicesContext } from '../src/common/ServicesContext';
import { useColors } from '../src/common/theme';
import { Center } from '../src/common/ui';

export default function Layout() {
  const colors = useColors();
  const [services, setServices] = useState<Services | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    openServices().then(setServices, (e: unknown) =>
      setError(e instanceof Error ? e.message : String(e)),
    );
  }, []);
  if (!services) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background }}>
        <Center>{error ? `データを開けませんでした（${error}）。` : '準備中'}</Center>
      </View>
    );
  }
  return (
    <ServicesContext value={services}>
      <StatusBar style="auto" />
      <Stack
        screenOptions={{
          headerBackTitle: '戻る',
          headerStyle: { backgroundColor: colors.background },
          headerTintColor: colors.primary,
          headerTitleStyle: { color: colors.text },
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        {/* 地図やグラフを指で動かすため、横に払って戻る操作は受け付けない。 */}
        <Stack.Screen
          name="recording/[id]"
          options={{ title: '記録の詳細', gestureEnabled: false }}
        />
      </Stack>
    </ServicesContext>
  );
}
