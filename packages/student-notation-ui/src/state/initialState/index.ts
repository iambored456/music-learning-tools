// js/state/initialState/index.ts
import { getInitialRhythmState } from './rhythm.ts';
import { getInitialTimbresState } from './timbres.ts';
import { fullRowData as masterRowData } from '../pitchData.ts';
import type { AppState } from '@mlt/types';

function resolvePitchRangeFromToneNotes(topToneNote: string, bottomToneNote: string) {
  const topIndex = masterRowData.findIndex(row => row.toneNote === topToneNote);
  const bottomIndex = masterRowData.findIndex(row => row.toneNote === bottomToneNote);
  if (topIndex === -1 || bottomIndex === -1) {
    return null;
  }
  return {
    topIndex: Math.min(topIndex, bottomIndex),
    bottomIndex: Math.max(topIndex, bottomIndex)
  };
}

const DEFAULT_PITCH_RANGE = resolvePitchRangeFromToneNotes('G5', 'C4') ?? {
  topIndex: 0,
  bottomIndex: Math.max(0, (masterRowData?.length || 1) - 1)
};

/**
 * PITCH DATA ARCHITECTURE
 * =======================
 *
 * fullRowData: Contains the COMPLETE pitch gamut (A0-C8 plus a visual top boundary row).
 *              This is NEVER sliced - all pitches are always available.
 *              Used for: pitch lookups, playback, data persistence.
 *
 * pitchRange:  Defines the currently visible pitch *viewport* into fullRowData (the gamut).
 *              { topIndex, bottomIndex } are indices into fullRowData/masterRowData.
 *              Used for: viewport calculations, canvas rendering bounds.
 *
 * This separation ensures:
 * - Notes outside the viewport still play back correctly
 * - Pitch data is always available regardless of scroll/zoom position
 * - Rendering is virtualized (only visible rows drawn) for performance
 *
 * See src/utils/rowCoordinates.ts for coordinate system documentation.
 */

export const initialState: AppState = {
  // --- Data & History ---
  placedNotes: [],
  placedChords: [],
  tonicSignGroups: {},
  sixteenthStampPlacements: [],
  sixteenthThreeStampPlacements: [],
  tripletStampPlacements: [],
  annotations: [],
  lassoSelection: {
    selectedItems: [],
    convexHull: null,
    isActive: false
  },
  history: [ { ...getInitialRhythmState(), notes: [], tonicSignGroups: {}, timbres: getInitialTimbresState().timbres, placedChords: [], sixteenthStampPlacements: [], sixteenthThreeStampPlacements: [], tripletStampPlacements: [], annotations: [], lassoSelection: { selectedItems: [], convexHull: null, isActive: false } } ],
  historyIndex: 0,
  // Full pitch gamut - NEVER sliced. Includes the visual-only top boundary row (used to show C8's top half-cell).
  fullRowData: [...masterRowData],
  pitchRange: DEFAULT_PITCH_RANGE,

  // --- Rhythm ---
  ...getInitialRhythmState(),
  selectedModulationRatio: null,

  // --- Timbres & Colors ---
  ...getInitialTimbresState(),

  // --- UI & View State ---
  selectedTool: 'note',
  previousTool: 'note',
  selectedToolTonicNumber: 0, // Sentinel: no tonic mode selected yet (valid modes are 1-7).
  selectedNote: { shape: 'circle', color: '#44bcef' },
  deviceProfile: {
    isMobile: false,
    isTouch: false,
    isCoarsePointer: false,
    orientation: 'landscape',
    width: 0,
    height: 0
  },
  activeChordId: null,
  activeChordIntervals: ['1P'], // Start with just root (U) selected
  isIntervalsInverted: false,
  chordPositionState: 0, // 0 = Root, 1 = 1st Inversion, 2 = 2nd Inversion

  gridPosition: 0,
  viewportRows: 0,
  logicRows: 0,
  cellWidth: 0,
  cellHeight: 0,
  columnWidths: [],
  musicalColumnWidths: [],
  degreeDisplayMode: 'off',
  showPitchLabels: false,
  showPitchOctaveLabels: false,
  accidentalMode: { sharp: true, flat: true },
  showFrequencyLabels: false,
  showOctaveLabels: true,
  focusColours: false,

  // --- Playback ---
  isPlaying: false,
  isPaused: false,
  isLooping: false,
  playbackStartMacrobeatIndex: null,
  tempo: 90,
  playheadMode: 'cursor',

  // --- Waveform ---
  waveformExtendedView: false, // Show 480° instead of 360°

  // --- ADSR ---
  adsrTimeAxisScale: 1.0, // Multiplier for time axis (1.0 = 2.5s, 0.5 = 1.25s, 2.0 = 5s)

  // --- Print ---
  isPrintPreviewActive: false,
  printOptions: {
    pageSize: 'letter',
    includeButtonGrid: true,
    includeDrums: true,
    includeLeftLegend: true,
    includeRightLegend: true,
    orientation: 'landscape',
    colorMode: 'color',
    cropTop: 0,      // 0.0 to 1.0 (normalized position from top)
    cropBottom: 1.0, // 0.0 to 1.0 (normalized position from top)
    cropLeft: 0,     // 0.0 to 1.0 (normalized position from left)
    cropRight: 1.0   // 0.0 to 1.0 (normalized position from left)
  },

  // --- Long Notes Style ---
  longNoteStyle: 'style2'  // 'style1' = tail line, 'style2' = stadium/capsule shape
};



