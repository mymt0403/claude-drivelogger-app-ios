import { Tabs } from 'expo-router';
import type { ColorValue } from 'react-native';

import type { IconName } from '../../src/common/icons';
import { useColors } from '../../src/common/theme';
import { Icon } from '../../src/common/ui';

const icon = (name: IconName) =>
  function TabIcon({ color }: { color: ColorValue }) {
    return <Icon name={name} color={color as string} />;
  };

export default function TabsLayout() {
  const colors = useColors();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.muted,
        tabBarStyle: { backgroundColor: colors.background },
      }}
    >
      <Tabs.Screen name="index" options={{ title: '記録', tabBarIcon: icon('directions_car') }} />
      <Tabs.Screen name="history" options={{ title: '一覧', tabBarIcon: icon('list') }} />
      <Tabs.Screen
        name="settings"
        options={{ title: '設定', tabBarIcon: icon('settings') }}
      />
    </Tabs>
  );
}
