/** 要件4.4.3の速度帯。 */
export type SpeedBand = 'under20' | 'from20' | 'from40' | 'from60' | 'over80';

export function speedBandOf(kmh: number): SpeedBand {
  if (kmh < 20) return 'under20';
  if (kmh < 40) return 'from20';
  if (kmh < 60) return 'from40';
  if (kmh < 80) return 'from60';
  return 'over80';
}
