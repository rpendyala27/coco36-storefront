/**
 * Vite lazy routes reject with these messages when a hashed chunk 404s
 * after a new deploy. They are real errors: report the first one, then
 * reload the same URL once so the tab picks up the new build.
 */
const CHUNK_LOAD = /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Loading(?: CSS)? chunk [\w-]+ failed|Unable to preload CSS|Failed to load chunk|ChunkLoadError/i;

/** sessionStorage value is the epoch ms of the last automatic reload. */
export const CHUNK_RELOAD_STORAGE_KEY = 'coco36.chunk-reload-at';

/** A second automatic reload inside this window is refused, so a missing chunk cannot loop. */
export const CHUNK_RELOAD_WINDOW_MS = 10_000;

export function isChunkLoadError(error: unknown): boolean {
  if (typeof error === 'string') return CHUNK_LOAD.test(error);
  if (!error || typeof error !== 'object') return false;
  const name = 'name' in error && typeof error.name === 'string' ? error.name : '';
  const message = 'message' in error && typeof error.message === 'string' ? error.message : '';
  return CHUNK_LOAD.test(name) || CHUNK_LOAD.test(message);
}

export interface ChunkReloadStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function browserChunkStorage(): ChunkReloadStorage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/** True when an automatic reload already ran and the window has not elapsed. */
export function isChunkReloadGuarded(
  storage: ChunkReloadStorage | null,
  now: number,
  windowMs = CHUNK_RELOAD_WINDOW_MS,
): boolean {
  if (!storage) return false;
  let raw: string | null;
  try {
    raw = storage.getItem(CHUNK_RELOAD_STORAGE_KEY);
  } catch {
    return false;
  }
  if (raw == null || raw === '') return false;
  const at = Number(raw);
  if (!Number.isFinite(at)) return false;
  const age = now - at;
  return age >= 0 && age < windowMs;
}

function rememberChunkReload(storage: ChunkReloadStorage | null, now: number): boolean {
  if (!storage) return false;
  try {
    storage.setItem(CHUNK_RELOAD_STORAGE_KEY, String(now));
    return true;
  } catch {
    return false;
  }
}

/** Drop the guard after the reloaded route has committed, so a later deploy can reload again. */
export function clearChunkReloadGuard(storage: ChunkReloadStorage | null): void {
  if (!storage) return;
  try {
    storage.removeItem(CHUNK_RELOAD_STORAGE_KEY);
  } catch {
    /* private mode */
  }
}

export type ChunkRecovery = 'reloaded' | 'blocked' | 'ignored';

export interface ChunkRecoveryDeps {
  storage: ChunkReloadStorage | null;
  now: number;
  reload: () => void;
  /** Called for the first failure in the window, before `reload`. */
  report?: (error: unknown) => void;
  /** The error boundary already sent this error to Sentry. */
  alreadyReported?: boolean;
  windowMs?: number;
}

/**
 * One full reload of the same URL.
 * `blocked` means the guard is set, or it could not be stored — either way
 * there is no reload, so this cannot loop. `ignored` is any other error.
 */
export function recoverFromChunkError(error: unknown, deps: ChunkRecoveryDeps): ChunkRecovery {
  if (!isChunkLoadError(error)) return 'ignored';
  const windowMs = deps.windowMs ?? CHUNK_RELOAD_WINDOW_MS;
  if (isChunkReloadGuarded(deps.storage, deps.now, windowMs)) return 'blocked';
  if (!deps.alreadyReported) {
    try {
      deps.report?.(error);
    } catch {
      /* A reporting failure must not block the one reload. */
    }
  }
  if (!rememberChunkReload(deps.storage, deps.now)) return 'blocked';
  deps.reload();
  return 'reloaded';
}

let reportChunk: (error: unknown) => void = () => {};

/** Browser entry used by the error boundary and the window listeners. */
export function recoverChunkInBrowser(error: unknown, alreadyReported = false): ChunkRecovery {
  return recoverFromChunkError(error, {
    storage: browserChunkStorage(),
    now: Date.now(),
    reload: () => window.location.reload(),
    report: reportChunk,
    alreadyReported,
  });
}

const RECOVERY_INSTALLED = '__coco36ChunkRecovery';

/**
 * Stale-chunk paths that are not the React error boundary:
 * Vite's `vite:preloadError`, an unhandled lazy-import rejection, and a
 * failed `/assets/` script or link (that one does not reject `lazy()`).
 * The boundary calls `recoverChunkInBrowser` itself. These listeners do not
 * cancel the failure: a refused second reload still reaches the boundary,
 * which is what shows the fallback.
 */
export function installChunkRecovery(report: (error: unknown) => void): void {
  reportChunk = report;
  if (typeof window === 'undefined') return;
  const host = window as Window & { [RECOVERY_INSTALLED]?: boolean };
  if (host[RECOVERY_INSTALLED]) return;
  host[RECOVERY_INSTALLED] = true;

  window.addEventListener('vite:preloadError', (event) => {
    recoverChunkInBrowser(event.payload);
  });

  window.addEventListener('unhandledrejection', (event) => {
    recoverChunkInBrowser(event.reason);
  });

  window.addEventListener('error', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLScriptElement || target instanceof HTMLLinkElement)) return;
    const src = target instanceof HTMLScriptElement ? target.src : target.href;
    if (!src || !src.includes('/assets/')) return;
    recoverChunkInBrowser(new Error(`Failed to load chunk: ${src.split('?')[0]}`));
  }, true);
}
