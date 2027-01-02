import { isRunningInExpoGo, requireNativeView } from 'expo';
import type { ComponentType } from 'react';
import type { ViewProps } from 'react-native';

export interface SegmentedControlProps extends ViewProps {
  labels: readonly string[];
  selectedIndex: number;
  onChoose: (event: { nativeEvent: { index: number } }) => void;
}

/** iOS 標準の UISegmentedControl。大きさは style で決める。 */
export const SegmentedControl: ComponentType<SegmentedControlProps> =
  __DEV__ && isRunningInExpoGo()
    ? // Swift の部品が入らない Expo Go では、代わりを使う。製品版のまとめには入らない。
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      (require('../../src/preview/PreviewSegmentedControl') as typeof import('../../src/preview/PreviewSegmentedControl'))
        .PreviewSegmentedControl
    : requireNativeView<SegmentedControlProps>('SegmentedControl');
