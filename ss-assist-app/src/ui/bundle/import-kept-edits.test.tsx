// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MANIFEST, MAPPINGS, RECORDS, RESOLVING, reviewOf, TARGET } from "../../../test/import-plan";
import { NO_EDITS, PLAN_TEXT, planUnitKey, type ImportEdits } from "../../domain/bundle/import-plan";
import { encodeBatchFile } from "../../domain/bundle/manifest";
import { unitKeyText } from "../../domain/bundle/types";
import { TARGET_SCHEME, TARGET_SCHEME_ID } from "../../../test/target-scheme";
import { ImportPanel } from "./ImportPanel";
import { IMPORT_PROPOSAL_TEXT } from "./ImportProposal";
import { TARGET_CHOICE_TEXT } from "./TargetChoice";

// Slice 2a Task 13: the edits of the import proposal come back from browser storage after a reload, and each edit goes
// to storage. Synthetic data only.

afterEach(cleanup);

function files(): Map<string, Uint8Array> {
  const byUnit = new Map(MANIFEST.units.map((unit) => [unitKeyText(unit), unit.batch]));
  const map = new Map<string, Uint8Array>();
  for (const batch of MANIFEST.batches) {
    map.set(batch.file, encodeBatchFile(MANIFEST.bundleId, batch.file, RECORDS.filter(({ unit }) => byUnit.get(unitKeyText(unit)) === batch.file)));
  }
  return map;
}

function renderPanel(keptEdits: ImportEdits | undefined, onEdits: (edits: ImportEdits) => void, earlierLeftOut: readonly string[] = []) {
  const state = { status: "checked" as const, files: files(), check: { problems: [], manifest: MANIFEST }, format: undefined, readAt: "2026-12-04T10:00:00Z" };
  return render(
    <ImportPanel
      environment="dev"
      readOnly={false}
      state={state as never}
      onLoad={() => {}}
      mapping={{ status: "ready", mappings: MAPPINGS, target: TARGET, sources: [], notRead: [] }}
      review={reviewOf([...RESOLVING])}
      onMap={() => {}}
      onChoose={() => {}}
      choices={new Map(RESOLVING)}
      accountId={4471}
      settingsReadable
      {...(keptEdits ? { keptEdits } : {})}
      earlierLeftOut={earlierLeftOut}
      onEdits={onEdits}
    />,
  );
}

describe("The kept edits of an import (slice 2a Task 13)", () => {
  it("builds the proposal with the kept edits, and sends each new edit to be kept", () => {
    const onEdits = vi.fn();
    renderPanel({ ...NO_EDITS, schemeName: "Synth Kept" }, onEdits);
    fireEvent.click(screen.getByRole("button", { name: "Build the proposal" }));
    const name = screen.getByLabelText("Name of the new scheme") as HTMLInputElement;
    expect(name.value).toBe("Synth Kept");
    fireEvent.change(name, { target: { value: "Synth Kept 2" } });
    expect(onEdits).toHaveBeenLastCalledWith(expect.objectContaining({ schemeName: "Synth Kept 2" }));
  });

  it("starts with no edits when none are kept", () => {
    renderPanel(undefined, vi.fn());
    fireEvent.click(screen.getByRole("button", { name: "Build the proposal" }));
    expect((screen.getByLabelText("Name of the new scheme") as HTMLInputElement).value).toBe(MANIFEST.source.schemeName);
  });
});

