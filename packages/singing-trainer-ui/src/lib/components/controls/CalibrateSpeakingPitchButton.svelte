<script lang="ts">
  import { preferencesStore } from '@mlt/singing-trainer-core/stores/preferencesStore.svelte.js';

  let { onclick }: { onclick: () => void } = $props();

  const DEFAULT_SPEAKING_PITCH_MIDI = 60;
  const hasSavedSpeakingPitch = $derived(
    Boolean(preferencesStore.lastCalibratedIso)
    || (preferencesStore.speakingPitchMidi !== null && preferencesStore.speakingPitchMidi !== DEFAULT_SPEAKING_PITCH_MIDI)
  );
</script>

<button type="button" {onclick}
  aria-label={hasSavedSpeakingPitch ? 'Calibrate speaking pitch (saved)' : 'Calibrate speaking pitch (no saved pitch)'}>
  Calibrate <span aria-hidden="true">{hasSavedSpeakingPitch ? '✓' : '✗'}</span>
</button>

<style>
  button {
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

  button:hover {
    text-decoration: underline;
  }
</style>
