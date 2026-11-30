<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import {
    AUDIO_MASTER_MAX_PERCENT, getAudioMasterLevels, setAudioMasterLevel, watchAudioMasterLevels,
  } from '@mlt/singing-trainer-core/services/audioMixer.js';
  import { AudioPreview } from '@mlt/singing-trainer-core/services/audioPreview.js';
  import {
    getMeasureDrumSound, MEASURE_DRUM_SOUNDS, setMeasureDrumSound, type MeasureDrumSound,
  } from '@mlt/singing-trainer-core/services/measureDrum.js';
  import bassDrumIcon from '../../assets/bass-drum.svg?url';

  let volume = $state(getAudioMasterLevels().bassDrum);
  let sound = $state(getMeasureDrumSound());
  let draftSoundId = $state(getMeasureDrumSound().id);
  let dialog: HTMLDialogElement;
  let preview: AudioPreview | undefined;
  let previewError = $state(false);
  const soundsByMachine = new Map<string, MeasureDrumSound[]>();
  for (const option of MEASURE_DRUM_SOUNDS) {
    const group = soundsByMachine.get(option.machineLabel);
    if (group) group.push(option);
    else soundsByMachine.set(option.machineLabel, [option]);
  }

  function stopPreview(): void {
    preview?.dispose();
    preview = undefined;
    previewError = false;
  }

  function openPicker(): void {
    draftSoundId = sound.id;
    dialog.showModal();
  }

  async function previewSound(): Promise<void> {
    stopPreview();
    const player = new AudioPreview();
    preview = player;
    try {
      await player.playMeasureDrum(draftSoundId);
    } catch {
      if (preview === player) {
        stopPreview();
        previewError = true;
      }
    }
  }

  function chooseSound(): void {
    setMeasureDrumSound(draftSoundId);
    sound = getMeasureDrumSound();
    dialog.close();
  }

  onMount(() => watchAudioMasterLevels(levels => { volume = levels.bassDrum; }));
  onDestroy(stopPreview);
</script>

<div class="bass-drum-volume">
  <button class="drum-icon-button" type="button" aria-haspopup="dialog"
    aria-label={`Choose measure bass drum sound, current sound ${sound.machineLabel} ${sound.label}`}
    title={`${sound.machineLabel} · ${sound.label}`} onclick={openPicker}>
    <img src={bassDrumIcon} alt="" />
  </button>
  <label class="volume-slider" title="Bass drum at each measure start">
    <input type="range" min="0" max={AUDIO_MASTER_MAX_PERCENT} step="1" value={volume}
      aria-label="Measure bass drum volume" aria-valuetext={`${volume} percent`}
      oninput={event => setAudioMasterLevel('bassDrum', event.currentTarget.valueAsNumber)} />
    <span>{volume}%</span>
  </label>
</div>

<dialog bind:this={dialog} aria-label="Measure bass drum sound" onclose={stopPreview}>
  <h2>Measure bass drum sound</h2>
  <select size={8} aria-label="Low drum sounds" bind:value={draftSoundId} onchange={stopPreview}>
    {#each soundsByMachine as [machine, options] (machine)}
      <optgroup label={machine}>
        {#each options as option (option.id)}
          <option value={option.id}>{option.label}</option>
        {/each}
      </optgroup>
    {/each}
  </select>
  {#if previewError}<p role="status">This sound couldn’t be previewed.</p>{/if}
  <div class="picker-actions">
    <button type="button" onclick={() => void previewSound()}>Preview</button>
    <button type="button" onclick={() => dialog.close()}>Cancel</button>
    <button class="choose-sound" type="button" onclick={chooseSound}>Use sound</button>
  </div>
</dialog>

<style>
  .bass-drum-volume,
  .volume-slider {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    max-width: 100%;
    font-size: var(--font-size-xs);
    font-variant-numeric: tabular-nums;
  }

  img { width: 24px; height: 24px; object-fit: contain; }
  input { width: 5.5rem; min-width: 0; margin: 0; accent-color: var(--color-primary); }
  span { min-width: 4ch; text-align: right; }

  button {
    padding: 5px 8px;
    border: 1px solid var(--color-border-strong);
    border-radius: var(--radius-sm);
    background: var(--color-control);
    color: var(--color-text);
    cursor: pointer;
  }

  .drum-icon-button { display: grid; place-items: center; padding: 2px; }
  button:hover { border-color: var(--color-primary); }

  dialog {
    width: min(440px, calc(100% - 24px));
    max-height: 85dvh;
    padding: var(--spacing-md);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-panel-strong);
    color: var(--color-text);
  }

  dialog::backdrop { background: var(--color-backdrop); }
  h2 { margin: 0 0 var(--spacing-sm); font-size: var(--font-size-lg); }
  select {
    width: 100%;
    border: 1px solid var(--color-border-strong);
    border-radius: var(--radius-sm);
    background: var(--color-control);
    color: var(--color-text);
    font: inherit;
  }

  .picker-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 6px; margin-top: var(--spacing-sm); }
  .choose-sound { background: var(--color-primary); color: #fff; }
</style>
