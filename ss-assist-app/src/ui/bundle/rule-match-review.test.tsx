// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MANIFEST as PLAN_MANIFEST, MAPPINGS, OFFSET, RECORDS as PLAN_RECORDS, RESOLVING, reviewOf, TARGET } from "../../../test/import-plan";
import { TARGET_SCHEME, TARGET_SCHEME_ID } from "../../../test/target-scheme";
import { addEntry, emptyImportMap, type ImportMap } from "../../domain/bundle/import-map";
import { encodeBatchFile } from "../../domain/bundle/manifest";
import { RULE_MATCH_TEXT } from "../../domain/bundle/rule-match";
import { existingTargetEntry, type TargetScheme } from "../../domain/bundle/target-scheme";
import { unitKeyText } from "../../domain/bundle/types";
import { ImportPanel } from "./ImportPanel";
import { RULE_REVIEW_TEXT } from "./RuleMatchReview";
import type { TargetRead, TargetRuleReads } from "../../jobs/import/useTargetScheme";

// Slice 10 Task 7: the rule match in the import panel, with a fake target chooser and a fake runner. The bundle is the
// synthetic fixture of test/import-plan.ts. The target scheme has rule 90046, equal to rule 46 after the mapping, and
// rule 90050 of the same insurer. Every value is synthetic.

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const RULE_46_ON_TARGET = {
  ruleId: 90046,
  schemeId: TARGET_SCHEME_ID,
  insurerId: 7 + OFFSET,
  enabled: false,
  priority: 0,
  conditions: [],
  actions: [{ actionTypeId: 23, parameters: [{ name: "DocumentName", value: "Schedule" }] }],
};
const OTHER_ON_TARGET = { ...RULE_46_ON_TARGET, ruleId: 90050, priority: 10, actions: [{ actionTypeId: 9, parameters: [] }] };
const SCHEME: TargetScheme = { ...TARGET_SCHEME, rules: [{ id: 90046, rule: RULE_46_ON_TARGET }, { id: 90050, rule: OTHER_ON_TARGET }] };

function allFiles(): Map<string, Uint8Array> {
  const byUnit = new Map(PLAN_MANIFEST.units.map((unit) => [unitKeyText(unit), unit.batch]));
  const files = new Map<string, Uint8Array>();
  for (const batch of PLAN_MANIFEST.batches) {
    const records = PLAN_RECORDS.filter(({ unit }) => byUnit.get(unitKeyText(unit)) === batch.file);
    files.set(batch.file, encodeBatchFile(PLAN_MANIFEST.bundleId, batch.file, records));
  }
  return files;
}
const state = { status: "checked" as const, files: allFiles(), check: { problems: [], manifest: PLAN_MANIFEST }, format: undefined, readAt: "2026-12-04T10:00:00Z" };
const runner = (map: ImportMap) => ({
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
});
const MAP = addEntry(emptyImportMap(PLAN_MANIFEST.bundleId, "dev"), existingTargetEntry(PLAN_MANIFEST, { schemeId: TARGET_SCHEME_ID, name: "Synth Home Dev" }));
const READ: TargetRead = { status: "ready", schemeId: TARGET_SCHEME_ID, target: SCHEME };

const panel = (ruleReads: TargetRuleReads | undefined, readRules: (schemeId: number, ids: readonly number[], again?: boolean) => Promise<void>, onBuilt = () => {}) => (
  <ImportPanel
    environment="dev"
    readOnly={false}
    state={state as never}
    onLoad={() => {}}
    mapping={{ status: "ready", mappings: MAPPINGS, target: TARGET, sources: [], notRead: [] }}
    review={reviewOf([...RESOLVING])}
    choices={new Map(RESOLVING)}
    onMap={() => {}}
    onChoose={() => {}}
    accountId={4471}
    onBuilt={onBuilt}
    runner={runner(MAP) as never}
    target={{ search: { status: "idle" }, read: READ, find: vi.fn(async () => {}), readScheme: vi.fn(async () => {}), ruleReads, readRules }}
  />
);

const review = () => within(screen.getByRole("region", { name: RULE_REVIEW_TEXT.title }));

