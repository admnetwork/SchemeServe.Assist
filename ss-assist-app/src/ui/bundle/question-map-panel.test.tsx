// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { OFFSET, RECORDS, TARGET } from "../../../test/import-plan";
import { MANIFEST_47, RULE_47, TARGET_SCHEME, TARGET_SCHEME_ID } from "../../../test/target-scheme";
import { encodeBatchFile } from "../../domain/bundle/manifest";
import { buildMappings, mappingKey, reviewMappings } from "../../domain/bundle/mapping";
import { QUESTION_MAP_TEXT } from "../../domain/bundle/question-map";
import { unitKeyText } from "../../domain/bundle/types";
import { ImportPanel } from "./ImportPanel";
import { TARGET_CHOICE_TEXT } from "./TargetChoice";

// Slice 10 Task 5: the question-name review in the import panel, for an import into an existing scheme. Rule 47 tests
// Roof, which the published set of the target does not have. The published set has roof. Synthetic data.

afterEach(cleanup);

const RECORDS_47 = [...RECORDS, RULE_47];
const SCHEME = { ...TARGET_SCHEME, published: ["Town", "Zone", "roof"], saved: ["Town", "Zone", "roof"] };

function files() {
  const byUnit = new Map(MANIFEST_47.units.map((unit) => [unitKeyText(unit), unit.batch]));
  const map = new Map<string, Uint8Array>();
  for (const batch of MANIFEST_47.batches) map.set(batch.file, encodeBatchFile(MANIFEST_47.bundleId, batch.file, RECORDS_47.filter(({ unit }) => byUnit.get(unitKeyText(unit)) === batch.file)));
  return map;
}

function renderPanel() {
  const mappings = buildMappings(MANIFEST_47, RECORDS_47, TARGET);
  const choices = new Map([[mappingKey("insurer", 9), { kind: "use" as const, target: { id: 7 + OFFSET, name: "Synth Insurer" } }]]);
  const review = reviewMappings(mappings, choices, TARGET);
  const state = { status: "checked" as const, files: files(), check: { problems: [], manifest: MANIFEST_47 }, format: undefined, readAt: "2026-12-04T10:00:00Z" };
  const target = { search: { status: "idle" as const }, read: { status: "ready" as const, schemeId: TARGET_SCHEME_ID, target: SCHEME }, find: async () => {}, readScheme: async () => {} };
  render(
    <ImportPanel
      environment="dev"
      readOnly={false}
      state={state as never}
      onLoad={() => {}}
      mapping={{ status: "ready", mappings, target: TARGET, sources: [], notRead: [] }}
      review={review}
      choices={choices}
      onMap={() => {}}
      onChoose={() => {}}
      accountId={4471}
      settingsReadable
      target={target}
    />,
  );
  fireEvent.click(screen.getByRole("radio", { name: TARGET_CHOICE_TEXT.existingScheme }));
  fireEvent.click(screen.getByRole("button", { name: "Build the proposal" }));
}

describe("ImportPanel: question names into an existing scheme (slice 10 Task 5)", () => {
  it("shows the name, maps it to the question that the person picks, and the row shows the choice", () => {
    renderPanel();
    const row = () => within(screen.getByRole("listitem", { name: "Question Roof" }));
    expect(row().getByText(QUESTION_MAP_TEXT.notMapped)).toBeTruthy();
    fireEvent.change(row().getByRole("combobox", { name: QUESTION_MAP_TEXT.choose("Roof") }), { target: { value: "roof" } });
    expect(row().getByText(QUESTION_MAP_TEXT.mapped("roof"))).toBeTruthy();
    // The rules step of the proposal shows the exact change.
    expect(screen.getByText(QUESTION_MAP_TEXT.renamed("Roof", "roof", ["Rule 47"])).closest("ul")?.getAttribute("aria-label")).toMatch(/^Notes of step \d+$/);
  });

  it("leaves out the rules that test the name, and the row goes", () => {
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: QUESTION_MAP_TEXT.leaveOut("Roof") }));
    expect(screen.queryByRole("listitem", { name: "Question Roof" })).toBeNull();
  });
});
