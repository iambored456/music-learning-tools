import { describe, expect, it } from 'vitest';
import { ALL_BICINIA, ALL_LESSONS, AMAZING_GRACE, FABER_NO_1, FABER_NO_2, validateTemplate } from '@mlt/lesson-templates';
import { calculateExerciseDurationMs, convertExerciseVoicesToTargetNotes } from './exerciseVoiceConverter.js';
import { AMAZING_GRACE_PRACTICE, BICINIA_PRACTICE, FABER_PRACTICE, createVoicePracticeNotation } from './faberPractice.js';
import { generateRowDataForMidiRange } from '@mlt/pitch-data';
import { calculateSolfegeAccuracy } from './solfegePractice.js';
import { solfegeDoMidi, solfegeMidi } from './solfegeNotation.js';

describe('Faber No. 1 bicinium', () => {
  const { config } = FABER_NO_1;

  it('registers one named exercise in the Bicinia category', () => {
    expect(ALL_LESSONS.filter(template => template.id === FABER_NO_1.id)).toEqual([FABER_NO_1]);
    expect(FABER_NO_1).toMatchObject({ name: 'Faber No. 1', category: 'bicinia', speakingPitchUsage: 'asFloorNote' });
  });

  it('retains the supplied two voices and their note counts without within-voice overlaps', () => {
    expect(config.voices.map(voice => [voice.color, voice.notes.length])).toEqual([
      ['#44bcef', 24], ['#d293e0', 21]
    ]);
    for (const voice of config.voices) {
      voice.notes.forEach((note, index) => {
        expect(note.startMicrobeatCol).toBeGreaterThanOrEqual(0);
        expect(note.endMicrobeatCol).toBeLessThan(config.timeGrid.microbeatCount);
        if (index > 0) expect(note.startMicrobeatCol).toBeGreaterThan(voice.notes[index - 1]!.endMicrobeatCol);
      });
    }
  });

  it('preserves eighth-note timing at 90 BPM and the delayed second entrance', () => {
    expect(config.tempo).toBe(90);
    const notes = convertExerciseVoicesToTargetNotes(config.voices, config.timeGrid, config.tempo);
    const blue = notes.filter(note => note.voiceId === 'faber-voice-1');
    const purple = notes.filter(note => note.voiceId === 'faber-voice-2');
    expect(blue[0]).toMatchObject({ midi: 67, startTimeMs: 0 });
    expect(blue[0]!.durationMs).toBeCloseTo(4 * 60_000 / 90 / 2);
    expect(purple[0]).toMatchObject({ midi: 67 });
    expect(purple[0]!.startTimeMs).toBeCloseTo(8 * 60_000 / 90 / 2);
    expect(calculateExerciseDurationMs(config.timeGrid, config.tempo)).toBeCloseTo(44 * 60_000 / 90);
    for (const voice of [blue, purple]) {
      const final = voice.at(-1)!;
      expect(final.startTimeMs + final.durationMs).toBeCloseTo(44 * 60_000 / 90);
    }
  });

  it.each(['faber-voice-1', 'faber-voice-2'])('supports practicing %s with the other voice as reference', voiceId => {
    const notes = convertExerciseVoicesToTargetNotes(config.voices, config.timeGrid, config.tempo, voiceId);
    expect(notes.filter(note => note.role === 'input').every(note => note.voiceId === voiceId)).toBe(true);
    expect(notes.filter(note => note.role === 'reference').every(note => note.voiceId !== voiceId)).toBe(true);
    expect(notes.filter(note => note.role === 'input').length).toBeGreaterThan(0);
    expect(notes.filter(note => note.role === 'reference').length).toBeGreaterThan(0);
  });

  it('maps both parts into one practice score without losing timing, colors or pitch relationships', () => {
    const gamut = generateRowDataForMidiRange(0, 127);
    const notation = createVoicePracticeNotation(FABER_PRACTICE.voices, 55, gamut);
    expect(notation.columnWidths).toHaveLength(88);
    expect(new Set(notation.placedNotes.map(note => note.uuid)).size).toBe(45);
    expect(notation.placedNotes.filter(note => note.color === '#44bcef')).toHaveLength(24);
    expect(notation.placedNotes.filter(note => note.color === '#d293e0')).toHaveLength(21);
    expect(Math.min(...notation.placedNotes.map(note => gamut[note.row]!.midi!))).toBe(55);
    FABER_PRACTICE.voices.forEach((voice, index) => {
      const source = convertExerciseVoicesToTargetNotes([config.voices[index]!], config.timeGrid, config.tempo);
      expect(voice.line.durationBeats).toBe(44);
      voice.line.notes.forEach((note, noteIndex) => {
        expect(note.beat * 60_000 / config.tempo).toBeCloseTo(source[noteIndex]!.startTimeMs);
        expect(note.durationBeats * 60_000 / config.tempo).toBeCloseTo(source[noteIndex]!.durationMs);
      });
    });
    expect(notation.getScaleDegreeLabel(notation.placedNotes[0]!).label).toBe('1');
  });

  it('scores only the selected voice and preserves the second voice entrance rest', () => {
    const [first, second] = FABER_PRACTICE.voices;
    const trail = Array.from({ length: 20 }, (_, index) => ({ beat: 4 + index * 0.1, midi: 60, move: index === 0 }));
    expect(calculateSolfegeAccuracy(second!.line, trail, 60, 60, undefined, 6)).toBe(100);
    expect(calculateSolfegeAccuracy(first!.line, trail, 60, 60, undefined, 6)).toBe(0);
  });
});

