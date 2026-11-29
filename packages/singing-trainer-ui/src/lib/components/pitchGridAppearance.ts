/** Shared geometry for the trainer canvas and its solfege rows. */
export const SINGING_GRID = {
  cellWidth: 20,
  preferredCellHeight: 40,
  minCellHeight: 20,
  rightLegendBreakpoint: 720,
  legendLabelScale: 1.2,
  judgmentLineColor: '#adb5bd',
  referenceLineColor: '#495057',
  speakingPitchLineColor: '#ff0000',
} as const;

export function singingLegendWidth(cellHeight: number): number {
  return 2 * cellHeight * 1.61803;
}

export function singingPitchSizes(cellHeight: number, trailScale: number) {
  return {
    circleRadius: cellHeight * 0.61803 / 2 * trailScale,
    indicatorRadius: cellHeight / 2,
  };
}

export function singingJudgmentLineWidth(cellHeight: number): number {
  return Math.max(1.25, Math.min(7, cellHeight / 40 * 3));
}

/** Choose the visible occurrence of the tonic nearest to the anchor pitch. */
export function nearestVisibleTonicMidi(tonicPitchClass: number, anchorMidi: number, minMidi: number, maxMidi: number): number | undefined {
  const minOctave = Math.ceil((minMidi - tonicPitchClass) / 12);
  const maxOctave = Math.floor((maxMidi - tonicPitchClass) / 12);
  if (minOctave > maxOctave) return undefined;
  const nearestOctave = Math.round((anchorMidi - tonicPitchClass) / 12);
  return tonicPitchClass + 12 * Math.max(minOctave, Math.min(maxOctave, nearestOctave));
}

/** Student Notation uses two half-height columns per quarter-note circle. */
export function squareGridViewDurationMs(width: number, cellHeight: number, tempoBpm: number): number {
  return width * 60_000 / (Math.max(1, cellHeight) * Math.max(20, tempoBpm));
}
