// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { targetIdOf } from "../../../test/review-rows";
import { keyOf, MANIFEST, MAPPINGS, OFFSET, RECORDS, RESOLVING, reviewOf, TARGET } from "../../../test/import-plan";
import { TARGET_SCHEME, TARGET_SCHEME_ID } from "../../../test/target-scheme";
import { addEntry, emptyImportMap } from "../../domain/bundle/import-map";
import { encodeBatchFile } from "../../domain/bundle/manifest";
import type { MappingChoice } from "../../domain/bundle/mapping";
import { existingTargetEntry, TARGET_TEXT, type TargetScheme } from "../../domain/bundle/target-scheme";
import { unitKeyText } from "../../domain/bundle/types";
import { mappingReply } from "../../jobs/import/words";
import { IMPORT_TEXT, ImportPanel } from "./ImportPanel";
import type { TargetRead } from "../../jobs/import/useTargetScheme";

// Slice 10 Task 6: in existing mode the mapping review maps each risk group of the bundle to a risk group of the target
// scheme that Assist read. The bundle is the synthetic fixture of test/import-plan.ts: risk group 11, Buildings.

afterEach(cleanup);

function allFiles(): Map<string, Uint8Array> {
  const byUnit = new Map(MANIFEST.units.map((unit) => [unitKeyText(unit), unit.batch]));
  const files = new Map<string, Uint8Array>();
  for (const batch of MANIFEST.batches) files.set(batch.file, encodeBatchFile(MANIFEST.bundleId, batch.file, RECORDS.filter(({ unit }) => byUnit.get(unitKeyText(unit)) === batch.file)));
  return files;
}

const state = { status: "checked" as const, files: allFiles(), check: { problems: [], manifest: MANIFEST }, format: undefined, readAt: "2026-12-04T10:00:00Z" };
const existingMap = () => addEntry(emptyImportMap(MANIFEST.bundleId, "dev"), existingTargetEntry(MANIFEST, { schemeId: TARGET_SCHEME_ID, name: "Synth Home Dev" }));
const runner = () => ({
  state: { status: "idle" as const },
  map: existingMap(),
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
});

function panel(scheme: TargetScheme, choices: [string, MappingChoice][], onChoose = vi.fn()) {
  const read: TargetRead = { status: "ready", schemeId: TARGET_SCHEME_ID, target: scheme };
  return (
    <ImportPanel
      environment="dev"
      readOnly={false}
      state={state as never}
      onLoad={() => {}}
      mapping={{ status: "ready", mappings: MAPPINGS, target: TARGET, sources: [], notRead: [] }}
      review={reviewOf(choices)}
      choices={new Map(choices)}
      onMap={() => {}}
      onChoose={onChoose}
      accountId={4471}
      runner={runner() as never}
      target={{ search: { status: "idle" }, read, find: vi.fn(async () => {}), readScheme: vi.fn(async () => {}) }}
    />
  );
}

const row = () => screen.getByRole("listitem", { name: "Risk group Buildings" });

describe("ImportPanel: risk groups of an existing scheme (slice 10 Task 6)", () => {
  it("shows the exact name match with the target id", () => {
    render(panel(TARGET_SCHEME, [...RESOLVING]));
    expect(targetIdOf(row())).toBe(String(11 + OFFSET));
    expect(within(row()).getByText("Matched")).toBeTruthy();
  });

  it("offers each risk group of the target scheme when no name matches, and takes the pick", () => {
    const onChoose = vi.fn();
    const contents: TargetScheme = { ...TARGET_SCHEME, riskGroups: [{ id: 77 + OFFSET, name: "Contents" }] };
    const { rerender } = render(panel(contents, [...RESOLVING], onChoose));
    fireEvent.click(within(row()).getByRole("radio", { name: `Use Contents (dev ${77 + OFFSET})` }));
    const key = keyOf("risk-group", 11);
    expect(onChoose).toHaveBeenCalledWith(key, { kind: "use", target: { id: 77 + OFFSET, name: "Contents" } });
    rerender(panel(contents, [...RESOLVING, [key, { kind: "use", target: { id: 77 + OFFSET, name: "Contents" } }]], onChoose));
    expect(targetIdOf(row())).toBe(String(77 + OFFSET));
    fireEvent.click(within(row()).getByRole("button", { name: "Undo" }));
    expect(onChoose).toHaveBeenLastCalledWith(key, undefined);
  });
});

// Review point 2: the line after Map to counts the first mapping, which has no risk group of a target scheme yet.
describe("The conversation line after Map to, with risk groups", () => {
  it("says that the risk-group counts change after Assist reads an existing scheme", () => {
    expect(mappingReply(reviewOf(), "dev")).toContain(IMPORT_TEXT.riskGroupCounts);
    const noGroups = reviewOf();
    const without = { ...noGroups, mappings: noGroups.mappings.filter(({ idKind }) => idKind !== "risk-group") };
    expect(mappingReply(without, "dev")).not.toContain(IMPORT_TEXT.riskGroupCounts);
  });
});

// Review point 3: the reason when a review has no risk group of the target scheme.
describe("The reason of a risk group with no read of the target scheme", () => {
  it("says that Assist has not read the risk groups", () => {
    expect(TARGET_TEXT.riskGroupNotMapped("Buildings")).toBe("Needs risk group Buildings. Assist has not read the risk groups of the target scheme. The import leaves out this unit.");
  });
});