describe("ImportPanel: the rule match (slice 10 Task 7)", () => {
  it("reads by id only the target rule that a match names, then shows the pair and skips the equal rule", () => {
    const readRules = vi.fn(async () => {});
    const { rerender } = render(panel(undefined, readRules));
    fireEvent.click(screen.getByRole("button", { name: "Build the proposal" }));
    expect(readRules).toHaveBeenCalledWith(TARGET_SCHEME_ID, [90046]);
    expect(review().getByText(RULE_MATCH_TEXT.reread(1))).toBeTruthy();
    rerender(panel({ schemeId: TARGET_SCHEME_ID, read: new Map([[90046, RULE_46_ON_TARGET]]), reading: [], failed: [] }, readRules));
    expect(review().queryByText(RULE_MATCH_TEXT.reread(1))).toBeNull();
    const row = within(review().getByRole("listitem", { name: "Rule 46" }));
    expect(row.getByText(RULE_REVIEW_TEXT.equal(90046))).toBeTruthy();
    expect((row.getByRole("combobox", { name: RULE_REVIEW_TEXT.choice("Rule 46") }) as HTMLSelectElement).value).toBe("skip");
    expect(screen.getAllByText(new RegExp(RULE_MATCH_TEXT.equal(90046).replace(/[.()]/g, "\\$&"))).length).toBeGreaterThan(0);
  });

  it("says the proposal in the conversation only after the reads by id end", () => {
    const [readRules, onBuilt] = [vi.fn(async () => {}), vi.fn()];
    const reads = (part: Partial<TargetRuleReads>) => ({ schemeId: TARGET_SCHEME_ID, read: new Map(), reading: [], failed: [], ...part });
    const { rerender } = render(panel(undefined, readRules, onBuilt));
    fireEvent.click(screen.getByRole("button", { name: "Build the proposal" }));
    rerender(panel(reads({ reading: [90046] }), readRules, onBuilt));
    expect(onBuilt).not.toHaveBeenCalled();
    rerender(panel(reads({ read: new Map([[90046, RULE_46_ON_TARGET]]) }), readRules, onBuilt));
    expect(onBuilt).toHaveBeenCalledOnce();
  });

  it("adds an equal rule again, and sets the priority of an added rule, with the target rules near it", () => {
    render(panel({ schemeId: TARGET_SCHEME_ID, read: new Map([[90046, RULE_46_ON_TARGET]]), reading: [], failed: [] }, vi.fn(async () => {})));
    fireEvent.click(screen.getByRole("button", { name: "Build the proposal" }));
    fireEvent.change(review().getByRole("combobox", { name: RULE_REVIEW_TEXT.choice("Rule 46") }), { target: { value: "add" } });
    expect((review().getByRole("combobox", { name: RULE_REVIEW_TEXT.choice("Rule 46") }) as HTMLSelectElement).value).toBe("add");
    // Review O2: Add of an equal rule at its priority creates a second rule with the same content. The row says so.
    expect(within(review().getByRole("listitem", { name: "Rule 46" })).getByText(RULE_MATCH_TEXT.duplicate(0, 90046))).toBeTruthy();
    const row42 = within(review().getByRole("listitem", { name: "Rule 42" }));
    expect(row42.getByText(RULE_REVIEW_TEXT.near([{ id: 90046, priority: 0 }, { id: 90050, priority: 10 }]))).toBeTruthy();
    fireEvent.change(row42.getByRole("spinbutton", { name: RULE_REVIEW_TEXT.priority("Rule 42") }), { target: { value: "12" } });
    expect(screen.getByText(RULE_MATCH_TEXT.priorityNote("Rule 42", 12, 0))).toBeTruthy();
    fireEvent.change(row42.getByRole("spinbutton", { name: RULE_REVIEW_TEXT.priority("Rule 42") }), { target: { value: "1.5" } });
    expect(row42.getByRole("alert").textContent).toBe(RULE_MATCH_TEXT.badPriority(["Rule 42"]));
  });

  it("shows a failed read by id, and reads it again on request", () => {
    const readRules = vi.fn(async () => {});
    render(panel({ schemeId: TARGET_SCHEME_ID, read: new Map(), reading: [], failed: [{ id: 90046, reason: "Assist could not read rule 90046." }] }, readRules));
    fireEvent.click(screen.getByRole("button", { name: "Build the proposal" }));
    expect(review().getByText("Assist could not read rule 90046.")).toBeTruthy();
    fireEvent.click(review().getByRole("button", { name: RULE_REVIEW_TEXT.readAgain }));
    expect(readRules).toHaveBeenLastCalledWith(TARGET_SCHEME_ID, [90046], true);
  });
});
