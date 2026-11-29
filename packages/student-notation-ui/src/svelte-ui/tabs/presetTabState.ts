import {
  getSavedPresetTab,
  saveCurrentPresetTab
} from '@utils/tabPersistence.ts';
import { isTabToolEnabled, limitedAppOptions } from '@/core/limitedAppLink.ts';

interface PresetTabStateOptions {
  afterActivate?: (tabId: string) => void;
  onMissingTab?: (tabId: string) => void;
}

function syncFilterContainerVisibility(tabId: string): void {
  const filterContainer = document.querySelector<HTMLElement>('.filter-container');
  if (!filterContainer) {
    return;
  }

  filterContainer.style.display = tabId === 'effects' && isTabToolEnabled('tone') ? 'none' : '';
}

function activatePresetTab(tabId: string): string | null {
  const targetButton = document.querySelector<HTMLElement>(`[data-preset-tab="${tabId}"]`);
  const targetPanel = document.getElementById(`${tabId}-panel`);
  if (!targetButton || targetButton.hasAttribute('disabled') || targetButton.hasAttribute('data-limited-hidden') || !targetPanel) {
    return null;
  }

  document.querySelectorAll('.preset-tab-button:not([disabled])').forEach(btn => btn.classList.remove('active'));
  document.querySelectorAll('.preset-tab-panel').forEach(panel => panel.classList.remove('active'));

  targetButton.classList.add('active');
  targetPanel.classList.add('active');
  syncFilterContainerVisibility(tabId);

  return targetButton.dataset['presetTab'] ?? tabId;
}

export function restoreSavedPresetTabSelection(options: PresetTabStateOptions = {}): void {
  const savedTab = getSavedPresetTab();
  const fallback = limitedAppOptions ? (isTabToolEnabled('tone') ? 'presets' : 'effects') : null;
  const activeTab = activatePresetTab(savedTab) ?? (fallback ? activatePresetTab(fallback) : null);
  if (!activeTab) {
    options.onMissingTab?.(savedTab);
    return;
  }
  options.afterActivate?.(activeTab);
}

export function bindPresetTabButtons(
  buttons: NodeListOf<Element>,
  handlers: Map<Element, () => void>,
  options: PresetTabStateOptions = {}
): void {
  buttons.forEach(button => {
    const handler = () => {
      const tabId = (button as HTMLElement).dataset['presetTab'];
      if (!tabId) {
        return;
      }

      const activeTab = activatePresetTab(tabId);
      if (!activeTab) {
        options.onMissingTab?.(tabId);
        return;
      }

      if (!limitedAppOptions) { saveCurrentPresetTab(activeTab); }
      options.afterActivate?.(activeTab);
    };

    button.addEventListener('click', handler);
    handlers.set(button, handler);
  });
}
