import { ALL_BICINIA, AMAZING_GRACE, FABER_NO_1, type OverdubExerciseTemplate } from '@mlt/lesson-templates';
import type { SolfegeLine } from '../constants/ladukhin.js';
import type { PitchRowData } from '@mlt/pitch-data';
import { createSolfegeNotation, SOLFEGE_SOURCE_TONIC } from './solfegeNotation.js';
import { SOLFEGE_COUNT_IN_BEATS } from './solfegePractice.js';
import { resolveExerciseTonality } from './exerciseTonality.js';

export interface PracticeVoice {
  id: string;
  name: string;
  color: string;
  line: SolfegeLine;
}

export interface VoicePracticeExercise {
  id: string;
  name: string;
  start: number;
  tempo: number;
  countInBeats: number;
  sourceSpeakingMidi: number;
  waitForInput?: boolean;
  voices: PracticeVoice[];
}

function createVoicePracticeExercise(template: OverdubExerciseTemplate): VoicePracticeExercise {
  const { config } = template;
  const columnsPerBeat = config.timeGrid.microbeatsPerMacrobeat * 2;
  const durationBeats = config.timeGrid.microbeatCount / columnsPerBeat;
  const sourceFloor = Math.min(...config.voices.flatMap(voice => voice.notes.map(note => note.midiPitch)));
  const tonicPitchClass = resolveExerciseTonality(template, 0)?.pitchClass;
  const sourceDo = tonicPitchClass === undefined
    ? sourceFloor
    : sourceFloor + ((tonicPitchClass - sourceFloor) % 12 + 12) % 12;
  const pitchShift = SOLFEGE_SOURCE_TONIC - sourceDo;
  const beatsPerMeasure = config.beatsPerMeasure ?? 4;
  const barlines = [0];
  for (let beat = config.pickupBeats || beatsPerMeasure; beat < durationBeats; beat += beatsPerMeasure) {
    barlines.push(beat);
  }
  return {
    id: template.id,
    name: template.name,
    start: 1,
    tempo: config.tempo,
    countInBeats: config.countInBeats ?? SOLFEGE_COUNT_IN_BEATS,
    sourceSpeakingMidi: sourceFloor + pitchShift,
    voices: config.voices.map((voice, index) => ({
      id: voice.voiceId,
      name: voice.name,
      color: voice.color,
      line: {
        number: index + 1,
        meter: `${beatsPerMeasure}/4`,
        durationBeats,
        barlines: [...barlines],
        notes: voice.notes.map(note => ({
          beat: note.startMicrobeatCol / columnsPerBeat,
          durationBeats: (note.endMicrobeatCol + 1 - note.startMicrobeatCol) / columnsPerBeat,
          midi: note.midiPitch + pitchShift,
          lyric: note.lyric,
        })),
      },
    })),
  };
}

export const FABER_PRACTICE = createVoicePracticeExercise(FABER_NO_1);
export const BICINIA_PRACTICE = ALL_BICINIA.map(template =>
  template.id === FABER_PRACTICE.id ? FABER_PRACTICE : createVoicePracticeExercise(template));
export const AMAZING_GRACE_PRACTICE: VoicePracticeExercise = {
  ...createVoicePracticeExercise(AMAZING_GRACE),
  waitForInput: AMAZING_GRACE.config.waitForInput ?? true,
};

export function createVoicePracticeNotation(voices: PracticeVoice[], gridDoMidi: number, fullRowData: PitchRowData[], showLyrics = false) {
  const parts = voices.map(voice => ({ voice, notation: createSolfegeNotation(voice.line, gridDoMidi, fullRowData, showLyrics) }));
  const base = parts[0]!.notation;
  const labels = new Map(parts.flatMap(({ notation }) => notation.placedNotes.map(note => [note.uuid, notation.getScaleDegreeLabel(note)] as const)));
  return {
    ...base,
    placedNotes: parts.flatMap(({ voice, notation }) => notation.placedNotes.map(note => ({ ...note, color: voice.color }))),
    getScaleDegreeLabel: (note: Parameters<typeof base.getScaleDegreeLabel>[0]) => labels.get(note.uuid) ?? { label: null, isAccidental: false },
  };
}
