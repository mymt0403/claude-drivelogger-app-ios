import type { SpeedBand } from '../../domain/speedBand';

export const highlightColor = '#d500f9';
/** 速度で色分けしない場合の線。 */
export const plainRouteColor = '#ff6d00';
export const startColor = '#1565c0';
export const finishColor = '#4a148c';

export const speedBands: { band: SpeedBand | null; color: string; label: string }[] = [
  { band: 'under20', color: '#2e7d32', label: '20未満' },
  { band: 'from20', color: '#9ccc3c', label: '20〜40' },
  { band: 'from40', color: '#fdd835', label: '40〜60' },
  { band: 'from60', color: '#fb8c00', label: '60〜80' },
  { band: 'over80', color: '#d32f2f', label: '80以上' },
  { band: null, color: '#78909c', label: '未計測' },
];
export const speedColor = (band: SpeedBand | null) =>
  speedBands.find((b) => b.band === band)!.color;
