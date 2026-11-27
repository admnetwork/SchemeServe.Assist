// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_BATCH_LIMITS } from "../../domain/bundle/batch";
import { EXPORT_PANEL_TEXT, ExportPanel, MANY_BATCHES } from "./ExportPanel";
import type { ExportPlan } from "./useExport";

// Slice 7 Task 5: the panel warns when the plan gives many batch files. Synthetic data only.

afterEach(cleanup);

function plan(batches: number): ExportPlan {
  return {
    version: "saved",
    // The panel shows the plan only for the kinds that it chose, which start as the question set.
    kinds: ["question-set"],
    choices: [],
    chosen: [],
    insurerChoices: [],
    chosenInsurers: [],
    exclusions: [],
    references: { total: 0, held: 0 },
    units: batches,
    batches,
    batchList: Array.from({ length: batches }, (_value, index) => ({
      file: `rules-${index + 1}.json`,
      kinds: ["rules"],
      unitCount: 1,
      bytes: 500,
      dependsOn: [],
      overLimit: false,
    })),
    limits: DEFAULT_BATCH_LIMITS,
    bytes: batches * 500,
    unmoved: 0,
    recommended: "zip",
    sources: [],
  };
}

function show(batches: number) {
  render(
    <ExportPanel
      name="Synthetic shop"
      version="saved"
      state={{ status: "ready", plan: plan(batches), building: false }}
      off={false}
      onRead={() => {}}
      onChoose={() => {}}
      onDownload={() => {}}
    />,
  );
}

describe("ExportPanel batch count", () => {
  it("warns when the plan gives more than the set number of batches", () => {
    show(MANY_BATCHES + 1);
    screen.getByText(`The plan gives ${MANY_BATCHES + 1} batch files. ${EXPORT_PANEL_TEXT.manyBatches}`);
  });

  it("gives no warning at the set number of batches", () => {
    show(MANY_BATCHES);
    expect(screen.queryByText(new RegExp(EXPORT_PANEL_TEXT.manyBatches.replace(/[.]/g, "\\.")))).toBeNull();
  });

  it("states the default limits in the note", () => {
    show(1);
    screen.getByText(/^Assist starts with 500 rules and 20 MB in a batch\./);
  });
});
