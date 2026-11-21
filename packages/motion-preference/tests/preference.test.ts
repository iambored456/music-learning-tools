import assert from 'node:assert/strict';
import test from 'node:test';
import { createMotionPreference, motionStorageKey } from '../src/preference';

function harness(stored?: string, systemReducedMotion = true, blocked = false) {
  const values = new Map(stored === undefined ? [] : [[motionStorageKey, stored]]);
  const media = Object.assign(new EventTarget(), { matches: systemReducedMotion });
  const dataset: Record<string, string> = {};
  const browser = Object.assign(new EventTarget(), {
    matchMedia: () => media,
    document: { documentElement: { dataset } },
    localStorage: {
      getItem(key: string) {
        if (blocked) throw new Error('Storage blocked');
        return values.get(key) ?? null;
      },
      setItem(key: string, value: string) {
        if (blocked) throw new Error('Storage blocked');
        values.set(key, value);
      },
    },
  });
  const controller = createMotionPreference(browser as unknown as Window);
  return {
    ...controller, values, media, browser, dataset,
    storage(key: string | null = motionStorageKey) {
      browser.dispatchEvent(Object.assign(new Event('storage'), { key, storageArea: browser.localStorage }));
    },
    device(reduced: boolean) {
      media.matches = reduced;
      media.dispatchEvent(new Event('change'));
    },
  };
}

test('full animation is the default even on a reduced-motion device, including invalid saved values', () => {
  for (const saved of [undefined, 'invalid']) {
    const h = harness(saved);
    assert.deepEqual(h.getMotionState(), { preference: 'full', systemReducedMotion: true, reducedMotion: false });
    assert.equal(h.dataset.reducedMotion, 'false');
    h.destroy();
  }
});

test('saved preferences survive navigation and overrides take precedence over the device', () => {
  for (const choice of ['full', 'system', 'reduced'] as const) {
    const h = harness();
    assert.equal(h.setMotionPreference(choice), true);
    assert.equal(h.values.get(motionStorageKey), choice);
    const nextPage = harness(h.values.get(motionStorageKey));
    assert.equal(nextPage.getMotionState().preference, choice);
    assert.equal(nextPage.shouldReduceMotion(), choice !== 'full');
    h.device(false);
    assert.equal(h.shouldReduceMotion(), choice === 'reduced');
    h.destroy(); nextPage.destroy();
  }
});

test('device changes update the effective preference only in system mode', () => {
  const h = harness('system', false);
  const states: boolean[] = [];
  const unwatch = h.watchMotionPreference(state => states.push(state.reducedMotion));
  h.device(true);
  h.setMotionPreference('full');
  h.device(false);
  h.device(true);
  assert.deepEqual(states, [false, true, false, false, false]);
  unwatch();
  h.setMotionPreference('reduced');
  assert.equal(states.length, 5);
  assert.equal(h.dataset.reducedMotion, 'true');
  h.destroy();
});

test('other-tab changes, cleared storage, and restored pages refresh the preference', () => {
  const h = harness();
  h.values.set(motionStorageKey, 'reduced');
  h.storage('unrelated-key');
  assert.equal(h.shouldReduceMotion(), false);
  h.storage();
  assert.equal(h.shouldReduceMotion(), true);
  h.values.clear(); h.storage(null);
  assert.equal(h.getMotionState().preference, 'full');
  h.values.set(motionStorageKey, 'system');
  h.browser.dispatchEvent(new Event('pageshow'));
  assert.equal(h.getMotionState().preference, 'system');
  assert.equal(h.dataset.reducedMotion, 'true');
  h.destroy();
});

test('blocked storage keeps the page functional and reports that saving failed', () => {
  const h = harness(undefined, true, true);
  assert.equal(h.getMotionState().preference, 'full');
  assert.equal(h.setMotionPreference('reduced'), false);
  assert.equal(h.shouldReduceMotion(), true);
  h.browser.dispatchEvent(new Event('pageshow'));
  assert.equal(h.shouldReduceMotion(), true);
  h.destroy();
});

test('cleanup removes browser listeners and non-browser imports use the full-motion default', () => {
  const h = harness('system');
  h.destroy();
  h.device(false);
  assert.equal(h.dataset.reducedMotion, 'true');
  const server = createMotionPreference();
  assert.equal(server.shouldReduceMotion(), false);
  assert.equal(server.setMotionPreference('reduced'), false);
  assert.equal(server.shouldReduceMotion(), true);
  server.destroy();
});
