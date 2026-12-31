// @vitest-environment jsdom
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { addDoneBatch, emptyImportMap, withTotal, type ImportMap } from "../../domain/bundle/import-map";
import type { ImportRunState } from "./useImportRun";
import { useImportEnd } from "./useImportEnd";

// Slice 2a Task 13, review O3: a run that completes the import removes the kept choices. Each run counts once.
// Synthetic data only.

afterEach(cleanup);

function finished(state: "done" | "failed"): ImportRunState {
  return { status: "finished", run: { result: { steps: [{ n: 1, state }], readBack: [], sideEffects: [] }, loadAgain: false } };
}

const ONE_BATCH: ImportMap = withTotal(addDoneBatch(emptyImportMap("b-1", "dev"), { file: "a.json", sha256: "1" }), 1);

function renderEnd(state: ImportRunState, map: ImportMap | undefined, forget: () => void) {
  return renderHook(({ state, map, forget }) => useImportEnd(state, map, forget), { initialProps: { state, map, forget } });
}

describe("useImportEnd", () => {
  it("forgets the kept choices after a run that completes the import", () => {
    const forget = vi.fn();
    renderEnd(finished("done"), ONE_BATCH, forget);
    expect(forget).toHaveBeenCalledTimes(1);
  });

  it("keeps the kept choices after a run that does not complete the import", () => {
    const forget = vi.fn();
    const { rerender } = renderEnd(finished("failed"), ONE_BATCH, forget);
    rerender({ state: finished("done"), map: withTotal(emptyImportMap("b-1", "dev"), 2), forget });
    rerender({ state: { status: "running" }, map: ONE_BATCH, forget });
    expect(forget).not.toHaveBeenCalled();
  });

  it("counts each run once, also when the map or the forget changes after it", () => {
    const forget = vi.fn();
    const state = finished("done");
    const { rerender } = renderEnd(state, ONE_BATCH, forget);
    const later = vi.fn();
    rerender({ state, map: { ...ONE_BATCH }, forget: later });
    expect(forget).toHaveBeenCalledTimes(1);
    expect(later).not.toHaveBeenCalled();
    rerender({ state: finished("done"), map: ONE_BATCH, forget: later });
    expect(later).toHaveBeenCalledTimes(1);
  });
});
