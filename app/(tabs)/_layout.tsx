import { Tabs } from 'expo-router';
import type { ColorValue } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

import { useColors } from '../../src/common/theme';

const icon = (d: string) =>
  function Icon({ color }: { color: ColorValue }) {
    return (
      <Svg width={24} height={24} viewBox="0 0 24 24">
        {d === '' ? (
          <Circle cx={12} cy={12} r={8} fill={color} />
        ) : (
          <Path d={d} stroke={color} strokeWidth={2} strokeLinecap="round" fill="none" />
        )}
      </Svg>
    );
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
      <Tabs.Screen name="index" options={{ title: '記録', tabBarIcon: icon('') }} />
      <Tabs.Screen name="history" options={{ title: '一覧', tabBarIcon: icon('M5 6H19M5 12H19M5 18H19') }} />
      <Tabs.Screen
        name="settings"
        options={{ title: '設定', tabBarIcon: icon('M4 8H11M17 8H20M14 5V11M4 16H7M13 16H20M10 13V19') }}
      />
    </Tabs>
  );
}
