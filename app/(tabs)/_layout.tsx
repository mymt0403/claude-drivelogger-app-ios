import { NativeTabs } from 'expo-router/native-tabs';
import { useState } from 'react';

import { ExpandedContext } from '../../src/common/ExpandedContext';
import { useColors } from '../../src/common/theme';

const { Trigger } = NativeTabs;

/** iOS 標準のタブ。iOS 26 以降では、リキッドグラスで描かれる。 */
export default function TabsLayout() {
  const colors = useColors();
  const [expanded, setExpanded] = useState(false);
  return (
    <ExpandedContext value={{ expanded, setExpanded }}>
      {/* 地図を広げている間は、タブも隠す。 */}
      <NativeTabs hidden={expanded} tintColor={colors.primary} sidebarAdaptable={false}>
        <Trigger name="index">
          <Trigger.Icon src={require('../../assets/tabs/directions_car.png')} renderingMode="template" />
          <Trigger.Label>記録</Trigger.Label>
        </Trigger>
        <Trigger name="history">
          <Trigger.Icon src={require('../../assets/tabs/list.png')} renderingMode="template" />
          <Trigger.Label>一覧</Trigger.Label>
        </Trigger>
        <Trigger name="settings">
          <Trigger.Icon src={require('../../assets/tabs/settings.png')} renderingMode="template" />
          <Trigger.Label>設定</Trigger.Label>
        </Trigger>
      </NativeTabs>
    </ExpandedContext>
  );
}
