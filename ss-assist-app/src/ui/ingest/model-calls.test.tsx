// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { MappingRunDetails, MappingRunNotes } from "./MappingRunView";
import { callsSummary, totalTime } from "../../jobs/submission/run-words";
import type { MappingCall, MappingResult } from "../../jobs/submission/mapping-run";

// Task 9ae (Nic, 2026-11-30): the model calls fold to one summary line. The section starts open only when a unit call
// failed for good. All names and values are synthetic.

afterEach(cleanup);

const GLM = "@cf/zai-org/glm-5.3";

function unit(number: number, options: { durationMs?: number | null; failed?: boolean; retried?: boolean } = {}): MappingCall {
  const durationMs = options.durationMs === undefined ? 10_000 : options.durationMs;
  return {
    kind: "unit",
    unitId: `unit-${number}`,
    number,
    pageIds: [`Page${number}`],
    model: durationMs === null ? null : GLM,
    task: "map-submission",
    durationMs,
    failure: options.failed === true ? { kind: "unavailable", durationMs: 30_000 } : null,
    ...(options.retried === true ? { firstFailure: { kind: "unavailable" as const, durationMs: 26_030 } } : {}),
  };
}

const EXTRACT: MappingCall = { kind: "extract", model: GLM, task: "extract-facts", durationMs: 60_000, facts: 20, dropped: 0, merged: 0, drops: [], droppedFacts: [] };
const CLEF: MappingCall = { kind: "clef", key: "d1", name: "Trade", model: "@cf/clef", task: "choose-option", durationMs: 500 };

function runOf(calls: MappingCall[]): MappingResult {
  return { mapping: { facts: [], dispositions: [] }, coverage: [], clef: new Map(), clefFailed: new Set(), calls, titles: new Map() };
}

describe("callsSummary", () => {
  it("counts the calls, the retried units, the failed units, and the sum of the model time", () => {
    const run = runOf([EXTRACT, unit(1, { retried: true }), unit(2), unit(3, { failed: true, durationMs: null }), CLEF]);
    // 60 + (26.030 + 10) + 10 + 30 + 0.5 = 136.53 s.
    expect(totalTime(run.calls)).toBe(136_530);
    expect(callsSummary(run)).toBe("5 calls, 1 retried, 1 failed, 2 min 17 s of model time in all");
  });

  it("gives seconds only under one minute, and singular words", () => {
    expect(callsSummary(runOf([unit(1, { durationMs: 4_200 })]))).toBe("1 call, 0 retried, 0 failed, 4 s of model time in all");
  });
});

describe("the Model calls section", () => {
  it("starts collapsed with the summary line visible when no call failed for good", () => {
    render(<MappingRunDetails run={runOf([EXTRACT, unit(1, { retried: true }), unit(2)])} />);
    const summary = screen.getByText(/^3 calls, 1 retried, 0 failed/);
    const details = summary.closest("details")!;
    expect(details.open).toBe(false);
    expect(details.querySelector("summary")!.textContent).toBe("Model calls: 3 calls, 1 retried, 0 failed, 1 min 46 s of model time in all");
    // The content stays as it is inside the fold.
    const list = within(details).getByRole("list", { name: "Model calls", hidden: true });
    expect(within(list).getByText(/The first call failed after 26.030 s/)).toBeTruthy();
    fireEvent.click(details.querySelector("summary")!);
    expect(details.open).toBe(true);
  });

  it("starts open when a unit call failed for good", () => {
    render(<MappingRunDetails run={runOf([EXTRACT, unit(1, { failed: true, durationMs: null })])} />);
    const details = screen.getByText(/^2 calls, 0 retried, 1 failed/).closest("details")!;
    expect(details.open).toBe(true);
  });
});

// 2026-12-02: code repaired model text with broken encoding. The notes before the review say so.
describe("the note of repaired texts", () => {
  it("shows the count of the texts that Assist repaired in the model replies, and each repaired fact", () => {
    const repairedFacts = [{ before: "Sum insured: Â£250,000", after: "Sum insured: £250,000", label: "Sum insured" }];
    render(<MappingRunNotes run={runOf([{ ...EXTRACT, repairedFacts }, unit(1)])} />);
    expect(screen.getByText("Assist corrected wrong characters in 1 text in the model replies.")).toBeTruthy();
    const item = within(screen.getByRole("list", { name: "Repaired facts" })).getByRole("listitem");
    expect(item.textContent).toBe("Sum insured Quote from the model: Sum insured: Â£250,000. Repaired quote: Sum insured: £250,000");
  });

  it("shows no note when Assist repaired no text", () => {
    const { container } = render(<MappingRunNotes run={runOf([EXTRACT, unit(1)])} />);
    expect(container.textContent).toBe("");
  });
});
