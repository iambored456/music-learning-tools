<script lang="ts">
  import { appCards } from './lib/apps';
  import { onMount } from 'svelte';
  import { getMotionState, setMotionPreference, watchMotionPreference, type MotionPreference } from '@mlt/motion-preference';

  let settingsDialog: HTMLDialogElement;
  let motion = $state(getMotionState());
  let preferenceSaved = $state(true);
  const motionOptions: { value: MotionPreference; label: string; description: string }[] = [
    { value: 'full', label: 'Always play animations', description: 'Play teaching animations even when this device requests reduced motion.' },
    { value: 'system', label: 'Use device setting', description: 'Follow this device’s animation preference.' },
    { value: 'reduced', label: 'Reduce animations', description: 'Use the tools’ reduced-motion behavior.' },
  ];
  onMount(() => watchMotionPreference(state => { motion = state; }));
  function chooseMotion(preference: MotionPreference) {
    preferenceSaved = setMotionPreference(preference);
  }
</script>

<main class="hub">
  <header class="hero">
    <a
      class="hub-switch"
      href="https://iambored456.github.io/classroom-tools/"
      aria-label="Classroom Tools"
      title="Classroom Tools"
    >
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="m16 3 5 5L8 21H3v-5L16 3Z" />
        <path d="m13 6 5 5M3 16l5 5" />
      </svg>
    </a>
    <button type="button" class="hub-settings-button" aria-label="Music Learning Tools settings" title="Settings" aria-haspopup="dialog" onclick={() => settingsDialog.showModal()}>
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="m9.5 3-.6 2.2-1.7 1-2.2-.6-2.5 4.3L4.1 11v2l-1.6 1.1L5 18.4l2.2-.6 1.7 1 .6 2.2h5l.6-2.2 1.7-1 2.2.6 2.5-4.3L19.9 13v-2l1.6-1.1L19 5.6l-2.2.6-1.7-1-.6-2.2Z" />
        <circle cx="12" cy="12" r="3" />
      </svg>
    </button>
    <p class="eyebrow">Quinn Fleming's</p>
    <h1>Amateur Music Learning Tools</h1>
    <p class="subhead">
      Learn how music works - without needing to read Western standard music notation.
    </p>
  </header>

  <section class="cards" aria-label="Apps">
    {#each appCards as app, index}
      <article class="card" style={`--card-accent: ${app.accent}; --card-delay: ${index * 90}ms;`}>
        <div class="card-header">
          <h2><a class="tool-text-link" href={app.href}>{app.name}</a></h2>
        </div>
        <a class="preview-link" href={app.href} aria-label={`Open ${app.name}`}>
          <div class="preview">
            <img
              src={app.preview}
              alt={`${app.name} preview`}
              loading="lazy"
              decoding="async"
              width="1200"
              height="900"
            />
          </div>
        </a>
        <p class="description"><a class="tool-text-link" href={app.href}>{app.description}</a></p>
        <div class="tags">
          {#each app.tags as tag}
            <span class="tag">{tag}</span>
          {/each}
          <span class="status" aria-hidden="true"></span>
        </div>
        <a class="launch is-hidden" href={app.href}>
          Open
        </a>
      </article>
    {/each}
  </section>
</main>

<dialog class="hub-settings" bind:this={settingsDialog} aria-labelledby="hub-settings-title">
  <div class="settings-heading">
    <h2 id="hub-settings-title">Music Learning Tools settings</h2>
    <button type="button" class="settings-close" aria-label="Close settings" onclick={() => settingsDialog.close()}>×</button>
  </div>
  <p class="settings-intro">Applies across Music Learning Tools in this browser. Your choice is remembered for future visits.</p>
  <fieldset>
    <legend>Animations</legend>
    {#each motionOptions as option}
      <label class="motion-option" class:selected={motion.preference === option.value}>
        <input type="radio" name="hub-motion" value={option.value} checked={motion.preference === option.value} onchange={() => chooseMotion(option.value)} />
        <span><strong>{option.label}</strong><small>{option.description}</small></span>
      </label>
    {/each}
  </fieldset>
  <p class="device-motion">Device preference: {motion.systemReducedMotion ? 'Reduced motion' : 'Animations enabled'}.</p>
  <p class="motion-status" class:settings-error={!preferenceSaved} role="status">
    {#if !preferenceSaved}
      This browser could not save your choice. It applies to this page only.
    {:else if motion.preference === 'full'}
      Animations are enabled for Music Learning Tools, regardless of the device setting.
    {:else if motion.preference === 'reduced'}
      Reduced animations are enabled for Music Learning Tools.
    {:else}
      Music Learning Tools will follow the device setting.
    {/if}
  </p>
</dialog>
