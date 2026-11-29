/**
 * App State Store - Svelte 5 Runes
 *
 * Main application state for the Singing Trainer.
 */

import {
  DEFAULT_TANPURA_STRING_BEHAVIORS,
  DEFAULT_TANPURA_TUNING_BEHAVIOR,
  normalizeTanpuraStringBehavior,
  normalizeTanpuraTuningBehavior,
  type DroneEngine,
  type TanpuraStringBehavior,
  type TanpuraTuningBehavior,
} from '@mlt/tanpura-drone';

export type VisualizationMode = 'stationary' | 'highway';
export type LyricLabelMode = 'auto' | 'fixed';
export type NoteColorMode = 'green' | 'pitchColor';
export type NoteType = 'stadium' | 'gradient';
export type BeatLineMode = 'none' | 'beat' | 'bar';
export type MicTrailColorMode = 'voice' | 'rainbow';
export type PitchTuningMode = 'equal' | 'just';
export type TonicNote =
  | 'C'
  | 'C#'
  | 'Db'
  | 'D'
  | 'D#'
  | 'Eb'
  | 'E'
  | 'F'
  | 'F#'
  | 'Gb'
  | 'G'
  | 'G#'
  | 'Ab'
  | 'A'
  | 'A#'
  | 'Bb'
  | 'B';

export interface DroneState {
  isPlaying: boolean;
  octave: number;
  volume: number;
  engine: DroneEngine;
  tuning: TanpuraTuningBehavior;
  strings: TanpuraStringBehavior[];
  modeEnabled: boolean;
  selectedMode: string;
  focusLegend: boolean;
  showDegrees: boolean;
}

export interface YAxisRange {
  minMidi: number;
  maxMidi: number;
}

export interface AccidentalMode {
  sharp: boolean;
  flat: boolean;
}

export interface TonicSegment {
  startMs: number;
  endMs: number;
  tonic: TonicNote;
  tonicPc: number;
}

export interface AppState {
  isDetecting: boolean;
  visualizationMode: VisualizationMode;
  tonic: TonicNote;
  tonicSegments: TonicSegment[];
  noteScaleDegrees: string[];
  useDegrees: boolean;
  showAccidentals: boolean;
  accidentalMode: AccidentalMode;
  showFrequencyLabels: boolean;
  showOctaveLabels: boolean;
  pitchTuningMode: PitchTuningMode;
  pitchHighlightEnabled: boolean;
  yAxisRange: YAxisRange;
  drone: DroneState;
  lyricLabelMode: LyricLabelMode;
  lyricLabelScale: number;
  lyricLabelFixedPx: number;
  noteColorMode: NoteColorMode;
  noteType: NoteType;
  beatLineMode: BeatLineMode;
  showBeatGridLines: boolean;
  showMeasureGridLines: boolean;
  showHorizontalGridLines: boolean;
  showLeftLegend: boolean;
  showRightLegend: boolean;
  centerGridOnSpeakingPitch: boolean;
  centerColorsOnSpeakingPitch: boolean;
  overdubMicTrailColorMode: MicTrailColorMode;
  judgementLineCircleRadiusPx: number;
  micTrailSizeScale: number;
  micTrailOpacity: number;
  connectedMicTrailEnabled: boolean;
}

const MIN_LYRIC_LABEL_SCALE = 0.5;
const MAX_LYRIC_LABEL_SCALE = 2.5;
const LYRIC_LABEL_SCALE_STEP = 0.1;
const MIN_LYRIC_LABEL_FIXED_PX = 8;
const MAX_LYRIC_LABEL_FIXED_PX = 48;
const LYRIC_LABEL_FIXED_PX_STEP = 2;

