import { getIconPath } from '@utils/assetPaths.ts';

interface Task { name: string; weight: number; completed: boolean }
interface CacheMap {
  fonts: Map<string, FontFace>;
  icons: Map<string, string>;
  modules: Map<string, unknown>;
}

/**
 * Manages app initialization with progress tracking and resource preloading.
 */
class LoadingManager {
  private tasks: Task[] = [];
  private completedTasks = 0;
  private totalTasks = 0;
  private startTime: number | null = null;
  private loadingScreen: HTMLElement | null = null;
  private progressBar: HTMLElement | null = null;
  private progressText: HTMLElement | null = null;
  private statusText: HTMLElement | null = null;
  private initialized = false;
  private cache: CacheMap = {
    fonts: new Map(),
    icons: new Map(),
    modules: new Map()
  };
  private diagnostics: string[] = [];

  private get host() {
    return window as Window & { __clearStage1Progress?: (completed?: boolean) => void };
  }

  private stopEstimate(completed: boolean): void {
    this.host.__clearStage1Progress?.(completed);
    delete this.host.__clearStage1Progress;
  }

  /**
   * Initialize loading screen UI.
   */
  createLoadingScreen(): void {
    if (this.loadingScreen) {return;}

    const existingScreens = Array.from(document.querySelectorAll<HTMLElement>('#app-loading-screen'));
    if (existingScreens.length > 0) {
      const [primaryScreen, ...duplicateScreens] = existingScreens;
      duplicateScreens.forEach((screen) => screen.remove());
      this.loadingScreen = primaryScreen;
    } else {
      this.loadingScreen = document.createElement('div');
      this.loadingScreen.id = 'app-loading-screen';
      this.loadingScreen.classList.add('is-app-loading');
      this.loadingScreen.innerHTML = `
            <div class="loading-container">
                <div class="loading-logo">
                    <svg viewBox="0 0 100 100" class="logo-svg">
                        <circle cx="50" cy="50" r="45" class="logo-circle" />
                        <path d="M 30 50 Q 50 30, 70 50 T 70 70" class="logo-path" />
                    </svg>
                </div>
                <h1 class="loading-title">Student Notation</h1>
                <div class="loading-progress-container">
                    <div class="loading-progress-bar">
                        <div class="loading-progress-fill" id="loading-progress-fill"></div>
                    </div>
                    <div class="loading-progress-text" id="loading-progress-text">0%</div>
                </div>
                <div class="loading-status" id="loading-status">Initializing...</div>
            </div>
        `;

      document.body.appendChild(this.loadingScreen);
    }

    this.progressBar = this.loadingScreen.querySelector<HTMLElement>('#loading-progress-fill');
    this.progressText = this.loadingScreen.querySelector<HTMLElement>('#loading-progress-text');
    this.statusText = this.loadingScreen.querySelector<HTMLElement>('#loading-status');
  }

  /**
   * Register a loading task.
   */
  registerTask(name: string, weight = 1): void {
    this.tasks.push({ name, weight, completed: false });
    this.totalTasks += weight;
  }

  /**
   * Mark a task as complete and update progress.
   */
  completeTask(name: string): void {
    const task = this.tasks.find(t => t.name === name && !t.completed);
    if (!task) {return;}

    task.completed = true;
    this.completedTasks += task.weight;
    this.updateProgress();
  }

  /**
   * Update progress display.
   */
  private updateProgress(): void {
    if (this.host.__clearStage1Progress || !this.progressBar || !this.progressText) {return;}

    const progress = this.totalTasks > 0 ? (this.completedTasks / this.totalTasks) * 100 : 0;
    this.progressBar.style.width = `${progress}%`;
    this.progressText.textContent = `${Math.floor(progress)}%`;
  }

  async nextFrame(timeoutMs = 200): Promise<void> {
    await new Promise<void>((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) {return;}
        settled = true;
        resolve();
      };

      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => finish());
        // Fallback in case rAF is throttled or blocked.
        setTimeout(() => finish(), timeoutMs);
      } else {
        setTimeout(() => finish(), 0);
      }
    });
  }

  /**
   * Set loading status text.
   */
  setStatus(status: string): void {
    if (this.statusText) {
      this.statusText.textContent = status;
    }
  }

  /**
   * Start timing the loading process.
   */
  start(): void {
    if (this.initialized) {return;}
    this.initialized = true;
    this.startTime = performance.now();
  }

  /**
   * Finish loading and remove the loading screen.
   */
  completeLoading(): void {
    this.stopEstimate(true);
    if (this.progressBar) this.progressBar.style.width = '100%';
    if (this.progressText) this.progressText.textContent = '100%';
    const screens = Array.from(document.querySelectorAll<HTMLElement>('#app-loading-screen'));
    if (screens.length === 0) {
      return;
    }

    screens.forEach((screen) => screen.classList.add('fade-out'));
    setTimeout(() => {
      screens.forEach((screen) => screen.remove());
      this.loadingScreen = null;
      this.progressBar = null;
      this.progressText = null;
      this.statusText = null;
    }, 400);
  }

  /**
   * Show error message on loading screen.
   */
  showError(error: Error | unknown): void {
    this.stopEstimate(false);
    if (this.statusText) {
      const message = error instanceof Error ? error.message : String(error);
      this.statusText.textContent = `Error: ${message}`;
      this.statusText.style.color = '#ff4444';
    }
  }

  /**
   * Initialize loading manager (creates screen and starts timing).
   */
  init(): void {
    this.createLoadingScreen();
    this.start();
  }

  /**
   * Preload an icon and cache its URL.
   */
  async preloadIcon(name: string): Promise<string> {
    if (this.cache.icons.has(name)) {
      return this.cache.icons.get(name)!;
    }
    const url = getIconPath(name);
    this.cache.icons.set(name, url);
    return url;
  }

  /**
   * Get a diagnostic summary of loading tasks.
   */
  getDiagnostics(): string[] {
    return [...this.diagnostics];
  }
}

const loadingManager = new LoadingManager();

export default loadingManager;
