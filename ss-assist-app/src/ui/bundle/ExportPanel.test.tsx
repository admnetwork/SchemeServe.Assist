// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_BATCH_LIMITS } from "../../domain/bundle/batch";
import { DEFAULT_HISTORIC_CUT, type HistoricItem } from "../../domain/bundle/historic";
import { EXPORT_PANEL_TEXT, ExportPanel, FIRST_BATCHES, historicOrder, itemLabel, MANY_BATCHES, uniqueLabels } from "./ExportPanel";
import type { ExportState } from "./useExport";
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

describe("ExportPanel while the plan builds", () => {
  it("keeps the Read complete line, so that the cut boxes under it do not move", () => {
    render(
      <ExportPanel
        name="Synthetic shop"
        version="saved"
        state={{ status: "ready", plan: plan(1), building: true }}
        off={false}
        onRead={() => {}}
        onChoose={() => {}}
        onDownload={() => {}}
      />,
    );
    expect(screen.getByText(/^Read complete/)).toBeTruthy();
  });

  it("keeps a lookup box open, so that a second click is not lost", () => {
    const onChoose = vi.fn();
    const lookup = { kind: "lookup" as const, sourceId: 3236, name: "Flood data", excluded: false, rows: 10, bytes: 400 };
    render(
      <ExportPanel
        name="Synthetic shop"
        version="saved"
        state={{ status: "ready", plan: { ...plan(1), exclusions: [lookup] }, building: true }}
        off={false}
        onRead={() => {}}
        onChoose={onChoose}
        onDownload={() => {}}
      />,
    );
    const box = screen.getByLabelText(/Lookup Flood data/);
    expect((box as HTMLInputElement).disabled).toBe(false);
    fireEvent.click(box);
    expect(onChoose).toHaveBeenCalledWith(expect.objectContaining({ excluded: [{ kind: "lookup", sourceId: 3236 }] }));
  });
});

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
    { kind: "endorsement", sourceId: 2203, signal: "other-insurer-endorsement", name: "OTHER6", insurer: "insurer 6", leftOut: true },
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
    fireEvent.click(screen.getByLabelText("Endorsement OTHER6, insurer 6"));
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

  it("gives an endorsement its insurer", () => {
    expect(itemLabel({ kind: "endorsement", sourceId: 2201, name: "END5", insurer: "Synth Insurer", excluded: false })).toBe("Endorsement END5, Synth Insurer");
  });
});

describe("uniqueLabels", () => {
  it("adds the id only to labels that two items share", () => {
    const items = [
      { kind: "endorsement" as const, sourceId: 1, name: "END5", insurer: "Synth Insurer", excluded: false },
      { kind: "endorsement" as const, sourceId: 2, name: "END5", insurer: "Synth Insurer", excluded: false },
      { kind: "endorsement" as const, sourceId: 3, name: "END5", insurer: "Other Insurer", excluded: false },
    ];
    expect([...uniqueLabels(items, itemLabel).values()]).toEqual([
      "Endorsement END5, Synth Insurer, id 1",
      "Endorsement END5, Synth Insurer, id 2",
      "Endorsement END5, Other Insurer",
    ]);
  });
});

describe("historicOrder", () => {
  it("puts rules in order of id, not of read", () => {
    const rule = (sourceId: number): HistoricItem => ({ kind: "rule", sourceId, signal: "other-insurer", name: "", leftOut: true });
    expect(historicOrder([rule(183891), rule(212716), rule(17603), rule(183892)]).map((item) => item.sourceId)).toEqual([17603, 183891, 183892, 212716]);
  });
});

describe("ExportPanel cards", () => {
  function showState(state: ExportState) {
    render(<ExportPanel name="Synthetic shop" version="saved" state={state} off={false} onRead={() => {}} onChoose={() => {}} onDownload={() => {}} />);
  }

  it("shows the count, the percent, and the wait during the read, and says when the cut shows", () => {
    showState({ status: "reading", progress: "Assist read 412 of 1063 rules.", count: { done: 412, total: 1063 }, wait: "Synthetic wait text." });
    screen.getByRole("status");
    screen.getByText("Assist read 412 of 1063 rules.");
    screen.getByText("38%");
    screen.getByText("Synthetic wait text.");
    screen.getByText(EXPORT_PANEL_TEXT.pending);
    screen.getByText(EXPORT_PANEL_TEXT.readOff);
    expect(screen.queryByRole("heading", { name: /^Cut/ })).toBeNull();
  });

  it("shows the read, cut, and bundle cards for a plan, with the first batches and a control for the rest", () => {
    showState({
      status: "ready",
      plan: { ...plan(FIRST_BATCHES + 3), sources: [{ id: "export-rules", name: "Rules", environment: "labs", path: "/rules", readAt: "2026-11-28T10:00:00Z", size: { rules: 12 } }] },
      building: false,
    });
    screen.getByRole("heading", { name: "Read" });
    screen.getByRole("heading", { name: "Cut what goes in the bundle" });
    screen.getByRole("heading", { name: "Bundle the files Assist gives" });
    screen.getByText("Read complete: 12 rules, 1 question set.");
    const table = screen.getByRole("table", { name: EXPORT_PANEL_TEXT.batches });
    // The header row and the first batches.
    expect(table.querySelectorAll("tbody tr")).toHaveLength(FIRST_BATCHES);
    fireEvent.click(screen.getByRole("button", { name: "Show the other 3 batch files" }));
    expect(table.querySelectorAll("tbody tr")).toHaveLength(FIRST_BATCHES + 3);
  });

  it("shows a failed read in the read card", () => {
    showState({ status: "failed", reason: "Synthetic failure." });
    expect(screen.getByRole("status").textContent).toBe("Synthetic failure.");
  });
});
