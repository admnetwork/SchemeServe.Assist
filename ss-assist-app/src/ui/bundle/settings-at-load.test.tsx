// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MANIFEST, MAPPINGS, RECORDS, RESOLVING, reviewOf, SCHEME_10A, TARGET } from "../../../test/import-plan";
import { addDoneBatch, addEntry, emptyImportMap } from "../../domain/bundle/import-map";
import type { ImportPlan } from "../../domain/bundle/import-plan";
import { encodeBatchFile } from "../../domain/bundle/manifest";
import { mappingKey } from "../../domain/bundle/mapping";
import { SETTINGS_ACCESS_TEXT, WITHOUT_SETTINGS_CODE } from "../../domain/bundle/settings-access";
import { TARGET_SCHEME, TARGET_SCHEME_ID } from "../../../test/target-scheme";
import { unitKeyText, type Manifest } from "../../domain/bundle/types";
import { ImportPanel } from "./ImportPanel";
import { TARGET_CHOICE_TEXT } from "./TargetChoice";

// Slice 10 Task 3: the role check at load. A session outside AdmSuperUsers that loads a new-scheme bundle with scheme
// settings sees the message before "Map to", and can choose to create the scheme without its settings. Synthetic data.

afterEach(cleanup);

const WITH_SETTINGS: Manifest = { ...MANIFEST, scheme: SCHEME_10A };

function files(manifest: Manifest): Map<string, Uint8Array> {
  const byUnit = new Map(manifest.units.map((unit) => [unitKeyText(unit), unit.batch]));
  const map = new Map<string, Uint8Array>();
  for (const batch of manifest.batches) {
    map.set(batch.file, encodeBatchFile(manifest.bundleId, batch.file, RECORDS.filter(({ unit }) => byUnit.get(unitKeyText(unit)) === batch.file)));
  }
  return map;
}

function stateOf(manifest: Manifest) {
  return { status: "checked" as const, files: files(manifest), check: { problems: [], manifest }, format: undefined, readAt: "2026-12-04T10:00:00Z" };
}

function runner(map?: ReturnType<typeof emptyImportMap>) {
  return {
    state: { status: "idle" as const },
    map,
    saved: true,
    missing: [],
    mapFile: undefined,
    later: undefined,
    show: () => {},
    readLater: async () => {},
    start: async () => undefined,
    recreate: async () => undefined,
    download: () => {},
    downloadResult: () => {},
    forget: () => {},
  };
}

// A fake target chooser with the read of the existing target scheme (slice 10 Task 4).
function chooser() {
  return { search: { status: "idle" as const }, read: { status: "ready" as const, schemeId: TARGET_SCHEME_ID, target: TARGET_SCHEME }, find: async () => {}, readScheme: async () => {} };
}

type Options = { manifest?: Manifest; settingsReadable?: boolean; ready?: boolean; onBuilt?: (plan: ImportPlan) => void; map?: ReturnType<typeof emptyImportMap>; target?: ReturnType<typeof chooser> };

function panel({ manifest = WITH_SETTINGS, settingsReadable = false, ready = false, onBuilt, map, target, state = stateOf(manifest) }: Options & { state?: ReturnType<typeof stateOf> } = {}): ReactElement {
  return (
    <ImportPanel
      environment="dev"
      readOnly={false}
      state={state as never}
      onLoad={() => {}}
      mapping={ready ? { status: "ready", mappings: MAPPINGS, target: TARGET, sources: [], notRead: [] } : { status: "idle" }}
      review={ready ? reviewOf([...RESOLVING]) : undefined}
      onMap={() => {}}
      onChoose={() => {}}
      choices={new Map()}
      accountId={4471}
      settingsReadable={settingsReadable}
      {...(onBuilt ? { onBuilt } : {})}
      runner={runner(map) as never}
      {...(target ? { target } : {})}
    />
  );
}

function renderPanel(options: Options = {}) {
  return render(panel(options));
}

// A map in which an earlier run created the scheme and finished a batch with a unit of the scheme: a later batch.
function laterMap() {
  return addDoneBatch(
    addEntry(emptyImportMap(MANIFEST.bundleId, "dev"), { key: mappingKey("scheme", 501), idKind: "scheme", sourceId: 501, name: "Synth Home", targetId: 70002, how: "created" }),
    { file: "rules-1.json", sha256: "0" },
  );
}

