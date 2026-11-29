<script lang="ts">
  import store, { fullRowData } from '@state/initStore.ts';
  import { getClefRangePresetRanges } from '@/core/pitchRangePresets.ts';
  import type { PitchRange } from '@mlt/types';
  import {
    createLimitedAppLink, defaultLimitedAppOptions, DRUM_ROWS, MAIN_TABS, NOTE_SHAPES, optionKeys, type MainTab
  } from '@/core/limitedAppLink.ts';
  import { TAB_TOOL_GROUPS, tabToolKeys, type TabTool } from '@/core/limitedTabTools.ts';
  import { DEFAULT_MIN_VIEWPORT_ROWS, getSpan, normalizeRange } from '@utils/pitchViewport.ts';

  let options = $state(defaultLimitedAppOptions());
  const presets: Record<string, PitchRange | null> = getClefRangePresetRanges(fullRowData);
  const page = window.location.href;
  let rangeChoice = $state('unrestricted');
  let allowChangingRange = $state(true);
  let currentRange = $state<PitchRange>({ ...store.state.pitchRange });
  let custom = $state<PitchRange>(presets.treble ?? { topIndex: 0, bottomIndex: fullRowData.length - 1 });
  let dialog: HTMLDialogElement;
  let linkInput: HTMLInputElement;
  let status = $state('');

  let range = $derived(rangeChoice === 'unrestricted' ? null : rangeChoice === 'custom'
    ? custom : presets[rangeChoice] ?? null);
  let startingRange = $derived(range ? normalizeRange(range, fullRowData.length, DEFAULT_MIN_VIEWPORT_ROWS) : undefined);
  let link = $derived(createLimitedAppLink(page, {
    ...options,
    pitchRange: allowChangingRange ? null : (range ?? currentRange),
    startingPitchRange: allowChangingRange ? startingRange : undefined
  }));

  function openShareEditor(): void {
    status = '';
    currentRange = { ...store.state.pitchRange };
    dialog.showModal();
  }

  function group<T extends string>(label: string, labels: Record<T, string>, selected: T[], update: (next: T[]) => void) {
    const keys = optionKeys(labels);
    return {
      label,
      all: selected.length === keys.length,
      some: selected.length > 0 && selected.length < keys.length,
      toggleAll: (on: boolean) => update(on ? keys : []),
      entries: keys.map(key => ({
        key, label: labels[key], checked: selected.includes(key),
        toggle: (on: boolean) => update(keys.filter(item => item === key ? on : selected.includes(item)))
      }))
    };
  }

  let groups = $derived([
    group('Drum grid', DRUM_ROWS, options.drums, drums => { options.drums = drums; }),
    group('Note bank', NOTE_SHAPES, options.notes, notes => { options.notes = notes; })
  ]);
  let mainTabs = $derived(group('Main tabs', MAIN_TABS, options.tabs, tabs => { options.tabs = tabs; }));
  const voiceCounts = [1, 2, 3, 4] as const;

  function toolIsChecked(tool: string): boolean {
    return (allowChangingRange || !isRangeTool(tool)) && !options.disabledTools?.includes(tool as TabTool);
  }

  const isRangeTool = (tool: string): boolean => tool === 'rangeWheels' || tool === 'rangePresets';

  function setTools(tools: readonly string[], enabled: boolean): void {
    options.disabledTools = tabToolKeys.filter(tool => tools.includes(tool) ? !enabled : options.disabledTools?.includes(tool));
  }

  function toolsFor(tab: MainTab) {
    return TAB_TOOL_GROUPS[tab].map(section => ({
      label: section.label,
      entries: Object.entries(section.tools),
      keys: Object.keys(section.tools)
    }));
  }

  function setIndeterminate(input: HTMLInputElement, mixed: boolean) {
    const update = (value: boolean): void => { input.indeterminate = value; };
    update(mixed);
    return { update };
  }

  async function copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(link);
      status = 'Link copied.';
    } catch {
      linkInput.focus();
      linkInput.select();
      status = 'Link selected. Copy it from the field.';
    }
  }
</script>

<button class="sidebar-button" type="button" onclick={openShareEditor}>Share Limited App Link</button>

