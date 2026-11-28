// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_BATCH_LIMITS } from "../../domain/bundle/batch";
import { DEFAULT_HISTORIC_CUT, type HistoricItem } from "../../domain/bundle/historic";
import { EXPORT_PANEL_TEXT, ExportPanel, itemLabel, MANY_BATCHES } from "./ExportPanel";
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
    historic: [],
    historicCut: DEFAULT_HISTORIC_CUT,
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

describe("ExportPanel historic items", () => {
  const ITEMS: HistoricItem[] = [
    { kind: "rule", sourceId: 4003, signal: "other-insurer", name: "", leftOut: true },
    { kind: "rule", sourceId: 4006, signal: "other-insurer", name: "", leftOut: true },
    { kind: "rule", sourceId: 4001, signal: "missing-question", name: "", leftOut: false },
    { kind: "endorsement", sourceId: 2203, signal: "other-insurer-endorsement", name: "OTHER6", leftOut: true },
  ];

  function showHistoric(onChoose = vi.fn()) {
    render(
      <ExportPanel
        name="Synthetic shop"
        version="saved"
        state={{ status: "ready", plan: { ...plan(1), historic: ITEMS }, building: false }}
        off={false}
        onRead={() => {}}
        onChoose={onChoose}
        onDownload={() => {}}
      />,
    );
    return onChoose;
  }

  it("shows each group with its count, checked when the cut leaves it out", () => {
    showHistoric();
    expect((screen.getByLabelText("Leave out 2 rules under insurers that are not on the scheme") as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText("Leave out 1 rule that names a question not in the question set") as HTMLInputElement).checked).toBe(false);
    expect(screen.queryByLabelText(/disabled rule/)).toBeNull();
    screen.getByText(EXPORT_PANEL_TEXT.historicMissingQuestion);
  });

  it("holds a group when the person clears it", () => {
    const onChoose = showHistoric();
    fireEvent.click(screen.getByLabelText("Leave out 2 rules under insurers that are not on the scheme"));
    expect(onChoose).toHaveBeenCalledWith(expect.objectContaining({ historic: { leftOut: ["disabled", "other-insurer-endorsement"], kept: [] } }));
  });

  it("puts one item back", () => {
    const onChoose = showHistoric();
    fireEvent.click(screen.getByLabelText("Endorsement OTHER6"));
    expect(onChoose).toHaveBeenCalledWith(expect.objectContaining({ historic: { leftOut: DEFAULT_HISTORIC_CUT.leftOut, kept: [{ kind: "endorsement", sourceId: 2203 }] } }));
  });
});

describe("itemLabel", () => {
  it("gives a lookup its row count and the size of its rows", () => {
    expect(itemLabel({ kind: "lookup", sourceId: 3236, name: "Flood data", excluded: false, rows: 1250000, bytes: 74_448_896 })).toBe(
      "Lookup Flood data, 1250000 rows, 71.0 MB",
    );
    expect(itemLabel({ kind: "endorsement", sourceId: 2201, name: "END5", excluded: false })).toBe("Endorsement END5");
  });
});
