/**
 * Rhythm Actions Module
 *
 * Framework-agnostic rhythm and time signature manipulation actions.
 * All coordinate transformations use injectable columnMapService callbacks.
 */

import { createModulationMarker, MODULATION_RATIOS } from '../../rhythm/modulationMapping.js';
import type {
  AppState,
  AnacrusisCache,
  CanvasSpaceColumn,
  MacrobeatBoundaryStyle,
  MacrobeatGrouping,
  ModulationMarker,
  ModulationRatio,
  PlacedNote,
  SixteenthStampPlacement,
  TripletStampPlacement,
  Store,
  TonicSign,
  TonicSignGroups
} from '@mlt/types';
import { canvasToTime, timeToCanvas, createColumnMapService, getTimeBoundaryAfterMacrobeat as boundaryTimeAfter, type ColumnMap } from '../../services/columnMapService.js';

/**
 * Callbacks for rhythm actions to access external services
 */
export interface RhythmActionCallbacks {
  /** Get column map for coordinate conversions */
  getColumnMap?: (state: AppState) => ColumnMap;
  /** Convert visual column to time index */
  visualToTimeIndex?: (state: AppState, visualIndex: number, groupings: MacrobeatGrouping[]) => number | null;
  /** Convert time index to visual column */
  timeIndexToVisualColumn?: (state: AppState, timeIndex: number, groupings: MacrobeatGrouping[]) => number | null;
  /** Get time boundary after a macrobeat */
  getTimeBoundaryAfterMacrobeat?: (state: AppState, index: number, groupings: MacrobeatGrouping[]) => number;
  /** Logger function */
  log?: (level: 'debug' | 'info' | 'warn' | 'error', context: string, message: string, data?: unknown, category?: string) => void;
}

// Anacrusis constants
export const ANACRUSIS_ON_GROUPINGS: MacrobeatGrouping[] = new Array<MacrobeatGrouping>(19).fill(2);
export const ANACRUSIS_ON_STYLES: MacrobeatBoundaryStyle[] = [
  'anacrusis', 'anacrusis', 'solid', 'dashed', 'dashed', 'dashed', 'solid',
  'dashed', 'dashed', 'dashed', 'solid', 'dashed', 'dashed', 'dashed', 'solid',
  'dashed', 'dashed', 'dashed', 'solid'
];
export const ANACRUSIS_OFF_GROUPINGS: MacrobeatGrouping[] = new Array<MacrobeatGrouping>(16).fill(2);
export const ANACRUSIS_OFF_STYLES: MacrobeatBoundaryStyle[] = [
  'dashed', 'dashed', 'dashed', 'solid',
  'dashed', 'dashed', 'dashed', 'solid',
  'dashed', 'dashed', 'dashed', 'solid',
  'dashed', 'dashed', 'dashed' // Last measure completed by isLastBeat logic
];

type GroupingArray = MacrobeatGrouping[];
type BoundaryStyleArray = MacrobeatBoundaryStyle[];

/**
 * Helper to recompute tonic sign column indices after rhythm structure changes
 */
function recomputeTonicColumns(
  state: { tonicSignGroups?: TonicSignGroups },
  getColumnMap: (state: AppState) => ColumnMap
): void {
  const map = getColumnMap(state as AppState);
  const tonicStartByUuid = new Map<string, number>();

  map.entries.forEach(entry => {
    if (entry.type === 'tonic' && entry.tonicSignUuid && typeof entry.canvasIndex === 'number') {
      tonicStartByUuid.set(entry.tonicSignUuid, entry.canvasIndex);
    }
  });

  Object.entries(state.tonicSignGroups || {}).forEach(([uuid, group]) => {
    const start = tonicStartByUuid.get(uuid);
    if (start === undefined) { return; }
    group.forEach((sign: TonicSign) => {
      sign.columnIndex = start as CanvasSpaceColumn;
    });
  });
}

/**
 * Creates rhythm action methods with dependency injection
 */
