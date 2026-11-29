/**
 * Transport Service
 *
 * Framework-agnostic playback controller using Tone.js Transport.
 * All DOM operations are delegated to injected callbacks.
 *
 * Key design decisions:
 * - No DOM dependencies (domCache, document.*, etc.)
 * - All visual updates via callbacks
 * - State access via callbacks (no direct store import)
 * - Can run headless for testing or tutorial puppeting
 */

import * as Tone from 'tone';
import { getNoteEndColumn } from '@mlt/types';
import { createTimeMapCalculator, getPlaybackStartTick, type TimeMapCalculatorInstance } from '../transport/timeMapCalculator.js';
import { createDrumManager } from '../transport/drumManager.js';
import type { DrumManagerInstance } from '../transport/types.js';
import type {
  TransportServiceInstance,
  TransportConfig,
  TransportState,
  SynthLogger,
  SchedulableNote,
  SchedulableStamp,
  SchedulableThreeStamp,
  SchedulableTriplet,
  StampScheduleEvent
} from './types.js';

const FLAT_SYMBOL = '\u266d';
const SHARP_SYMBOL = '\u266f';

/**
 * Binary search to find the timeMap index containing a given time.
 * Returns the index i where timeMap[i] <= time < timeMap[i+1].
 * Returns -1 if time is before the first entry or after the last.
 */
function binarySearchTimeMap(timeMap: number[], time: number): number {
  if (timeMap.length < 2) return -1;
  if (time < timeMap[0]!) return -1;
  if (time >= timeMap[timeMap.length - 1]!) return -1;

  let low = 0;
  let high = timeMap.length - 2; // Last valid index for a column

  while (low <= high) {
    const mid = (low + high) >>> 1;
    const colStart = timeMap[mid]!;
    const colEnd = timeMap[mid + 1]!;

    if (time >= colStart && time < colEnd) {
      return mid;
    } else if (time < colStart) {
      high = mid - 1;
    } else {
      low = mid + 1;
    }
  }

  return -1;
}

type TimedStampEvent = StampScheduleEvent & {
  type?: 'oval' | 'diamond' | 'triplet-eighth' | 'triplet-quarter';
  slot?: number;
};

interface PlayheadAnimationOptions {
  scheduledStartTime?: number;
}

function getQuarterDurationSeconds(tempoBpm: number): number {
  const safeTempo = Number.isFinite(tempoBpm) && tempoBpm > 0 ? tempoBpm : 120;
  return 60 / safeTempo;
}

function resolveEventTiming(
  event: TimedStampEvent,
  tempoBpm: number
): { offsetSeconds: number; durationSeconds: number } {
  const quarter = getQuarterDurationSeconds(tempoBpm);

  if (typeof event.slot === 'number') {
    if (event.type === 'oval') {
      return {
        offsetSeconds: event.slot * (quarter / 4),
        durationSeconds: quarter / 2
      };
    }
    if (event.type === 'diamond') {
      return {
        offsetSeconds: event.slot * (quarter / 4),
        durationSeconds: quarter / 4
      };
    }
    if (event.type === 'triplet-eighth') {
      const step = quarter / 3;
      return {
        offsetSeconds: event.slot * step,
        durationSeconds: step
      };
    }
    if (event.type === 'triplet-quarter') {
      const step = (2 * quarter) / 3;
      return {
        offsetSeconds: event.slot * step,
        durationSeconds: step
      };
    }
  }

  return {
    offsetSeconds: Tone.Time(event.offset).toSeconds(),
    durationSeconds: Tone.Time(event.duration).toSeconds()
  };
}

/**
 * Create a new transport service instance
 */
