// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MANIFEST, MAPPINGS, RECORDS, RESOLVING, reviewOf, TARGET } from "../../../test/import-plan";
import { NO_EDITS, type ImportEdits } from "../../domain/bundle/import-plan";
import { encodeBatchFile } from "../../domain/bundle/manifest";
import { unitKeyText } from "../../domain/bundle/types";
import { TARGET_SCHEME, TARGET_SCHEME_ID } from "../../../test/target-scheme";
import { ImportPanel } from "./ImportPanel";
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

function renderPanel(keptEdits: ImportEdits | undefined, onEdits: (edits: ImportEdits) => void) {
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

// Review N1: kept question names hold for the target scheme that the person mapped them to only.
describe("The kept question names of an import into an existing scheme (slice 2a Task 13)", () => {
  function chooser() {
    return { search: { status: "idle" as const }, read: { status: "ready" as const, schemeId: TARGET_SCHEME_ID, target: TARGET_SCHEME }, find: async () => {}, readScheme: async () => {} };
  }

  function renderExisting(keptEdits: ImportEdits, onEdits: (edits: ImportEdits) => void) {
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
        onEdits={onEdits}
        target={chooser()}
      />,
    );
    fireEvent.click(screen.getByRole("radio", { name: TARGET_CHOICE_TEXT.existingScheme }));
  }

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
