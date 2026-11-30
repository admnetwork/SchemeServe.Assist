import { describe, expect, it } from "vitest";
import { deferred, fakeStorage } from "../../../test/fake-fetch";
import { RUN_STALE_MS, withRunLock, type LockManagerLike } from "./run-lock";

// Slice 7 Task 10, re-review 4: two tabs cannot run one import at once.

// A lock manager with the ifAvailable rule of the Web Locks API.
function fakeLocks(): LockManagerLike {
  const held = new Set<string>();
  return {
    request: async (name, _options, callback) => {
      if (held.has(name)) return callback(null);
      held.add(name);
      try {
        return await callback({ name });
      } finally {
        held.delete(name);
      }
    },
  };
}

describe("withRunLock", () => {
  it("refuses a second run of one import while the first holds the lock", async () => {
    const locks = fakeLocks();
    const gate = deferred<void>();
    const first = withRunLock("k", { locks, storage: null }, async () => {
      await gate.promise;
      return 1;
    });
    expect(await withRunLock("k", { locks, storage: null }, async () => 2)).toEqual({ ok: false });
    expect(await withRunLock("other", { locks, storage: null }, async () => 3)).toEqual({ ok: true, value: 3 });
    gate.resolve();
    expect(await first).toEqual({ ok: true, value: 1 });
    expect(await withRunLock("k", { locks, storage: null }, async () => 4)).toEqual({ ok: true, value: 4 });
  });

  it("uses a fresh marker in storage when the browser has no locks, and ignores a stale one", async () => {
    const storage = fakeStorage();
    let clock = 1000;
    const options = { locks: undefined, storage, now: () => clock };
    const gate = deferred<void>();
    const first = withRunLock("k", options, async () => {
      await gate.promise;
      return 1;
    });
    expect(await withRunLock("k", options, async () => 2)).toEqual({ ok: false });
    gate.resolve();
    expect(await first).toEqual({ ok: true, value: 1 });
    expect(await withRunLock("k", options, async () => 3)).toEqual({ ok: true, value: 3 });
    // A marker that a closed tab left is stale after RUN_STALE_MS.
    storage.setItem("k", JSON.stringify({ at: clock, id: "gone" }));
    clock += RUN_STALE_MS + 1;
    expect(await withRunLock("k", options, async () => 4)).toEqual({ ok: true, value: 4 });
  });
});
