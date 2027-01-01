import { requireNativeView } from 'expo';
import type { ViewProps } from 'react-native';

export interface SegmentedControlProps extends ViewProps {
  labels: readonly string[];
  selectedIndex: number;
  onChoose: (event: { nativeEvent: { index: number } }) => void;
}

/** iOS 標準の UISegmentedControl。大きさは style で決める。 */
export const SegmentedControl = requireNativeView<SegmentedControlProps>('SegmentedControl');
