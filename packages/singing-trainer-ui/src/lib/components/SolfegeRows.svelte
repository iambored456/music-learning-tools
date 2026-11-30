<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import { ladukhinLines } from '@mlt/singing-trainer-core/constants/ladukhin.js';
  import { pitchState } from '@mlt/singing-trainer-core/stores/pitchState.svelte.js';
  import { appState } from '@mlt/singing-trainer-core/stores/appState.svelte.js';
  import { startDetection } from '@mlt/singing-trainer-core/services/pitchDetection.js';
  import { toSolfegeTrailPoint, toSolfegeTrailPointAtBeat, type SolfegeTrailPoint } from '@mlt/singing-trainer-core/services/solfegeTrail.js';
  import { preferencesStore } from '@mlt/singing-trainer-core/stores/preferencesStore.svelte.js';
  import { SolfegeAudio } from '@mlt/singing-trainer-core/services/solfegeAudio.js';
  import { solfegeDoMidi, SOLFEGE_SOURCE_TONIC } from '@mlt/singing-trainer-core/services/solfegeNotation.js';
  import { calculateSolfegeAccuracy, createSolfegeWaitGate, solfegeCountdown, SOLFEGE_COUNT_IN_BEATS } from '@mlt/singing-trainer-core/services/solfegePractice.js';
  import SolfegeRowGrid from './SolfegeRowGrid.svelte';
  import ExerciseBassDrumVolume from './controls/ExerciseBassDrumVolume.svelte';
  import type { VoicePracticeExercise } from '@mlt/singing-trainer-core/services/faberPractice.js';
  import type { SolfegeExercise } from '../solfegeExercises.js';

  let {
    exercise,
    shortcutHighlightMidis = [],
  }: {
    exercise: SolfegeExercise | VoicePracticeExercise;
    shortcutHighlightMidis?: readonly number[];
  } = $props();
  const group = $derived(exercise.start);
  let selected = $state(untrack(() => exercise.start));
  let tempo = $state(80);
  const voices = $derived('voices' in exercise ? exercise.voices : []);
  const countInBeats = $derived('countInBeats' in exercise ? exercise.countInBeats : SOLFEGE_COUNT_IN_BEATS);
  const hasLyrics = $derived(voices.some(voice => voice.line.notes.some(note => note.lyric)));
  const canWaitForPitch = $derived('waitForInput' in exercise && exercise.waitForInput !== undefined);
  let waitForPitch = $state(false);
  let waitingForPitch = $state(false);
  let showLyrics = $state(false);
  let recordVoiceIndex = $state(0);
  let heardVoiceIds = $state<string[]>([]);
  let visibleVoiceIds = $state<string[]>([]);
  let running = $state(false);
  let starting = $state(false);
  let beat = $state(0);
  let error = $state('');
  let trails = $state<Record<number, SolfegeTrailPoint[]>>({});
  let accuracy = $state<Record<number, number | undefined>>({});
  let completed = $state<Record<number, boolean>>({});
  let playback = $state(false);
  let audio: SolfegeAudio | null = null;
  let frame = 0;
  let generation = 0;
  let lastSampleTime = -Infinity;
  let lastPitchContext = `${Math.round(preferencesStore.speakingPitchMidi ?? 60)}:${appState.state.pitchTuningMode}`;
  const ladukhinRows = $derived(ladukhinLines.filter(row => row.number >= group && row.number < group + 12));
  const levelCardRows = $derived.by(() => {
    const topCount = Math.floor(ladukhinRows.length / 2);
    return [ladukhinRows.slice(0, topCount), ladukhinRows.slice(topCount)].filter(row => row.length > 0);
  });
  const visibleRows = $derived(voices.length ? [voices[0]!.line] : ladukhinRows.filter(row => row.number === selected));
  const current = $derived(voices.length ? voices[recordVoiceIndex]!.line : ladukhinLines.find(row => row.number === selected)!);
  const targetName = $derived(voices.length ? voices[recordVoiceIndex]!.name : `exercise ${selected}`);

  function resultKey(rowNumber: number) { return voices.length ? current.number : rowNumber; }

  function toggleVoice(voiceId: string, enabled: boolean) {
    heardVoiceIds = enabled ? [...heardVoiceIds, voiceId] : heardVoiceIds.filter(id => id !== voiceId);
    audio?.setVoiceEnabled(voiceId, enabled);
  }

  function toggleVisibility(voiceId: string, visible: boolean) {
    visibleVoiceIds = visible ? [...visibleVoiceIds, voiceId] : visibleVoiceIds.filter(id => id !== voiceId);
  }

  function selectVoice(index: number) {
    stop();
    recordVoiceIndex = index;
    beat = 0;
    playback = false;
    error = '';
  }
  const speakingMidi = $derived(Math.round(preferencesStore.speakingPitchMidi ?? 60));
  const tuning = $derived(appState.state.pitchTuningMode);
  const sourceSpeakingMidi = $derived('sourceSpeakingMidi' in exercise ? exercise.sourceSpeakingMidi : SOLFEGE_SOURCE_TONIC);
  const gridDoMidi = $derived(solfegeDoMidi(speakingMidi, sourceSpeakingMidi, 'equal'));
  const tunedDoMidi = $derived(solfegeDoMidi(speakingMidi, sourceSpeakingMidi, tuning));
  const countdown = $derived(running && !playback ? solfegeCountdown(beat, countInBeats) : null);
  const livePitch = $derived(appState.state.isDetecting ? pitchState.state.currentPitch : null);

  function stop() {
    generation++;
    audio?.dispose();
    audio = null;
    cancelAnimationFrame(frame);
    running = false;
    starting = false;
    waitingForPitch = false;
  }

  function selectRow(number: number) {
    stop();
    selected = number;
    beat = 0;
    playback = false;
    error = '';
  }

  $effect(() => {
    const opened = exercise;
    untrack(() => {
      selectRow(opened.start);
      tempo = 'tempo' in opened ? opened.tempo : 80;
      waitForPitch = 'waitForInput' in opened && opened.waitForInput === true;
      showLyrics = hasLyrics;
      heardVoiceIds = 'voices' in opened ? opened.voices.map(voice => voice.id) : [];
      visibleVoiceIds = 'voices' in opened ? opened.voices.map(voice => voice.id) : [];
    });
  });

  $effect(() => {
    const pitchContext = `${speakingMidi}:${tuning}`;
    if (pitchContext === lastPitchContext) return;
    lastPitchContext = pitchContext;
    // A take must retain one pitch target from count-in through final feedback.
    untrack(() => {
      stop();
      beat = 0;
      error = '';
      trails = {};
      accuracy = {};
      completed = {};
    });
  });

  async function start(melody = false) {
    if (starting || running) return;
    starting = true;
    playback = melody;
    error = '';
    const token = ++generation;
    try {
      if (!melody && !appState.state.isDetecting) {
        await startDetection();
        appState.setDetecting(true);
      }
      if (token !== generation) return;
      const player = new SolfegeAudio();
      audio = player;
      await player.init();
      if (token !== generation) { player.dispose(); return; }
      const takeKey = resultKey(selected);
      if (!melody) {
        trails = { ...trails, [takeKey]: [] };
        accuracy = { ...accuracy, [takeKey]: undefined };
        completed = { ...completed, [takeKey]: false };
      }
      lastSampleTime = -Infinity;
      let previousVoicedTime = -Infinity;
      let lastAccuracyUpdateTime = -Infinity;

      const duration = current.durationBeats;
      const rowNumber = takeKey;
      const bpm = tempo;
      const recordedLine = current;
      const recordedDoMidi = tunedDoMidi;
      const recordedTuning = tuning;
      const countIn = melody ? 0 : countInBeats;
      const waitGate = !melody && canWaitForPitch && waitForPitch
        ? createSolfegeWaitGate(recordedLine, recordedDoMidi, recordedTuning)
        : null;
      let nextBar = 0;
      if (voices.length > 1) player.scheduleVoices(voices, recordedDoMidi, bpm, countIn, heardVoiceIds, recordedTuning);
      else player.schedule(recordedLine, recordedDoMidi, bpm, countIn, melody, true, recordedTuning, !!waitGate);
      const started = performance.now() - player.elapsedSeconds * 1000;
      running = true;
      beat = -countIn;
      function tick(now: number) {
        if (token !== generation) return;
        if (!melody && !appState.state.isDetecting) {
          stop();
          error = 'Microphone stopped. Start singing again to retry this exercise.';
          return;
        }
        const clockBeat = player.elapsedSeconds * bpm / 60 - countIn;
        const history = pitchState.state.history;
        const sample = history[history.length - 1];
        let point: SolfegeTrailPoint | null = null;
        if (!melody && clockBeat >= 0 && sample && sample.time > lastSampleTime && now - sample.time < 150) {
          point = waitGate
            ? toSolfegeTrailPointAtBeat(sample, Math.max(0, beat), duration, previousVoicedTime)
            : toSolfegeTrailPoint(sample, started, bpm, countIn, duration, previousVoicedTime);
          if (waitGate && sample.time < started + countIn * 60_000 / bpm) point = null;
          lastSampleTime = sample.time;
        }
        const gateStep = waitGate?.advance(clockBeat, point?.midi);
        beat = gateStep?.beat ?? Math.min(duration, clockBeat);
        waitingForPitch = gateStep?.waiting ?? false;
        if (point && !waitingForPitch) {
          const points = trails[rowNumber] ?? [];
          points.push(gateStep ? { ...point, beat } : point);
          previousVoicedTime = lastSampleTime;
        }
        if (gateStep && !gateStep.waiting && (recordedLine.barlines[nextBar] ?? Infinity) <= beat) {
          player.playBarClick();
          nextBar++;
        }
        // Update live feedback at 10 Hz and always calculate the final score.
        if (!melody && beat >= 0 && (now - lastAccuracyUpdateTime >= 100 || beat >= duration)) {
          const score = calculateSolfegeAccuracy(recordedLine, trails[rowNumber] ?? [], recordedDoMidi, bpm, undefined, beat, recordedTuning);
          if (accuracy[rowNumber] !== score) accuracy = { ...accuracy, [rowNumber]: score };
          lastAccuracyUpdateTime = now;
        }
        if (beat >= duration) {
          if (!melody) completed = { ...completed, [rowNumber]: true };
          stop();
          return;
        }
        frame = requestAnimationFrame(tick);
      }
      frame = requestAnimationFrame(tick);
    } catch {
      if (token === generation) {
        stop();
        error = melody ? 'Could not start playback. Try again.' : 'Could not start practice. Check microphone permissions and audio, then try again.';
      }
    } finally {
      if (token === generation) starting = false;
    }
  }

  function recordRow(number: number) {
    if (selected === number && !playback && (running || starting)) {
      stop();
      return;
    }
    selectRow(number);
    void start();
  }

  function playRow(number: number) {
    if (selected === number && playback && (running || starting)) { stop(); return; }
    selectRow(number);
    void start(true);
  }

  function clearRow(number: number) {
    if (selected === number) {
      stop();
      beat = 0;
      playback = false;
      error = '';
    }
    const key = resultKey(number);
    trails = { ...trails, [key]: [] };
    accuracy = { ...accuracy, [key]: undefined };
    completed = { ...completed, [key]: false };
  }

  onDestroy(stop);
