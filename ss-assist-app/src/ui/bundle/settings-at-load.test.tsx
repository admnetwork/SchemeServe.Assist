// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MANIFEST, MAPPINGS, RECORDS, RESOLVING, reviewOf, SCHEME_10A, TARGET } from "../../../test/import-plan";
import { addDoneBatch, addEntry, emptyImportMap } from "../../domain/bundle/import-map";
import type { ImportPlan } from "../../domain/bundle/import-plan";
import { encodeBatchFile } from "../../domain/bundle/manifest";
import { mappingKey } from "../../domain/bundle/mapping";
import { SETTINGS_ACCESS_TEXT, WITHOUT_SETTINGS_CODE } from "../../domain/bundle/settings-access";
import { unitKeyText, type Manifest } from "../../domain/bundle/types";
import { ImportPanel } from "./ImportPanel";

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

type Options = { manifest?: Manifest; settingsReadable?: boolean; ready?: boolean; onBuilt?: (plan: ImportPlan) => void; map?: ReturnType<typeof emptyImportMap> };

function renderPanel({ manifest = WITH_SETTINGS, settingsReadable = false, ready = false, onBuilt, map }: Options = {}) {
  render(
    <ImportPanel
      environment="dev"
      state={stateOf(manifest) as never}
      onLoad={() => {}}
      mapping={ready ? { status: "ready", mappings: MAPPINGS, target: TARGET, sources: [], notRead: [] } : { status: "idle" }}
      review={ready ? reviewOf([...RESOLVING]) : undefined}
      onMap={() => {}}
      onChoose={() => {}}
      accountId={4471}
      settingsReadable={settingsReadable}
      {...(onBuilt ? { onBuilt } : {})}
      runner={runner(map) as never}
    />,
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
    const map = addDoneBatch(
      addEntry(emptyImportMap(MANIFEST.bundleId, "dev"), { key: mappingKey("scheme", 501), idKind: "scheme", sourceId: 501, name: "Synth Home", targetId: 70002, how: "created" }),
      { file: "rules-1.json", sha256: "0" },
    );
    renderPanel({ map });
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
});
