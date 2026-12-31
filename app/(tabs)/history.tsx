import { router } from 'expo-router';

import { HistoryScreen } from '../../src/features/history/HistoryScreen';

export default function History() {
  return (
    <HistoryScreen
      onOpen={(id) => router.push({ pathname: '/recording/[id]', params: { id } })}
    />
  );
}