const DEFAULT_STATE: AppState = {
  isDetecting: false,
  visualizationMode: 'highway',
  tonic: 'C',
  tonicSegments: [],
  noteScaleDegrees: [],
  useDegrees: false,
  showAccidentals: true,
  accidentalMode: { sharp: false, flat: true },
  showFrequencyLabels: false,
  showOctaveLabels: true,
  pitchTuningMode: 'equal',
  pitchHighlightEnabled: true,
  yAxisRange: { minMidi: 42, maxMidi: 80 }, // Keyboard shortcuts span eighteen below to twenty above C4
  drone: {
    isPlaying: false,
    octave: 3,
    volume: -12,
    engine: 'tanpura',
    tuning: { ...DEFAULT_TANPURA_TUNING_BEHAVIOR },
    strings: DEFAULT_TANPURA_STRING_BEHAVIORS.map((item) => ({ ...item })),
    modeEnabled: false,
    selectedMode: '1',
    focusLegend: false,
    showDegrees: false,
  },
  lyricLabelMode: 'fixed',
  lyricLabelScale: 1,
  lyricLabelFixedPx: 16,
  noteColorMode: 'pitchColor',
  noteType: 'gradient',
  beatLineMode: 'bar',
  showBeatGridLines: false,
  showMeasureGridLines: true,
  showHorizontalGridLines: true,
  showLeftLegend: true,
  showRightLegend: true,
  centerGridOnSpeakingPitch: true,
  centerColorsOnSpeakingPitch: true,
  overdubMicTrailColorMode: 'rainbow',
  judgementLineCircleRadiusPx: 12,
  micTrailSizeScale: 1,
  micTrailOpacity: 0.7,
  connectedMicTrailEnabled: false,
};

