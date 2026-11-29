/**
 * Store Initialization
 *
 * Initializes the application store using the @mlt/student-notation-engine
 * package's createStore() factory with app-specific configuration.
 */

import {
  createStore,
  createColumnMapService,
  fullRowData,
  type StoreInstance,
  type StorageAdapter,
  type ColumnMap
} from '@mlt/student-notation-engine';

import type { AppState } from '@mlt/types';
import logger from '@utils/logger.ts';
import { enabledMainTabs, enabledNoteVoices, isPitchAllowed, isTabToolEnabled, limitedAppOptions, type NoteShape } from '@/core/limitedAppLink.ts';
import type { TabTool } from '@/core/limitedTabTools.ts';

logger.moduleLoaded('EngineStore', 'general');

const STORAGE_KEY = 'studentNotationState';
const storageScope = limitedAppOptions ? `limited:${JSON.stringify(limitedAppOptions)}:` : '';
const STAMP_TOOLS: ReadonlyMap<string, TabTool> = new Map([
  ['sixteenthStamp', 'fourSixteenths'],
  ['sixteenthThreeStamp', 'threeSixteenths'],
  ['tripletStamp', 'triplets']
]);

// Create localStorage adapter
const localStorageAdapter: StorageAdapter = {
  getItem: (key: string) => localStorage.getItem(storageScope + key),
  setItem: (key: string, value: string) => localStorage.setItem(storageScope + key, value),
  removeItem: (key: string) => localStorage.removeItem(storageScope + key)
};

// Log wrapper for engine callbacks
const logWrapper = (
  level: 'debug' | 'info' | 'warn' | 'error',
  context: string,
  message: string,
  data?: unknown,
  category?: string
) => {
  const logCategory = category || 'general';
  switch (level) {
    case 'debug':
      logger.debug(context, message, data, logCategory);
      break;
    case 'info':
      logger.info(context, message, data, logCategory);
      break;
    case 'warn':
      logger.warn(context, message, data, logCategory);
      break;
    case 'error':
      logger.error(context, message, data, logCategory);
      break;
  }
};

// Placeholder callbacks - these will be wired up after services are initialized
// The column map service will be registered later via registerColumnMapCallbacks()
let columnMapServiceCallbacks: {
  getColumnMap?: (state: AppState) => ColumnMap;
} = {};

const initialColumnMap = createColumnMapService({
  getPlacedTonicSigns: state => Object.values(state.tonicSignGroups).flat()
});

function getColumnMap(state: AppState): ColumnMap {
  return columnMapServiceCallbacks.getColumnMap?.(state) ?? initialColumnMap.getColumnMap(state);
}

function getMacrobeatInfoFromColumnMap(state: AppState, index: number): { startColumn: number; endColumn: number } | null {
  const map = columnMapServiceCallbacks.getColumnMap?.(state);
  if (!map) {
    return null;
  }

  let startColumn: number | null = null;
  let endColumn: number | null = null;

  for (const entry of map.entries) {
    if (entry.type !== 'beat' || entry.macrobeatIndex !== index || entry.canvasIndex === null) {
      continue;
    }

    startColumn = startColumn === null ? entry.canvasIndex : Math.min(startColumn, entry.canvasIndex);
    endColumn = endColumn === null ? entry.canvasIndex : Math.max(endColumn, entry.canvasIndex);
  }

  return startColumn === null || endColumn === null
    ? null
    : { startColumn, endColumn };
}

function getFallbackMacrobeatInfo(state: AppState, index: number): { startColumn: number; endColumn: number } {
  const groupings = state.macrobeatGroupings || [];
  const tonicCountsByPreMacrobeat = new Map<number, number>();

  Object.entries(state.tonicSignGroups || {}).forEach(([, group]) => {
    const preMacrobeatIndex = group?.[0]?.preMacrobeatIndex;
    if (typeof preMacrobeatIndex !== 'number' || !Number.isFinite(preMacrobeatIndex)) {
      return;
    }
    tonicCountsByPreMacrobeat.set(
      preMacrobeatIndex,
      (tonicCountsByPreMacrobeat.get(preMacrobeatIndex) ?? 0) + 1
    );
  });

  let startColumn = (tonicCountsByPreMacrobeat.get(-1) ?? 0) * 2;
  for (let i = 0; i < index && i < groupings.length; i++) {
    startColumn += groupings[i] || 2;
    startColumn += (tonicCountsByPreMacrobeat.get(i) ?? 0) * 2;
  }

  const endColumn = startColumn + (groupings[index] || 2) - 1;
  return { startColumn, endColumn };
}

