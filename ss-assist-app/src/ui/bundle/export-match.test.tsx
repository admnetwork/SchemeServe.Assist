// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_BATCH_LIMITS } from "../../domain/bundle/batch";
import { DEFAULT_HISTORIC_CUT } from "../../domain/bundle/historic";
import type { ExportPlan, ExportState, PlanBatch } from "../../jobs/export/useExport";
import { EXPORT_RESULT_TEXT } from "../../jobs/export/words";
import { EXPORT_PANEL_TEXT, ExportPanel, type ExportPanelProps } from "./ExportPanel";

// Slice 19 Task 6: the export panel as in artboards E01 to E06, rows X1 to X8, P6, and P7 of design/DIFFERENCES.md.
// Synthetic data only.

afterEach(cleanup);

const batch = (file: string, change: Partial<PlanBatch> = {}): PlanBatch => ({ file, kinds: ["rules"], unitCount: 1, bytes: 500, dependsOn: [], parts: [], overLimit: false, ...change });

function plan(change: Partial<ExportPlan> = {}): ExportPlan {
  return {
    version: "saved",
    kinds: ["question-set", "ratings"],
    choices: [{ sourceId: 12, name: "Contents" }, { sourceId: 13, name: "Buildings" }],
    chosen: [],
    insurerChoices: [{ sourceId: 5, name: "Synth Insurer" }, { sourceId: 6, name: "Other Insurer" }],
    chosenInsurers: [],
    exclusions: [],
    historic: [],
    historicCut: DEFAULT_HISTORIC_CUT,
    references: { total: 0, held: 0 },
    units: 1,
    batches: 1,
    batchList: [batch("rules-1.json")],
    limits: DEFAULT_BATCH_LIMITS,
    bytes: 500,
    unmoved: 0,
    recommended: "zip",
    sources: [],
    accountLookups: [],
    picked: [],
    lookupNotes: [],
    ratings: 0,
    ratingNotes: [],
    ...change,
  };
}

const ready = (change: Partial<ExportPlan> = {}): ExportState => ({ status: "ready", plan: plan(change), building: false });

function show(first: ExportState) {
  const calls = { onRead: vi.fn(), onChoose: vi.fn(), onDownload: vi.fn() };
  const panel = (state: ExportState, props: Partial<ExportPanelProps> = {}) => <ExportPanel name="Synthetic shop" version="saved" state={state} off={false} {...calls} {...props} />;
  const { rerender } = render(panel(first));
  return { ...calls, next: (state: ExportState, props?: Partial<ExportPanelProps>) => rerender(panel(state, props)) };
}

const box = (name: string | RegExp) => screen.getByRole<HTMLInputElement>("checkbox", { name });
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const press = (name: string | RegExp) => {
  button(name).focus();
  fireEvent.click(button(name));
};
const DONE = { shape: "zip" as const, files: ["synth.zip"], summary: true };

describe("X1: each group of choices", () => {
  it("is a named group with one short note", () => {
    show(ready());
    const notes = ["Version of the question set", "Kinds", "Risk groups", "Insurers", "Batch limits", "Shape"].map((name) => {
      const group = screen.getByRole("group", { name });
      expect(group.querySelector("legend")).not.toBeNull();
      return [...group.querySelectorAll(".compare__note")].map((note) => note.textContent ?? "").filter((text) => text !== EXPORT_PANEL_TEXT.mainAlways);
    });
    // The note of Shape has the size of the bundle.
    expect(notes.slice(0, 5).flat().filter((text) => text.length > 190)).toEqual([]);
    expect(notes.map((texts) => texts.length)).toEqual([0, 1, 1, 1, 1, 1]);
  });
});