describe('Faber No. 2 bicinium', () => {
  it('registers and maps both voices with the delayed entrance and cross-bar ties', () => {
    expect(validateTemplate(FABER_NO_2).valid).toBe(true);
    expect(ALL_BICINIA.map(template => template.id)).toEqual(BICINIA_PRACTICE.map(exercise => exercise.id));
    const practice = BICINIA_PRACTICE.find(exercise => exercise.id === FABER_NO_2.id)!;
    const [lower, upper] = practice.voices.map(voice => voice.line);
    expect(lower!.notes).toHaveLength(73);
    expect(upper!.notes).toHaveLength(72);
    expect(lower!.notes[0]).toMatchObject({ beat: 0, durationBeats: 2, midi: 55 });
    expect(upper!.notes[0]).toMatchObject({ beat: 2, durationBeats: 2, midi: 60 });
    expect(upper!.notes.filter(note => [31, 35, 39].includes(note.beat))).toEqual([
      { beat: 31, durationBeats: 1.5, midi: 69, lyric: undefined },
      { beat: 35, durationBeats: 1.5, midi: 67, lyric: undefined },
      { beat: 39, durationBeats: 1.5, midi: 65, lyric: undefined },
    ]);
    for (const line of [lower!, upper!]) {
      expect(line.barlines).toEqual(Array.from({ length: 22 }, (_, index) => index * 4));
      expect(line.durationBeats).toBe(88);
      expect(line.notes.at(-1)).toMatchObject({ beat: 84, durationBeats: 4 });
      line.notes.slice(1).forEach((note, index) => {
        const previous = line.notes[index]!;
        expect(note.beat).toBeGreaterThanOrEqual(previous.beat + previous.durationBeats);
      });
    }
    expect([lower!.notes.at(-1)?.midi, upper!.notes.at(-1)?.midi]).toEqual([55, 67]);
  });

  it('anchors the lowest C to Speaking Pitch with the score tonic F as degree 1', () => {
    const practice = BICINIA_PRACTICE.find(exercise => exercise.id === FABER_NO_2.id)!;
    const gamut = generateRowDataForMidiRange(0, 127);
    const doMidi = solfegeDoMidi(60, practice.sourceSpeakingMidi, 'equal');
    const notation = createVoicePracticeNotation(practice.voices, doMidi, gamut);
    expect(doMidi).toBe(65);
    expect(gamut[notation.placedNotes[0]!.row]!.midi).toBe(60);
    expect(notation.getScaleDegreeLabel(notation.placedNotes[0]!).label).toBe('5');
    const tonic = notation.placedNotes.find(note => gamut[note.row]!.midi === doMidi)!;
    expect(notation.getScaleDegreeLabel(tonic).label).toBe('1');
    const tunedDo = solfegeDoMidi(60, practice.sourceSpeakingMidi, 'just');
    expect(solfegeMidi(practice.voices[0]!.line.notes[0]!.midi!, tunedDo, 'just')).toBeCloseTo(60);
  });
});

