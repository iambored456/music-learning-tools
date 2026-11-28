import { afterEach, expect, it, vi } from 'vitest';
import store from '@state/initStore.ts';
import { PitchGridModulationToolInteractor } from './PitchGridModulationToolInteractor.ts';

vi.mock('@state/initStore.ts', async () => {
  const { createStore } = await import('@mlt/student-notation-engine');
  return { default: createStore() };
});
vi.mock('../../renderers/modulationRenderer.ts', () => ({ getModulationMarkerCursor: () => 'ew-resize' }));
afterEach(() => vi.unstubAllGlobals());

it('snaps a barline drag to a musical boundary and records one undo step', () => {
  vi.stubGlobal('document', { body: { style: {} } });
  store.setSelectedTool('modulation');
  const id = store.addModulationMarker(4, 1.5, 120, null, 3)!;
  const tool = new PitchGridModulationToolInteractor();
  const marker = store.state.tempoModulationMarkers[0]!;
  vi.spyOn(tool, 'getHoveredMarker').mockReturnValue({
    type: 'barline', canDrag: true, marker: { ...marker, xCanvas: 120 }
  });
  const history = store.state.historyIndex;
  expect(tool.handleMouseDown(120, 80)).toBe(true);
  tool.handleMouseMove(397, () => ({ measureIndex: 8, macrobeatIndex: 7, xPosition: 400 }));
  tool.handleMouseMove(610, () => ({ measureIndex: 12, macrobeatIndex: 11, xPosition: 600 }));
  expect(store.state.historyIndex).toBe(history);
  expect(tool.handleMouseUp()).toBe(true);
  expect(store.state.historyIndex).toBe(history + 1);
  expect(marker).toMatchObject({ id, measureIndex: 12, macrobeatIndex: 11, xPosition: 600, columnIndex: null });
  store.undo();
  expect(store.state.tempoModulationMarkers[0]).toMatchObject({ id, measureIndex: 4, macrobeatIndex: 3, xPosition: 120 });
});
