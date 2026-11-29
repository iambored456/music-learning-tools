<script lang="ts">
  /**
   * Shared lesson and exercise chooser.
   *
   * Four sections share selection, settings, and keyboard navigation.
   * Matches the Results modal styling and interaction patterns.
   */

  import { chooserState } from '@mlt/singing-trainer-core/stores/chooserState.svelte.js';
  import {
    getRegistryEntriesByCategory,
    type RegistryEntry,
  } from '@mlt/lesson-templates';
  import homeIconUrl from '../../assets/home-icon.svg?url';
  import CalibrateSpeakingPitchButton from '../controls/CalibrateSpeakingPitchButton.svelte';
  import ExerciseCard from './ExerciseCard.svelte';
  import { SOLFEGE_EXERCISE_GROUPS, type SolfegeExercise } from '../../solfegeExercises.js';

  const REMOVED_SINGING_TRAINER_LESSON_IDS = new Set([
    'foundations-1-merged',
    'basic-pitch-match',
    'centered-range-match',
    'anchored-pitch-matching',
    'quick-pitch-match',
    'sustained-pitch-match',
  ]);
  const REMOVED_SINGING_TRAINER_EXERCISE_IDS = new Set([
    'overdub-simple-unison',
  ]);

  interface Props {
    onstart?: (lessonId: string, settings: Record<string, number | boolean>) => void;
    onexercisestart?: (exerciseId: string, settings: Record<string, number | boolean>) => void;
    onworkshopstart?: (exerciseId: string, settings: Record<string, number | boolean>) => void;
    onsolfegestart?: (exercise: SolfegeExercise) => void;
    canStartSolfege?: boolean;
    landing?: boolean;
    homeHref?: string;
    suspended?: boolean;
    oncalibrate?: () => void;
    onclose?: () => void;
  }

  interface ChooserSection {
    id: 'lessons' | 'solmization' | 'bicinia' | 'exercises';
    title: string;
    startLabel?: string;
    entries: RegistryEntry[];
  }

  let {
    onstart, onexercisestart, onworkshopstart, onsolfegestart, canStartSolfege = true,
    landing = false, homeHref, suspended = false, oncalibrate, onclose,
  }: Props = $props();

  // Reactive state
  const isVisible = $derived(chooserState.state.isVisible);
  const selectedLessonId = $derived(chooserState.state.selectedLessonId);
  const localSettings = $derived(chooserState.state.localSettings);

  const sections = $derived.by<ChooserSection[]>(() => {
    if (!isVisible) return [];

    const lessonEntries = [
      ...getRegistryEntriesByCategory('foundations'),
      ...getRegistryEntriesByCategory('beginning'),
    ].filter((entry) => !REMOVED_SINGING_TRAINER_LESSON_IDS.has(entry.template.id));

    return [
      {
        id: 'lessons',
        title: 'Lessons',
        startLabel: 'Start Lesson',
        entries: lessonEntries,
      },
      {
        id: 'solmization',
        title: 'Solmization',
        entries: [],
      },
      {
        id: 'bicinia',
        title: 'Bicinia',
        startLabel: 'Start Exercise',
        entries: getRegistryEntriesByCategory('bicinia'),
      },
      {
        id: 'exercises',
        title: 'Exercises',
        startLabel: 'Start Exercise',
        entries: [...getRegistryEntriesByCategory('exercises'), ...getRegistryEntriesByCategory('workshop')]
          .filter((entry) => !REMOVED_SINGING_TRAINER_EXERCISE_IDS.has(entry.template.id)),
      },
    ];
  });

  /**
   * Handle backdrop click
   */
  function handleBackdropClick(event: MouseEvent) {
    if (event.target === event.currentTarget) {
      handleClose();
    }
  }

  /**
   * Handle escape key
   */
  function handleKeydown(event: KeyboardEvent) {
    if (event.key === 'Escape' && isVisible && !suspended) {
      handleClose();
    }
  }

  /**
   * Handle close button or backdrop
   */
  function handleClose() {
    chooserState.hide();
    chooserState.resetSelection();
    onclose?.();
  }

  function focusDialog(node: HTMLElement) {
    const previousFocus = document.activeElement;
    node.querySelector<HTMLButtonElement>('.close-btn')?.focus();
    function trapFocus(event: KeyboardEvent) {
      if (event.key !== 'Tab') return;
      const controls = Array.from(node.querySelectorAll<HTMLElement>('a[href], button, input, select, [tabindex="0"]'))
        .filter((element) => element.tabIndex >= 0 && !element.matches(':disabled'));
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    }
    node.addEventListener('keydown', trapFocus);
    return { destroy() {
      node.removeEventListener('keydown', trapFocus);
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus();
    } };
  }

  /**
   * Handle lesson card selection
   */
  function handleLessonSelect(entry: RegistryEntry) {
    chooserState.selectLesson(entry.template.id, entry.template.settingsSchema);
  }

  /**
   * Handle settings change
   */
  function handleSettingChange(key: string, value: number | boolean) {
    chooserState.updateLocalSetting(key, value);
  }

  /**
   * Handle start lesson
   */
  function handleStartLesson() {
    const entry = sections.flatMap((section) => section.entries)
      .find((entry) => entry.template.id === selectedLessonId);
    if (entry) startEntry(entry);
  }

  function startEntry(entry: RegistryEntry) {
    const settings = chooserState.getLocalSettings();

    chooserState.hide();
    chooserState.resetSelection();
    if (entry.template.category === 'workshop') {
      onworkshopstart?.(entry.template.id, settings);
    } else if (entry.template.category === 'exercises' || entry.template.category === 'bicinia') {
      onexercisestart?.(entry.template.id, settings);
    } else {
      onstart?.(entry.template.id, settings);
    }
  }

  function handleSolfegeStart(exercise: SolfegeExercise) {
    if (!canStartSolfege || !onsolfegestart) return;
    handleClose();
    onsolfegestart(exercise);
  }