describe('Faber Nos. 3–10', () => {
  it('registers all eight scores and maps each voice onto the shared practice grid', () => {
    const gamut = generateRowDataForMidiRange(0, 127);
    const expected = [
      [3, 14, 33, 30], [4, 22, 74, 70], [5, 17, 41, 38], [6, 32, 95, 89],
      [7, 38, 128, 102], [8, 48, 156, 155], [9, 46, 160, 152], [10, 41, 133, 61],
    ];
    expect(ALL_BICINIA.map(template => template.name)).toEqual(
      Array.from({ length: 10 }, (_, index) => `Faber No. ${index + 1}`),
    );
    for (const [number, measures, firstCount, secondCount] of expected) {
      const id = `bicinia-faber-no-${number}`;
      const template = ALL_LESSONS.find(entry => entry.id === id)!;
      expect(validateTemplate(template).valid).toBe(true);
      const practice = BICINIA_PRACTICE.find(exercise => exercise.id === id)!;
      const doMidi = solfegeDoMidi(60, practice.sourceSpeakingMidi, 'equal');
      const notation = createVoicePracticeNotation(practice.voices, doMidi, gamut);
      expect(notation.placedNotes).toHaveLength(firstCount! + secondCount!);
      expect(notation.columnWidths).toHaveLength(measures! * 8);
      expect(Math.min(...notation.placedNotes.map(note => gamut[note.row]!.midi!))).toBe(60);
      expect(practice.voices.map(voice => voice.line.notes.length)).toEqual([firstCount, secondCount]);
      for (const { line } of practice.voices) {
        expect(line.durationBeats).toBe(measures! * 4);
        expect(line.barlines).toHaveLength(measures!);
        let previousEnd = 0;
        for (const note of line.notes) {
          expect(note.beat).toBeGreaterThanOrEqual(previousEnd);
          previousEnd = note.beat + note.durationBeats;
        }
        expect(previousEnd).toBe(line.durationBeats);
      }
    }
  });
});

describe('Amazing Grace melody practice', () => {
  it('keeps the pickup, score timing, lyrics, and degree 5 at Speaking Pitch', () => {
    const { voices, tempo, countInBeats, sourceSpeakingMidi, waitForInput } = AMAZING_GRACE_PRACTICE;
    const { line } = voices[0]!;
    expect(voices).toHaveLength(1);
    expect({ tempo, countInBeats, waitForInput }).toEqual({ tempo: 90, countInBeats: 3, waitForInput: true });
    expect(line.meter).toBe('3/4');
    expect(line.barlines).toEqual([0, 1, 4, 7, 10, 13, 16, 19, 22, 25, 28, 31, 34, 37, 40, 43, 46]);
    expect(line.durationBeats).toBe(48);
    const source = AMAZING_GRACE.config.voices[0]!.notes;
    expect(line.notes).toHaveLength(source.length);
    line.notes.forEach((note, index) => {
      expect(note).toEqual({
        beat: source[index]!.startMicrobeatCol / 4,
        durationBeats: (source[index]!.endMicrobeatCol + 1 - source[index]!.startMicrobeatCol) / 4,
        midi: source[index]!.midiPitch - 5,
        lyric: source[index]!.lyric,
      });
    });
    const gamut = generateRowDataForMidiRange(0, 127);
    const doMidi = solfegeDoMidi(60, sourceSpeakingMidi, 'equal');
    expect(doMidi).toBe(65);
    expect(solfegeMidi(line.notes[0]!.midi!, solfegeDoMidi(60, sourceSpeakingMidi, 'just'), 'just')).toBeCloseTo(60);
    const degrees = createVoicePracticeNotation(voices, doMidi, gamut);
    const lyrics = createVoicePracticeNotation(voices, doMidi, gamut, true);
    expect(degrees.getScaleDegreeLabel(degrees.placedNotes[0]!).label).toBe('5');
    expect(degrees.getScaleDegreeLabel(degrees.placedNotes[1]!).label).toBe('1');
    expect(lyrics.getScaleDegreeLabel(lyrics.placedNotes[0]!).label).toBe('A');
    expect(lyrics.getScaleDegreeLabel(lyrics.placedNotes[2]!)).toMatchObject({ label: 'zing', isLyric: true });
    expect(lyrics.getScaleDegreeLabel(lyrics.placedNotes[3]!)).toMatchObject({ label: '-', isLyric: true });
    expect(degrees.getScaleDegreeLabel(degrees.placedNotes[3]!)).toMatchObject({ label: '1', isLyric: false });
  });
});
