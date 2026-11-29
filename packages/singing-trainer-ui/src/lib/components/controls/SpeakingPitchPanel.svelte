<script lang="ts">
  import { appState } from '@mlt/singing-trainer-core/stores/appState.svelte.js';
  import { preferencesStore } from '@mlt/singing-trainer-core/stores/preferencesStore.svelte.js';
  import { overdubExerciseState } from '@mlt/singing-trainer-core/stores/overdubExerciseState.svelte.js';
  import { untrack } from 'svelte';
  import { getPitchByMidi } from '@mlt/pitch-data';
  import CalibrateSpeakingPitchButton from './CalibrateSpeakingPitchButton.svelte';

  interface Props {
    onCalibrate: () => void;
    showZoom?: boolean;
  }

  let { onCalibrate, showZoom = true }: Props = $props();

  const DEFAULT_SPEAKING_PITCH_MIDI = 60;
  const speakingPitchMidi = $derived(preferencesStore.speakingPitchMidi);
  const displayedSpeakingPitchMidi = $derived(speakingPitchMidi ?? DEFAULT_SPEAKING_PITCH_MIDI);
  const speakingPitchRange = $derived.by(() => {
    const centerMidi = Math.round(displayedSpeakingPitchMidi);
    return { minMidi: centerMidi - 6, maxMidi: centerMidi + 20 };
  });
  const isZoomedToSpeakingPitch = $derived(
    appState.state.yAxisRange.minMidi === speakingPitchRange.minMidi &&
    appState.state.yAxisRange.maxMidi === speakingPitchRange.maxMidi
  );
  const speakingPitchDisplay = $derived((() => {
    const roundedMidi = Math.round(displayedSpeakingPitchMidi);
    const pitch = getPitchByMidi(roundedMidi);

    if (appState.state.showFrequencyLabels) {
      const frequency = pitch?.frequency ?? 440 * Math.pow(2, (roundedMidi - 69) / 12);
      return `${Math.round(frequency)} Hz`;
    }

    let label = preferencesStore.speakingPitchNoteName ?? 'C4';
    if (pitch) {
      const { flat, sharp } = appState.state.accidentalMode;
      if (!pitch.isAccidental) label = pitch.flatName;
      else if (flat && sharp) label = pitch.pitch;
      else if (flat) label = pitch.flatName;
      else if (sharp) label = pitch.sharpName;
      else label = '—';
    }

    return appState.state.showOctaveLabels ? label : label.replace(/\d+$/, '');
  })());

  function centerRangeAroundSpeakingPitch(): void {
    appState.setYAxisRange(speakingPitchRange);
  }

  function applyNaturalKeyAccidentalPreference(midi: number): void {
    const pitchClass = ((Math.round(midi) % 12) + 12) % 12;
    if ([2, 4, 7, 9, 11].includes(pitchClass)) {
      appState.setAccidentalMode({ sharp: true, flat: false });
    } else if (pitchClass === 5) {
      appState.setAccidentalMode({ sharp: false, flat: true });
    }
  }

  $effect(() => {
    void displayedSpeakingPitchMidi;
    // An active exercise owns its pitch range and tonic. Keep these defaults for freeplay.
    if (!overdubExerciseState.state.isActive) {
      centerRangeAroundSpeakingPitch();
      appState.setCenterGridOnSpeakingPitch(true);
      appState.setCenterColorsOnSpeakingPitch(true);
    }
    untrack(() => applyNaturalKeyAccidentalPreference(displayedSpeakingPitchMidi));
  });
</script>

<div class="speaking-pitch-panel">
  <h2 class="panel-title">Speaking Pitch: {speakingPitchDisplay}</h2>

  <div class="pitch-action-row" class:pitch-action-row--centered={!showZoom}>
    <CalibrateSpeakingPitchButton onclick={onCalibrate} />
    {#if showZoom}
      <button class="center-range-button" type="button" disabled={isZoomedToSpeakingPitch}
        onclick={centerRangeAroundSpeakingPitch}>
        Zoom to
      </button>
    {/if}
  </div>
</div>

<style>
  .speaking-pitch-panel {
    display: flex;
    flex-direction: column;
    gap: var(--spacing-sm);
    padding: 10px;
    border: 1px solid var(--color-border);
    border-radius: 12px;
    background: var(--color-panel);
    color: var(--color-text);
  }

  .panel-title {
    margin: 0;
    color: var(--color-text);
    font-size: var(--font-size-lg);
    font-weight: 700;
    line-height: 1.2;
    text-align: center;
  }

  .pitch-action-row {
    display: flex;
    align-items: stretch;
    gap: var(--spacing-sm);
    width: 100%;
  }

  .pitch-action-row--centered {
    align-self: center;
    width: min(100%, 8rem);
  }

  .center-range-button {
    flex: 1;
    min-width: 0;
    padding: 3px 7px;
    border: 1px solid var(--color-border-strong);
    border-radius: var(--radius-sm);
    background: var(--color-control);
    color: var(--color-text);
    font-size: var(--font-size-xs);
    font-weight: 600;
  }

  .center-range-button:hover:not(:disabled) {
    border-color: var(--color-secondary);
  }

  .center-range-button:disabled { opacity: 0.4; cursor: default; }

</style>
