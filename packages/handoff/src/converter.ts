/**
 * @mlt/handoff - Converter
 *
 * Converts between Student Notation state and Singing Trainer snapshot format.
 * Handles the translation of coordinate systems and data structures.
 */

import type {
  SingingTrainerSnapshot,
  SnapshotVoice,
  SnapshotNote,
  TimeGridStructure,
  VisualOverlay,
  SnapshotPitchRange,
  PitchRangeSource,
  TonalCenter,
} from './types.js';
import { SNAPSHOT_SCHEMA_VERSION } from './types.js';

// ============================================================================
// Types for Student Notation Data
// ============================================================================

/**
 * Minimal interface for Student Notation placed note.
 * This mirrors the PlacedNote type from @mlt/types.
 */
export interface StudentNotationNote {
  uuid?: string;
  row: number;
  globalRow?: number;
  startColumnIndex: number;
  endColumnIndex: number;
  durationMicrobeats?: number;
  shape: 'circle' | 'oval' | 'diamond';
  color: string;
  isDrum?: boolean;
  drumTrack?: number | string | null;
  tonicNumber?: number | null;
}

/**
 * Minimal interface for Student Notation pitch row data.
 */
export interface PitchRowData {
  toneNote: string;
  midi?: number;
  pitch?: string;
  frequency?: number;
}

/**
 * Minimal interface for Student Notation state.
 */
export interface StudentNotationState {
  placedNotes: StudentNotationNote[];
  macrobeatGroupings: (2 | 3)[];
  macrobeatBoundaryStyles: ('dashed' | 'solid' | 'anacrusis')[];
  fullRowData: PitchRowData[];
  pitchRange: { topIndex: number; bottomIndex: number };
  tempo: number;
  /** Musical canvas columns from the score's column map. Tonic columns map to null. */
  canvasToTime?: ReadonlyMap<number, number | null>;
  annotations?: unknown[];
}

/**
 * Options for converting Student Notation state to a snapshot.
 */
export interface SnapshotConversionOptions {
  /** Include clef wheel selection as a range hint (default: true) */
  includeClefPitchRange?: boolean;
  /** Optional preference for which range source to use on import */
  preferredPitchRangeSource?: PitchRangeSource;
  /** Optional tonal center for drone initialization in Singing Trainer */
  tonalCenter?: TonalCenter;
}

// ============================================================================
// Helper: Calculate Microbeat Count
// ============================================================================

/**
 * Calculate the total number of microbeat columns from macrobeat groupings.
 *
 * @param groupings Array of macrobeat groupings (2 or 3)
 * @returns Total microbeat count
 */
export function calculateMicrobeatCount(groupings: (2 | 3)[]): number {
  return groupings.reduce((sum, g) => sum + g, 0);
}

/**
 * Calculate microbeats per macrobeat.
 * Returns the most common grouping value.
 *
 * @param groupings Array of macrobeat groupings
 * @returns Most common grouping (defaults to 2 if empty)
 */
export function calculateMicrobeatsPerMacrobeat(groupings: (2 | 3)[]): number {
  if (groupings.length === 0) {
    return 2;
  }

  const count2 = groupings.filter(g => g === 2).length;
  const count3 = groupings.filter(g => g === 3).length;

  return count3 > count2 ? 3 : 2;
}

// ============================================================================
// Helper: Get MIDI from Row
// ============================================================================

/**
 * Get MIDI pitch number from row index.
 *
 * @param row Row index (relative to visible range)
 * @param fullRowData Full pitch gamut
 * @param pitchRange Current pitch viewport
 * @returns MIDI number or -1 if not found
 */
export function getMidiFromRow(
  row: number,
  fullRowData: PitchRowData[],
  pitchRange: { topIndex: number; bottomIndex: number }
): number {
  // Row 0 = top of visible range = pitchRange.topIndex
  const globalRow = pitchRange.topIndex + row;

  if (globalRow < 0 || globalRow >= fullRowData.length) {
    return -1;
  }

  const pitchData = fullRowData[globalRow];
  return pitchData?.midi ?? -1;
}

