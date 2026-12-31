import { router } from 'expo-router';

import { SettingsScreen } from '../../src/features/settings/SettingsScreen';

export default function Settings() {
  return (
    <SettingsScreen
      onOpenLegal={(id) => router.push({ pathname: '/legal/[id]', params: { id } })}
    />
  );
}
