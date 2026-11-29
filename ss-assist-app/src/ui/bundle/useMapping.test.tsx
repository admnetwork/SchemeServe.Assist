// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SYNTH_COLUMNS, syntheticBundle } from "../../../test/bundle";
import { deferred, fakeAccessToken, fakeFetch, json } from "../../../test/fake-fetch";
import type { ApiResult } from "../../client/api";
import { openCookieSession } from "../../client/cookie-session";
import { checkBundle } from "../../domain/bundle/check";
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