<dialog bind:this={dialog} aria-labelledby="limited-link-title" onchange={() => { status = ''; }}
  onkeydown={(event) => event.stopPropagation()}>
  <header>
    <h2 id="limited-link-title">Share Limited App Link</h2>
    <form method="dialog">
      <button class="toolkit-button" type="submit" aria-label="Close share link sidebar">×</button>
    </form>
  </header>

  <div class="choices">
    <p>Choose the tools available when someone opens the link.</p>
    <details open>
      <summary>Main tabs</summary>
      <div class="children">
        <label>
          <input type="checkbox" checked={mainTabs.all} use:setIndeterminate={mainTabs.some}
            onchange={(event) => mainTabs.toggleAll(event.currentTarget.checked)} />
          All main tabs
        </label>
        {#each mainTabs.entries as tab (tab.key)}
          <details class="tab-options">
            <summary>{tab.label}</summary>
            <div class="children">
              <label>
                <input type="checkbox" checked={tab.checked} onchange={(event) => tab.toggle(event.currentTarget.checked)} />
                Enable {tab.label} tab
              </label>
              {#each toolsFor(tab.key) as section (section.label)}
                {@const all = section.keys.every(toolIsChecked)}
                {@const some = !all && section.keys.some(toolIsChecked)}
                <fieldset disabled={!tab.checked || (!allowChangingRange && section.keys.every(isRangeTool))}>
                  <legend>{section.label}</legend>
                  <label>
                    <input type="checkbox" checked={all} use:setIndeterminate={some}
                      onchange={(event) => setTools(section.keys, event.currentTarget.checked)} />
                    All {section.label.toLowerCase()}
                  </label>
                  {#each section.entries as [id, [label]] (id)}
                    <label>
                      <input type="checkbox" checked={toolIsChecked(id)}
                        onchange={(event) => setTools([id], event.currentTarget.checked)} />
                      {label}
                    </label>
                  {/each}
                </fieldset>
              {/each}
            </div>
          </details>
        {/each}
      </div>
    </details>
    {#each groups as section (section.label)}
      <details open>
        <summary>{section.label}</summary>
        <div class="children">
          <label>
            <input type="checkbox" checked={section.all} use:setIndeterminate={section.some}
              onchange={(event) => section.toggleAll(event.currentTarget.checked)} />
            All {section.label.toLowerCase()}
          </label>
          {#if section.label === 'Note bank'}
            <fieldset class="voice-options">
              <legend>Voices</legend>
              {#each voiceCounts as count (count)}
                <label>
                  <input type="radio" name="limited-note-voices" checked={(options.voiceCount ?? 4) === count}
                    onchange={() => { options.voiceCount = count; }} />
                  {count} {count === 1 ? 'voice' : 'voices'}
                </label>
              {/each}
            </fieldset>
          {/if}
          {#each section.entries as entry (entry.key)}
            <label>
              <input type="checkbox" checked={entry.checked} onchange={(event) => entry.toggle(event.currentTarget.checked)} />
              {entry.label}
            </label>
          {/each}
        </div>
      </details>
    {/each}

    <details open>
      <summary>Pitch range</summary>
      <div class="children">
        <label>
          <input type="checkbox" bind:checked={allowChangingRange} />
          Allow changing range
        </label>
        <label for="limited-pitch-preset">{allowChangingRange ? 'Starting range' : 'Fixed range'}</label>
        <select id="limited-pitch-preset" bind:value={rangeChoice}>
          <option value="unrestricted">{allowChangingRange ? 'App default' : 'Current range'}</option>
          <option value="full">Full gamut</option>
          <option value="grandstaff">Grand staff</option>
          <option value="treble">Treble</option>
          <option value="alto">Alto</option>
          <option value="bass">Bass</option>
          <option value="voice1">Voice 1</option>
          <option value="voice2">Voice 2</option>
          <option value="voice3">Voice 3</option>
          <option value="custom">Custom range</option>
        </select>
        {#if rangeChoice === 'custom'}
          <label for="limited-high-note">Highest note</label>
          <select id="limited-high-note" bind:value={custom.topIndex}>
            {#each fullRowData as row, index (row.toneNote)}
              <option value={index} disabled={index > custom.bottomIndex}>{row.pitch}</option>
            {/each}
          </select>
          <label for="limited-low-note">Lowest note</label>
          <select id="limited-low-note" bind:value={custom.bottomIndex}>
            {#each fullRowData as row, index (row.toneNote)}
              <option value={index} disabled={index < custom.topIndex}>{row.pitch}</option>
            {/each}
          </select>
        {/if}
        {#if allowChangingRange && range && getSpan(range) < DEFAULT_MIN_VIEWPORT_ROWS}
          <p class="range-hint">Editable ranges open with at least {DEFAULT_MIN_VIEWPORT_ROWS} pitches.</p>
        {/if}
      </div>
    </details>
  </div>

  <footer>
    <label for="limited-app-url">Share link</label>
    <input id="limited-app-url" type="url" value={link} readonly bind:this={linkInput} />
    <button class="toolkit-button" type="button" onclick={copy}>Copy link</button>
    <span role="status">{status}</span>
  </footer>
</dialog>

<style>
  dialog {
    position: fixed;
    inset: 0 auto 0 0;
    margin: 0;
    box-sizing: border-box;
    width: min(22rem, 100%);
    max-width: none;
    max-height: none;
    height: 100%;
    color: var(--c-text);
    background: var(--c-surface);
    border: 0;
    border-inline-end: 1px solid var(--c-border-strong);
    padding: 0;
  }

  dialog[open] { display: grid; grid-template-rows: auto minmax(0, 1fr) auto; }
  dialog::backdrop { background: rgb(0 0 0 / 40%); }
  header, footer, .choices { padding: 0.75rem; }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    border-bottom: 1px solid var(--c-border);
  }
  h2 { margin: 0; font-size: 1.1rem; }
  .choices { overflow: auto; }
  p { margin: 0 0 0.65rem; }
  details { margin-block: 0.4rem; padding: 0.4rem; border: 1px solid var(--c-border); border-radius: var(--border-radius-sm); }
  summary { cursor: pointer; font-weight: 700; }
  .children { display: grid; gap: 0.35rem; margin: 0.45rem 0 0.15rem 0.8rem; }
  .tab-options { margin: 0; }
  .range-hint { margin: 0; color: var(--c-text-muted); }
  fieldset { display: grid; gap: 0.3rem; margin: 0; border: 1px solid var(--c-border); min-width: 0; }
  .voice-options { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  input[type='checkbox'], input[type='radio'] { accent-color: var(--c-accent-neutral); }
  select, input[type='url'] { width: 100%; min-width: 0; font: inherit; color: inherit; background: var(--c-surface-muted); }
  footer { display: grid; gap: 0.35rem; border-top: 1px solid var(--c-border); }
  footer button { justify-self: start; }
  footer [role='status']:empty { display: none; }
</style>
