import { useImperativeHandle } from 'react';
import type { ReactNode, Ref } from 'react';
import { View } from 'react-native';

/** 地図は Windows で描けないため、渡された値と命令だけを確かめる。 */
export const mapCommands = {
  animateToRegion: jest.fn(),
  animateCamera: jest.fn(),
  setCamera: jest.fn(),
  pointForCoordinate: jest.fn(),
};

export default function MapView({ ref, ...props }: { ref?: Ref<unknown>; children?: ReactNode }) {
  useImperativeHandle(ref, () => mapCommands);
  return <View {...props} />;
}
export const Marker = (props: { children?: ReactNode }) => <View testID="marker" {...props} />;
export const Polyline = (props: object) => <View testID="line" {...props} />;