export function createRhythmActions(callbacks: RhythmActionCallbacks = {}) {
  const getColumnMap = callbacks.getColumnMap ?? createColumnMapService({
    getPlacedTonicSigns: state => Object.values(state.tonicSignGroups).flat()
  }).getColumnMap;
  const { log = () => {} } = callbacks;

  const getTimeBoundaryAfterMacrobeat = callbacks.getTimeBoundaryAfterMacrobeat ??
    ((_state: AppState, index: number, groupings: GroupingArray) => boundaryTimeAfter(index, groupings));

  function coordinates(state: AppState, groupings: GroupingArray) {
    const layout = { ...state, macrobeatGroupings: groupings };
    const map = getColumnMap(layout);
    return {
      toTime: (column: number) => callbacks.visualToTimeIndex
        ? callbacks.visualToTimeIndex(layout, column, groupings)
        : canvasToTime(column, map),
      toCanvas: (time: number) => {
        if (callbacks.timeIndexToVisualColumn) return callbacks.timeIndexToVisualColumn(layout, time, groupings);
        return map.timeToCanvas.has(Math.floor(time)) ? timeToCanvas(time, map) : null;
      }
    };
  }

  function shiftNotes(state: AppState, nextGroupings: GroupingArray, boundary: number, delta: number): void {
    const source = coordinates(state, state.macrobeatGroupings);
    const destination = coordinates(state, nextGroupings);
    state.placedNotes = state.placedNotes.filter(note => {
      const start = source.toTime(note.startColumnIndex);
      const end = source.toTime(note.endColumnIndex);
      if (start === null || end === null || end < boundary) return true;
      const shiftedStart = start >= boundary ? start + delta : start;
      const nextStart = destination.toCanvas(shiftedStart);
      const nextEnd = destination.toCanvas(Math.max(shiftedStart, end + delta));
      if (nextStart === null || nextEnd === null) return false;
      note.startColumnIndex = nextStart as CanvasSpaceColumn;
      note.endColumnIndex = nextEnd as CanvasSpaceColumn;
      return true;
    });
  }

  return {
    setAnacrusis(this: Store, enabled: boolean): void {
      if (this.state.hasAnacrusis === enabled) { return; }

      const oldGroupings: GroupingArray = [...this.state.macrobeatGroupings];
      const oldBoundaryStyles: BoundaryStyleArray = [...this.state.macrobeatBoundaryStyles];
      const oldTotalBeats = oldGroupings.reduce((sum, val) => sum + val, 0);

      let newGroupings: GroupingArray;
      let newBoundaryStyles: BoundaryStyleArray;

      if (!enabled) {
        const firstSolidIndex = oldBoundaryStyles.findIndex(style => style === 'solid');
        let removalCount = 0;

        if (firstSolidIndex !== -1) {
          removalCount = firstSolidIndex + 1;
        } else {
          while (
            removalCount < oldBoundaryStyles.length &&
            oldBoundaryStyles[removalCount] === 'anacrusis'
          ) {
            removalCount++;
          }
        }

        removalCount = Math.min(removalCount, oldGroupings.length);

        const removedGroupings = oldGroupings.slice(0, removalCount);
        const removedStyles = oldBoundaryStyles.slice(0, removalCount);

        if (removalCount > 0) {
          this._anacrusisCache = {
            groupings: removedGroupings,
            boundaryStyles: removedStyles
          };
        } else {
          this._anacrusisCache = null;
        }

        newGroupings = oldGroupings.slice(removalCount);
        newBoundaryStyles = oldBoundaryStyles
          .slice(removalCount)
          .map(style => (style === 'anacrusis' ? 'dashed' : style));

        if (newGroupings.length === 0) {
          newGroupings = [...ANACRUSIS_OFF_GROUPINGS];
          newBoundaryStyles = [...ANACRUSIS_OFF_STYLES];
        }

        log('debug', 'rhythmActions', 'Disabled anacrusis', {
          removalCount,
          removedColumns: removedGroupings.reduce((sum, val) => sum + val, 0)
        }, 'state');
      } else {
        const cache: AnacrusisCache | null | undefined = this._anacrusisCache;
        const anacrusisLength = ANACRUSIS_ON_GROUPINGS.length - ANACRUSIS_OFF_GROUPINGS.length;
        const defaultGroupings = ANACRUSIS_ON_GROUPINGS.slice(0, anacrusisLength);
        const defaultStyles = ANACRUSIS_ON_STYLES.slice(0, anacrusisLength);

        const groupingsToInsert = cache?.groupings?.length
          ? [...cache.groupings]
          : [...defaultGroupings];
        const stylesToInsert = cache?.boundaryStyles?.length
          ? [...cache.boundaryStyles]
          : [...defaultStyles];

        newGroupings = [...groupingsToInsert, ...oldGroupings];
        newBoundaryStyles = [...stylesToInsert, ...oldBoundaryStyles];

        if (!cache?.boundaryStyles?.length) {
          for (let i = 0; i < stylesToInsert.length; i++) {
            newBoundaryStyles[i] = i < stylesToInsert.length - 1 ? 'anacrusis' : 'solid';
          }
        }

        this._anacrusisCache = null;

        log('debug', 'rhythmActions', 'Enabled anacrusis', {
          insertedCount: groupingsToInsert.length,
          insertedColumns: groupingsToInsert.reduce((sum, val) => sum + val, 0)
        }, 'state');
      }

      const newTotalBeats = newGroupings.reduce((sum, val) => sum + val, 0);
      const timeShift = newTotalBeats - oldTotalBeats;

      const source = coordinates(this.state, oldGroupings);
      this.state.hasAnacrusis = enabled;
      this.state.appendedMeasureStart = undefined;
      this.state.macrobeatGroupings = [...newGroupings];
      this.state.macrobeatBoundaryStyles = [...newBoundaryStyles];
      recomputeTonicColumns(this.state, getColumnMap);

      if (timeShift !== 0) {
        const destination = coordinates(this.state, newGroupings);
        const notesToRemove: PlacedNote[] = [];

        this.state.placedNotes.forEach(note => {
          const startTime = source.toTime(note.startColumnIndex);
          const endTime = source.toTime(note.endColumnIndex);

          if (startTime === null || endTime === null) {
            return;
          }

          const newStartTime = startTime + timeShift;
          const newEndTime = endTime + timeShift;

          if (newStartTime < 0) {
            notesToRemove.push(note);
            return;
          }

          const newStartColumn = destination.toCanvas(newStartTime);
          const newEndColumn = destination.toCanvas(newEndTime);

          if (newStartColumn === null || newEndColumn === null) {
            notesToRemove.push(note);
            return;
          }

          note.startColumnIndex = newStartColumn as CanvasSpaceColumn;
          note.endColumnIndex = newEndColumn as CanvasSpaceColumn;
        });

        notesToRemove.forEach(noteToRemove => {
          const index = this.state.placedNotes.indexOf(noteToRemove);
          if (index > -1) {
            this.state.placedNotes.splice(index, 1);
          }
        });

        const stampsToRemove: SixteenthStampPlacement[] = [];

        this.state.sixteenthStampPlacements.forEach(stamp => {
          const newStartTime = stamp.startTimeIndex + timeShift;

          if (newStartTime < 0) {
            stampsToRemove.push(stamp);
            return;
          }

          stamp.startTimeIndex = newStartTime;
        });

        stampsToRemove.forEach(stampToRemove => {
          const index = this.state.sixteenthStampPlacements.indexOf(stampToRemove);
          if (index > -1) {
            this.state.sixteenthStampPlacements.splice(index, 1);
          }
        });

        const tripletsToRemove: TripletStampPlacement[] = [];

        if (this.state.tripletStampPlacements) {
          this.state.tripletStampPlacements.forEach(triplet => {
            const newStartTime = triplet.startTimeIndex + timeShift;
            if (newStartTime < 0) {
              tripletsToRemove.push(triplet);
            } else {
              triplet.startTimeIndex = newStartTime;
            }
          });

          tripletsToRemove.forEach(tripletToRemove => {
            const index = this.state.tripletStampPlacements.indexOf(tripletToRemove);
            if (index > -1) {
              this.state.tripletStampPlacements.splice(index, 1);
            }
          });
        }

        // Shift three-sixteenth stamps (time-space: just shift startTimeIndex directly)
        if (this.state.sixteenthThreeStampPlacements) {
          const threeStampsToRemove: typeof this.state.sixteenthThreeStampPlacements = [];

          this.state.sixteenthThreeStampPlacements.forEach(stamp => {
            const newStartTime = stamp.startTimeIndex + timeShift;

            if (newStartTime < 0) {
              threeStampsToRemove.push(stamp);
              return;
            }

            stamp.startTimeIndex = newStartTime;
          });

          threeStampsToRemove.forEach(stampToRemove => {
            const idx = this.state.sixteenthThreeStampPlacements.indexOf(stampToRemove);
            if (idx > -1) {
              this.state.sixteenthThreeStampPlacements.splice(idx, 1);
            }
          });
        }

        // Update modulation markers to reflect the new grid layout
        const markersToRemove: ModulationMarker[] = [];
        const anacrusisShift = enabled
          ? (newGroupings.length - oldGroupings.length)
          : -(oldGroupings.length - newGroupings.length);

        this.state.tempoModulationMarkers.forEach(marker => {
          const newMeasureIndex = marker.measureIndex + anacrusisShift;

          if (newMeasureIndex < 0) {
            markersToRemove.push(marker);
            return;
          }

          marker.measureIndex = newMeasureIndex;
          marker.columnIndex = null;
          marker.xPosition = null;
          marker.macrobeatIndex = null;
        });

        markersToRemove.forEach(markerToRemove => {
          const index = this.state.tempoModulationMarkers.indexOf(markerToRemove);
          if (index > -1) {
            this.state.tempoModulationMarkers.splice(index, 1);
          }
        });
      }

      this.emit('anacrusisChanged', enabled);
      this.emit('notesChanged');
      this.emit('sixteenthStampPlacementsChanged');
      this.emit('tripletStampPlacementsChanged');
      this.emit('sixteenthThreeStampPlacementsChanged');
      this.emit('tempoModulationMarkersChanged');
      this.emit('rhythmStructureChanged');
      this.recordState();
    },

    toggleMacrobeatGrouping(this: Store, index: number): void {
      if (index === undefined || index < 0 || index >= this.state.macrobeatGroupings.length) {
        log('error', 'rhythmActions', `Invalid index for toggleMacrobeatGrouping: ${index}`, null, 'state');
        return;
      }

      const oldGroupings = [...this.state.macrobeatGroupings];
      const currentValue = oldGroupings[index]!;
      const newValue = currentValue === 2 ? 3 : 2;
      const delta = newValue - currentValue;

      const newGroupings = [...oldGroupings];
      newGroupings[index] = newValue;

      const boundaryTime = getTimeBoundaryAfterMacrobeat(this.state, index, oldGroupings);

      shiftNotes(this.state, newGroupings, boundaryTime, delta);

      this.state.macrobeatGroupings = newGroupings;
      this.state.appendedMeasureStart = undefined;
      recomputeTonicColumns(this.state, getColumnMap);

      this.emit('notesChanged');
      this.emit('rhythmStructureChanged');

      this.recordState();
    },

    cycleMacrobeatBoundaryStyle(this: Store, index: number): void {
      if (index === undefined || index < 0 || index >= this.state.macrobeatBoundaryStyles.length) {
        log('error', 'rhythmActions', `Invalid index for cycleMacrobeatBoundaryStyle: ${index}`, null, 'state');
        return;
      }

      const isInAnacrusis = this._isBoundaryInAnacrusis(index);

      let styles: BoundaryStyleArray;
      if (isInAnacrusis) {
        styles = ['dashed', 'solid', 'anacrusis'];
      } else {
        styles = ['dashed', 'solid'];
      }

      const currentStyle = this.state.macrobeatBoundaryStyles[index] ?? 'dashed';
      const currentIndex = styles.indexOf(currentStyle);

      const nextIndex = currentIndex === -1 ? 0 : (currentIndex + 1) % styles.length;
      const nextStyle = styles[nextIndex] ?? 'dashed';
      this.state.macrobeatBoundaryStyles[index] = nextStyle;
      this.state.appendedMeasureStart = undefined;

      this.emit('rhythmStructureChanged');
      this.recordState();
    },

    _isBoundaryInAnacrusis(this: Store, boundaryIndex: number): boolean {
      if (!this.state.hasAnacrusis) { return false; }

      for (let i = 0; i <= boundaryIndex; i++) {
        if (this.state.macrobeatBoundaryStyles[i] === 'solid') {
          return i === boundaryIndex;
        }
      }
      return true;
    },

    increaseMacrobeatCount(this: Store): void {
      const state = this.state;
      const { macrobeatGroupings, macrobeatBoundaryStyles } = state;
      const count = macrobeatGroupings.length;
      const lastBarline = macrobeatBoundaryStyles.lastIndexOf('solid');
      const lastStart = lastBarline + 1;
      const previousStart = lastBarline > 0
        ? macrobeatBoundaryStyles.lastIndexOf('solid', lastBarline - 1) + 1
        : 0;
      const previousIsPickup = state.hasAnacrusis && previousStart === 0;
      const previousMeasure = macrobeatGroupings.slice(previousStart, lastStart);
      const addedCount = count - lastStart;
      const resumesRepeat = state.appendedMeasureStart === lastStart && !previousIsPickup &&
        addedCount < previousMeasure.length &&
        macrobeatGroupings.slice(lastStart).every((grouping, index) => grouping === previousMeasure[index]);

      if (resumesRepeat) {
        macrobeatGroupings.push(previousMeasure[addedCount]!);
        macrobeatBoundaryStyles.push('dashed');
      } else {
        const lastIsPickup = state.hasAnacrusis && lastBarline === -1;
        macrobeatGroupings.push(lastIsPickup ? 2 : macrobeatGroupings[lastStart] ?? 2);
        macrobeatBoundaryStyles.push('solid');
        state.appendedMeasureStart = count;
      }
      this.emit('rhythmStructureChanged');
      this.recordState();
    },

    decreaseMacrobeatCount(this: Store): void {
      if (this.state.macrobeatGroupings.length > 1) {
        const lastMacrobeatIndex = this.state.macrobeatGroupings.length - 1;
        const boundaryTime = getTimeBoundaryAfterMacrobeat(
          this.state,
          lastMacrobeatIndex - 1,
          this.state.macrobeatGroupings
        );

        const source = coordinates(this.state, this.state.macrobeatGroupings);
        const notesToRemove: PlacedNote[] = [];
        this.state.placedNotes.forEach(note => {
          const startTime = source.toTime(note.startColumnIndex);
          if (startTime !== null && startTime >= boundaryTime) {
            notesToRemove.push(note);
          }
        });

        notesToRemove.forEach(note => {
          const idx = this.state.placedNotes.indexOf(note);
          if (idx > -1) {
            this.state.placedNotes.splice(idx, 1);
          }
        });

        const stampsToRemove: SixteenthStampPlacement[] = [];
        this.state.sixteenthStampPlacements.forEach(stamp => {
          if (stamp.startTimeIndex >= boundaryTime) {
            stampsToRemove.push(stamp);
          }
        });

        stampsToRemove.forEach(stamp => {
          const idx = this.state.sixteenthStampPlacements.indexOf(stamp);
          if (idx > -1) {
            this.state.sixteenthStampPlacements.splice(idx, 1);
          }
        });

        const tripletsToRemove: TripletStampPlacement[] = [];
        if (this.state.tripletStampPlacements) {
          this.state.tripletStampPlacements.forEach(triplet => {
            if (triplet.startTimeIndex >= boundaryTime) {
              tripletsToRemove.push(triplet);
            }
          });

          tripletsToRemove.forEach(triplet => {
            const idx = this.state.tripletStampPlacements.indexOf(triplet);
            if (idx > -1) {
              this.state.tripletStampPlacements.splice(idx, 1);
            }
          });
        }

        // Remove three-sixteenth stamps beyond the boundary (already in time-space)
        let threeStampsRemoved = false;
        if (this.state.sixteenthThreeStampPlacements) {
          const threeStampsToRemove = this.state.sixteenthThreeStampPlacements.filter(stamp =>
            stamp.startTimeIndex >= boundaryTime
          );

          threeStampsToRemove.forEach(stamp => {
            const idx = this.state.sixteenthThreeStampPlacements.indexOf(stamp);
            if (idx > -1) {
              this.state.sixteenthThreeStampPlacements.splice(idx, 1);
              threeStampsRemoved = true;
            }
          });
        }

        this.state.macrobeatGroupings.pop();
        this.state.macrobeatBoundaryStyles.pop();
        if ((this.state.appendedMeasureStart ?? -1) >= this.state.macrobeatGroupings.length) {
          this.state.appendedMeasureStart = undefined;
        }
        if ((this.state.playbackStartMacrobeatIndex ?? -1) >= this.state.macrobeatGroupings.length) {
          this.setPlaybackStartMacrobeat(null);
        }

        if (notesToRemove.length > 0) {
          this.emit('notesChanged');
        }
        if (stampsToRemove.length > 0) {
          this.emit('sixteenthStampPlacementsChanged');
        }
        if (tripletsToRemove.length > 0) {
          this.emit('tripletStampPlacementsChanged');
        }
        if (threeStampsRemoved) {
          this.emit('sixteenthThreeStampPlacementsChanged');
        }
        this.emit('rhythmStructureChanged');
        this.recordState();
      }
    },

    updateTimeSignature(this: Store, measureIndex: number, newGroupings: GroupingArray): void {
      if (!Array.isArray(newGroupings) || newGroupings.length === 0) {
        log('error', 'rhythmActions', 'Invalid groupings provided to updateTimeSignature', null, 'state');
        return;
      }

      let measureStartIndex = 0;
      let measureEndIndex = 0;
      let currentMeasure = 0;

      for (let i = 0; i < this.state.macrobeatGroupings.length; i++) {
        if (currentMeasure === measureIndex) {
          measureStartIndex = i;
          break;
        }

        const isLastBeat = (i === this.state.macrobeatGroupings.length - 1);
        const boundaryStyle = this.state.macrobeatBoundaryStyles[i];
        const isSolidBoundary = (boundaryStyle === 'solid');

        if (isSolidBoundary || isLastBeat) {
          currentMeasure++;
        }
      }

      currentMeasure = 0;
      for (let i = 0; i < this.state.macrobeatGroupings.length; i++) {
        if (currentMeasure === measureIndex) {
          const isLastBeat = (i === this.state.macrobeatGroupings.length - 1);
          const boundaryStyle = this.state.macrobeatBoundaryStyles[i];
          const isSolidBoundary = (boundaryStyle === 'solid');

          if (isSolidBoundary || isLastBeat) {
            measureEndIndex = i;
            break;
          }
        } else if (currentMeasure < measureIndex) {
          const isLastBeat = (i === this.state.macrobeatGroupings.length - 1);
          const boundaryStyle = this.state.macrobeatBoundaryStyles[i];
          const isSolidBoundary = (boundaryStyle === 'solid');

          if (isSolidBoundary || isLastBeat) {
            currentMeasure++;
          }
        }
      }

      const oldLength = measureEndIndex - measureStartIndex + 1;
      const newLength = newGroupings.length;
      const oldTimeSpan = this.state.macrobeatGroupings.slice(measureStartIndex, measureEndIndex + 1)
        .reduce((sum, val) => sum + val, 0);
      const newTimeSpan = newGroupings.reduce((sum, val) => sum + val, 0);
      const timeShift = newTimeSpan - oldTimeSpan;

      const boundaryTime = getTimeBoundaryAfterMacrobeat(this.state, measureEndIndex, this.state.macrobeatGroupings);

      if (timeShift !== 0) {
        const nextGroupings = [...this.state.macrobeatGroupings];
        nextGroupings.splice(measureStartIndex, oldLength, ...newGroupings);
        shiftNotes(this.state, nextGroupings, boundaryTime, timeShift);
      }

      const newGroupingsCopy = [...newGroupings];
      const newStylesArray = new Array<MacrobeatBoundaryStyle>(Math.max(newLength - 1, 0)).fill('dashed');

      // Replace only the internal boundaries. The closing barline stays in place.
      this.state.macrobeatGroupings.splice(measureStartIndex, oldLength, ...newGroupingsCopy);
      this.state.macrobeatBoundaryStyles.splice(measureStartIndex, oldLength - 1, ...newStylesArray);
      this.state.appendedMeasureStart = undefined;

      this.emit('notesChanged');
      this.emit('rhythmStructureChanged');
      this.recordState();
    },

    addModulationMarker(
      this: Store,
      measureIndex: number,
      ratio: ModulationRatio,
      xPosition: number | null = null,
      columnIndex: CanvasSpaceColumn | null = null,
      macrobeatIndex: number | null = null
    ): string | null {
      if (!Object.values(MODULATION_RATIOS).includes(ratio)) {
        log('error', 'rhythmActions', `Invalid modulation ratio: ${ratio}`, null, 'state');
        return null;
      }

      const existingMarkerIndex = this.state.tempoModulationMarkers.findIndex((marker: ModulationMarker) => {
        if (marker.measureIndex === measureIndex) {
          return true;
        }

        if (macrobeatIndex !== null && marker.macrobeatIndex === macrobeatIndex) {
          return true;
        }

        if (columnIndex !== null && marker.columnIndex === columnIndex) {
          return true;
        }

        return false;
      });

      if (existingMarkerIndex !== -1) {
        const existingMarker = this.state.tempoModulationMarkers[existingMarkerIndex]!;
        log('info', 'rhythmActions', `Replacing existing modulation marker ${existingMarker.id} at measure ${measureIndex} (old ratio: ${existingMarker.ratio}, new ratio: ${ratio})`, null, 'state');

        existingMarker.ratio = ratio;
        existingMarker.xPosition = xPosition;
        if (columnIndex !== null) { existingMarker.columnIndex = columnIndex; }
        if (macrobeatIndex !== null) { existingMarker.macrobeatIndex = macrobeatIndex; }

        this.emit('tempoModulationMarkersChanged');
        this.recordState();

        return existingMarker.id;
      }

      const marker = createModulationMarker(measureIndex, ratio, xPosition, columnIndex, macrobeatIndex);
      this.state.tempoModulationMarkers.push(marker);

      this.state.tempoModulationMarkers.sort((a, b) => a.measureIndex - b.measureIndex);

      this.emit('tempoModulationMarkersChanged');
      this.recordState();

      log('info', 'rhythmActions', `Added modulation marker ${marker.id} at measure ${measureIndex} with ratio=${ratio}, columnIndex=${columnIndex}`, null, 'state');
      return marker.id;
    },

    removeModulationMarker(this: Store, markerId: string, record = true): void {
      const index = this.state.tempoModulationMarkers.findIndex(m => m.id === markerId);
      if (index === -1) {
        log('warn', 'rhythmActions', `Modulation marker not found: ${markerId}`, null, 'state');
        return;
      }

      this.state.tempoModulationMarkers.splice(index, 1);
      this.emit('tempoModulationMarkersChanged');
      if (record) {
        this.recordState();
      }

      log('info', 'rhythmActions', `Removed modulation marker ${markerId}`, null, 'state');
    },

    setModulationRatio(this: Store, markerId: string, ratio: ModulationRatio): void {
      if (!Object.values(MODULATION_RATIOS).includes(ratio)) {
        log('error', 'rhythmActions', `Invalid modulation ratio: ${ratio}`, null, 'state');
        return;
      }

      const marker = this.state.tempoModulationMarkers.find(m => m.id === markerId);
      if (!marker) {
        log('warn', 'rhythmActions', `Modulation marker not found: ${markerId}`, null, 'state');
        return;
      }

      marker.ratio = ratio;
      this.emit('tempoModulationMarkersChanged');
      this.recordState();

      log('info', 'rhythmActions', `Updated modulation marker ${markerId} ratio to ${ratio}`, null, 'state');
    },

    moveModulationMarker(this: Store, markerId: string, measureIndex: number, xPosition: number | null = null, record = true): void {
      const marker = this.state.tempoModulationMarkers.find(m => m.id === markerId);
      if (!marker) {
        log('warn', 'rhythmActions', `Modulation marker not found: ${markerId}`, null, 'state');
        return;
      }

      if (marker.measureIndex === measureIndex || !Number.isInteger(measureIndex) || measureIndex < 0 ||
          (measureIndex > 0 && this.state.macrobeatBoundaryStyles[measureIndex - 1] !== 'solid') ||
          this.state.tempoModulationMarkers.some(other => other.id !== markerId && other.measureIndex === measureIndex)) {
        return;
      }
      marker.measureIndex = measureIndex;
      marker.macrobeatIndex = measureIndex - 1;
      marker.columnIndex = null;
      marker.xPosition = xPosition;

      this.state.tempoModulationMarkers.sort((a, b) => a.measureIndex - b.measureIndex);

      this.emit('tempoModulationMarkersChanged');
      if (record) this.recordState();

      log('info', 'rhythmActions', `Moved modulation marker ${markerId} to measure ${measureIndex}`, null, 'state');
    },

    toggleModulationMarker(this: Store, markerId: string): void {
      const marker = this.state.tempoModulationMarkers.find(m => m.id === markerId);
      if (!marker) {
        log('warn', 'rhythmActions', `Modulation marker not found: ${markerId}`, null, 'state');
        return;
      }

      marker.active = !marker.active;
      this.emit('tempoModulationMarkersChanged');
      this.recordState();

      log('info', 'rhythmActions', `Toggled modulation marker ${markerId} active state to ${marker.active}`, null, 'state');
    },

    clearModulationMarkers(this: Store): void {
      const removedCount = this.state.tempoModulationMarkers.length;
      this.state.tempoModulationMarkers = [];
      this.emit('tempoModulationMarkersChanged');
      this.recordState();

      log('info', 'rhythmActions', `Cleared ${removedCount} modulation markers`, null, 'state');
    }
  };
}