/**
 * Get pitch name from row index.
 *
 * @param row Row index (relative to visible range)
 * @param fullRowData Full pitch gamut
 * @param pitchRange Current pitch viewport
 * @returns Pitch name (e.g., "C4") or "Unknown"
 */
export function getPitchNameFromRow(
  row: number,
  fullRowData: PitchRowData[],
  pitchRange: { topIndex: number; bottomIndex: number }
): string {
  const globalRow = pitchRange.topIndex + row;

  if (globalRow < 0 || globalRow >= fullRowData.length) {
    return 'Unknown';
  }

  const pitchData = fullRowData[globalRow];
  return pitchData?.toneNote ?? 'Unknown';
}

/**
 * Get clef wheel selection as a MIDI range.
 *
 * @param fullRowData Full pitch gamut
 * @param pitchRange Current pitch viewport
 * @returns MIDI range or null if unavailable
 */
export function getClefPitchRange(
  fullRowData: PitchRowData[],
  pitchRange: { topIndex: number; bottomIndex: number }
): SnapshotPitchRange | null {
  const top = fullRowData[pitchRange.topIndex];
  const bottom = fullRowData[pitchRange.bottomIndex];
  const topMidi = top?.midi;
  const bottomMidi = bottom?.midi;

  if (typeof topMidi !== 'number' || typeof bottomMidi !== 'number') {
    return null;
  }

  return {
    minMidi: Math.min(topMidi, bottomMidi),
    maxMidi: Math.max(topMidi, bottomMidi),
  };
}

// ============================================================================
// Main Converter: Student Notation → Snapshot
// ============================================================================

/**
 * Convert Student Notation state to a Singing Trainer snapshot.
 *
 * @param state Student Notation state
 * @param sourceFileId Optional file identifier
 * @returns Singing Trainer snapshot
 */
