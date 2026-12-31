import { Stack, useLocalSearchParams } from 'expo-router';

import { LegalScreen } from '../../src/features/settings/LegalScreen';
import { legalDocuments } from '../../src/features/settings/legalText';
import type { LegalId } from '../../src/features/settings/legalText';

export default function Legal() {
  const { id } = useLocalSearchParams<{ id: LegalId }>();
  return (
    <>
      <Stack.Screen options={{ title: legalDocuments[id].title }} />
      <LegalScreen id={id} />
    </>
  );
}