/**
 * Register column map service callbacks after the service is initialized.
 * This allows the store to be created before the column map service.
 */
export function registerColumnMapCallbacks(callbacks: typeof columnMapServiceCallbacks): void {
  columnMapServiceCallbacks = callbacks;
  logger.info('EngineStore', 'Column map callbacks registered');
}

// Create the store with engine's factory
const store: StoreInstance = createStore({
  storageKey: STORAGE_KEY,
  storage: localStorageAdapter,
  onClearState: () => {
    // App-specific behavior: reload the page when state is cleared
    localStorageAdapter.removeItem('effectDialValues');
    window.location.reload();
  },
  noteActionCallbacks: {
    getMacrobeatInfo: (state, index) => {
      return getMacrobeatInfoFromColumnMap(state, index) ?? getFallbackMacrobeatInfo(state, index);
    },
    log: (level, message, data) => logWrapper(level, 'noteActions', message, data)
  },
  rhythmActionCallbacks: {
    getColumnMap,
    log: logWrapper
  },
  sixteenthStampActionCallbacks: {
    timeToCanvas: (timeIndex, map) => map.timeToCanvas.get(timeIndex) ?? timeIndex,
    getColumnMap,
    log: (level, message, data) => logWrapper(level, 'sixteenthStampActions', message, data)
  },
  tripletStampActionCallbacks: {
    timeToCanvas: (timeIndex, map) => {
      return map.timeToCanvas.get(timeIndex) ?? timeIndex;
    },
    getColumnMap,
    log: (level, message, data) => logWrapper(level, 'tripletStampActions', message, data)
  },
  sixteenthThreeStampActionCallbacks: {
    timeToCanvas: (timeIndex, map) => {
      return map.timeToCanvas.get(timeIndex) ?? timeIndex;
    },
    getColumnMap,
    log: (level, message, data) => logWrapper(level, 'sixteenthThreeStampActions', message, data)
  }
});

if (limitedAppOptions) {
  const { notes, pitchRange, startingPitchRange } = limitedAppOptions;
  const setNote = store.setSelectedNote;
  const setTool = store.setSelectedTool;
  const addNote = store.addNote;
  store.setSelectedNote = (shape, color) => {
    const allowedShape: NoteShape | undefined = notes.includes(shape) ? shape : notes[0];
    const allowedColor = enabledNoteVoices.find(voice => voice.color === color)?.color ?? enabledNoteVoices[0]!.color;
    if (allowedShape) { setNote(allowedShape, allowedColor); }
  };
  store.setSelectedTool = (tool, tonicNumber, drawTool) => {
    if (tool === 'note' && !notes.length) { setTool('select'); return; }
    if (tool === 'chord' && (!enabledMainTabs.includes('chords')
      || !(isTabToolEnabled('intervals') || isTabToolEnabled('chordPresets')))) { return; }
    if (tool === 'tonicization' && (!enabledMainTabs.includes('pitch') || !isTabToolEnabled('tonicModes'))) { return; }
    if (tool === 'draw') {
      const drawing = drawTool ?? store.state.selectedDrawTool;
      if (!enabledMainTabs.includes('pitch') || ((drawing === 'arrow' || drawing === 'text' || drawing === 'marker')
        && !isTabToolEnabled(drawing))) { return; }
    }
    if (tool === 'modulation' && (!enabledMainTabs.includes('rhythm') || !isTabToolEnabled('modulation'))) { return; }
    const stamp = STAMP_TOOLS.get(tool);
    if (stamp && (!enabledMainTabs.includes('rhythm') || !isTabToolEnabled(stamp))) { return; }
    setTool(tool, tonicNumber, drawTool);
  };
  if (pitchRange) {
    const setRange = store.setPitchRange;
    store.setPitchRange = () => setRange({ ...pitchRange });
    store.setPitchRange(pitchRange);
  } else if (startingPitchRange && store.isColdStart) {
    store.setPitchRange(startingPitchRange);
  }
  store.addNote = note => {
    if (!note.isDrum && (!isPitchAllowed(note.globalRow ?? note.row ?? -1)
      || (limitedAppOptions?.voiceCount && note.color && !enabledNoteVoices.some(voice => voice.color === note.color)))) { return null; }
    return addNote.call(store, note);
  };
}

// Re-export pitch rows alongside the store for shared consumers.
export { fullRowData };

// Default store export for app consumers.
export default store;