</script>

<div class="solfege-workspace">
  <header>
    <h2>{'voices' in exercise ? exercise.name : `Ladukhin ${exercise.name}`}</h2>
    <div class="header-controls">
      <label>Tempo <input type="number" min="30" max="180" value={tempo} disabled={running || starting} onchange={(event) => { tempo = Math.max(30, Math.min(180, Number(event.currentTarget.value) || 80)); }} /> BPM</label>
      <ExerciseBassDrumVolume />
      {#if hasLyrics}
        <button type="button" class="label-mode-button"
          aria-label={showLyrics ? 'Lyrics shown. Switch to Degrees' : 'Degrees shown. Switch to Lyrics'}
          title={showLyrics ? 'Switch to Degrees' : 'Switch to Lyrics'}
          onclick={() => { showLyrics = !showLyrics; }}>
          {showLyrics ? 'Lyrics' : 'Degrees'}
        </button>
      {/if}
      {#if canWaitForPitch}
        <label><input type="checkbox" role="switch" bind:checked={waitForPitch} disabled={running || starting} /> Wait for my pitch</label>
      {/if}
    </div>
  </header>
  {#if !voices.length}
    <div class="level-cards" role="group" aria-label="Ladukhin exercises">
      <div class="level-card-rows">
        {#each levelCardRows as cardRow}
          <div class="level-card-row">
            {#each cardRow as row (row.number)}
              {@const score = completed[row.number] ? accuracy[row.number] : undefined}
              <button class="level-card" type="button" aria-pressed={selected === row.number}
                aria-label={`Exercise ${row.number}, ${score === undefined ? 'unscored' : `${score}% accuracy`}`}
                onclick={() => { if (selected !== row.number) selectRow(row.number); }}>
                #{row.number} - {score === undefined ? '—' : `${score}%`}
              </button>
            {/each}
          </div>
        {/each}
      </div>
    </div>
  {:else if voices.length > 1}
    <div class="voice-controls" role="group" aria-label="Voice controls">
      <div class="voice-control-row" role="group" aria-label="Hear voices">
        <strong>Hear:</strong>
        {#each voices as voice (voice.id)}
          <label style:--voice-color={voice.color}>{voice.name}
            <input type="checkbox" aria-label={`Hear ${voice.name}`} checked={heardVoiceIds.includes(voice.id)}
              onchange={(event) => toggleVoice(voice.id, event.currentTarget.checked)} /></label>
        {/each}
      </div>
      <div class="voice-control-row" role="group" aria-label="Record voice">
        <strong>Record:</strong>
        {#each voices as voice, index (voice.id)}
          <label style:--voice-color={voice.color}>{voice.name}
            <input type="radio" name="record-voice" aria-label={`Record ${voice.name}`} checked={recordVoiceIndex === index}
              disabled={running || starting} onchange={() => selectVoice(index)} /></label>
        {/each}
      </div>
      <div class="voice-control-row" role="group" aria-label="See voices">
        <strong>See:</strong>
        {#each voices as voice (voice.id)}
          <label style:--voice-color={voice.color}>{voice.name}
            <input type="checkbox" aria-label={`See ${voice.name}`} checked={visibleVoiceIds.includes(voice.id)}
              onchange={(event) => toggleVisibility(voice.id, event.currentTarget.checked)} /></label>
        {/each}
      </div>
      <div class="voice-control-row">
        <strong>Accuracy:</strong>
        {#each voices as voice (voice.id)}
          <span aria-label={`${voice.name} accuracy`}>{voice.name}: {accuracy[voice.line.number] ?? 0}%</span>
        {/each}
      </div>
    </div>
    <p class="practice-hint">Choose a voice to record, then press Record. Hear either part, both, or neither. Each voice keeps its own pitch trail and accuracy.</p>
  {/if}
  {#if error}<p class="error" role="alert">{error}</p>{/if}
  <div class="rows">
    {#each visibleRows as row (row.number)}
      <section class:active={selected === row.number} aria-label={voices.length ? exercise.name : `Exercise ${row.number}`}>
        <div class="row-heading">
          <div class="row-identity">
            <strong>{voices.length > 1 ? `${exercise.name} · ${targetName}` : voices.length ? targetName : `#${row.number}`}</strong>
            <span class="accuracy" role="status" aria-label={voices.length ? `${targetName} accuracy` : `Exercise ${row.number} accuracy`}
              aria-live={selected === row.number && running && !playback ? 'off' : 'polite'}>
              {accuracy[resultKey(row.number)] ?? 0}%
            </span>
            {#if canWaitForPitch}
              <span role="status">{waitingForPitch ? 'Waiting for your pitch' : ''}</span>
            {/if}
          </div>
          <button class="record-button row-action-button" class:with-label={voices.length > 0} class:recording={selected === row.number && !playback && (running || starting)}
            aria-label={selected === row.number && !playback && (running || starting) ? `Stop recording ${voices.length ? targetName : `exercise ${row.number}`}` : `Record ${voices.length ? targetName : `exercise ${row.number}`}`}
            title={selected === row.number && !playback && (running || starting) ? 'Stop recording' : 'Record exercise'}
            onclick={() => recordRow(row.number)}>
            <span aria-hidden="true"></span>
            {#if voices.length}<span class="action-label">{!playback && (running || starting) ? 'Stop' : 'Record'}</span>{/if}
          </button>
          <button class="row-action-button" aria-label={selected === row.number && playback && (running || starting) ? `Stop playback ${voices.length ? exercise.name : `exercise ${row.number}`}` : `Play ${voices.length ? exercise.name : `exercise ${row.number}`}`}
            title={voices.length > 1 ? 'Play the enabled voices' : 'Play melody'} aria-pressed={selected === row.number && playback && (running || starting)} onclick={() => playRow(row.number)}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              {#if selected === row.number && playback && (running || starting)}
                <rect x="5" y="5" width="14" height="14" rx="1" />
              {:else}
                <path d="M6 3v18l15-9z" />
              {/if}
            </svg>
          </button>
          <button class="clear-button row-action-button" aria-label={`Clear pitch trail and accuracy for ${voices.length ? targetName : `exercise ${row.number}`}`}
            title="Clear pitch trail and accuracy"
            disabled={!trails[resultKey(row.number)]?.length && accuracy[resultKey(row.number)] === undefined && !(selected === row.number && (running || starting || beat !== 0))}
            onclick={() => clearRow(row.number)}>
            <svg width="26" height="26" viewBox="0 0 372 372" fill="none" aria-hidden="true">
              <path fill="currentColor" fill-rule="evenodd" d="M 167.00 326.50 L 156.00 324.50 L 45.50 215.00 L 42.50 210.00 L 43.50 199.00 L 49.00 192.50 L 128.00 151.50 L 147.00 132.50 L 151.00 130.50 L 163.00 129.50 L 169.00 131.50 L 189.00 149.50 L 291.00 46.50 L 298.00 43.50 L 307.00 43.50 L 312.00 45.50 L 321.50 54.00 L 326.50 63.00 L 327.50 70.00 L 323.50 81.00 L 221.50 184.00 L 238.50 202.00 L 240.50 207.00 L 239.50 219.00 L 222.50 236.00 L 179.50 316.00 L 172.00 324.50 L 167.00 326.50 Z M 210.50 172.00 L 309.50 73.00 L 310.50 68.00 L 304.00 60.50 L 300.00 60.50 L 198.50 161.00 L 209.00 172.50 L 210.50 172.00 Z M 215.50 221.00 L 224.50 212.00 L 224.50 209.00 L 160.00 145.50 L 158.00 145.50 L 148.50 155.00 L 148.50 157.00 L 212.00 219.50 L 215.50 221.00 Z M 164.50 308.00 L 204.50 235.00 L 137.00 167.50 L 134.00 165.50 L 59.50 206.00 L 88.00 234.50 L 116.00 215.50 L 120.00 213.50 L 127.00 214.50 L 129.50 218.00 L 129.50 224.00 L 100.50 247.00 L 124.00 270.50 L 145.00 248.50 L 153.00 248.50 L 157.50 254.00 L 156.50 259.00 L 136.50 281.00 L 136.50 283.00 L 162.00 308.50 L 164.50 308.00 Z M 252.00 295.50 L 245.00 295.50 L 238.50 289.00 L 239.50 280.00 L 248.00 274.50 L 253.00 275.50 L 258.50 281.00 L 259.50 285.00 L 257.50 291.00 L 252.00 295.50 Z M 218.00 326.50 L 211.00 325.50 L 205.50 318.00 L 206.50 312.00 L 212.00 306.50 L 220.00 306.50 L 225.50 312.00 L 225.50 321.00 L 218.00 326.50 Z" />
            </svg>
          </button>
        </div>
          <SolfegeRowGrid referencePlaying={selected === row.number && playback && running} line={voices.length ? current : row} scoreVoices={voices} referenceVoiceIds={heardVoiceIds} {visibleVoiceIds} {speakingMidi} {gridDoMidi} {tunedDoMidi} {tuning}
            {shortcutHighlightMidis} {tempo} {showLyrics}
            trail={trails[resultKey(row.number)] ?? []} cursorBeat={selected === row.number ? beat : null}
            active={selected === row.number && (running || starting)}
            auditionEnabled={!running && !starting}
            referenceSounding={selected === row.number && running && (playback || voices.length > 1)}
            recordingComplete={!!completed[resultKey(row.number)]}
            listening={selected === row.number && !playback && (running || beat === 0) && appState.state.isDetecting}
            livePitch={selected === row.number && !playback && (running || beat === 0) ? livePitch : null}
            countdown={selected === row.number ? countdown : null} />
      </section>
    {/each}
  </div>
</div>

<style>
  .solfege-workspace { display: flex; flex-direction: column; gap: 10px; flex: 1; min-width: 0; min-height: 0; color: var(--color-text); }
  header, .header-controls, .row-heading { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
  header { flex-shrink: 0; }
  .header-controls { border-left: 1px solid var(--color-border-strong); padding-left: 12px; font-size: .85rem; }
  .label-mode-button { min-width: 5.5rem; }
  .error { margin: 0; font-size: .85rem; }
  h2 { margin: 0; font-size: 1.2rem; }
  button, input { color: var(--color-text); background: var(--color-panel); border: 1px solid var(--color-border); border-radius: 6px; padding: 7px 10px; font: inherit; }
  button { cursor: pointer; } button:disabled { opacity: .5; cursor: default; }
  button[aria-pressed='true'] { border-color: var(--color-primary); background: var(--color-bg-light); }
  .level-cards { flex-shrink: 0; overflow-x: auto; padding: 2px 2px 6px; }
  .level-card-rows { display: flex; flex-direction: column; gap: 6px; width: max-content; min-width: 100%; }
  .level-card-row { display: flex; justify-content: center; gap: 6px; }
  .level-card { flex: 0 0 auto; min-height: 36px; font-size: .85rem; font-weight: 700; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .level-card[aria-pressed='true'] { box-shadow: inset 0 -2px var(--color-primary); }
  .rows { flex: 1; min-height: 0; overflow: auto; overflow-anchor: none; }
  section { border: 2px solid var(--color-border); border-radius: 10px; padding: 8px; margin-bottom: 10px; background: var(--color-panel); }
  section.active { border-color: #c5ceda; }
  .row-heading { font-size: .8rem; margin-bottom: 5px; }
  .row-identity { display: flex; align-items: center; gap: 8px; }
  .accuracy { box-sizing: content-box; flex: 0 0 5ch; width: 5ch; text-align: center; padding: 4px 8px; border: 1px solid var(--color-border); border-radius: 999px; background: var(--color-bg-light); font-weight: 700; font-variant-numeric: tabular-nums; }
  .row-action-button { display: inline-flex; align-items: center; justify-content: center; width: 36px; height: 36px; padding: 5px; }
  .record-button span:not(.action-label) { width: 16px; height: 16px; border-radius: 50%; background: #dc3545; }
  .record-button.recording span:not(.action-label) { border-radius: 2px; }
  .voice-controls { align-self: flex-start; max-width: 100%; box-sizing: border-box; display: flex; flex-wrap: wrap; align-items: flex-start; gap: 16px 24px; border: 1px solid var(--color-border); border-radius: 10px; padding: 10px; font-size: .85rem; }
  .voice-control-row { display: grid; grid-template-columns: max-content max-content; align-items: center; gap: 6px 12px; }
  .voice-control-row > label, .voice-control-row > span { grid-column: 2; }
  .voice-control-row label { justify-content: space-between; border-bottom: 2px solid var(--voice-color); padding-bottom: 2px; }
  .voice-control-row input { width: auto; margin: 0; accent-color: var(--voice-color); }
  .practice-hint { margin: 0; font-size: .85rem; }
  .row-action-button.with-label { width: auto; gap: 8px; padding: 5px 10px; }
  .action-label { background: none; }
  label { display: flex; gap: 5px; align-items: center; } input { width: 70px; }
  @media (max-width: 600px) { .header-controls { gap: 6px; } button { padding: 6px; } }
</style>