export function createTransportService(config: TransportConfig): TransportServiceInstance {
  const {
    synthEngine,
    stateCallbacks,
    eventCallbacks,
    visualCallbacks,
    logger,
    audioInit,
    playbackMode = 'standard',
    highwayService,
    drumManager: injectedDrumManager
  } = config;

  // Logger helper
  const log: SynthLogger = logger ?? {
    debug: () => {},
    info: () => {},
    warn: () => {}
  };

  // Internal state
  let playheadAnimationFrame: number | null = null;
  let shouldAnimatePlayhead = false;
  let timeMapCalculator: TimeMapCalculatorInstance | null = null;
  let drumManager: DrumManagerInstance | null = injectedDrumManager ?? null;
  const ownsDrumManager = !injectedDrumManager;
  let lastAppliedTempoMultiplier = 1.0;
  let rescheduleTimerId: ReturnType<typeof setTimeout> | null = null;
  let startSequenceToken = 0;
  let isBuffering = false;
  let bufferingTimer: ReturnType<typeof setTimeout> | null = null;
  let audioContextTransitionQueue: Promise<void> = Promise.resolve();
  let audioContextFreezeRequested = false;
  let requiresFreshAudioReset = false;
  const RESCHEDULE_DEBOUNCE_MS = 50;

  // Event listener cleanup
  const eventCleanups: Array<() => void> = [];

  /**
   * Get pitch from a global row index.
   */
  function getPitchFromRow(rowIndex: number, state: TransportState): string {
    const rowData = state.fullRowData[rowIndex];
    if (!rowData) {
      return 'C4';
    }
    return rowData.toneNote
      .replace(FLAT_SYMBOL, 'b')
      .replace(SHARP_SYMBOL, '#');
  }

  /**
   * Get pitch for a placed note.
   */
  function getPitchForNote(note: SchedulableNote, state: TransportState): string {
    const rowIndex = note.globalRow ?? note.row;
    const rowData = state.fullRowData[rowIndex];
    if (rowData) {
      return rowData.toneNote
        .replace(FLAT_SYMBOL, 'b')
        .replace(SHARP_SYMBOL, '#');
    }
    return 'C4';
  }

  function invalidatePendingStartSequence(): void {
    startSequenceToken += 1;
    setBuffering(false);
  }

  function setBuffering(value: boolean): void {
    if (bufferingTimer !== null) {
      clearTimeout(bufferingTimer);
      bufferingTimer = null;
    }
    if (isBuffering === value) return;
    isBuffering = value;
    eventCallbacks.emit('playbackBufferingChanged', value);
  }

  function finishBufferingAt(startTime: number, runToken: number): void {
    if (runToken !== startSequenceToken) return;
    // Use the audio clock without lookahead. Draw callbacks can expire when a
    // busy frame or background tab prevents them from running on time.
    const remainingMs = (startTime - Tone.immediate()) * 1000;
    if (remainingMs > 0) {
      bufferingTimer = setTimeout(() => finishBufferingAt(startTime, runToken), remainingMs);
    } else {
      setBuffering(false);
    }
  }

  function hasDrumNotes(state: TransportState): boolean {
    return state.placedNotes.some(note => note.isDrum === true || note.drumTrack != null);
  }

  function resolvePlaybackStart(state: TransportState): number {
    const selectedIndex = state.playbackStartMacrobeatIndex;
    if (typeof selectedIndex === 'number' && selectedIndex >= 0 &&
        (state.macrobeatCount === undefined || selectedIndex < state.macrobeatCount)) {
      const info = stateCallbacks.getMacrobeatInfo?.(selectedIndex);
      const regularStart = info ? timeMapCalculator?.getTimeMap()[info.startColumn] : undefined;
      if (info && typeof regularStart === 'number' && Number.isFinite(regularStart)) {
        return timeMapCalculator?.applyModulationToTime(regularStart, info.startColumn, state) ?? regularStart;
      }
    }
    return timeMapCalculator?.findNonAnacrusisStart(state) ?? 0;
  }

  function nowMs(): number {
    if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
      return performance.now();
    }
    return Date.now();
  }

  function logStartupTiming(phase: string, durationMs: number, data?: Record<string, unknown>): void {
    const roundedMs = Number(durationMs.toFixed(2));
    const payload = { durationMs: roundedMs, ...data };
    log.info('TransportService', `[StartupTiming] ${phase}`, payload);

    if (typeof window !== 'undefined' && (window as any).__audioDiag) {
      console.log(`[AudioDiag] STARTUP | ${phase}=${roundedMs}ms`, data ?? {});
    }
  }

  function logPlayheadTiming(phase: string, data?: Record<string, unknown>): void {
    log.info('TransportService', `[PlayheadTiming] ${phase}`, data);
    if (typeof window !== 'undefined' && (window as any).__audioDiag) {
      console.log(`[AudioDiag] PLAYHEAD | ${phase}`, data ?? {});
    }
  }

  function enqueueAudioContextTransition(transition: () => Promise<void>): Promise<void> {
    const queuedTransition = audioContextTransitionQueue
      .catch(() => undefined)
      .then(transition);

    // Keep the queue usable after a failed browser context transition. The
    // returned promise still rejects so the initiating start/resume can report it.
    audioContextTransitionQueue = queuedTransition.catch(() => undefined);
    return queuedTransition;
  }

  async function ensureAudioContextRunning(): Promise<void> {
    audioContextFreezeRequested = false;

    await enqueueAudioContextTransition(async () => {
      const init = audioInit || (() => Tone.start());
      await init();

      if (Tone.context.state !== 'running') {
        await Tone.context.resume();
      }
    });
  }

  function freezeAudioContext(): void {
    audioContextFreezeRequested = true;

    void enqueueAudioContextTransition(async () => {
      // A rapid Resume or Stop supersedes a queued Pause before it reaches the
      // context, while a completed pause keeps the entire audio graph frozen.
      if (!audioContextFreezeRequested || Tone.context.state !== 'running') {
        return;
      }

      const rawContext = Tone.context.rawContext as AudioContext;
      if (typeof rawContext.suspend === 'function') {
        await rawContext.suspend();
      }
    }).catch(error => {
      log.warn('TransportService', 'Failed to suspend audio context for pause', error);
    });
  }

  function clearLoopCarryoverAudio(): void {
    synthEngine.releaseAll();
    synthEngine.flushPlaybackTails?.();
  }

  function hardStopPlaybackAudio(skipFade = false): void {
    if (typeof synthEngine.hardStopAllSound === 'function') {
      synthEngine.hardStopAllSound({ skipFade });
      return;
    }
    clearLoopCarryoverAudio();
  }

  function resetAudioForFreshPlayback(): void {
    Tone.Draw.cancel();
    drumManager?.reset();

    if (typeof synthEngine.resetForPlayback === 'function') {
      synthEngine.resetForPlayback();
    } else {
      clearLoopCarryoverAudio();
    }
  }

  function clampReleaseToLoopBoundary(
    triggerTime: number,
    releaseTime: number,
    configuredLoopEnd: number
  ): number | null {
    if (!Number.isFinite(configuredLoopEnd) || configuredLoopEnd <= 0) {
      return releaseTime;
    }

    // Notes at or beyond loop end never fire in looping mode, so drop them.
    if (triggerTime >= configuredLoopEnd) {
      return null;
    }

    const RELEASE_SAFETY_MARGIN = 0.001;
    const maxReleaseTime = configuredLoopEnd - RELEASE_SAFETY_MARGIN;
    if (releaseTime >= configuredLoopEnd) {
      return Math.max(triggerTime + 0.001, maxReleaseTime);
    }

    return releaseTime;
  }

  /**
   * Schedule all notes, stamps, and triplets on Transport.
   */
  function scheduleNotes(): void {
    if (!timeMapCalculator) return;

    const state = stateCallbacks.getState();
    log.debug('TransportService', 'scheduleNotes', 'Clearing previous transport events and rescheduling all notes');

    Tone.Transport.cancel();
    drumManager?.reset();
    timeMapCalculator.calculate(state);
    visualCallbacks?.clearAdsrVisuals?.();

    const timeMap = timeMapCalculator.getTimeMap();
    const { loopEnd: configuredLoopEnd } = timeMapCalculator.getConfiguredLoopBounds();
    const anacrusisOffset = timeMapCalculator.findNonAnacrusisStart(state);

    log.debug('TransportService', `[ANACRUSIS] hasAnacrusis: ${state.hasAnacrusis}, anacrusisOffset: ${anacrusisOffset.toFixed(3)}s`);

    // Schedule placed notes
    state.placedNotes.forEach((note, noteIndex) => {
      const canvasStartIndex = note.startColumnIndex;
      const canvasEndIndex = getNoteEndColumn(note);
      const scheduleTime = getPlaybackTime(timeMap, canvasStartIndex, state);

      if (scheduleTime === null) {
        log.warn('TransportService', `[NOTE SCHEDULE] Note ${noteIndex}: timeMap[${canvasStartIndex}] undefined, skipping`);
        return;
      }

      // Calculate duration
      const modulatedEndTime = getPlaybackTime(timeMap, canvasEndIndex, state);
      if (modulatedEndTime === null) {
        log.warn('TransportService', `Skipping note with invalid end boundary: ${canvasEndIndex}`);
        return;
      }

      const tailDuration = modulatedEndTime - scheduleTime;

      if (note.isDrum) {
        scheduleRumNote(note, scheduleTime, tailDuration);
      } else {
        schedulePitchedNote(note, scheduleTime, tailDuration, configuredLoopEnd, state);
      }
    });

    // Schedule stamps
    const stampPlaybackData = stateCallbacks.getStampPlaybackData?.() ?? [];
    stampPlaybackData.forEach(stampData => {
      scheduleStamp(stampData, timeMap, state, configuredLoopEnd);
    });

    // Schedule triplets
    const tripletPlaybackData = stateCallbacks.getTripletPlaybackData?.() ?? [];
    tripletPlaybackData.forEach(tripletData => {
      scheduleTriplet(tripletData, timeMap, state, configuredLoopEnd);
    });

    // Schedule three-sixteenth stamps
    const threeStampPlaybackData = stateCallbacks.getThreeStampPlaybackData?.() ?? [];
    threeStampPlaybackData.forEach(stampData => {
      scheduleThreeStamp(stampData, timeMap, state, configuredLoopEnd);
    });

    log.debug('TransportService', 'scheduleNotes', `Finished scheduling ${state.placedNotes.length} notes, ${stampPlaybackData.length} stamps, ${tripletPlaybackData.length} triplets, and ${threeStampPlaybackData.length} three-stamps`);

    if (typeof window !== 'undefined' && (window as any).__audioDiag) {
      console.log(`[AudioDiag] SCHEDULE | notes=${state.placedNotes.length} stamps=${stampPlaybackData.length} triplets=${tripletPlaybackData.length} | ctx=${Tone.context?.state} | transport=${Tone.Transport.state}`);
    }
  }

  /**
   * Schedule a drum note.
   */
  function scheduleRumNote(note: SchedulableNote, scheduleTime: number, columnDuration: number): void {
    const state = stateCallbacks.getState();

    const scheduleHit = (hitTime: number): void => {
      Tone.Transport.schedule(time => {
      if (state.isPaused) return;

      const drumTrack = note.drumTrack;
      if (drumTrack == null) return;

      const trackKey = String(drumTrack) as 'H' | 'M' | 'L';
      drumManager?.trigger(trackKey, time);

      // Schedule visual update
      Tone.Draw.schedule(() => {
        visualCallbacks?.triggerDrumNotePop?.(note.startColumnIndex, drumTrack);
      }, time);
      }, hitTime);
    };

    const subdivision = note.drumSubdivision ?? 'single';
    if (subdivision !== 'secondOnly') {
      scheduleHit(scheduleTime);
    }
    if (subdivision === 'double' || subdivision === 'secondOnly') {
      scheduleHit(scheduleTime + columnDuration / 2);
    }
  }

  /**
   * Schedule a pitched note.
   */
  function schedulePitchedNote(
    note: SchedulableNote,
    scheduleTime: number,
    duration: number,
    configuredLoopEnd: number,
    state: TransportState
  ): void {
    const pitch = getPitchForNote(note, state);
    const toolColor = note.color;
    const rowIndex = note.globalRow ?? note.row;
    const pitchColor = state.fullRowData[rowIndex]?.hex || '#888888';
    const noteId = note.uuid;
    const timbre = state.timbres[toolColor];

    if (!timbre) {
      log.warn('TransportService', `Timbre not found for color ${toolColor}. Skipping note ${noteId}`);
      return;
    }

    const releaseTime = clampReleaseToLoopBoundary(
      scheduleTime,
      scheduleTime + duration,
      configuredLoopEnd
    );
    if (releaseTime === null) {
      return;
    }

    // Schedule attack
    const attack = (time: number) => {
      if (stateCallbacks.getState().isPaused) return;
      synthEngine.triggerAttack(pitch, toolColor, time);

      Tone.Draw.schedule(() => {
        visualCallbacks?.triggerAdsrVisual?.(noteId, 'attack', pitchColor, timbre.adsr, toolColor);
        eventCallbacks.emit('noteAttack', { noteId, color: toolColor });
      }, time);
    };
    Tone.Transport.schedule(attack, scheduleTime);
    // Schedule release
    Tone.Transport.schedule(time => {
      synthEngine.triggerRelease(pitch, toolColor, time);

      Tone.Draw.schedule(() => {
        visualCallbacks?.triggerAdsrVisual?.(noteId, 'release', pitchColor, timbre.adsr, toolColor);
        eventCallbacks.emit('noteRelease', { noteId, color: toolColor });
      }, time);
    }, releaseTime);
  }

  function getCellStartTime(timeMap: number[], canvasColumnIndex: number): number | null {
    const exactTime = timeMap[canvasColumnIndex];
    if (exactTime !== undefined) {
      return exactTime;
    }

    if (!Number.isFinite(canvasColumnIndex)) {
      return null;
    }

    // Support fractional canvas columns by interpolating between neighboring columns.
    const lowerIndex = Math.floor(canvasColumnIndex);
    const upperIndex = Math.ceil(canvasColumnIndex);
    if (lowerIndex === upperIndex) {
      return timeMap[lowerIndex] ?? null;
    }

    const lowerTime = timeMap[lowerIndex];
    const upperTime = timeMap[upperIndex];
    if (lowerTime === undefined || upperTime === undefined) {
      return null;
    }

    const ratio = (canvasColumnIndex - lowerIndex) / (upperIndex - lowerIndex);
    return lowerTime + (upperTime - lowerTime) * ratio;
  }

  function getPlaybackTime(timeMap: number[], canvasColumn: number, state: TransportState): number | null {
    const baseTime = getCellStartTime(timeMap, canvasColumn);
    return baseTime === null ? null : timeMapCalculator!.applyModulationToTime(baseTime, canvasColumn, state);
  }

  /**
   * Schedule a stamp.
   */
  function scheduleStamp(
    stampData: SchedulableStamp,
    timeMap: number[],
    state: TransportState,
    configuredLoopEnd: number
  ): void {
    const scheduleEvents = stateCallbacks.getStampScheduleEvents?.(stampData.sixteenthStampId, stampData.placement) ?? [];

    scheduleEvents.forEach(event => {
      scheduleStampEvent(event, timeMap, stampData.startTimeIndex, stampData.row, stampData.color, state, configuredLoopEnd);
    });
  }

  /**
   * Schedule a triplet.
   */
  function scheduleTriplet(
    tripletData: SchedulableTriplet,
    timeMap: number[],
    state: TransportState,
    configuredLoopEnd: number
  ): void {
    const scheduleEvents = stateCallbacks.getTripletScheduleEvents?.(tripletData.tripletStampId, tripletData.placement) ?? [];

    scheduleEvents.forEach(event => {
      scheduleStampEvent(event, timeMap, tripletData.startTimeIndex, tripletData.row, tripletData.color, state, configuredLoopEnd);
    });
  }

  /**
   * Schedule a three-sixteenth stamp.
   */
  function scheduleThreeStamp(
    stampData: SchedulableThreeStamp,
    timeMap: number[],
    state: TransportState,
    configuredLoopEnd: number
  ): void {
    // Convert time-space → canvas-space (same pattern as scheduleTriplet)
    const scheduleEvents = stateCallbacks.getThreeStampScheduleEvents?.(stampData.sixteenthThreeStampId, stampData.placement) ?? [];

    scheduleEvents.forEach(event => {
      scheduleStampEvent(event, timeMap, stampData.startTimeIndex, stampData.row, stampData.color, state, configuredLoopEnd);
    });
  }

  /**
   * Schedule a single stamp/triplet event.
   */
  function scheduleStampEvent(
    event: StampScheduleEvent,
    timeMap: number[],
    startTimeIndex: number,
    baseRow: number,
    color: string,
    state: TransportState,
    configuredLoopEnd: number
  ): void {
    const { offsetSeconds, durationSeconds } = resolveEventTiming(
      event as TimedStampEvent,
      state.tempo
    );
    const microbeatSeconds = getQuarterDurationSeconds(state.tempo) / 2;
    const start = startTimeIndex + offsetSeconds / microbeatSeconds;
    const end = start + durationSeconds / microbeatSeconds;
    // An exclusive release at the grid edge belongs to the preceding playable
    // column. Mapping that column also skips intervening zero-time tonic signs.
    const first = Math.floor(start);
    const last = Math.ceil(end) - 1;
    const startColumn = (stateCallbacks.timeToCanvas?.(first, state) ?? first) + (start - first);
    const endColumn = (stateCallbacks.timeToCanvas?.(last, state) ?? last) + (end - last);
    const triggerTime = getPlaybackTime(timeMap, startColumn, state);
    const releaseTime = getPlaybackTime(timeMap, Math.min(endColumn, timeMap.length - 1), state);
    if (triggerTime === null || releaseTime === null || triggerTime >= releaseTime) return;
    const safeReleaseTime = clampReleaseToLoopBoundary(
      triggerTime,
      releaseTime,
      configuredLoopEnd
    );
    if (safeReleaseTime === null) {
      return;
    }

    const shapeRow = baseRow + event.rowOffset;
    const shapePitch = getPitchFromRow(shapeRow, state);
    const noteId = event.noteId;

    // Schedule attack
    Tone.Transport.schedule(time => {
      if (stateCallbacks.getState().isPaused) return;
      synthEngine.triggerAttack(shapePitch, color, time);
      if (noteId) {
        Tone.Draw.schedule(() => {
          eventCallbacks.emit('noteAttack', { noteId, color });
        }, time);
      }
    }, triggerTime);

    // Schedule release
    Tone.Transport.schedule(time => {
      if (stateCallbacks.getState().isPaused) return;
      synthEngine.triggerRelease(shapePitch, color, time);
      if (noteId) {
        Tone.Draw.schedule(() => {
          eventCallbacks.emit('noteRelease', { noteId, color });
        }, time);
      }
    }, safeReleaseTime);
  }

  /**
   * Animate the playhead.
   */
  function animatePlayhead(options: PlayheadAnimationOptions = {}): void {
    const state = stateCallbacks.getState();
    const baseTempo = state.tempo;
    const TEMPO_MULTIPLIER_EPSILON = 0.0001;
    const MARKER_PASS_EPSILON = 0.5;
    const scheduledStartTime = options.scheduledStartTime;
    let firstFrameLogged = false;

    const getMarkerX = (marker: { xPosition?: number | null } | null | undefined) => marker?.xPosition ?? 477.5;
    const initialBpm = typeof Tone.Transport?.bpm?.value === 'number'
      ? Tone.Transport.bpm.value
      : baseTempo;
    lastAppliedTempoMultiplier = baseTempo !== 0 ? initialBpm / baseTempo : 1.0;

    shouldAnimatePlayhead = true;

    function draw(): void {
      if (!shouldAnimatePlayhead || !timeMapCalculator) {
        return;
      }

      // If Transport hasn't started yet, continue looping
      if (Tone.Transport.state === 'stopped') {
        playheadAnimationFrame = requestAnimationFrame(draw);
        return;
      }

      const currentState = stateCallbacks.getState();
      const transportLoopEnd = Tone.Time(Tone.Transport.loopEnd).toSeconds();
      const isLooping = currentState.isLooping;
      const musicalEnd = timeMapCalculator.getMusicalEndTime();
      const playbackEnd = (isLooping && transportLoopEnd > 0) ? transportLoopEnd : musicalEnd;
      const currentTime = Tone.Transport.seconds;
      const currentTimeMs = currentTime * 1000;
      if (!firstFrameLogged) {
        const toneNow = Tone.now();
        const deltaFromScheduledMs = (typeof scheduledStartTime === 'number')
          ? Number(((toneNow - scheduledStartTime) * 1000).toFixed(2))
          : null;
        logPlayheadTiming('first-frame', {
          transportSeconds: Number(currentTime.toFixed(4)),
          toneNow: Number(toneNow.toFixed(4)),
          scheduledStartTime: typeof scheduledStartTime === 'number' ? Number(scheduledStartTime.toFixed(4)) : null,
          deltaFromScheduledMs
        });
        firstFrameLogged = true;
      }

      const reachedEnd = currentTime >= (playbackEnd - 0.001);

      // Stop only when looping is disabled
      if (!isLooping && reachedEnd) {
        log.info('TransportService', 'Playback reached end. Stopping playhead.');
        instance.stop();
        return;
      }

      if (currentState.isPaused) {
        playheadAnimationFrame = requestAnimationFrame(draw);
        return;
      }

      const timeMap = timeMapCalculator.getTimeMap();

      // Clear canvases
      visualCallbacks?.clearPlayheadCanvas?.();
      visualCallbacks?.clearDrumPlayheadCanvas?.();

      let loopAwareTime = currentTime;
      if (isLooping) {
        const loopStartSeconds = Tone.Time(Tone.Transport.loopStart).toSeconds();
        const loopEndSeconds = Tone.Time(Tone.Transport.loopEnd).toSeconds();
        const loopDuration = loopEndSeconds - loopStartSeconds;
        if (loopDuration > 0) {
          loopAwareTime = ((currentTime - loopStartSeconds) % loopDuration) + loopStartSeconds;
        }
      }

      const maxXPos = stateCallbacks.getCanvasWidth?.() ?? 1000;

      // Get tonic column spans for visual skipping
      const placedTonicSigns = stateCallbacks.getPlacedTonicSigns?.() ?? [];
      const tonicSpanColumns = stateCallbacks.getTonicSpanColumnIndices?.(placedTonicSigns) ?? new Set();

      let xPos = 0;
      let activeColumnStartX = 0;
      let activeColumnWidth = 0;
      let activeDisplayColumnIndex = -1;

      // Use binary search O(log n) instead of linear search O(n)
      const foundIndex = binarySearchTimeMap(timeMap, loopAwareTime);
      if (foundIndex >= 0) {
        const colStartTime = timeMap[foundIndex]!;
        const colEndTime = timeMap[foundIndex + 1]!;

        // Found the column containing current time
        let displayColIndex = foundIndex;
        while (tonicSpanColumns.has(displayColIndex) && displayColIndex < timeMap.length - 1) {
          displayColIndex++;
        }

        const colStartX = stateCallbacks.getColumnStartX?.(displayColIndex) ?? 0;
        const colWidth = stateCallbacks.getColumnWidth?.(displayColIndex) ?? 10;
        activeColumnStartX = colStartX;
        activeColumnWidth = colWidth;
        activeDisplayColumnIndex = displayColIndex;

        if (!tonicSpanColumns.has(foundIndex)) {
          const colDuration = colEndTime - colStartTime;
          const timeIntoCol = loopAwareTime - colStartTime;
          const ratio = colDuration > 0 ? timeIntoCol / colDuration : 0;
          xPos = colStartX + ratio * colWidth;
        } else {
          xPos = colStartX;
        }
      }

      const finalXPos = Math.min(xPos, maxXPos);

      visualCallbacks?.updatePlayheadPosition?.(finalXPos);

      // Apply dynamic tempo modulation
      applyTempoModulation(currentState, finalXPos, baseTempo, getMarkerX, TEMPO_MULTIPLIER_EPSILON, MARKER_PASS_EPSILON);

      // Draw playhead
      const canvasHeight = visualCallbacks?.getPlayheadCanvasHeight?.() ?? 500;
      const drumCanvasHeight = visualCallbacks?.getDrumCanvasHeight?.() ?? 100;
      const macroRect = (currentState.playheadMode === 'macrobeat' && activeDisplayColumnIndex >= 0)
        ? stateCallbacks.getMacrobeatHighlightRect?.(activeDisplayColumnIndex)
        : null;
      const highlightX = macroRect?.x ?? activeColumnStartX;
      const highlightWidth = macroRect?.width ?? activeColumnWidth;

      if (finalXPos >= 0) {
        if (currentState.playheadMode === 'macrobeat' || currentState.playheadMode === 'microbeat') {
          visualCallbacks?.drawPlayheadHighlight?.(highlightX, highlightWidth, canvasHeight, currentTimeMs);
          visualCallbacks?.drawDrumPlayheadHighlight?.(highlightX, highlightWidth, drumCanvasHeight, currentTimeMs);
        } else {
          visualCallbacks?.drawPlayheadLine?.(finalXPos, canvasHeight);
          visualCallbacks?.drawDrumPlayheadLine?.(finalXPos, drumCanvasHeight);
        }
      }

      // Update beat line highlights
      const shouldShowBeatLineHighlight = currentState.playheadMode === 'macrobeat' || currentState.playheadMode === 'microbeat';
      visualCallbacks?.updateBeatLineHighlight?.(highlightX, highlightWidth, shouldShowBeatLineHighlight);

      playheadAnimationFrame = requestAnimationFrame(draw);
    }

    draw();
  }

  /**
   * Apply tempo modulation based on marker positions.
   */
  function applyTempoModulation(
    state: TransportState,
    finalXPos: number,
    baseTempo: number,
    getMarkerX: (marker: any) => number,
    TEMPO_MULTIPLIER_EPSILON: number,
    MARKER_PASS_EPSILON: number
  ): void {
    if (!timeMapCalculator) return;

    const tempoModulationMarkers = Array.isArray(state.tempoModulationMarkers)
      ? state.tempoModulationMarkers
      : [];

    const activeMarkers = tempoModulationMarkers
      .filter(marker => marker?.active && typeof marker.ratio === 'number' && marker.ratio !== 0)
      .sort((a, b) => getMarkerX(a) - getMarkerX(b));

    if (activeMarkers.length > 0) {
      let targetMultiplier = 1.0;

      for (const marker of activeMarkers) {
        const markerX = getMarkerX(marker);
        if (finalXPos + MARKER_PASS_EPSILON >= markerX) {
          targetMultiplier *= 1 / marker.ratio;
        } else {
          break;
        }
      }

      if (!Number.isFinite(targetMultiplier) || targetMultiplier <= 0) {
        targetMultiplier = 1.0;
      }

      if (Math.abs(targetMultiplier - lastAppliedTempoMultiplier) > TEMPO_MULTIPLIER_EPSILON) {
        const newTempo = baseTempo * targetMultiplier;
        Tone.Transport.bpm.value = newTempo;
        timeMapCalculator.reapplyConfiguredLoopBounds(state.isLooping);
        lastAppliedTempoMultiplier = targetMultiplier;
        log.debug('TransportService', `Tempo multiplier updated to ${targetMultiplier.toFixed(3)} (${newTempo.toFixed(2)} BPM)`);
      }
    } else if (Math.abs(lastAppliedTempoMultiplier - 1.0) > TEMPO_MULTIPLIER_EPSILON) {
      Tone.Transport.bpm.value = baseTempo;
      timeMapCalculator.reapplyConfiguredLoopBounds(state.isLooping);
      lastAppliedTempoMultiplier = 1.0;
      log.debug('TransportService', `Tempo reset to base ${baseTempo} BPM`);
    }
  }

  const instance: TransportServiceInstance = {
    get isBuffering() { return isBuffering; },
    init(): void {
      const state = stateCallbacks.getState();

      // Create time map calculator
      timeMapCalculator = createTimeMapCalculator({
        getMacrobeatInfo: stateCallbacks.getMacrobeatInfo ?? (() => null),
        getPlacedTonicSigns: stateCallbacks.getPlacedTonicSigns ?? (() => []),
        getTonicSpanColumnIndices: stateCallbacks.getTonicSpanColumnIndices ?? (() => new Set()),
        logger: log
      });

      if (!drumManager) {
        drumManager = createDrumManager({
          synthEngine: {
            getMainVolumeNode: () => synthEngine.getMainVolumeNode()
          }
        });
      }

      Tone.Transport.bpm.value = state.tempo;

      // Subscribe to events
      const rhythmHandler = () => this.handleStateChange();
      const notesHandler = () => this.handleStateChange();
      const stampsHandler = () => this.handleStateChange();
      const modulationHandler = () => {
        if (timeMapCalculator && timeMapCalculator.getTimeMap().length > 0) {
          const currentState = stateCallbacks.getState();
          timeMapCalculator.calculate(currentState);
        }
        this.handleStateChange();
      };
      const layoutHandler = (data: any) => {
        const oldWidths = data?.oldConfig?.columnWidths || [];
        const newWidths = data?.newConfig?.columnWidths || [];
        if (oldWidths.length !== newWidths.length && timeMapCalculator) {
          timeMapCalculator.calculate(stateCallbacks.getState());
        }
      };
      const tempoHandler = (newTempo: number) => {
        log.info('TransportService', `tempoChanged triggered with new value: ${newTempo} BPM`);

        if (Tone.Transport.state === 'started') {
          const currentPosition = Tone.Transport.position;
          Tone.Transport.pause();

          if (playheadAnimationFrame) {
            cancelAnimationFrame(playheadAnimationFrame);
            playheadAnimationFrame = null;
          }

          Tone.Transport.bpm.value = newTempo;
          timeMapCalculator?.reapplyConfiguredLoopBounds(stateCallbacks.getState().isLooping);
          scheduleNotes();
          Tone.Transport.start(undefined, currentPosition);

          // In standard mode, animate playhead here. In highway mode, the highway service handles visuals
          if (playbackMode === 'standard') {
            animatePlayhead();
          }
        } else {
          Tone.Transport.bpm.value = newTempo;
          timeMapCalculator?.reapplyConfiguredLoopBounds(stateCallbacks.getState().isLooping);
          timeMapCalculator?.calculate(stateCallbacks.getState());
        }
      };
      const loopingHandler = (isLooping: boolean) => {
        Tone.Transport.loop = isLooping;
        const loopStartSeconds = Tone.Time(Tone.Transport.loopStart).toSeconds();
        const loopEndSeconds = Tone.Time(Tone.Transport.loopEnd).toSeconds();

        if (isLooping && loopEndSeconds <= loopStartSeconds && timeMapCalculator) {
          Tone.Transport.loopEnd = loopStartSeconds + Math.max(timeMapCalculator.getMicrobeatDuration(stateCallbacks.getState().tempo), 0.001);
        }

        if (isLooping && timeMapCalculator) {
          timeMapCalculator.setConfiguredLoopBounds(
            Tone.Time(Tone.Transport.loopStart).toSeconds(),
            Tone.Time(Tone.Transport.loopEnd).toSeconds()
          );
        } else {
          timeMapCalculator?.clearConfiguredLoopBounds();
        }
      };

      eventCallbacks.on('rhythmStructureChanged', rhythmHandler);
      eventCallbacks.on('notesChanged', notesHandler);
      eventCallbacks.on('sixteenthStampPlacementsChanged', stampsHandler);
      eventCallbacks.on('tempoModulationMarkersChanged', modulationHandler);
      eventCallbacks.on('layoutConfigChanged', layoutHandler);
      eventCallbacks.on('tempoChanged', tempoHandler);
      eventCallbacks.on('loopingChanged', loopingHandler);

      // Store cleanup functions
      const transportStopHandler = () => {
        log.info('TransportService', "Tone.Transport 'stop' fired. Resetting playback state");
        eventCallbacks.setPlaybackState?.(false, false);
        visualCallbacks?.clearAdsrVisuals?.();
        if (playheadAnimationFrame) {
          cancelAnimationFrame(playheadAnimationFrame);
          playheadAnimationFrame = null;
        }
      };
      Tone.Transport.on('stop', transportStopHandler);

      const transportLoopEndHandler = () => {
        if (!stateCallbacks.getState().isLooping) {
          return;
        }
        clearLoopCarryoverAudio();
        visualCallbacks?.clearAdsrVisuals?.();
      };
      Tone.Transport.on('loopEnd', transportLoopEndHandler);

      eventCleanups.push(() => {
        Tone.Transport.off('stop', transportStopHandler);
        Tone.Transport.off('loopEnd', transportLoopEndHandler);
      });

      log.info('TransportService', 'Initialized');
    },

    handleStateChange(): void {
      const transportState = Tone.Transport.state;

      if (transportState === 'started') {
        // Debounce rapid-fire state changes (e.g. placing many notes) to avoid
        // repeated Transport.cancel() + scheduleNotes() cycles that saturate the audio thread.
        if (rescheduleTimerId !== null) {
          clearTimeout(rescheduleTimerId);
        }
        rescheduleTimerId = setTimeout(() => {
          rescheduleTimerId = null;
          log.debug('TransportService', 'handleStateChange: Rescheduling after debounce');
          const currentPosition = Tone.Transport.position;
          Tone.Transport.pause();
          scheduleNotes();
          Tone.Transport.start(undefined, currentPosition);
        }, RESCHEDULE_DEBOUNCE_MS);
      } else {
        timeMapCalculator?.calculate(stateCallbacks.getState());
      }
    },

    start(): void {
      if (isBuffering) return;
      log.info('TransportService', 'Starting playback');
      const runToken = ++startSequenceToken;
      setBuffering(true);

      void (async () => {
        try {
          const startSequenceBeginMs = nowMs();

          const audioInitStartMs = nowMs();
          await ensureAudioContextRunning();
          if (runToken !== startSequenceToken) {return;}
          logStartupTiming('audio-init', nowMs() - audioInitStartMs, {
            contextState: Tone.context.state
          });
          await visualCallbacks?.preparePlayback?.();
          if (runToken !== startSequenceToken) return;

          if (requiresFreshAudioReset) {
            const resetStartMs = nowMs();
            resetAudioForFreshPlayback();
            requiresFreshAudioReset = false;
            logStartupTiming('audio-generation-reset', nowMs() - resetStartMs);
          }

          const initialState = stateCallbacks.getState();
          const shouldWaitForDrums = hasDrumNotes(initialState) && !!drumManager && !drumManager.isLoaded();

          // Only block startup on drum loading when drum notes are present.
          if (shouldWaitForDrums) {
            const drumLoadStartMs = nowMs();
            await drumManager!.waitForLoad();
            if (runToken !== startSequenceToken) {return;}
            logStartupTiming('drum-load', nowMs() - drumLoadStartMs, {
              waited: true
            });
          } else {
            logStartupTiming('drum-load', 0, {
              waited: false
            });
          }

          // IMPORTANT: Set loop bounds BEFORE scheduling notes
          // Otherwise configuredLoopEnd is 0 and notes get near-instant release
          const state = stateCallbacks.getState();
          timeMapCalculator?.calculate(state);
          const musicalDuration = timeMapCalculator?.getMusicalEndTime() ?? 0;
          const loopStart = resolvePlaybackStart(state);

          Tone.Transport.bpm.value = state.tempo;
          timeMapCalculator?.setLoopBounds(loopStart, musicalDuration, state.tempo);

          const scheduleStartMs = nowMs();
          scheduleNotes();
          logStartupTiming('schedule', nowMs() - scheduleStartMs, {
            notes: state.placedNotes.length
          });

          const toneNow = Tone.now();
          const startTime = toneNow + 0.1;
          logStartupTiming('transport-start-scheduled', (startTime - toneNow) * 1000, {
            toneNow: Number(toneNow.toFixed(4)),
            startTime: Number(startTime.toFixed(4)),
            transportSeconds: Number(Tone.Transport.seconds.toFixed(4))
          });
          Tone.Transport.start(startTime, getPlaybackStartTick(loopStart));
          finishBufferingAt(startTime, runToken);

          // In standard mode, animate playhead here. In highway mode, the highway service handles visuals
          if (playbackMode === 'standard') {
            Tone.Draw.schedule(() => {
              if (runToken !== startSequenceToken) {return;}
              logPlayheadTiming('animation-start-scheduled', {
                startTime: Number(startTime.toFixed(4)),
                toneNow: Number(Tone.now().toFixed(4))
              });
              animatePlayhead({ scheduledStartTime: startTime });
            }, startTime);
          }

          eventCallbacks.emit('playbackStarted');
          logStartupTiming('total-start', nowMs() - startSequenceBeginMs, {
            notes: state.placedNotes.length,
            waitedForDrums: shouldWaitForDrums
          });
        } catch (error) {
          if (runToken !== startSequenceToken) {return;}
          log.warn('TransportService', 'Failed to start playback', error);
          setBuffering(false);
          requiresFreshAudioReset = true;
          eventCallbacks.setPlaybackState?.(false, false);
          eventCallbacks.emit('playbackStopped');
        }
      })();
    },

    resume(): void {
      if (isBuffering) return;
      log.info('TransportService', 'Resuming playback');
      const runToken = ++startSequenceToken;
      setBuffering(true);

      void (async () => {
        try {
          const resumeStartMs = nowMs();
          const audioInitStartMs = nowMs();
          await ensureAudioContextRunning();
          if (runToken !== startSequenceToken) {return;}
          logStartupTiming('resume-audio-init', nowMs() - audioInitStartMs, {
            contextState: Tone.context.state
          });

          const toneNow = Tone.now();
          Tone.Transport.start();
          finishBufferingAt(toneNow, runToken);

          // In standard mode, animate playhead here. In highway mode, the highway service handles visuals
          if (playbackMode === 'standard') {
            animatePlayhead({ scheduledStartTime: toneNow });
          }

          eventCallbacks.emit('playbackResumed');
          logStartupTiming('resume-total', nowMs() - resumeStartMs);
        } catch (error) {
          if (runToken !== startSequenceToken) {return;}
          log.warn('TransportService', 'Failed to resume playback', error);
          setBuffering(false);
          requiresFreshAudioReset = true;
          eventCallbacks.setPlaybackState?.(false, false);
          eventCallbacks.emit('playbackStopped');
        }
      })();
    },

    pause(): void {
      log.info('TransportService', 'Pausing playback');
      invalidatePendingStartSequence();
      Tone.Transport.pause();
      freezeAudioContext();

      if (playheadAnimationFrame) {
        cancelAnimationFrame(playheadAnimationFrame);
        playheadAnimationFrame = null;
      }

      eventCallbacks.emit('playbackPaused');
    },

    stop(): void {
      log.info('TransportService', 'Stopping playback and clearing visuals');
      invalidatePendingStartSequence();
      requiresFreshAudioReset = true;

      if (rescheduleTimerId !== null) {
        clearTimeout(rescheduleTimerId);
        rescheduleTimerId = null;
      }

      shouldAnimatePlayhead = false;
      if (playheadAnimationFrame) {
        cancelAnimationFrame(playheadAnimationFrame);
        playheadAnimationFrame = null;
      }

      Tone.Transport.stop();
      Tone.Transport.cancel();
      drumManager?.reset();

      const state = stateCallbacks.getState();
      Tone.Transport.bpm.value = state.tempo;
      timeMapCalculator?.reapplyConfiguredLoopBounds(state.isLooping);

      hardStopPlaybackAudio(audioContextFreezeRequested);

      // A Stop from frozen pause stays suspended. There is no audio render
      // window (and therefore no de-click fade) until the next deliberate
      // Play or interactive preview resumes the context.
      audioContextFreezeRequested = false;

      // Clear visuals
      visualCallbacks?.clearPlayheadCanvas?.();
      visualCallbacks?.clearDrumPlayheadCanvas?.();
      visualCallbacks?.updateBeatLineHighlight?.(0, 0, false);

      eventCallbacks.emit('playbackStopped');
    },

    dispose(): void {
      this.stop();
      if (ownsDrumManager) {
        drumManager?.dispose();
      }
      eventCleanups.forEach(cleanup => cleanup());
      log.debug('TransportService', 'Disposed');
    }
  };

  return instance;
}
