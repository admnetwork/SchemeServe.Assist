import { describe, expect, it } from "vitest";
import { MANIFEST, OFFSET, RECORDS } from "../../../test/import-plan";
import { existingPlan, MANIFEST_47, RULE_47, TARGET_SCHEME } from "../../../test/target-scheme";
import { validateProposal } from "../validate-proposal";
import { importProposal, planUnitKey, type ImportPlan } from "./import-plan";
import { QUESTION_MAP_TEXT } from "./question-map";

// Slice 10 Task 5: the question names in the plan of an import into an existing scheme. Rule 47 tests Town, which the
// published set of the target has, and Roof, which it does not have. Every value is synthetic.

const rule = (id: number) => planUnitKey({ kind: "rule", sourceId: id });
const ON_SCHEME = (key: (idKind: string, sourceId: number | null) => string): [string, { kind: "use"; target: { id: number; name: string } } | { kind: "create" }][] => [
  [key("insurer", 9), { kind: "use", target: { id: 7 + OFFSET, name: "Synth Insurer" } }],
  [key("lookup", 14), { kind: "create" }],
];
const BASE = { leftOutUnits: [rule(45)] };
const SCHEME = { ...TARGET_SCHEME, published: ["Town", "Zone", "roof"], saved: ["Town", "Zone", "roof", "Extra"] };

function plan47(edits: Record<string, unknown> = {}, scheme = SCHEME, body?: Record<string, unknown>): ImportPlan {
  const record = body ? { ...RULE_47, body } : RULE_47;
  return existingPlan({ manifest: MANIFEST_47, records: [...RECORDS, record], choices: ON_SCHEME, edits: { ...BASE, ...edits }, scheme });
}

function check(plan: ImportPlan, id: string) {
  return plan.checks.find((item) => item.id === id);
}

describe("buildImportPlan: question names into an existing scheme", () => {
  it("lists the unmapped name with its rule and the case variant, and blocks Confirm", () => {
    const plan = plan47();
    expect(plan.ready).toBe(false);
    expect(plan.questions?.rows).toEqual([{ name: "Roof", rules: [{ key: rule(47), label: "Rule 47" }], suggestions: ["roof"] }]);
    expect(plan.questions?.map).toEqual({});
    expect(plan.blocked.find(({ key }) => key === rule(47))?.open.map(({ name }) => name)).toEqual(["Roof"]);
  });

  it("removes the block when the person maps the name to a question of the published set", () => {
    const plan = plan47({ questionNames: { Roof: "roof" } });
    expect(plan.blocked).toEqual([]);
    expect(plan.ready).toBe(true);
    expect(plan.questions?.rows[0]).toMatchObject({ name: "Roof", target: "roof" });
    expect(plan.questions?.map).toEqual({ Roof: "roof" });
    expect(validateProposal(importProposal(plan, { manifest: MANIFEST, accountId: 4471, sources: [], notRead: [] }), { readOnly: false })).toEqual([]);
  });

  it("lists each renamed question on the rules step of the rule, for the Confirm view", () => {
    const plan = plan47({ questionNames: { Roof: "roof" } });
    const step = plan.steps.find(({ kind, batch }) => kind === "rules" && batch === "rules-2.json");
    expect(step?.notes).toEqual([QUESTION_MAP_TEXT.renamed("Roof", "roof", ["Rule 47"])]);
    expect(QUESTION_MAP_TEXT.renamed("Roof", "roof", ["Rule 47"])).toBe("Question Roof becomes roof in Rule 47.");
    // No other rules step gets the note, and an unmapped name gives none.
    expect(plan.steps.filter(({ notes }) => notes?.some((note) => note.startsWith("Question Roof")))).toHaveLength(1);
    expect(plan47().steps.flatMap(({ notes }) => notes ?? []).filter((note) => note.startsWith("Question Roof"))).toEqual([]);
  });

  it("gives no rename note for a rule that the person left out", () => {
    const plan = plan47({ questionNames: { Roof: "roof" }, leftOutUnits: [rule(45), rule(47)] });
    expect(plan.steps.flatMap(({ notes }) => notes ?? []).filter((note) => note.startsWith("Question Roof"))).toEqual([]);
  });

  it("keeps the block for a target that is not in the published set", () => {
    const plan = plan47({ questionNames: { Roof: "Extra" } });
    expect(plan.ready).toBe(false);
    expect(plan.questions?.map).toEqual({});
  });

  it("removes the block and the row when the person leaves out the rules that test the name", () => {
    const plan = plan47({ leftOutUnits: [rule(45), rule(47)] });
    expect(plan.ready).toBe(true);
    expect(plan.questions?.rows).toEqual([]);
  });

  it("warns, and does not block, for a tested name that is in the saved set and not in the published set", () => {
    const body = { insurerId: 7, conditions: [{ conditionTypeId: 4, parameters: [{ name: "QuestionName", value: "Extra" }] }], actions: [] };
    const blocked = plan47({}, SCHEME, body);
    const warning = check(blocked, "import:question-sets");
    expect(warning).toMatchObject({ level: "warn", state: "failed" });
    expect(warning?.findings[0].message).toBe(QUESTION_MAP_TEXT.setDiffers("Extra", "saved", ["Rule 47"]));
    // Mapped to a question of both sets, the warning goes. Mapped to roof, which both sets have, too.
    const mapped = plan47({ questionNames: { Extra: "roof" } }, SCHEME, body);
    expect(mapped.ready).toBe(true);
    expect(check(mapped, "import:question-sets")?.state).toBe("passed");
    // A published name that the saved set does not have gives the warning, and the plan stays ready.
    const published = plan47({ questionNames: { Roof: "roof" } }, { ...SCHEME, saved: ["Town", "Zone"] });
    expect(published.ready).toBe(true);
    expect(check(published, "import:question-sets")?.findings.map(({ message }) => message)).toEqual([QUESTION_MAP_TEXT.setDiffers("roof", "published", ["Rule 47"])]);
  });

  it("warns for a mapped source name in another text parameter, and names the parameter", () => {
    const body = { insurerId: 7, conditions: [{ conditionTypeId: 4, parameters: [{ name: "QuestionName", value: "Roof" }, { name: "Expression", value: "[Roof] > 2" }] }], actions: [] };
    const plan = plan47({ questionNames: { Roof: "roof" } }, SCHEME, body);
    expect(plan.ready).toBe(true);
    const warning = check(plan, "import:question-text");
    expect(warning).toMatchObject({ level: "warn", state: "failed" });
    expect(warning?.findings.map(({ message }) => message)).toEqual([QUESTION_MAP_TEXT.otherText("Rule 47", "Expression", "Roof")]);
  });

  it("has no question review for a new scheme", () => {
    const plan = existingPlan({ manifest: MANIFEST_47, records: [...RECORDS, RULE_47], choices: ON_SCHEME, edits: BASE, scheme: null });
    expect(plan.questions).toBeUndefined();
  });
});
