// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeAccessToken, fakeFetch, json } from "../../../test/fake-fetch";
import { openCookieSession } from "../../client/cookie-session";
import { addEntry, emptyImportMap, importMapFile, importMapStorageKey, type ImportMap, type ImportMapEntry } from "../../domain/bundle/import-map";
import { MAP_FILE_MAX_BYTES, MAP_FILE_TEXT, useImportRun } from "./useImportRun";

// Slice 7 Task 12, review fixes: the load of the import map file, the map of the page when browser storage refuses a
// save, and the read of the insurers of the scheme of the map. Every value here is synthetic.

afterEach(cleanup);

function session() {
  const opened = openCookieSession({ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" });
  if (!opened.ok) throw new Error("no session");
  return opened.session;
}

const entry = (key: string, targetId: number): ImportMapEntry => ({ key, idKind: "insurer", sourceId: targetId - 1000, name: `Synth ${key}`, targetId, how: "created" });

function fileOf(map: ImportMap) {
  const { name, bytes } = importMapFile(map);
  return { name, size: bytes.byteLength, arrayBuffer: async () => bytes.slice().buffer };
}

function hook(storage: Pick<Storage, "getItem" | "setItem">, handler: (url: string) => Response = () => json(404, {})) {
  const fake = fakeFetch(handler);
  return renderHook(() => useImportRun({ session: session(), fetch: fake.fetch, confirmer: {} as never, storage, locks: undefined as never }));
}

describe("useImportRun: the import map file and a later batch", () => {
  // Slice 2a Task 16: a merge refuses two different batch totals, so the message names that cause too.
  it("names another batch total as a cause of a conflict", () => {
    expect(MAP_FILE_TEXT.conflict).toContain("or another batch total");
  });

  it("gives the map of the page, not the older stored map, after browser storage refused the save (review O3)", async () => {
    const stored = addEntry(emptyImportMap("b-1", "dev"), entry("a", 1001));
    const storage = {
      getItem: (key: string) => (key === importMapStorageKey("b-1", "dev") ? JSON.stringify(stored) : null),
      setItem: () => {
        throw new Error("full");
      },
    };
    const { result } = hook(storage);
    await act(async () => {
      await result.current.loadMapFile(fileOf(addEntry(emptyImportMap("b-1", "dev"), entry("b", 1002))), "b-1", "dev");
    });
    expect(result.current.saved).toBe(false);
    expect(result.current.mapFor("b-1", "dev")?.entries.map(({ key }) => key)).toEqual(["a", "b"]);
  });

  it("refuses a file over the size limit before it reads the file (review O5)", async () => {
    const storage = { getItem: () => null, setItem: () => {} };
    const { result } = hook(storage);
    const arrayBuffer = vi.fn(async () => new ArrayBuffer(0));
    let loaded: ImportMap | undefined;
    await act(async () => {
      loaded = await result.current.loadMapFile({ name: "import-map.json", size: MAP_FILE_MAX_BYTES + 1, arrayBuffer }, "b-1", "dev");
    });
    expect(loaded).toBeUndefined();
    expect(arrayBuffer).not.toHaveBeenCalled();
    expect(result.current.mapFile).toEqual({ ok: false, text: MAP_FILE_TEXT.tooLarge });
    expect(MAP_FILE_MAX_BYTES).toBe(5 * 1024 * 1024);
  });

  it("reads the insurers of the scheme of the map for a later batch (review R3)", async () => {
    const storage = { getItem: () => null, setItem: () => {} };
    const { result } = hook(storage, (url: string) => (new URL(url).pathname === "/schemes/70002" ? json(200, { schemeId: 70002, name: "Synth Home", insurers: [1007, 70001] }) : json(404, {})));
    await act(async () => {
      await result.current.readLater(70002);
    });
    expect(result.current.later).toEqual({ status: "ready", schemeId: 70002, insurers: [1007, 70001] });
  });

  it("also reads the live ratings of that scheme for a bundle with ratings, and says why it could not", async () => {
    const storage = { getItem: () => null, setItem: () => {} };
    const { result } = hook(storage, (url: string) => (new URL(url).pathname === "/schemes/70002" ? json(200, { schemeId: 70002, name: "Synth Home", insurers: [1007] }) : json(404, {})));
    await act(async () => void (await result.current.readLater(70002, true)));
    expect(result.current.later).toMatchObject({ status: "ready", insurers: [1007], ratings: { unread: expect.stringContaining("70002") } });
  });
});