describe("The role check at load (slice 10 Task 3)", () => {
  it("shows the message and the choice before Map to, for a session outside AdmSuperUsers and a bundle with settings", () => {
    renderPanel();
    const message = screen.getByText(SETTINGS_ACCESS_TEXT.load(3));
    const choice = screen.getByLabelText(SETTINGS_ACCESS_TEXT.choose);
    const map = screen.getByRole("button", { name: "Map to dev" });
    expect(message.compareDocumentPosition(map) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(choice.compareDocumentPosition(map) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText(SETTINGS_ACCESS_TEXT.stop)).toBeTruthy();
  });

  it("shows no message for an AdmSuperUsers session", () => {
    renderPanel({ settingsReadable: true });
    expect(screen.queryByText(SETTINGS_ACCESS_TEXT.load(3))).toBeNull();
    expect(screen.queryByLabelText(SETTINGS_ACCESS_TEXT.choose)).toBeNull();
  });

  it("shows no message for a bundle with no settings", () => {
    renderPanel({ manifest: { ...MANIFEST, scheme: { ...SCHEME_10A, settings: [] } } });
    expect(screen.queryByLabelText(SETTINGS_ACCESS_TEXT.choose)).toBeNull();
  });

  it("shows no message for a later batch, which adds to the scheme of the import map and runs no scheme step", () => {
    renderPanel({ map: laterMap() });
    expect(screen.queryByLabelText(SETTINGS_ACCESS_TEXT.choose)).toBeNull();
  });

  // The merge of Task 3 and Task 4 passes the existing mode to settingsChoiceNeeded. An import into an existing scheme
  // runs no scheme step, so it writes no setting.
  it("shows no message in existing mode, for a session outside AdmSuperUsers and a bundle with settings", () => {
    // No import map: the load is not a later batch, so only the existing mode takes the message away.
    renderPanel({ target: chooser() });
    expect(screen.getByText(SETTINGS_ACCESS_TEXT.load(3))).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: TARGET_CHOICE_TEXT.existingScheme }));
    expect(screen.queryByText(SETTINGS_ACCESS_TEXT.load(3))).toBeNull();
    expect(screen.queryByLabelText(SETTINGS_ACCESS_TEXT.choose)).toBeNull();
  });

  it("without the choice, the proposal keeps the block at import:settings-access", () => {
    const onBuilt = vi.fn();
    renderPanel({ ready: true, onBuilt });
    fireEvent.click(screen.getByRole("button", { name: "Build the proposal" }));
    const built = onBuilt.mock.calls[0][0] as ImportPlan;
    expect(built.issues.map(({ id }) => id)).toContain("import:settings-access");
  });

  it("\"Without its settings\" removes the block, sends no setting, and lists each setting as left out in the proposal", () => {
    const onBuilt = vi.fn();
    renderPanel({ ready: true, onBuilt });
    fireEvent.click(screen.getByLabelText(SETTINGS_ACCESS_TEXT.choose));
    expect(screen.getByText(SETTINGS_ACCESS_TEXT.chosen(3))).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Build the proposal" }));
    const built = onBuilt.mock.calls[0][0] as ImportPlan;
    expect(built.issues.map(({ id }) => id)).not.toContain("import:settings-access");
    expect(built.scheme.settings).toEqual([]);
    const step = within(screen.getByRole("listitem", { name: "Step 2" }));
    for (const key of ["DaysQuoteValid", "AddressLookup", "RatingVersion"]) {
      expect(step.getByText(new RegExp(`^Setting ${key} left out \\(${WITHOUT_SETTINGS_CODE}\\):`))).toBeTruthy();
    }
  });

  // Review of Task 3: the choice must not go stale. The person ticks the box, then an import map makes the load a later
  // batch. The count becomes 0, so the plan must not get the choice.
  it("drops the choice when the load becomes a later batch after the person ticked the box", () => {
    const onBuilt = vi.fn();
    const state = stateOf(WITH_SETTINGS);
    const { rerender } = render(panel({ ready: true, onBuilt, state }));
    fireEvent.click(screen.getByLabelText(SETTINGS_ACCESS_TEXT.choose));
    rerender(panel({ ready: true, onBuilt, state, map: laterMap() }));
    expect(screen.queryByLabelText(SETTINGS_ACCESS_TEXT.choose)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Build the proposal" }));
    const built = onBuilt.mock.calls[0][0] as ImportPlan;
    expect(built.scheme.leftOutSettings).toBeUndefined();
    expect(built.scheme.settings).toHaveLength(3);
  });

  // Review of Task 3: no setting value shows in the rendered panel or proposal. The values are distinct, because "30"
  // and "Synth" of SCHEME_SETTINGS_10A are also in other text, such as the name Synth Home.
  it("shows no setting value in the panel or the proposal after \"Without its settings\"", () => {
    const values = ["73916", "QvxSentinelLookup"];
    const manifest: Manifest = { ...MANIFEST, scheme: { ...SCHEME_10A, settings: [{ key: "DaysQuoteValid", value: values[0] }, { key: "AddressLookup", value: values[1] }] } };
    renderPanel({ manifest, ready: true, onBuilt: vi.fn() });
    fireEvent.click(screen.getByLabelText(SETTINGS_ACCESS_TEXT.choose));
    fireEvent.click(screen.getByRole("button", { name: "Build the proposal" }));
    expect(screen.getByRole("list", { name: "Steps" })).toBeTruthy();
    for (const value of values) expect(document.body.textContent).not.toContain(value);
  });
});