describe("X2: the plan table", () => {
  it("has a dash for a batch that depends on nothing", () => {
    show(ready());
    expect(screen.getAllByRole("cell").at(-1)?.textContent).toBe("\u2014");
  });

  it("shows and hides the other batch files, and the focus stays on the control", () => {
    show(ready({ batchList: Array.from({ length: 13 }, (_, index) => batch(`rules-${index + 1}.json`)) }));
    const more = button("Show the other 3 batch files");
    expect(more.getAttribute("aria-expanded")).toBe("false");
    press("Show the other 3 batch files");
    expect(screen.getAllByRole("row")).toHaveLength(14);
    expect(more.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(more);
    fireEvent.click(more);
    expect(screen.getAllByRole("row")).toHaveLength(11);
  });
});

describe("X3: the Read card and the Cut card after a download", () => {
  const files = ready({ exclusions: [{ kind: "lookup", sourceId: 1, name: "Synth Rates", excluded: true }], ratingNotes: ["Synthetic note."] }) as Extract<ExportState, { status: "ready" }>;
  const downloaded = { ...files, done: DONE };
  const reading = () => screen.queryByRole("radio", { name: "Saved" }) !== null;
  const cutting = () => screen.queryByRole("spinbutton", { name: "Rules in a batch" }) !== null;

  it("have no fold before the download", () => {
    show(files);
    expect(screen.queryByRole("button", { name: /^(Show|Hide) (Read|Cut)$/ })).toBeNull();
    expect([reading(), cutting()]).toEqual([true, true]);
  });

  it("fold to one line each, and the person can open each", () => {
    const { next } = show(files);
    next(downloaded);
    expect([reading(), cutting()]).toEqual([false, false]);
    expect(screen.getByText("Read complete: 1 question set. 1 warning.")).toBeTruthy();
    expect(screen.getByText("Every risk group, every insurer, 1 item cleared.")).toBeTruthy();
    const cut = button("Show Cut");
    expect(cut.getAttribute("aria-expanded")).toBe("false");
    press("Show Cut");
    expect([reading(), cutting()]).toEqual([false, true]);
    expect(cut.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(cut);
    press("Show Read");
    expect([reading(), cutting()]).toEqual([true, true]);
    press("Hide Read");
    expect(reading()).toBe(false);
  });

  it("keep an open Cut card open after a change of the cut, and fold again after the next download", () => {
    const { next } = show(files);
    next(downloaded);
    press("Show Cut");
    next({ ...files, building: true });
    expect(cutting()).toBe(true);
    next(files);
    expect(cutting()).toBe(true);
    next({ ...files, done: { ...DONE } });
    expect(cutting()).toBe(false);
  });

  it("do not fold a card that has the focus", () => {
    const { next } = show(files);
    screen.getByRole("spinbutton", { name: "Rules in a batch" }).focus();
    next(downloaded);
    expect([reading(), cutting()]).toEqual([false, true]);
  });

  it("open for a new read, and start folded when the panel opens again with a download", () => {
    const { next } = show(downloaded);
    expect([reading(), cutting()]).toEqual([false, false]);
    next({ status: "reading" });
    expect(reading()).toBe(true);
    next(files);
    expect([reading(), cutting()]).toEqual([true, true]);
  });
});

describe("X4: a failed read", () => {
  it("shows a box with a bold title and the reason, above the Read button", () => {
    const { onRead } = show({ status: "failed", reason: "Synthetic failure." });
    const message = screen.getByRole("status");
    expect(within(message).getByText(EXPORT_RESULT_TEXT.failedTitle).tagName).toBe("STRONG");
    expect(within(message).getByText("Synthetic failure.")).toBeTruthy();
    expect(message.compareDocumentPosition(button("Read")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    press("Read");
    expect(onRead).toHaveBeenCalledTimes(1);
  });
});

describe("X5: a split lookup", () => {
  it("names its part on its row, and says to load every part", () => {
    show(ready({ batchList: [1, 2].map((part) => batch(`lookups-${part}.json`, { kinds: ["lookups"], parts: [{ sourceId: 77, part, of: 2 }] })) }));
    expect(screen.getByText("Lookup 77, part 1 of 2. Load all 2 parts in the same import.")).toBeTruthy();
    expect(screen.getByText("Lookup 77, part 2 of 2.")).toBeTruthy();
    expect(screen.getByRole("row", { name: /^lookups-2\.json: 1 unit, .* Lookup 77, part 2 of 2\.$/ })).toBeTruthy();
  });
});

describe("X6: before the read", () => {
  it("says that the cut and the plan come after a read, also after a change of the kinds", () => {
    const { next } = show({ status: "idle" });
    expect(screen.getByText(EXPORT_PANEL_TEXT.pendingRead)).toBeTruthy();
    next(ready());
    expect(screen.queryByText(EXPORT_PANEL_TEXT.pendingRead)).toBeNull();
    fireEvent.click(box("Rules"));
    expect(screen.getByText(EXPORT_PANEL_TEXT.pendingRead)).toBeTruthy();
  });
});

describe("X7: a cleared item", () => {
  it("says beside its name that the manifest lists it as not held", () => {
    show(ready({ exclusions: [{ kind: "lookup", sourceId: 1, name: "Synth Rates", excluded: true }, { kind: "lookup", sourceId: 2, name: "Synth Areas", excluded: false }] }));
    const row = (name: RegExp) => box(name).closest("label")?.textContent;
    expect(row(/Synth Rates/)).toBe(`Lookup Synth Rates ${EXPORT_RESULT_TEXT.cleared}`);
    expect(row(/Synth Areas/)).toBe("Lookup Synth Areas");
  });
});

describe("X8: the messages", () => {
  it("shows the two safety notes on one line, each with an icon", () => {
    show({ status: "idle" });
    const line = screen.getByText(EXPORT_PANEL_TEXT.readOnly).closest(".export-flags");
    expect(line).toBe(screen.getByText(EXPORT_PANEL_TEXT.names).closest(".export-flags"));
    expect(line?.querySelectorAll("svg")).toHaveLength(2);
  });

  it("shows a bad limit as one line that belongs to the fields, not as a message block", () => {
    show(ready());
    fireEvent.change(screen.getByRole("spinbutton", { name: "Rules in a batch" }), { target: { value: "0" } });
    press("Apply limits");
    const line = screen.getByRole("alert");
    expect(line.textContent).toBe(EXPORT_PANEL_TEXT.badLimits);
    expect(line.className).not.toContain("banner");
    expect(screen.getByRole("spinbutton", { name: "Rules in a batch" }).getAttribute("aria-describedby")).toBe(line.id);
  });

  it("names the items that did not move in the message after a download", () => {
    show({ status: "ready", plan: plan({ unmoved: 3 }), building: false, done: DONE });
    const message = screen.getByRole("status");
    expect(message.textContent).toContain("Assist made synth.zip.");
    expect(message.textContent).toContain("3 items of the cut did not go in the bundle. The manifest and summary.md list each one with the reason.");
  });
});

describe("P6: all insurers", () => {
  it("is selected at the start, and a tick on one insurer clears it", () => {
    const { onChoose, next } = show(ready());
    expect(box("All insurers").checked).toBe(true);
    fireEvent.click(box("Other Insurer"));
    expect(onChoose).toHaveBeenLastCalledWith(expect.objectContaining({ insurers: [6] }));
    next(ready({ chosenInsurers: [6] }));
    expect([box("All insurers").checked, box("Other Insurer").checked]).toEqual([false, true]);
  });

  it("clears the single insurers in one change", () => {
    const { onChoose } = show(ready({ chosenInsurers: [5, 6] }));
    fireEvent.click(box("All insurers"));
    expect(onChoose).toHaveBeenCalledTimes(1);
    expect(onChoose).toHaveBeenCalledWith(expect.objectContaining({ insurers: [] }));
  });

  it("stays selected on a second click, with no new build", () => {
    const { onChoose } = show(ready());
    fireEvent.click(box("All insurers"));
    expect(box("All insurers").checked).toBe(true);
    expect(onChoose).not.toHaveBeenCalled();
  });
});

describe("P7: the lookups of the account", () => {
  it("are folded, with their count on the closed line", () => {
    show({ status: "ready", plan: plan({ kinds: ["question-set", "lookups", "ratings"], accountLookups: [{ id: 3311, name: "Synth Picked" }, { id: 3312, name: "Synth Other" }] }), building: false });
    fireEvent.click(box("Lookups"));
    const name = "Pick lookups of the account: 2 lookups, 0 picked";
    const fold = button(name);
    expect(fold.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("checkbox", { name: "Synth Picked" })).toBeNull();
    press(name);
    expect(fold.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(fold);
    fireEvent.click(box("Synth Picked"));
    expect(fold.textContent).toBe("Pick lookups of the account: 2 lookups, 1 picked");
  });
});
