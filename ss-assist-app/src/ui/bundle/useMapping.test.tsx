// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SYNTH_COLUMNS, syntheticBundle } from "../../../test/bundle";
import { deferred, fakeAccessToken, fakeFetch, fakeStorage, json } from "../../../test/fake-fetch";
import type { ApiResult } from "../../client/api";
import { openCookieSession } from "../../client/cookie-session";
import { checkBundle } from "../../domain/bundle/check";
import { importChoicesStorageKey, saveImportChoices } from "../../domain/bundle/import-choices";
import { NO_EDITS } from "../../domain/bundle/import-plan";
import type { MappingChoice } from "../../domain/bundle/mapping";
import type { Manifest } from "../../domain/bundle/types";
import { useMapping } from "./useMapping";

// Slice 7 Task 7: the column read of a lookup that the person picks. It never stays on "reading" for ever.
// Synthetic data only. The client reads are doubles, so each test controls the column read.

type ColumnsResult = ApiResult<unknown[]> | { ok: false; kind: "bad-id" };
const readColumns = vi.fn<(api: unknown, id: number) => Promise<ColumnsResult>>();

vi.mock("../../client/retry", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../client/retry")>();
  return { ...actual, pacedReads: (api: Parameters<typeof actual.pacedReads>[0]) => actual.pacedReads(api, { pauseMs: 0 }) };
});
vi.mock("../../client/insurers", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../client/insurers")>();
  return { ...actual, listAccountInsurers: async () => ({ ok: true, status: 200, data: [{ insurerId: 1007, name: "Synth Insurer" }] }) };
});
vi.mock("../../client/data-lookups", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../client/data-lookups")>();
  return {
    ...actual,
    listDataLookups: async () => ({
      ok: true,
      status: 200,
      data: [
        { dataLookupId: 1003, displayName: "Synth Postcodes" },
        { dataLookupId: 1050, displayName: "Other Flood" },
        { dataLookupId: 1060, displayName: "Assist notes - scheme 9" },
      ],
    }),
    readDataLookupColumns: (api: unknown, id: number) => readColumns(api, id),
  };
});

