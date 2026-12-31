import { router, useLocalSearchParams } from 'expo-router';

import { DetailScreen } from '../../src/features/detail/DetailScreen';

export default function Recording() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <DetailScreen
      key={id}
      id={id}
      onClose={() => router.back()}
      onOpen={(kept) => router.replace({ pathname: '/recording/[id]', params: { id: kept } })}
    />
  );
}
