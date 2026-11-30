import { getDrumSampleSet } from '@mlt/audio-samples';
import { LOCAL_DRUM_SAMPLE_ENTRIES } from '@mlt/audio-samples/local-samples';

export const MEASURE_DRUM_SAMPLE_ID = 'roland-tr-33-roland-tr-33-kick';
export const MEASURE_DRUM_VOLUME_DB = -10;

export interface MeasureDrumSound {
  id: string;
  label: string;
  machineLabel: string;
  url: string;
}

const STORAGE_KEY = 'singingTrainer.measureDrumSound';

export const MEASURE_DRUM_SOUNDS: readonly MeasureDrumSound[] = [
  { id: 'remote-cr78-l', label: 'Kick', machineLabel: 'CR-78 (Remote)', url: getDrumSampleSet('cr78').L },
  ...LOCAL_DRUM_SAMPLE_ENTRIES.filter(sample => (
    (sample.machineId === 'roland-tr-909' && /^Roland TR-909 BT/i.test(sample.label))
    || (sample.suggestedLayer === 'L' && !['sfx', 'vocal', 'clap'].includes(sample.voiceMetadata?.category ?? ''))
  )),
].sort((a, b) => a.machineLabel.localeCompare(b.machineLabel) || a.label.localeCompare(b.label));

const defaultSound = MEASURE_DRUM_SOUNDS.find(sound => sound.id === MEASURE_DRUM_SAMPLE_ID)!;

function readSavedSoundId(): string {
  try { return localStorage.getItem(STORAGE_KEY) ?? MEASURE_DRUM_SAMPLE_ID; }
  catch { return MEASURE_DRUM_SAMPLE_ID; }
}

let selectedSoundId = readSavedSoundId();

export function getMeasureDrumSound(id = selectedSoundId): MeasureDrumSound {
  return MEASURE_DRUM_SOUNDS.find(sound => sound.id === id) ?? defaultSound;
}

export function setMeasureDrumSound(id: string): void {
  selectedSoundId = getMeasureDrumSound(id).id;
  try { localStorage.setItem(STORAGE_KEY, selectedSoundId); }
  catch { /* Keep the choice for this session. */ }
}
