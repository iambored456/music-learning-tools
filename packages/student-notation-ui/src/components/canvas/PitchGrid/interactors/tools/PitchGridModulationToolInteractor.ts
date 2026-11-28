import store from '@state/initStore.ts';
import { MODULATION_RATIOS } from '@/rhythm/modulationMapping.ts';
import {
  getModulationMarkerCanvasX,
  getModulationMarkerCursor,
  hitTestModulationMarker
} from '../../renderers/modulationRenderer.ts';
import logger from '@utils/logger.ts';
import type { ModulationMarker } from '@mlt/types';

interface MeasureBoundary {
  measureIndex: number;
  xPosition: number;
  macrobeatIndex: number;
}

export class PitchGridModulationToolInteractor {
  private draggedModulationMarker: ModulationMarker | null = null;
  private lastModulationHoverResult: ReturnType<typeof hitTestModulationMarker> | null = null;

  handleMouseDown(actualX: number, canvasY: number): boolean {
    if (!['modulation', 'select'].includes(store.state.selectedTool)) return false;
    const hitResult = this.getHoveredMarker(actualX, canvasY);
    if (!hitResult) {
      return false;
    }

    const marker = hitResult.marker;
    if (hitResult.type === 'label') {
      const newRatio = marker.ratio === MODULATION_RATIOS.COMPRESSION_2_3
        ? MODULATION_RATIOS.EXPANSION_3_2
        : MODULATION_RATIOS.COMPRESSION_2_3;
      store.setModulationRatio(marker.id, newRatio);
      return true;
    }

    if (hitResult.type === 'barline' && hitResult.canDrag) {
      this.draggedModulationMarker = marker;
      document.body.style.cursor = getModulationMarkerCursor(hitResult);
      return true;
    }

    return false;
  }

  handlePlacementClick(actualX: number, findNearestMeasureBoundary: (clickX: number) => MeasureBoundary | null): boolean {
    if (store.state.selectedTool !== 'modulation') {
      return false;
    }

    const selectedRatio = store.state.selectedModulationRatio;
    if (typeof selectedRatio !== 'number') {
      logger.warn('PitchGridModulationToolInteractor', 'No modulation ratio selected before placement', null, 'grid');
      return true;
    }

    const measureBoundary = findNearestMeasureBoundary(actualX);
    if (!measureBoundary) {
      logger.warn('PitchGridModulationToolInteractor', 'Modulation placement must be near a measure boundary', { clickX: actualX }, 'grid');
      return true;
    }

    logger.debug('PitchGridModulationToolInteractor', 'Placing modulation marker at boundary', {
      measureIndex: measureBoundary.measureIndex,
      ratio: selectedRatio,
      clickX: actualX,
      boundaryX: measureBoundary.xPosition
    }, 'grid');

    const markerId = store.addModulationMarker(
      measureBoundary.measureIndex,
      selectedRatio,
      measureBoundary.xPosition,
      null,
      measureBoundary.macrobeatIndex
    );

    logger.debug('PitchGridModulationToolInteractor', 'Modulation marker placed', {
      markerId,
      measureIndex: measureBoundary.measureIndex,
      ratio: selectedRatio
    }, 'grid');

    return true;
  }

  handleMouseMove(actualX: number, findNearestMeasureBoundary: (x: number) => MeasureBoundary | null): boolean {
    const marker = this.draggedModulationMarker;
    if (!marker) return false;

    const boundary = findNearestMeasureBoundary(actualX);
    if (boundary) store.moveModulationMarker(marker.id, boundary.measureIndex, boundary.xPosition, false);
    return true;
  }

  getHoveredMarker(actualX: number, canvasY: number): ReturnType<typeof hitTestModulationMarker> | null {
    for (const marker of store.state.tempoModulationMarkers || []) {
      if (!marker.active) {
        continue;
      }

      const xCanvas = getModulationMarkerCanvasX(marker, store.state);
      const hitResult = hitTestModulationMarker(actualX, canvasY, { ...marker, xCanvas });
      if (hitResult) {
        return hitResult;
      }
    }
    return null;
  }

  eraseAtPoint(actualX: number, canvasY: number): boolean {
    const hitResult = this.getHoveredMarker(actualX, canvasY);
    if (!hitResult) {
      return false;
    }

    store.removeModulationMarker(hitResult.marker.id, false);
    return true;
  }

  updateCursor(canvasEl: HTMLElement, hoveredMarker: ReturnType<typeof hitTestModulationMarker> | null): void {
    if (hoveredMarker) {
      canvasEl.style.cursor = getModulationMarkerCursor(hoveredMarker);
      this.lastModulationHoverResult = hoveredMarker;
      return;
    }

    if (!this.lastModulationHoverResult) {
      return;
    }

    canvasEl.style.cursor = 'default';
    this.lastModulationHoverResult = null;
  }

  handleMouseUp(): boolean {
    const original = this.draggedModulationMarker;
    if (!original) {
      return false;
    }

    const moved = store.state.tempoModulationMarkers.find(marker => marker.id === original.id);
    if (moved && moved.measureIndex !== original.measureIndex) store.recordState();
    document.body.style.cursor = 'default';
    this.draggedModulationMarker = null;
    return true;
  }
}