const PAGE = { cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" };
const OTHER: unknown[] = [{ position: 0, name: "Code", dataType: "NVarChar" }];

function devSession() {
  const opened = openCookieSession(PAGE);
  if (!opened.ok) throw new Error("no session");
  return opened.session;
}

async function bundle(): Promise<{ manifest: Manifest; files: Map<string, Uint8Array> }> {
  const files = await syntheticBundle({ referenceOnly: true });
  const { manifest } = await checkBundle(files);
  if (!manifest) throw new Error("expected a manifest");
  return { manifest, files };
}

function columnsOf(id: number): Promise<ColumnsResult> {
  return Promise.resolve({ ok: true, status: 200, data: id === 1003 ? [...SYNTH_COLUMNS] : OTHER });
}

beforeEach(() => {
  readColumns.mockReset();
});

afterEach(cleanup);

function render() {
  const session = devSession();
  const api = fakeFetch(() => json(404, {}));
  return renderHook(() => useMapping({ session, fetch: api.fetch, onSessionEnded: vi.fn() }));
}

function flood(result: ReturnType<typeof render>["result"]) {
  const item = result.current.review?.mappings.find((mapping) => mapping.idKind === "lookup" && mapping.sourceId === 14);
  if (!item) throw new Error("no mapping of lookup 14");
  return item;
}

// Slice 13 Task 28.
it("does not offer the notes lookup of a scheme for a lookup of the bundle", async () => {
  const { manifest, files } = await bundle();
  readColumns.mockImplementation((_api, id) => columnsOf(id));
  const { result } = render();
  await act(async () => {
    await result.current.map(manifest, files, "dev");
  });
  const { read } = result.current;
  if (read.status !== "ready") throw new Error(read.status);
  expect(read.target.lookups.map(({ name }) => name)).toEqual(["Synth Postcodes", "Other Flood"]);
});

describe("useMapping, the column read of a picked lookup", () => {
  it("reads the picked lookup again after a new map, while the read of the last map is still open", async () => {
    const { manifest, files } = await bundle();
    const held = deferred<ColumnsResult>();
    let first = true;
    readColumns.mockImplementation((_api, id) => {
      if (id === 1050 && first) {
        first = false;
        return held.promise;
      }
      return columnsOf(id);
    });
    const { result } = render();
    await act(async () => {
      await result.current.map(manifest, files, "dev");
    });
    act(() => result.current.choose(flood(result).key, { kind: "use", target: { id: 1050, name: "Other Flood" } }));
    await waitFor(() => expect(readColumns).toHaveBeenCalledWith(expect.anything(), 1050));
    await act(async () => {
      await result.current.map(manifest, files, "dev");
    });
    act(() => result.current.choose(flood(result).key, { kind: "use", target: { id: 1050, name: "Other Flood" } }));
    await waitFor(() => expect(flood(result).state).toBe("unresolved"));
    expect(flood(result).reason).toMatch(/other columns/);
    await act(async () => {
      held.resolve({ ok: true, status: 200, data: OTHER });
      await held.promise;
    });
    expect(flood(result).state).toBe("unresolved");
  });

  it("marks the picked lookup unread after an unexpected error of the read", async () => {
    const { manifest, files } = await bundle();
    readColumns.mockImplementation((_api, id) => (id === 1050 ? Promise.reject(new TypeError("synthetic")) : columnsOf(id)));
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const { result } = render();
    await act(async () => {
      await result.current.map(manifest, files, "dev");
    });
    act(() => result.current.choose(flood(result).key, { kind: "use", target: { id: 1050, name: "Other Flood" } }));
    await waitFor(() => expect(flood(result).state).toBe("unresolved"));
    expect(flood(result).reason).toMatch(/could not read the columns/);
    error.mockRestore();
  });
});

// Slice 2a Task 13: the choices and the edits of an import stay in browser storage, by environment and bundle id, until
// the import closes or completes. A fake storage stands in for localStorage.
describe("useMapping, the kept choices of an import", () => {
  const OTHER_RE = { id: 1050, name: "Other Flood" };

  function renderWith(storage: Parameters<typeof useMapping>[0]["storage"]) {
    const session = devSession();
    const api = fakeFetch(() => json(404, {}));
    return renderHook(() => useMapping({ session, fetch: api.fetch, onSessionEnded: vi.fn(), storage }));
  }

  async function mapped(storage: Parameters<typeof useMapping>[0]["storage"], environment: "dev" | "labs" = "dev") {
    const { manifest, files } = await bundle();
    const hook = renderWith(storage);
    await act(async () => {
      await hook.result.current.map(manifest, files, environment);
    });
    return { ...hook, manifest, files };
  }

  it("brings the choices and the edits back after a reload with the same bundle", async () => {
    readColumns.mockImplementation((_api, id) => columnsOf(id));
    const storage = fakeStorage();
    const first = await mapped(storage);
    const key = flood(first.result).key;
    act(() => first.result.current.choose(key, { kind: "use", target: { id: 1003, name: "Synth Postcodes" } }));
    act(() => first.result.current.keepEdits({ ...NO_EDITS, schemeName: "Synth Home 2027" }));
    expect(storage.getItem(importChoicesStorageKey(first.manifest.bundleId, "dev"))).not.toBeNull();
    first.unmount();

    const again = await mapped(storage);
    expect(again.result.current.choices.get(key)).toEqual({ kind: "use", target: { id: 1003, name: "Synth Postcodes" } });
    expect(again.result.current.keptEdits?.schemeName).toBe("Synth Home 2027");
  });

  // 2026-12-30: a person did not know why six units were left out. The choice came from an earlier session.
  it("names the units that the person left out in an earlier session, and not the units of this session", async () => {
    readColumns.mockImplementation((_api, id) => columnsOf(id));
    const storage = fakeStorage();
    const first = await mapped(storage);
    act(() => first.result.current.keepEdits({ ...NO_EDITS, leftOutUnits: ["u-1", "u-2"] }));
    expect(first.result.current.earlierLeftOut).toEqual([]);
    // A second map in the same session.
    await act(async () => {
      await first.result.current.map(first.manifest, first.files, "dev");
    });
    expect(first.result.current.keptEdits?.leftOutUnits).toEqual(["u-1", "u-2"]);
    expect(first.result.current.earlierLeftOut).toEqual([]);
    first.unmount();

    const again = await mapped(storage);
    expect(again.result.current.keptEdits?.leftOutUnits).toEqual(["u-1", "u-2"]);
    expect(again.result.current.earlierLeftOut).toEqual(["u-1", "u-2"]);
    // The person puts one back and leaves it out again: it is now a choice of this session.
    act(() => again.result.current.keepEdits({ ...NO_EDITS, leftOutUnits: ["u-2"] }));
    act(() => again.result.current.keepEdits({ ...NO_EDITS, leftOutUnits: ["u-2", "u-1"] }));
    expect(again.result.current.earlierLeftOut).toEqual(["u-2"]);
    await act(async () => {
      await again.result.current.map(again.manifest, again.files, "dev");
    });
    expect(again.result.current.earlierLeftOut).toEqual(["u-2"]);
    act(() => again.result.current.clear());
    expect(again.result.current.earlierLeftOut).toEqual([]);
  });

  it("does not bring the choices to another environment", async () => {
    readColumns.mockImplementation((_api, id) => columnsOf(id));
    const storage = fakeStorage();
    const first = await mapped(storage);
    act(() => first.result.current.choose(flood(first.result).key, { kind: "use", target: { id: 1003, name: "Synth Postcodes" } }));
    first.unmount();
    const other = await mapped(storage, "labs");
    expect(other.result.current.choices.size).toBe(0);
  });

  it("drops a kept choice whose target is gone, and does not apply it", async () => {
    readColumns.mockImplementation((_api, id) => columnsOf(id));
    const storage = fakeStorage();
    const first = await mapped(storage);
    const key = flood(first.result).key;
    first.unmount();
    // A stored choice of a lookup that the target no longer has, and of an item that the bundle no longer has.
    const choices: [string, MappingChoice][] = [
      [key, { kind: "use", target: { id: 4040, name: "Gone lookup" } }],
      ['["lookup","number",404]', { kind: "create" }],
    ];
    saveImportChoices(storage, first.manifest.bundleId, "dev", { choices: new Map(choices), edits: NO_EDITS });
    const again = await mapped(storage);
    expect(again.result.current.choices.size).toBe(0);
    expect(flood(again.result).choice).toBeUndefined();
    expect(storage.getItem(importChoicesStorageKey(first.manifest.bundleId, "dev"))).toBeNull();
  });

  it("keeps the stored choices when the review clears, and forgets them when the import closes", async () => {
    readColumns.mockImplementation((_api, id) => columnsOf(id));
    const storage = fakeStorage();
    const first = await mapped(storage);
    const stored = importChoicesStorageKey(first.manifest.bundleId, "dev");
    act(() => first.result.current.choose(flood(first.result).key, { kind: "use", target: OTHER_RE }));
    act(() => first.result.current.clear());
    expect(first.result.current.choices.size).toBe(0);
    expect(storage.getItem(stored)).not.toBeNull();
    await act(async () => {
      await first.result.current.map(first.manifest, first.files, "dev");
    });
    expect(first.result.current.choices.size).toBe(1);
    act(() => first.result.current.forget());
    expect(first.result.current.choices.size).toBe(0);
    expect(first.result.current.read.status).toBe("idle");
    expect(storage.getItem(stored)).toBeNull();
  });

  it("forgets the stored choices when the import completes, and keeps the review", async () => {
    readColumns.mockImplementation((_api, id) => columnsOf(id));
    const storage = fakeStorage();
    const first = await mapped(storage);
    const stored = importChoicesStorageKey(first.manifest.bundleId, "dev");
    act(() => first.result.current.choose(flood(first.result).key, { kind: "use", target: OTHER_RE }));
    act(() => first.result.current.forgetKept());
    expect(storage.getItem(stored)).toBeNull();
    expect(first.result.current.choices.size).toBe(1);
    // No later choice of this review goes to storage again.
    act(() => first.result.current.choose(flood(first.result).key, undefined));
    expect(storage.getItem(stored)).toBeNull();
  });

  it("maps as before when the storage throws or holds bad JSON", async () => {
    readColumns.mockImplementation((_api, id) => columnsOf(id));
    const throwing = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("quota");
      },
      removeItem: () => {
        throw new Error("denied");
      },
    };
    const first = await mapped(throwing);
    expect(first.result.current.read.status).toBe("ready");
    act(() => first.result.current.choose(flood(first.result).key, { kind: "use", target: OTHER_RE }));
    expect(first.result.current.choices.size).toBe(1);
    first.unmount();

    const storage = fakeStorage();
    storage.setItem(importChoicesStorageKey(first.manifest.bundleId, "dev"), "{not json");
    const again = await mapped(storage);
    expect(again.result.current.read.status).toBe("ready");
    expect(again.result.current.choices.size).toBe(0);
  });
});
