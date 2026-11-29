import { describe, expect, it } from 'vitest';
import { generateRowDataForMidiRange } from '@mlt/pitch-data';
import { ladukhinLines } from '../constants/ladukhin.js';
import { createSolfegeNotation, solfegeDoMidi, solfegeMidi, solfegeRowOffsets } from './solfegeNotation.js';

const gamut = generateRowDataForMidiRange(21, 108);

describe('Ladukhin Student Notation mapping', () => {
  it('places degree 4 at 4:3 in Just mode and at five semitones in Equal mode', () => {
    const justFourth = solfegeMidi(65, 60, 'just');
    expect(2 ** ((justFourth - 60) / 12)).toBeCloseTo(4 / 3);
    expect(justFourth).toBeLessThan(65);
    expect(solfegeMidi(65, 60, 'equal')).toBe(65);

    const offsets = solfegeRowOffsets(gamut, 60, 'just')!;
    const fourthRow = gamut.findIndex(row => row.midi === 65);
    // Rows are high-to-low, so a positive offset draws the flatter Just fourth lower.
    expect(offsets[fourthRow]).toBeCloseTo(65 - justFourth);
    expect(offsets[fourthRow]).toBeGreaterThan(0);
    expect(solfegeRowOffsets(gamut, 60, 'equal')).toBeUndefined();
  });
  it('maps source C to speaking pitch and keeps degrees unchanged by transposition', () => {
    const line = ladukhinLines[0]!;
    const notation = createSolfegeNotation(line, 55, gamut);
    for (const [index, note] of notation.placedNotes.entries()) {
      expect(note.row).toBe(note.globalRow);
      expect(gamut[note.globalRow!]!.midi).toBe(line.notes[index]!.midi! - 5);
      const original = createSolfegeNotation(line, 60, gamut);
      expect(notation.getScaleDegreeLabel(note)).toEqual(original.getScaleDegreeLabel(note));
    }
    const tonic = notation.placedNotes.find(note => gamut[note.row]!.midi === 55)!;
    expect(notation.getScaleDegreeLabel(tonic).label).toBe('1');
  });

  it('anchors minor La to speaking pitch while keeping Do as the grid reference', () => {
    const line = ladukhinLines.find(row => row.number === 501)!;
    const speakingMidi = 55;
    const sourceLa = 57;
    const gridDoMidi = solfegeDoMidi(speakingMidi, sourceLa, 'equal');
    const notation = createSolfegeNotation(line, gridDoMidi, gamut);
    const la = notation.placedNotes[0]!;
    const doNote = notation.placedNotes[3]!;

    expect(gridDoMidi).toBe(58);
    expect(gamut[la.row]!.midi).toBe(speakingMidi);
    expect(gamut[doNote.row]!.midi).toBe(gridDoMidi);
    expect(notation.getScaleDegreeLabel(la).label).toBe('6');
    expect(notation.getScaleDegreeLabel(doNote).label).toBe('1');
    expect(solfegeMidi(sourceLa, gridDoMidi, 'equal')).toBe(speakingMidi);

    const tunedDoMidi = solfegeDoMidi(speakingMidi, sourceLa, 'just');
    const offsets = solfegeRowOffsets(gamut, gridDoMidi, 'just', tunedDoMidi)!;
    expect(solfegeMidi(sourceLa, tunedDoMidi, 'just')).toBeCloseTo(speakingMidi);
    expect(2 ** ((tunedDoMidi - speakingMidi) / 12)).toBeCloseTo(6 / 5);
    expect(offsets[la.row]).toBeCloseTo(0);
    expect(gridDoMidi - offsets[doNote.row]!).toBeCloseTo(tunedDoMidi);
  });

  it('preserves note durations in eighth-note canvas columns for every line', () => {
    for (const line of ladukhinLines) {
      const notation = createSolfegeNotation(line, 60, gamut);
      const pitched = line.notes.filter(note => note.midi !== null);
      expect(notation.placedNotes).toHaveLength(pitched.length);
      notation.placedNotes.forEach((note, index) => {
        expect(note.startColumnIndex).toBe(pitched[index]!.beat * 2);
        expect(note.endColumnIndex - note.startColumnIndex + 1).toBe(pitched[index]!.durationBeats * 2);
        expect(note.shape).toBe(pitched[index]!.durationBeats < 1 ? 'oval' : 'circle');
        expect(notation.getScaleDegreeLabel(note).label).toBeTruthy();
      });
    }
  });

  it('enables every beat boundary and uses the actual score bars, including pickups', () => {
    for (const line of ladukhinLines) {
      const notation = createSolfegeNotation(line, 60, gamut);
      expect(notation.macrobeatGroupings).toHaveLength(line.durationBeats);
      expect(notation.macrobeatGroupings.every(group => group === 2)).toBe(true);
      const solidBeats = notation.macrobeatBoundaryStyles.flatMap((style, index) => style === 'solid' ? [index + 1] : []);
      expect(solidBeats).toEqual(line.barlines.filter(beat => beat > 0));
    }
  });
});