function createAppState() {
  let state = $state<AppState>({ ...DEFAULT_STATE });

  function syncLegacyBeatLineMode(): void {
    if (state.showMeasureGridLines) {
      state.beatLineMode = state.showBeatGridLines ? 'beat' : 'bar';
      return;
    }
    state.beatLineMode = state.showBeatGridLines ? 'beat' : 'none';
  }

  return {
    get state() {
      return state;
    },

    toggleDetecting() {
      state.isDetecting = !state.isDetecting;
    },

    setDetecting(isDetecting: boolean) {
      state.isDetecting = isDetecting;
    },

    setVisualizationMode(mode: VisualizationMode) {
      state.visualizationMode = mode;
    },

    setTonic(tonic: TonicNote) {
      state.tonic = tonic;
      state.tonicSegments = [];
    },

    setTonicSegments(segments: TonicSegment[]) {
      state.tonicSegments = segments;
      if (segments.length > 0) {
        state.tonic = segments[0].tonic;
      }
    },

    getTonicAt(timeMs: number): TonicNote {
      if (state.tonicSegments.length === 0) return state.tonic;
      for (const seg of state.tonicSegments) {
        if (timeMs >= seg.startMs && timeMs <= seg.endMs) return seg.tonic;
      }
      return state.tonicSegments[state.tonicSegments.length - 1].tonic;
    },

    setNoteScaleDegrees(degrees: string[]) {
      state.noteScaleDegrees = degrees;
    },

    setUseDegrees(useDegrees: boolean) {
      state.useDegrees = useDegrees;
    },

    setShowAccidentals(show: boolean) {
      state.showAccidentals = show;
    },

    toggleAccidentalMode(kind: keyof AccidentalMode) {
      if (state.showFrequencyLabels) {
        state.showFrequencyLabels = false;
        if (!state.accidentalMode[kind]) {
          state.accidentalMode = { ...state.accidentalMode, [kind]: true };
        }
        return;
      }
      state.accidentalMode = {
        ...state.accidentalMode,
        [kind]: !state.accidentalMode[kind],
      };
    },

    setAccidentalMode(mode: AccidentalMode) {
      if (
        state.accidentalMode.sharp === mode.sharp
        && state.accidentalMode.flat === mode.flat
      ) return;
      state.accidentalMode = { ...mode };
    },

    toggleFrequencyLabels() {
      state.showFrequencyLabels = !state.showFrequencyLabels;
    },

    toggleOctaveLabels() {
      if (state.showFrequencyLabels) {
        state.showFrequencyLabels = false;
        state.showOctaveLabels = true;
        return;
      }
      state.showOctaveLabels = !state.showOctaveLabels;
    },

    setPitchTuningMode(mode: PitchTuningMode) {
      state.pitchTuningMode = mode;
    },

    togglePitchHighlight() {
      state.pitchHighlightEnabled = !state.pitchHighlightEnabled;
    },

    setPitchHighlightEnabled(enabled: boolean) {
      state.pitchHighlightEnabled = enabled;
    },

    setLyricLabelMode(mode: LyricLabelMode) {
      state.lyricLabelMode = mode;
    },

    setLyricLabelScale(scale: number) {
      if (!Number.isFinite(scale)) return;
      state.lyricLabelScale = Math.max(MIN_LYRIC_LABEL_SCALE, Math.min(MAX_LYRIC_LABEL_SCALE, scale));
    },

    setLyricLabelFixedPx(px: number) {
      if (!Number.isFinite(px)) return;
      state.lyricLabelMode = 'fixed';
      state.lyricLabelFixedPx = Math.max(
        MIN_LYRIC_LABEL_FIXED_PX,
        Math.min(MAX_LYRIC_LABEL_FIXED_PX, Math.round(px))
      );
    },

    increaseLyricTextSize() {
      if (state.lyricLabelMode === 'fixed') {
        state.lyricLabelFixedPx = Math.max(
          MIN_LYRIC_LABEL_FIXED_PX,
          Math.min(MAX_LYRIC_LABEL_FIXED_PX, state.lyricLabelFixedPx + LYRIC_LABEL_FIXED_PX_STEP)
        );
        return;
      }

      state.lyricLabelScale = Math.max(
        MIN_LYRIC_LABEL_SCALE,
        Math.min(MAX_LYRIC_LABEL_SCALE, state.lyricLabelScale + LYRIC_LABEL_SCALE_STEP)
      );
    },

    decreaseLyricTextSize() {
      if (state.lyricLabelMode === 'fixed') {
        state.lyricLabelFixedPx = Math.max(
          MIN_LYRIC_LABEL_FIXED_PX,
          Math.min(MAX_LYRIC_LABEL_FIXED_PX, state.lyricLabelFixedPx - LYRIC_LABEL_FIXED_PX_STEP)
        );
        return;
      }

      state.lyricLabelScale = Math.max(
        MIN_LYRIC_LABEL_SCALE,
        Math.min(MAX_LYRIC_LABEL_SCALE, state.lyricLabelScale - LYRIC_LABEL_SCALE_STEP)
      );
    },

    setNoteColorMode(mode: NoteColorMode) {
      state.noteColorMode = mode;
    },

    setNoteType(noteType: NoteType) {
      state.noteType = noteType;
    },

    setBeatLineMode(mode: BeatLineMode) {
      state.beatLineMode = mode;
      switch (mode) {
        case 'none':
          state.showBeatGridLines = false;
          state.showMeasureGridLines = false;
          break;
        case 'bar':
          state.showBeatGridLines = false;
          state.showMeasureGridLines = true;
          break;
        case 'beat':
        default:
          state.showBeatGridLines = true;
          state.showMeasureGridLines = true;
          break;
      }
    },

    setShowBeatGridLines(show: boolean) {
      state.showBeatGridLines = show;
      syncLegacyBeatLineMode();
    },

    setShowMeasureGridLines(show: boolean) {
      state.showMeasureGridLines = show;
      syncLegacyBeatLineMode();
    },

    setShowHorizontalGridLines(show: boolean) {
      state.showHorizontalGridLines = show;
    },

    toggleLeftLegend() {
      state.showLeftLegend = !state.showLeftLegend;
    },

    toggleRightLegend() {
      state.showRightLegend = !state.showRightLegend;
    },

    setCenterGridOnSpeakingPitch(enabled: boolean) {
      state.centerGridOnSpeakingPitch = enabled;
    },

    setCenterColorsOnSpeakingPitch(enabled: boolean) {
      state.centerColorsOnSpeakingPitch = enabled;
    },

    setOverdubMicTrailColorMode(mode: MicTrailColorMode) {
      state.overdubMicTrailColorMode = mode;
    },

    setJudgementLineCircleRadiusPx(radius: number) {
      if (!Number.isFinite(radius)) return;
      state.judgementLineCircleRadiusPx = Math.max(4, Math.min(36, Math.round(radius * 10) / 10));
    },

    setMicTrailSizeScale(scale: number) {
      if (!Number.isFinite(scale)) return;
      state.micTrailSizeScale = Math.max(0.5, Math.min(2, Math.round(scale * 20) / 20));
    },

    setMicTrailOpacity(opacity: number) {
      if (!Number.isFinite(opacity)) return;
      state.micTrailOpacity = Math.max(0.1, Math.min(1, Math.round(opacity * 20) / 20));
    },

    setConnectedMicTrailEnabled(enabled: boolean) {
      state.connectedMicTrailEnabled = Boolean(enabled);
    },

    setYAxisRange(range: YAxisRange) {
      state.yAxisRange = range;
    },

    expandYAxisUpper() {
      if (state.yAxisRange.maxMidi < 108) {
        state.yAxisRange = { ...state.yAxisRange, maxMidi: state.yAxisRange.maxMidi + 1 };
      }
    },

    contractYAxisUpper() {
      if (state.yAxisRange.maxMidi > state.yAxisRange.minMidi + 6) {
        state.yAxisRange = { ...state.yAxisRange, maxMidi: state.yAxisRange.maxMidi - 1 };
      }
    },

    expandYAxisLower() {
      if (state.yAxisRange.minMidi > 21) {
        state.yAxisRange = { ...state.yAxisRange, minMidi: state.yAxisRange.minMidi - 1 };
      }
    },

    contractYAxisLower() {
      if (state.yAxisRange.minMidi < state.yAxisRange.maxMidi - 6) {
        state.yAxisRange = { ...state.yAxisRange, minMidi: state.yAxisRange.minMidi + 1 };
      }
    },

    toggleDrone() {
      // Playback status is audio-only; avoid invalidating unrelated drone visual settings.
      state.drone.isPlaying = !state.drone.isPlaying;
    },

    setDronePlaying(isPlaying: boolean) {
      // Playback status is audio-only; avoid invalidating unrelated drone visual settings.
      state.drone.isPlaying = isPlaying;
    },

    setDroneOctave(octave: number) {
      state.drone = { ...state.drone, octave };
    },

    setDroneVolume(volume: number) {
      state.drone = { ...state.drone, volume };
    },

    setDroneEngine(engine: DroneEngine) {
      state.drone = { ...state.drone, engine };
    },

    setDroneTuning(tuning: Partial<TanpuraTuningBehavior>) {
      state.drone = {
        ...state.drone,
        tuning: normalizeTanpuraTuningBehavior({
          ...state.drone.tuning,
          ...tuning,
        }),
      };
    },

    resetDroneTuning() {
      state.drone = {
        ...state.drone,
        tuning: { ...DEFAULT_TANPURA_TUNING_BEHAVIOR },
      };
    },

    setDroneString(index: number, patch: Partial<TanpuraStringBehavior>) {
      if (index < 0 || index >= state.drone.strings.length) return;
      state.drone = {
        ...state.drone,
        strings: state.drone.strings.map((item, i) =>
          i === index ? normalizeTanpuraStringBehavior({ ...item, ...patch }, item) : item
        ),
      };
    },

    resetDroneStrings() {
      state.drone = {
        ...state.drone,
        strings: DEFAULT_TANPURA_STRING_BEHAVIORS.map((item) => ({ ...item })),
      };
    },

    setDroneModeEnabled(enabled: boolean) {
      state.drone = { ...state.drone, modeEnabled: enabled };
    },

    setDroneSelectedMode(modeKey: string) {
      state.drone = { ...state.drone, selectedMode: modeKey };
    },

    setDroneFocusLegend(enabled: boolean) {
      state.drone = { ...state.drone, focusLegend: enabled };
    },

    setDroneShowDegrees(enabled: boolean) {
      state.drone = { ...state.drone, showDegrees: enabled };
    },

    reset() {
      state = { ...DEFAULT_STATE };
    },
  };
}

export const appState = createAppState();
