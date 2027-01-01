import { useWindowDimensions } from 'react-native';

/** 横向きか。高さが足りないため、地図と値を左右に分ける（A-32）。 */
export function useLandscape(): boolean {
  const { width, height } = useWindowDimensions();
  return width > height;
}