</script>

<svelte:window onkeydown={handleKeydown} />

{#if isVisible}
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <div
    class="modal-backdrop"
    class:modal-backdrop--landing={landing}
    hidden={suspended}
    use:focusDialog
    onclick={handleBackdropClick}
    onkeydown={handleKeydown}
    role="dialog"
    aria-modal="true"
    aria-labelledby="chooser-title"
    tabindex="-1"
  >
    <div class="modal-content">
      <!-- Header -->
      <div class="modal-header">
        <div class="modal-heading">
          {#if landing && homeHref}
            <a class="hub-home" href={homeHref} aria-label="Music Learning Tools Home" title="Music Learning Tools Home">
              <span class="hub-home-icon" aria-hidden="true" style:--home-icon={`url("${homeIconUrl}")`}></span>
            </a>
          {/if}
          <h2 id="chooser-title" class="modal-title">{landing ? 'Singing Trainer' : 'Lessons & Exercises'}</h2>
        </div>
        <button class="close-btn" type="button" onclick={handleClose} aria-label="Close">
          <span class="close-icon">×</span>
        </button>
      </div>

      <!-- Lessons, solmization, bicinia, and exercises in one dialog -->
      <div class="modal-body">
        {#if landing}
          <section class="chooser-column" aria-labelledby="free-practice-heading">
            <h3 id="free-practice-heading" class="section-title">Free Practice</h3>
            <div class="free-practice-controls">
              {#if oncalibrate}
                <CalibrateSpeakingPitchButton onclick={oncalibrate} />
              {/if}
              <button class="free-practice-play" type="button" onclick={handleClose}>Play</button>
            </div>
          </section>
        {/if}
        {#each sections as section (section.id)}
          <section class="chooser-column" aria-labelledby={`${section.id}-heading`}>
            <h3 id={`${section.id}-heading`} class="section-title">{section.title}</h3>
            {#if section.id === 'solmization' && onsolfegestart}
              <div class="exercise-list solfege-list">
                <h4>Ladukhin</h4>
                {#each SOLFEGE_EXERCISE_GROUPS as group (group.name)}
                  <div class="solfege-group">
                    <h5 id={`ladukhin-${group.name.toLowerCase()}`}>{group.name}</h5>
                    <div class="solfege-button-grid" role="group" aria-labelledby={`ladukhin-${group.name.toLowerCase()}`}>
                      {#each group.exercises as exercise (exercise.id)}
                        <button type="button" class="solfege-card solfege-range-button" disabled={!canStartSolfege} onclick={() => handleSolfegeStart(exercise)}>
                          {exercise.name}
                        </button>
                      {/each}
                    </div>
                  </div>
                {/each}
                {#if !canStartSolfege}<p class="solfege-hint">Close the current exercise or stop playback before opening solfege.</p>{/if}
              </div>
            {:else if section.entries.length === 0}
              <div class="empty-state">
                <p>No {section.title.toLowerCase()} available yet.</p>
              </div>
            {:else}
              <div class="exercise-list">
                {#each section.entries as entry (entry.template.id)}
                  {#if section.id === 'bicinia'}
                    <button type="button" class="solfege-card" disabled={!canStartSolfege} onclick={() => {
                      handleClose();
                      onexercisestart?.(entry.template.id, {});
                    }}><strong>{entry.template.name}</strong></button>
                  {:else if landing && section.id === 'exercises'}
                    <button type="button" class="solfege-card" onclick={() => {
                      handleLessonSelect(entry);
                      startEntry(entry);
                    }}><strong>{entry.template.name}</strong></button>
                  {:else}
                    <ExerciseCard
                      {entry}
                      isSelected={selectedLessonId === entry.template.id}
                      {localSettings}
                      onselect={() => handleLessonSelect(entry)}
                      onsettingchange={handleSettingChange}
                      onstart={handleStartLesson}
                      startLabel={section.startLabel}
                      showSettings={entry.template.category !== 'workshop'}
                    />
                  {/if}
                {/each}
              </div>
            {/if}
          </section>
        {/each}
      </div>
    </div>
  </div>
{/if}

<style>
  .modal-backdrop {
    position: fixed;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    background-color: var(--color-backdrop);
    z-index: 1000;
    animation: fadeIn 0.2s ease;
  }

  .modal-backdrop[hidden] {
    display: none;
  }

  @keyframes fadeIn {
    from {
      opacity: 0;
    }
    to {
      opacity: 1;
    }
  }

  .modal-content {
    width: 90%;
    max-width: 1280px;
    max-height: 85vh;
    display: flex;
    flex-direction: column;
    background-color: var(--color-bg-light);
    border-radius: var(--radius-lg, 12px);
    box-shadow: 0 20px 60px rgba(0, 0, 0, 0.5);
    animation: slideUp 0.3s ease;
    overflow: hidden;
  }

  .modal-backdrop--landing {
    background-color: color-mix(in srgb, var(--color-backdrop) 55%, transparent);
  }

  .modal-backdrop--landing .modal-content {
    width: min(84%, 1200px);
    max-height: 76dvh;
  }

  :global(html[data-reduced-motion="true"]) .modal-backdrop--landing,
  :global(html[data-reduced-motion="true"]) .modal-backdrop--landing .modal-content {
    animation: none;
  }

  @keyframes slideUp {
    from {
      transform: translateY(20px);
      opacity: 0;
    }
    to {
      transform: translateY(0);
      opacity: 1;
    }
  }

  .modal-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--spacing-sm);
    padding: var(--spacing-md) var(--spacing-lg);
    border-bottom: 1px solid var(--color-border);
    flex-shrink: 0;
  }

  .modal-title {
    font-size: var(--font-size-xl);
    font-weight: 700;
    color: var(--color-text);
    margin: 0;
  }

  .modal-heading {
    display: flex;
    align-items: center;
    gap: var(--spacing-sm);
  }

  .hub-home {
    display: grid;
    place-items: center;
    flex: 0 0 auto;
    width: 36px;
    height: 36px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    background-color: var(--color-control);
    color: var(--color-text);
  }

  .hub-home:hover {
    border-color: var(--color-primary);
  }

  .hub-home-icon {
    width: 20px;
    height: 20px;
    background-color: currentColor;
    mask: var(--home-icon) center / contain no-repeat;
  }

  .close-btn {
    flex: 0 0 auto;
    width: 32px;
    height: 32px;
    display: flex;
    align-items: center;
    justify-content: center;
    background-color: transparent;
    border: none;
    border-radius: var(--radius-sm);
    color: var(--color-text-muted);
    cursor: pointer;
    transition: all 0.2s ease;
  }

  .close-btn:hover {
    background-color: var(--color-control);
    color: var(--color-text);
  }

  .close-icon {
    font-size: 24px;
    line-height: 1;
  }

  .modal-body {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    flex: 1;
    min-height: 0;
    overflow: hidden;
  }

  .modal-backdrop--landing .modal-body {
    grid-template-columns: minmax(0, 0.8fr) repeat(4, minmax(0, 1fr));
  }

  .chooser-column {
    min-width: 0;
    min-height: 0;
    padding: var(--spacing-md);
    overflow-y: auto;
  }

  .chooser-column + .chooser-column {
    border-left: 1px solid var(--color-border);
  }

  .section-title {
    margin: 0 0 var(--spacing-md);
    color: var(--color-text);
    font-size: var(--font-size-lg);
    font-weight: 700;
  }

  .exercise-list {
    display: flex;
    flex-direction: column;
    gap: var(--spacing-sm);
  }

  .free-practice-controls {
    display: grid;
    gap: var(--spacing-sm);
  }

  .free-practice-play {
    padding: var(--spacing-sm);
    border: 1px solid var(--color-primary);
    border-radius: var(--radius-sm);
    background-color: var(--color-primary);
    color: #fff;
    font-weight: 700;
  }

  .free-practice-play:hover {
    background-color: var(--color-primary-dark);
  }

  .solfege-list {
    margin-bottom: var(--spacing-sm);
  }

  .solfege-list h4,
  .solfege-group h5 {
    margin: 0;
    color: var(--color-text);
  }

  .solfege-list h4 {
    font-size: var(--font-size-base);
  }

  .solfege-group h5 {
    margin-bottom: var(--spacing-xs);
    font-size: var(--font-size-sm);
  }

  .solfege-button-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 3.5rem));
    gap: var(--spacing-xs);
  }

  .solfege-card {
    display: flex;
    flex-direction: column;
    gap: var(--spacing-xs);
    padding: var(--spacing-md);
    border: 2px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-panel);
    color: var(--color-text);
    text-align: left;
    font-size: var(--font-size-sm);
  }

  .solfege-card:hover:not(:disabled),
  .solfege-card:focus-visible {
    border-color: var(--color-primary);
  }

  .solfege-range-button {
    display: grid;
    place-items: center;
    min-height: 44px;
    padding: var(--spacing-xs);
    font-weight: 700;
    white-space: nowrap;
  }

  .solfege-hint {
    color: var(--color-text-muted);
  }

  .empty-state {
    display: flex;
    align-items: center;
    justify-content: center;
    height: 200px;
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
  }

  @media (801px <= width <= 1040px) {
    .modal-backdrop--landing .modal-body {
      display: block;
      overflow-y: auto;
    }

    .modal-backdrop--landing .chooser-column + .chooser-column {
      border-left: none;
      border-top: 1px solid var(--color-border);
    }
  }

  /* Responsive adjustments */
  @media (max-width: 800px) {
    .modal-content {
      max-width: 100%;
      max-height: 100%;
      border-radius: 0;
    }

    .modal-body {
      display: block;
      overflow-y: auto;
    }

    .modal-backdrop--landing .modal-content {
      width: calc(100% - 2 * var(--spacing-sm));
      border-radius: var(--radius-lg, 12px);
    }

    .modal-backdrop--landing .modal-header {
      padding-inline: var(--spacing-sm);
    }

    .chooser-column {
      overflow: visible;
    }

    .chooser-column + .chooser-column {
      border-left: none;
      border-top: 1px solid var(--color-border);
    }

  }
</style>
