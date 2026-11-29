import type { PitchHistoryPoint } from '@mlt/ui-components/canvas';

export const LANDING_TRAIL_WINDOW_MS = 8000;
const SWEEP_PERIOD_MS = 6000;
const SAMPLE_COUNT = 129;

export function createLandingPitchHistory(timeMs: number, minMidi: number, maxMidi: number): PitchHistoryPoint[] {
  return Array.from({ length: SAMPLE_COUNT }, (_, index) => {
    const ageMs = LANDING_TRAIL_WINDOW_MS * (1 - index / (SAMPLE_COUNT - 1));
    const time = timeMs - ageMs;
    const sweep = (1 + Math.cos(time * (2 * Math.PI / SWEEP_PERIOD_MS))) / 2;
    const midi = minMidi + (maxMidi - minMidi) * sweep;
    return { time, midi, frequency: 440 * Math.pow(2, (midi - 69) / 12), clarity: 1 };
  });
}
