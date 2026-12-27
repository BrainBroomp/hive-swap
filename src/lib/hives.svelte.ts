import { hivesReducer, initHives, type HivesAction, type HivesState } from './hivesReducer';
import { loadPersistedDetailed, sanitizePersistedState, savePersisted } from './storage';
import { pushToast } from './toasts.svelte';

const SAVE_DEBOUNCE_MS = 250;
const SAVE_ERROR_TOAST_COOLDOWN_MS = 10_000;
const SAVE_ERROR_MSG =
  'Не удалось сохранить улей: хранилище недоступно или заполнено. / Could not save hive: storage unavailable or full.';

export class HivesStore {
  state = $state<HivesState>(initHives(null));
  /** Non-null when the last save failed (quota exceeded / storage blocked). App may bind to this. */
  lastSaveError = $state<string | null>(null);
  /** Non-null when a corrupt/unmigratable payload was backed up on load. */
  loadNotice = $state<string | null>(null);

  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private lastErrorToastAt = 0;
  private readonly onVisibilityChange = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') this.flushSave();
  };
  private readonly onBeforeUnload = () => {
    this.flushSave();
  };

  constructor(initial = loadPersistedDetailed()) {
    this.state = initHives(initial.state);
    this.loadNotice = initial.notice;
    if (initial.notice) pushToast(initial.notice, 'warn', true);
    if (typeof window !== 'undefined') {
      window.addEventListener('visibilitychange', this.onVisibilityChange);
      window.addEventListener('beforeunload', this.onBeforeUnload);
    }
  }

  dispatch(action: HivesAction): void {
    const next = hivesReducer(this.state, action);
    // QR-28: identical state → no history snapshot, no persistence write.
    if (next === this.state) return;
    this.state = next;
    this.scheduleSave();
  }

  /** QR-92: coalesce rapid dispatches (e.g. painting) into one storage write. */
  private scheduleSave(): void {
    if (this.saveTimer !== null) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.flushSave();
    }, SAVE_DEBOUNCE_MS);
  }

  /**
   * Flushes pending state synchronously (called on visibilitychange/beforeunload).
   * Sanitizes cells before writing so invalid ids cannot be persisted and then
   * silently dropped on reload; surfaces save failures via lastSaveError + toast.
   */
  flushSave(): boolean {
    if (this.saveTimer !== null) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    const clean = sanitizePersistedState({
      size: this.state.size,
      current: this.state.current,
      target: this.state.target,
    });
    const ok = savePersisted(clean);
    if (ok) {
      this.lastSaveError = null;
      return true;
    }
    this.lastSaveError = SAVE_ERROR_MSG;
    const now = Date.now();
    if (now - this.lastErrorToastAt >= SAVE_ERROR_TOAST_COOLDOWN_MS) {
      this.lastErrorToastAt = now;
      pushToast(SAVE_ERROR_MSG, 'error', true);
    }
    return false;
  }

  /** Removes listeners and cancels the pending debounced save. */
  dispose(): void {
    if (this.saveTimer !== null) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('visibilitychange', this.onVisibilityChange);
      window.removeEventListener('beforeunload', this.onBeforeUnload);
    }
  }

  get canUndo(): boolean {
    return this.state.past.length > 0;
  }

  get canRedo(): boolean {
    return this.state.future.length > 0;
  }
}

export const hivesStore = new HivesStore();
