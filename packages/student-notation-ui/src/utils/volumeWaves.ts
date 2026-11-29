export function getVolumeWaveCount(level: number): 0 | 1 | 2 {
  if (level <= 0) return 0;
  return level <= 0.5 ? 1 : 2;
}