// 2026-12-30: six units of an earlier session stayed left out, and the person did not know why.
describe("The units left out in an earlier session", () => {
  const EARLIER = [21, 22].map((sourceId) => planUnitKey({ kind: "endorsement", sourceId }));
  const NOW = planUnitKey({ kind: "lookup", sourceId: 3 });
  const NOTE = "2 units are left out, from your choices in an earlier session. They stay out until you put them back, also with a new import map.";
  const mapSection = () => within(screen.getByRole("region", { name: "Import map" }));
  const proposal = () => within(screen.getByRole("region", { name: /^Import proposal/ }));

  it("says so before the steps, gives the reason of each unit, and puts them all back with one button", () => {
    const onEdits = vi.fn();
    renderPanel({ ...NO_EDITS, leftOutUnits: [...EARLIER, NOW] }, onEdits, EARLIER);
    fireEvent.click(screen.getByRole("button", { name: "Build the proposal" }));
    const note = proposal().getByText(NOTE);
    expect(note.compareDocumentPosition(proposal().getByRole("list", { name: "Steps" })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // A long list starts as one line with the count and the reasons (slice 19 Task 9).
    fireEvent.click(proposal().getByRole("button", { name: "Show Units left out" }));
    const left = within(screen.getByRole("list", { name: "Units left out" }));
    expect(left.getAllByText(PLAN_TEXT.youEarlier)).toHaveLength(2);
    expect(left.getAllByText(PLAN_TEXT.you)).toHaveLength(1);

    fireEvent.click(proposal().getByRole("button", { name: "Put back the 2 units" }));
    expect(onEdits).toHaveBeenLastCalledWith(expect.objectContaining({ leftOutUnits: [NOW] }));
    expect(screen.queryByText(NOTE)).toBeNull();
    expect(screen.queryByText(PLAN_TEXT.youEarlier)).toBeNull();
  });

  it("offers it in the import map section too, also before the proposal", () => {
    const onEdits = vi.fn();
    renderPanel({ ...NO_EDITS, leftOutUnits: EARLIER }, onEdits, EARLIER);
    expect(mapSection().getByText(NOTE)).toBeTruthy();
    fireEvent.click(mapSection().getByRole("button", { name: "Put back the 2 units" }));
    expect(onEdits).toHaveBeenLastCalledWith(expect.objectContaining({ leftOutUnits: [] }));
    expect(screen.queryByText(NOTE)).toBeNull();
  });

  // Such as a unit of a batch file that is not loaded.
  it("counts only the units that the proposal lists, and keeps each other one left out", () => {
    const hidden = planUnitKey({ kind: "rule", sourceId: 987654 });
    const onEdits = vi.fn();
    renderPanel({ ...NO_EDITS, leftOutUnits: [...EARLIER, hidden] }, onEdits, [...EARLIER, hidden]);
    fireEvent.click(screen.getByRole("button", { name: "Build the proposal" }));
    expect(proposal().getByText(NOTE)).toBeTruthy();
    fireEvent.click(proposal().getByRole("button", { name: "Put back the 2 units" }));
    expect(onEdits).toHaveBeenLastCalledWith(expect.objectContaining({ leftOutUnits: [hidden] }));
    expect(screen.queryByText(/earlier session/)).toBeNull();
  });

  it("gives the text and the button for one unit", () => {
    expect(IMPORT_PROPOSAL_TEXT.earlierLeftOut(1)).toBe("1 unit is left out, from your choice in an earlier session. It stays out until you put it back, also with a new import map.");
    expect(IMPORT_PROPOSAL_TEXT.putBackEarlier(1)).toBe("Put back the unit");
  });

  it("says nothing about a unit that the person left out in this session", () => {
    renderPanel({ ...NO_EDITS, leftOutUnits: [NOW] }, vi.fn());
    fireEvent.click(screen.getByRole("button", { name: "Build the proposal" }));
    expect(screen.getByText(PLAN_TEXT.you)).toBeTruthy();
    expect(screen.queryByText(/earlier session/)).toBeNull();
  });
});

// Review N1: kept question names hold for the target scheme that the person mapped them to only.
describe("The kept question names of an import into an existing scheme (slice 2a Task 13)", () => {
  function chooser() {
    return { search: { status: "idle" as const }, read: { status: "ready" as const, schemeId: TARGET_SCHEME_ID, target: TARGET_SCHEME }, find: async () => {}, readScheme: async () => {} };
  }

  function renderExisting(keptEdits: ImportEdits, onEdits: (edits: ImportEdits) => void, earlierLeftOut: readonly string[] = []) {
    const state = { status: "checked" as const, files: files(), check: { problems: [], manifest: MANIFEST }, format: undefined, readAt: "2026-12-04T10:00:00Z" };
    render(
      <ImportPanel
        environment="dev"
        readOnly={false}
        state={state as never}
        onLoad={() => {}}
        mapping={{ status: "ready", mappings: MAPPINGS, target: TARGET, sources: [], notRead: [] }}
        review={reviewOf([...RESOLVING])}
        onMap={() => {}}
        onChoose={() => {}}
        choices={new Map(RESOLVING)}
        accountId={4471}
        settingsReadable
        keptEdits={keptEdits}
        earlierLeftOut={earlierLeftOut}
        onEdits={onEdits}
        target={chooser()}
      />,
    );
    fireEvent.click(screen.getByRole("radio", { name: TARGET_CHOICE_TEXT.existingScheme }));
  }

  it("does not count a page of an earlier session that the existing scheme leaves out itself", () => {
    const pages = MANIFEST.units.filter(({ kind }) => kind === "question-set").map(planUnitKey);
    const endorsement = planUnitKey({ kind: "endorsement", sourceId: 21 });
    expect(pages.length).toBeGreaterThan(0);
    renderExisting({ ...NO_EDITS, leftOutUnits: [...pages, endorsement] }, vi.fn(), [...pages, endorsement]);
    fireEvent.click(screen.getByRole("button", { name: "Build the proposal" }));
    expect(screen.getAllByText(IMPORT_PROPOSAL_TEXT.earlierLeftOut(1)).length).toBeGreaterThan(0);
  });

  it("drops kept question names of another target scheme", () => {
    const onEdits = vi.fn();
    renderExisting({ ...NO_EDITS, questionNames: { Roof: "Town" }, questionNamesScheme: TARGET_SCHEME_ID + 1 }, onEdits);
    expect(onEdits).toHaveBeenCalled();
    const last = onEdits.mock.lastCall?.[0] as ImportEdits;
    expect(last.questionNames).toBeUndefined();
    expect(last.questionNamesScheme).toBeUndefined();
  });

  it("keeps kept question names of the same target scheme", () => {
    const onEdits = vi.fn();
    renderExisting({ ...NO_EDITS, questionNames: { Roof: "Town" }, questionNamesScheme: TARGET_SCHEME_ID }, onEdits);
    expect(onEdits).not.toHaveBeenCalled();
  });
});
