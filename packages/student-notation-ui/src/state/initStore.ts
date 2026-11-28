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

logger.moduleLoaded('EngineStore', 'general');

const STORAGE_KEY = 'studentNotationState';

// Create localStorage adapter
const localStorageAdapter: StorageAdapter = {
  getItem: (key: string) => localStorage.getItem(key),
  setItem: (key: string, value: string) => localStorage.setItem(key, value),
  removeItem: (key: string) => localStorage.removeItem(key)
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
    localStorage.removeItem('effectDialValues');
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

// Re-export pitch rows alongside the store for shared consumers.
export { fullRowData };

// Default store export for app consumers.
export default store;
