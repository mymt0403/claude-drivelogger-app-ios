import type { ComponentRef } from 'react';
import type { View } from 'react-native';

/** 部品の左上の、指の位置（pageX・pageY）と同じ基準での位置。 */
export const pageOrigin = (view: ComponentRef<typeof View>) =>
  new Promise<{ x: number; y: number }>((resolve) =>
    view.measure((_x, _y, _width, _height, x, y) => resolve({ x, y })),
  );
