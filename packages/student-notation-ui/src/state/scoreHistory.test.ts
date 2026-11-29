import { describe, expect, it } from 'vitest';
import { createStore, type CanvasSpaceColumn } from '@mlt/student-notation-engine';

function memoryStorage() {
  const items = new Map<string, string>();
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => { items.set(key, value); },
    removeItem: (key: string) => { items.delete(key); }
  };
}

const col = (value: number) => value as CanvasSpaceColumn;
function placeNote(store: ReturnType<typeof createStore>, column: number) {
  store.addNote({ row: 20, color: '#44bcef', shape: 'oval',
    startColumnIndex: col(column), endColumnIndex: col(column) });
  store.recordState();
}

describe('score edits and autosave', () => {
  it.each([
    { pattern: [2, 2, 2, 2] as const, added: [2, 2, 2, 2, 2], boundaries: ['solid', 'dashed', 'dashed', 'dashed', 'solid'] },
    { pattern: [2, 3] as const, added: [2, 3, 2, 3, 2], boundaries: ['solid', 'dashed', 'solid', 'dashed', 'solid'] },
    { pattern: [3] as const, added: [3, 3, 3, 3, 3], boundaries: ['solid', 'solid', 'solid', 'solid', 'solid'] }
  ])('repeats the final measure $pattern one beat per click', ({ pattern, added, boundaries }) => {
    const initialStyles = Array<'dashed'>(pattern.length - 1).fill('dashed');
    const store = createStore({ initialState: {
      macrobeatGroupings: [...pattern],
      macrobeatBoundaryStyles: [...initialStyles]
    } });
    for (const _ of added) store.increaseMacrobeatCount();
    expect(store.state.macrobeatGroupings).toEqual([...pattern, ...added]);
    expect(store.state.macrobeatBoundaryStyles).toEqual([...initialStyles, ...boundaries]);
  });

  it('resumes an unfinished repeat after undo and reload', () => {
    const storage = memoryStorage();
    const store = createStore({ storage, initialState: {
      macrobeatGroupings: [2, 3],
      macrobeatBoundaryStyles: ['dashed']
    } });
    store.increaseMacrobeatCount();
    store.increaseMacrobeatCount();
    store.undo();
    const reopened = createStore({ storage });
    reopened.increaseMacrobeatCount();
    expect(reopened.state.macrobeatGroupings).toEqual([2, 3, 2, 3]);
    expect(reopened.state.macrobeatBoundaryStyles).toEqual(['dashed', 'solid', 'dashed']);
  });
  it('reopens a score and persists undo and redo of the first new edit', () => {
    const storage = memoryStorage();
    const open = () => createStore({ storage });
    placeNote(open(), 0);
    const store = open();
    placeNote(store, 2);
    store.undo();
    expect(open().state.placedNotes.map(n => n.startColumnIndex)).toEqual([0]);
    store.redo();
    expect(open().state.placedNotes.map(n => n.startColumnIndex)).toEqual([0, 2]);
  });

  it.each([0, 1, 3])('retains the score when changing measure %i to 3/4', measure => {
    const storage = memoryStorage();
    const store = createStore({ storage });
    placeNote(store, 0);
    store.updateTimeSignature(measure, [2, 2, 2]);
    const restored = createStore({ storage });
    expect(restored.state.macrobeatGroupings).toHaveLength(15);
    expect(restored.state.macrobeatBoundaryStyles).toHaveLength(14);
    expect(restored.state.macrobeatBoundaryStyles.filter(s => s === 'solid')).toHaveLength(3);
    expect(restored.state.placedNotes).toHaveLength(1);
  });

  it('recovers a saved score containing a duplicated closing barline', () => {
    const storage = memoryStorage();
    const store = createStore({ storage });
    placeNote(store, 0);
    const saved = JSON.parse(storage.getItem('studentNotationState')!);
    saved.macrobeatBoundaryStyles.splice(3, 0, 'solid');
    storage.setItem('studentNotationState', JSON.stringify(saved));
    const restored = createStore({ storage });
    expect(restored.state.macrobeatBoundaryStyles).toEqual(store.state.macrobeatBoundaryStyles);
    expect(restored.state.placedNotes).toEqual(store.state.placedNotes);
  });

  it('moves a fractional note with its beat across tonic columns and restores both on undo', () => {
    const store = createStore({ initialState: { tonicSignGroups: { key: [
      { uuid: 'key', row: 20, globalRow: 20, tonicNumber: 1, preMacrobeatIndex: 0, columnIndex: col(2) }
    ] } } });
    store.addNote({ row: 20, color: '#44bcef', shape: 'diamond',
      startColumnIndex: col(4.5), endColumnIndex: col(4.5) });
    store.recordState();
    store.toggleMacrobeatGrouping(0);
    expect(store.state.tonicSignGroups.key?.[0]?.columnIndex).toBe(3);
    expect(store.state.placedNotes[0]?.startColumnIndex).toBe(5.5);
    store.undo();
    expect(store.state.macrobeatGroupings[0]).toBe(2);
    expect(store.state.placedNotes[0]?.startColumnIndex).toBe(4.5);
    store.redo();
    expect(store.state.macrobeatGroupings[0]).toBe(3);
    expect(store.state.placedNotes[0]?.startColumnIndex).toBe(5.5);
  });

  it('restores pickup, boundaries and markers along with the notes', () => {
    const store = createStore();
    const initial = [...store.state.macrobeatBoundaryStyles];
    const id = store.addModulationMarker(4, 1.5, 120, null, 3)!;
    store.setAnacrusis(true);
    store.undo();
    expect(store.state.hasAnacrusis).toBe(false);
    expect(store.state.macrobeatBoundaryStyles).toEqual(initial);
    expect(store.state.tempoModulationMarkers[0]).toMatchObject({ id, measureIndex: 4, macrobeatIndex: 3 });
    store.undo();
    expect(store.state.tempoModulationMarkers).toEqual([]);
    store.redo();
    store.redo();
    expect(store.state.hasAnacrusis).toBe(true);
    expect(store.state.tempoModulationMarkers[0]?.measureIndex).toBe(7);
  });
});
