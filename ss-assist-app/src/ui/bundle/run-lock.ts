import type { MapStorage } from "../../domain/bundle/import-map";

// One run of one import at a time across the tabs of the browser, slice 7 Task 10 (re-review 4). Two tabs that run
// one bundle on one environment would both create the same items, because each tab has its own copy of the import map.
// - Where the browser has the Web Locks API, the run holds an exclusive lock of the name. A second request with
//   ifAvailable gets no lock, so the second run does not start.
// - Else a marker in browser storage holds the time of the last sign of life of the run. A run starts only when no
//   fresh marker is there. A marker older than RUN_STALE_MS is from a tab that closed during a run.
// The marker holds a time and a random id only.

export type LockManagerLike = {
  request<T>(name: string, options: { ifAvailable: true }, callback: (lock: { name: string } | null) => Promise<T>): Promise<T>;
};

// A marker older than this is stale. One create of a large lookup can take minutes, and the run touches the marker
// after each change of the import map and each progress line.
export const RUN_STALE_MS = 10 * 60 * 1000;

export type RunLockOptions = { locks: LockManagerLike | undefined; storage: MapStorage | null; now?: () => number };

export type RunLockResult<T> = { ok: true; value: T } | { ok: false };

function readMarker(storage: MapStorage, name: string): { at: number; id: string } | undefined {
  try {
    const value: unknown = JSON.parse(storage.getItem(name) ?? "null");
    if (typeof value === "object" && value !== null && typeof (value as { at?: unknown }).at === "number" && typeof (value as { id?: unknown }).id === "string") {
      return value as { at: number; id: string };
    }
  } catch {
    return undefined;
  }
  return undefined;
}

// Run fn while the run holds the lock of the name. fn gets touch, which keeps a storage marker fresh.
export async function withRunLock<T>(name: string, { locks, storage, now = () => Date.now() }: RunLockOptions, fn: (touch: () => void) => Promise<T>): Promise<RunLockResult<T>> {
  if (locks) {
    return locks.request(name, { ifAvailable: true }, async (lock): Promise<RunLockResult<T>> => (lock ? { ok: true, value: await fn(() => {}) } : { ok: false }));
  }
  if (!storage) return { ok: true, value: await fn(() => {}) };
  const marker = readMarker(storage, name);
  if (marker && now() - marker.at <= RUN_STALE_MS) return { ok: false };
  const id = Math.random().toString(36).slice(2);
  const touch = () => {
    try {
      storage.setItem(name, JSON.stringify({ at: now(), id }));
    } catch {
      // A storage that refuses the marker leaves the run without the guard of this browser.
    }
  };
  touch();
  try {
    return { ok: true, value: await fn(touch) };
  } finally {
    if (readMarker(storage, name)?.id === id) {
      try {
        storage.setItem(name, "null");
      } catch {
        // Nothing to do. The marker goes stale.
      }
    }
  }
}

// The Web Locks API of the page, when the browser has it.
export function browserLocks(): LockManagerLike | undefined {
  try {
    const locks = (globalThis.navigator as (Navigator & { locks?: LockManagerLike }) | undefined)?.locks;
    return locks && typeof locks.request === "function" ? locks : undefined;
  } catch {
    return undefined;
  }
}
