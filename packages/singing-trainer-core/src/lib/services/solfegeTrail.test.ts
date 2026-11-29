import { describe, expect, it } from 'vitest';
import { toSolfegeTrailPoint } from './solfegeTrail.js';
import { ladukhinLines } from '../constants/ladukhin.js';

describe('solfege microphone timing', () => {
  const sample = { time: 4000, midi: 60, frequency: 261.6, clarity: 0.99 };
  it('places the first sung beat after the count-in', () => {
    expect(toSolfegeTrailPoint(sample, 1000, 60, 3, 16, -Infinity)).toEqual({ beat: 0, midi: 60, move: true });
    expect(toSolfegeTrailPoint({ ...sample, time: 5000 }, 1000, 60, 3, 16, 4990)?.beat).toBe(1);
  });
  it('rejects silence, count-in samples, and samples beyond the row', () => {
    expect(toSolfegeTrailPoint({ ...sample, frequency: 0, midi: 0, clarity: 0 }, 1000, 60, 3, 16, 3990)).toBeNull();
    expect(toSolfegeTrailPoint({ ...sample, time: 3990 }, 1000, 60, 3, 16, 3980)).toBeNull();
    expect(toSolfegeTrailPoint({ ...sample, time: 21000 }, 1000, 60, 3, 16, 3990)).toBeNull();
  });
  it('breaks the trail after a gap instead of joining across silence', () => {
    expect(toSolfegeTrailPoint(sample, 1000, 60, 3, 16, 3700)?.move).toBe(true);
    expect(toSolfegeTrailPoint(sample, 1000, 60, 3, 16, 3990)?.move).toBe(false);
  });
});

describe('Ladukhin imported score', () => {
  it('contains the seven complete groups in score order', () => {
    const groupStarts = [1, 51, 101, 151, 201, 251, 501];
    expect(ladukhinLines.map(row => row.number)).toEqual(groupStarts.flatMap(start => Array.from({ length: 12 }, (_, i) => start + i)));
    expect(ladukhinLines.reduce((sum, row) => sum + row.notes.length, 0)).toBe(1505);
  });
  it('uses the printed meters and measure lengths in exercises 151–162', () => {
    for (const row of ladukhinLines.filter(line => line.number >= 151 && line.number <= 162)) {
      const beatsPerBar = row.number < 161 ? 2 : 3;
      expect(row.meter).toBe(`${beatsPerBar}/4`);
      expect(row.barlines).toEqual(Array.from({ length: 8 }, (_, index) => index * beatsPerBar));
      expect(row.durationBeats).toBe(row.number === 161 ? 23 : 8 * beatsPerBar);
    }
  });
  it('uses eight 2/4 measures and reaches scale degree 6 in exercises 201–212', () => {
    for (const row of ladukhinLines.filter(line => line.number >= 201 && line.number <= 212)) {
      expect(row.meter).toBe('2/4');
      expect(row.barlines).toEqual([0, 2, 4, 6, 8, 10, 12, 14]);
      expect(row.durationBeats).toBe(16);
      const pitches = row.notes.map(note => note.midi);
      expect(pitches.every(midi => midi !== null && [60, 62, 64, 65, 67, 69].includes(midi))).toBe(true);
      expect(pitches).toContain(69);
    }
  });
  it('preserves the printed meters, upper tonic, and final rest in exercises 251–262', () => {
    for (const row of ladukhinLines.filter(line => line.number >= 251 && line.number <= 262)) {
      const beatsPerBar = row.number < 261 ? 2 : 3;
      expect(row.meter).toBe(`${beatsPerBar}/4`);
      expect(row.barlines).toEqual(Array.from({ length: 8 }, (_, index) => index * beatsPerBar));
      expect(row.durationBeats).toBe(8 * beatsPerBar);
      expect(row.notes.some(note => note.midi === 72)).toBe(true);
      expect(row.notes.filter(note => note.midi === null)).toEqual(
        row.number === 261 ? [{ beat: 23, durationBeats: 1, midi: null }] : [],
      );
    }
  });
  it('keeps the written A-minor pitches and measure lengths in exercises 501–512', () => {
    const minorPitches = [57, 59, 60, 62, 64];
    for (const row of ladukhinLines.filter(line => line.number >= 501 && line.number <= 512)) {
      const beatsPerBar = row.number < 510 ? 2 : 3;
      expect(row.meter).toBe(`${beatsPerBar}/4`);
      expect(row.barlines).toEqual(Array.from({ length: 8 }, (_, index) => index * beatsPerBar));
      expect(row.durationBeats).toBe(8 * beatsPerBar);
      expect(row.notes.every(note => note.midi !== null && minorPitches.includes(note.midi))).toBe(true);
      expect(row.notes.at(-1)?.midi).toBe(57);
    }
  });
  it('keeps contiguous note/rest timing and barlines inside each row', () => {
    for (const row of ladukhinLines) {
      let end = 0;
      for (const note of row.notes) {
        expect(note.beat).toBe(end);
        expect(note.durationBeats).toBeGreaterThan(0);
        end += note.durationBeats;
      }
      expect(end).toBe(row.durationBeats);
      expect(row.barlines[0]).toBe(0);
      expect(row.barlines.every(beat => beat >= 0 && beat < end)).toBe(true);
    }
  });
});
