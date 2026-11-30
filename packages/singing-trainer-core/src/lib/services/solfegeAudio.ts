import * as Tone from 'tone';
import { getAudioMasterOutput } from './audioMixer.js';
import { getMeasureDrumSound, MEASURE_DRUM_SAMPLE_ID, MEASURE_DRUM_VOLUME_DB } from './measureDrum.js';
import { getLocalDrumSampleById } from '@mlt/audio-samples/local-samples';
import type { SolfegeLine } from '../constants/ladukhin.js';
import { solfegeMidi, type SolfegeTuningMode } from './solfegeNotation.js';
import type { PracticeVoice } from './faberPractice.js';

/** A row owns its audio nodes, so stopping cancels even future scheduled sounds. */
export class SolfegeAudio {
  private synth: Tone.Synth | null = null;
  private voiceSynths = new Map<string, Tone.Synth>();
  private drum: Tone.Player | null = null;
  private countInCue: Tone.Player | null = null;
  private countInAccent: Tone.Player | null = null;
  private cancelled = false;
  private started = 0;

  async init(): Promise<void> {
    await Tone.start();
    if (this.cancelled) return;
    this.synth = new Tone.Synth({
      oscillator: { type: 'triangle' },
      envelope: { attack: 0.01, decay: 0.05, sustain: 0.75, release: 0.03 },
      volume: -15,
    }).connect(getAudioMasterOutput('synth'));
    const drum = new Tone.Player({ volume: MEASURE_DRUM_VOLUME_DB }).connect(getAudioMasterOutput('bassDrum'));
    this.drum = drum;
    // Match Simple Notation's regular and final accented count-in samples.
    const cue = new Tone.Player({ volume: 20 * Math.log10(0.72) }).connect(getAudioMasterOutput('countIn'));
    const accent = new Tone.Player({ volume: 20 * Math.log10(0.72) }).connect(getAudioMasterOutput('countIn'));
    this.countInCue = cue;
    this.countInAccent = accent;
    const sound = getMeasureDrumSound();
    await Promise.all([
      drum.load(sound.url).catch(error => {
        if (this.cancelled) return;
        if (sound.id === MEASURE_DRUM_SAMPLE_ID) throw error;
        return drum.load(getMeasureDrumSound(MEASURE_DRUM_SAMPLE_ID).url);
      }),
      cue.load(getLocalDrumSampleById('linn-lm-1-linndrum-linndrum-congah')!.url),
      accent.load(getLocalDrumSampleById('linn-lm-1-linndrum-linndrum-congahh')!.url),
    ]);
  }

  schedule(line: SolfegeLine, tonicMidi: number, bpm: number, countIn: number, melody: boolean, drums: boolean, tuning: SolfegeTuningMode = 'just', followPlayhead = false): void {
    if (this.cancelled) return;
    const secondsPerBeat = 60 / bpm;
    this.started = Tone.immediate() + 0.1;
    const origin = this.started + countIn * secondsPerBeat;
    for (let beat = 0; beat < countIn; beat++) {
      const cue = beat === countIn - 1 ? this.countInAccent : this.countInCue;
      cue?.start(this.started + beat * secondsPerBeat);
    }
    this.setDrums(drums);
    if (!followPlayhead) {
      for (const beat of line.barlines) {
        this.drum?.start(origin + beat * secondsPerBeat);
      }
    }
    if (melody) {
      for (const note of line.notes) {
        if (note.midi === null) continue;
        const frequency = 440 * 2 ** ((solfegeMidi(note.midi, tonicMidi, tuning) - 69) / 12);
        this.synth?.triggerAttackRelease(frequency, Math.max(0.02, note.durationBeats * secondsPerBeat - 0.03), origin + note.beat * secondsPerBeat);
      }
    }
  }

  get elapsedSeconds(): number { return Tone.immediate() - this.started; }

  playBarClick(): void {
    this.drum?.start(Tone.immediate());
  }

  /** Both parts share the count-in and clock, with independent live volume controls. */
  scheduleVoices(voices: PracticeVoice[], tonicMidi: number, bpm: number, countIn: number, enabledVoiceIds: readonly string[], tuning: SolfegeTuningMode): void {
    if (this.cancelled || voices.length === 0) return;
    this.schedule(voices[0]!.line, tonicMidi, bpm, countIn, false, true, tuning);
    const secondsPerBeat = 60 / bpm;
    const origin = this.started + countIn * secondsPerBeat;
    for (const [index, voice] of voices.entries()) {
      const synth = index === 0 ? this.synth : new Tone.Synth({
        oscillator: { type: 'triangle' },
        envelope: { attack: 0.01, decay: 0.05, sustain: 0.75, release: 0.03 },
        volume: -15,
      }).connect(getAudioMasterOutput('synth'));
      if (!synth) continue;
      this.voiceSynths.set(voice.id, synth);
      this.setVoiceEnabled(voice.id, enabledVoiceIds.includes(voice.id));
      for (const note of voice.line.notes) {
        if (note.midi === null) continue;
        const frequency = 440 * 2 ** ((solfegeMidi(note.midi, tonicMidi, tuning) - 69) / 12);
        synth.triggerAttackRelease(frequency, Math.max(0.02, note.durationBeats * secondsPerBeat - 0.03), origin + note.beat * secondsPerBeat);
      }
    }
  }

  setVoiceEnabled(voiceId: string, enabled: boolean): void {
    const synth = this.voiceSynths.get(voiceId);
    if (synth) synth.volume.value = enabled ? -15 : -Infinity;
  }

  setDrums(enabled: boolean): void {
    if (this.drum) this.drum.mute = !enabled;
  }

  dispose(): void {
    this.cancelled = true;
    for (const synth of new Set([this.synth, ...this.voiceSynths.values()])) synth?.dispose();
    this.voiceSynths.clear();
    this.drum?.dispose();
    this.countInCue?.dispose();
    this.countInAccent?.dispose();
    this.synth = null;
    this.drum = null;
    this.countInCue = null;
    this.countInAccent = null;
  }
}