export function convertToSnapshot(
  state: StudentNotationState,
  sourceFileId?: string,
  options: SnapshotConversionOptions = {}
): SingingTrainerSnapshot {
  // Filter out drum notes - only pitch notes go to Singing Trainer
  const pitchNotes = state.placedNotes.filter(note => !note.isDrum);
  const canvasToTime = state.canvasToTime;
  function timeAtBoundary(column: number): number {
    if (!canvasToTime || column < 0) return column;
    const index = Math.floor(column);
    const time = canvasToTime.get(index);
    if (typeof time === 'number') return time + (column - index);

    // Inside a tonic span, both edges have the time of the preceding beat's end.
    // The same rule handles an exclusive endpoint at the end of the score.
    for (let i = Math.min(index - 1, canvasToTime.size - 1); i >= 0; i--) {
      const previous = canvasToTime.get(i);
      if (typeof previous === 'number') return previous + 1 + Math.max(0, column - canvasToTime.size);
    }
    return 0;
  }

  // Group notes by color (voice)
  const voiceMap = new Map<string, StudentNotationNote[]>();

  for (const note of pitchNotes) {
    const color = note.color;
    if (!voiceMap.has(color)) {
      voiceMap.set(color, []);
    }
    voiceMap.get(color)!.push(note);
  }

  // Convert each voice
  const voices: SnapshotVoice[] = [];
  let minMidi = Infinity;
  let maxMidi = -Infinity;

  for (const [color, notes] of voiceMap) {
    const snapshotNotes: SnapshotNote[] = [];

    for (const note of notes) {
      const pitch = state.fullRowData[note.globalRow ?? note.row];
      const midi = pitch?.midi ?? -1;
      const pitchName = pitch?.toneNote ?? 'Unknown';

      // Track min/max MIDI for viewport hints
      if (midi > 0) {
        minMidi = Math.min(minMidi, midi);
        maxMidi = Math.max(maxMidi, midi);
      }

      snapshotNotes.push({
        startMicrobeatCol: timeAtBoundary(note.startColumnIndex),
        endMicrobeatCol: note.durationMicrobeats === undefined
          ? timeAtBoundary(note.endColumnIndex + 1) - 1
          : timeAtBoundary(note.endColumnIndex),
        ...(note.durationMicrobeats !== undefined ? { durationMicrobeats: note.durationMicrobeats } : {}),
        midiPitch: midi,
        pitchName,
        shape: note.shape,
      });
    }

    // Sort notes by start column for consistency
    snapshotNotes.sort((a, b) => a.startMicrobeatCol - b.startMicrobeatCol);

    voices.push({
      voiceId: color, // Use color as voice ID
      color,
      notes: snapshotNotes,
    });
  }

  // Build time grid structure
  const timeGrid: TimeGridStructure = {
    microbeatCount: calculateMicrobeatCount(state.macrobeatGroupings),
    microbeatsPerMacrobeat: calculateMicrobeatsPerMacrobeat(state.macrobeatGroupings),
    macrobeatGroupings: [...state.macrobeatGroupings],
    macrobeatBoundaryStyles: [...state.macrobeatBoundaryStyles],
  };

  // Convert annotations to visual overlays (if present)
  const visualOverlays: VisualOverlay[] = [];
  if (state.annotations && Array.isArray(state.annotations)) {
    for (const annotation of state.annotations) {
      // For now, include raw annotation data with pixel coordinate warning
      visualOverlays.push({
        type: 'freehand', // TODO: detect actual type
        id: (annotation as { id?: string }).id ?? `overlay-${Date.now()}`,
        data: annotation,
        coordinateSystem: 'pixel', // WARNING: May not survive zoom
      });
    }
  }

  const clefPitchRange = options.includeClefPitchRange === false
    ? null
    : getClefPitchRange(state.fullRowData, state.pitchRange);

  const snapshot: SingingTrainerSnapshot = {
    schemaVersion: SNAPSHOT_SCHEMA_VERSION,
    createdAt: Date.now(),
    sourceFileId,
    sourceApp: 'student-notation',
    timeGrid,
    voices,
    tempo: state.tempo,
    minMidiPitch: minMidi === Infinity ? undefined : minMidi,
    maxMidiPitch: maxMidi === -Infinity ? undefined : maxMidi,
  };

  if (clefPitchRange) {
    snapshot.clefPitchRange = clefPitchRange;
  }

  if (options.preferredPitchRangeSource) {
    snapshot.preferredPitchRangeSource = options.preferredPitchRangeSource;
  }

  // Only include overlays if there are any
  if (visualOverlays.length > 0) {
    snapshot.visualOverlays = visualOverlays;
  }

  // Include tonal center if provided
  if (options.tonalCenter) {
    snapshot.tonalCenter = options.tonalCenter;
  }

  return snapshot;
}

// ============================================================================
// Reverse Converter: Snapshot → Student Notation Format
// ============================================================================

/**
 * Convert a snapshot back to Student Notation note format.
 * Used when bringing data back from Singing Trainer.
 *
 * @param snapshot The snapshot to convert
 * @param fullRowData Full pitch gamut for row lookup
 * @param pitchRange Current pitch viewport
 * @returns Array of notes in Student Notation format
 */
export function convertFromSnapshot(
  snapshot: SingingTrainerSnapshot,
  fullRowData: PitchRowData[],
  _pitchRange: { topIndex: number; bottomIndex: number }
): StudentNotationNote[] {
  const notes: StudentNotationNote[] = [];

  // Build MIDI to row lookup
  const midiToGlobalRow = new Map<number, number>();
  fullRowData.forEach((pitch, index) => {
    if (pitch.midi !== undefined) {
      midiToGlobalRow.set(pitch.midi, index);
    }
  });

  for (const voice of snapshot.voices) {
    for (const snapshotNote of voice.notes) {
      const globalRow = midiToGlobalRow.get(snapshotNote.midiPitch);

      if (globalRow === undefined) {
        // Pitch not found in gamut, skip
        continue;
      }

      notes.push({
        uuid: crypto.randomUUID(),
        row: globalRow,
        globalRow,
        startColumnIndex: snapshotNote.startMicrobeatCol,
        endColumnIndex: snapshotNote.endMicrobeatCol,
        ...(snapshotNote.durationMicrobeats !== undefined ? { durationMicrobeats: snapshotNote.durationMicrobeats } : {}),
        shape: snapshotNote.shape,
        color: voice.color,
        isDrum: false,
      });
    }
  }

  return notes;
}
