import { describe, expect, it } from "vitest";
import { question } from "../../../../test/question-set-builder";
import { itemOf, specItems, specSet } from "../../../../test/rating-items";
import type { QuestionSet } from "../../question-set/types";
import type { RatingItem, RatingSpec } from "../ratings/items";
import { cellReferrals, referCells, type ReferCellsInput } from "./refer-cells";
import { bundleRules, type RuleSource } from "./record";
import { checkResult, type RuleResult, type RuleResultCondition } from "./result";

// The referral of each cell of the rating that refers (slice 12 Part B Task 26c). All values are synthetic.

const withKey = (set: QuestionSet, at: number): QuestionSet => ({ ...set, questionPages: set.questionPages.map((page) => ({ ...page, questions: page.questions.map((one) => ({ ...one, columns: one.columns.map((column, index) => ({ ...column, key: index === at })) })) })) });
const NO_KEY = withKey(specSet(), -1);
const set = withKey(specSet(), 0);
const ITEMS = specItems();
const only = (id: string, cells?: RatingItem["cells"]): RatingSpec => ({ ...ITEMS, items: [cells === undefined ? itemOf(ITEMS, id) : { ...itemOf(ITEMS, id), cells }] });
const viewsOf = (spec: RatingSpec, more: Partial<ReferCellsInput> = {}) => referCells({ read: spec, spec, set, rules: { levels: [7] }, noPrice: [], without: [], level: undefined, ...more });
const rulesOf = (views: ReturnType<typeof viewsOf>) =>
  bundleRules(cellReferrals(views), { set, authorityLevel: 0 }).map(({ rule }) => ({
    tests: rule.conditions.map(({ operator, testValue, parameters }) => [parameters.at(-1)?.value, operator.known && operator.name, testValue]),
    reason: rule.actions[0]!.parameters.find(({ name }) => name === "Reason")?.value,
  }));
const on = (question: string, test: RuleResultCondition["test"], ...answers: string[]): RuleResultCondition => ({ question, measure: "answer", test, answers });
const given = (anyOf: RuleResultCondition[][], more: Partial<RuleResult> = {}, own: Partial<RuleSource> = {}, from = set): RuleSource => {
  const checked = checkResult({ unitId: "u", kind: "refer", anyOf, reason: "r", authorityLevel: 5, endorsement: null, untested: null, untestedKinds: [], ...more }, { set: from, endorsements: [] });
  if (!checked.ok) throw new Error(JSON.stringify(checked.faults));
  return { result: checked.result, reference: "R8", ...own };
};

describe("the referral of a cell", () => {
  it("has the conditions of the cell and of its cover, the level, and the reason", () => {
    const views = viewsOf(only("contents-rate"));
    expect(views.map(({ label, state }) => [label, state])).toEqual([["Unoccupied", "refers"], ["Other", "refers"]]);
    expect(rulesOf(views)).toEqual([
      { tests: [["ContentsCover", "Equal_To", "Yes"], ["Occupancy", "Equal_To", "Unoccupied"]], reason: "Contents base rate, Unoccupied: the rating refers this case to an underwriter." },
      { tests: [["ContentsCover", "Equal_To", "Yes"], ["Occupancy", "Equal_To", "Other"]], reason: "Contents base rate, Other: the rating refers this case to an underwriter." },
    ]);
  });

  it("tests the cell only, when the table has no key that ties two conditions to one row", () => {
    const views = viewsOf(only("contents-rate"), { set: NO_KEY });
    expect(views).toMatchObject([{ state: "refers", isWider: true }, { state: "refers", isWider: true }]);
    expect(rulesOf(views).map(({ tests }) => tests)).toEqual([[["Occupancy", "Equal_To", "Unoccupied"]], [["Occupancy", "Equal_To", "Other"]]]);
  });

  it("makes one rule for two tables that refer the same cases, and each table still has its own switch", () => {
    const item = itemOf(ITEMS, "contents-rate");
    const two: RatingSpec = { ...ITEMS, items: [item, { ...item, id: "contents-rate-2", label: "Second rate" }] };
    const views = viewsOf(two);
    expect(views.map(({ state }) => state)).toEqual(["refers", "refers", "refers", "refers"]);
    expect(rulesOf(views).map(({ reason }) => reason)).toEqual(["Contents base rate, Unoccupied: the rating refers this case to an underwriter.", "Contents base rate, Other: the rating refers this case to an underwriter."]);
    const cleared = viewsOf(two, { without: [views[0]!.key] });
    expect(rulesOf(cleared)).toHaveLength(2);
    // The other table still refers the cases of the cleared cell.
    expect(cleared[0]).toMatchObject({ state: "without", stillBy: ["Second rate"] });
    expect(viewsOf(two, { without: [views[0]!.key, views[2]!.key] })[0]).not.toHaveProperty("stillBy");
    expect(viewsOf(only("contents-rate"), { without: [views[0]!.key] })[0]).not.toHaveProperty("stillBy");
    // The second table is for each property, so its rule also refers the cases of the first one.
    const wide: RatingSpec = { ...ITEMS, items: [item, { ...item, id: "each", label: "Each property", target: { kind: "policy" } }] };
    expect(rulesOf(viewsOf(wide)).map(({ tests }) => tests)).toEqual([[["Occupancy", "Equal_To", "Unoccupied"]], [["Occupancy", "Equal_To", "Other"]]]);
  });

  it("joins two bands that touch, and not two with a hole", () => {
    const band = (label: string, from: string, to?: string) => ({ label, when: [{ kind: "range" as const, from, ...(to === undefined ? {} : { to }) }], state: "refer" as const });
    const joined = rulesOf(viewsOf(only("flat-roof", [band("High", "50.01", "75"), band("Highest", "75.01")])));
    expect(joined).toEqual([{ tests: [["FlatRoof", "Greater_Than_Or_EqualTo", "50.01"]], reason: "Flat roof, High and Highest: the rating refers this case to an underwriter." }]);
    expect(rulesOf(viewsOf(only("flat-roof", [band("High", "50.01", "75"), band("Highest", "80")])))).toHaveLength(2);
  });

  it("also refers a cell with a number and a referral, and not a number of the person in place of Refer", () => {
    const read = only("listed");
    expect(viewsOf(read).map(({ label }) => label)).toEqual(["Grade II", "Grade II* or Grade I"]);
    const item = read.items[0]!;
    const typed = { ...read, items: [{ ...item, cells: item.cells.map((cell) => (cell.state === "refer" ? { label: cell.label, when: cell.when, state: "built" as const, value: "20", edited: true as const } : cell)) }] };
    expect(viewsOf(typed, { read }).map(({ label }) => label)).toEqual(["Grade II"]);
  });

  it("applies to the type of quote of the item", () => {
    const spec = only("flat-roof");
    const views = viewsOf({ ...spec, items: [{ ...spec.items[0]!, appliesTo: "renewal" }] });
    expect(bundleRules(cellReferrals(views), { set, authorityLevel: 0 }).map(({ rule }) => rule.caseRecordType)).toEqual(["Renewal"]);
  });
});

describe("a rule of the specification", () => {
  it.each([
    ["the same answer", [[on("MP_Occupancy", "is", "Unoccupied", "Other")]], "contents-rate"],
    ["a wider limit", [[on("MP_FlatRoof", "more-than", "50")]], "flat-roof"],
    ["another answer that it leaves out", [[on("MP_Occupancy", "is-not", "Let residential")]], "contents-rate"],
  ])("makes no second rule with %s", (_, anyOf, id) => {
    const views = viewsOf(only(id), { rules: { levels: [7], accepted: [given(anyOf)] } });
    expect(new Set(views.map(({ state }) => state))).toEqual(new Set(["refers-already"]));
    expect(cellReferrals(views)).toEqual([]);
  });

  it.each([
    ["a stricter limit", [[on("MP_FlatRoof", "more-than", "60")]], {}],
    ["one more condition", [[on("MP_FlatRoof", "more-than", "50"), on("MP_Listed", "is", "Grade I")]], {}],
    ["one insurer", [[on("MP_FlatRoof", "more-than", "50")]], { insurerId: 7 }],
  ])("does not count with %s", (_, anyOf, own) => {
    expect(viewsOf(only("flat-roof"), { rules: { levels: [7], accepted: [given(anyOf, {}, own)] } })).toMatchObject([{ state: "refers" }]);
  });

  describe("that covers a part of the answers of a cell", () => {
    const rates = only("buildings-rate");
    const part = [given([[on("MP_Construction", "is", "Non-standard")]], {}, { reference: "R7" })];
    const nonStandard = (more: Partial<ReferCellsInput>) => viewsOf(rates, more).filter(({ label }) => label.startsWith("Non-standard construction"));

    it("makes no second rule for that part, and one for each other answer", () => {
      const views = nonStandard({ rules: { levels: [7], accepted: part } });
      expect(views).toMatchObject([
        { label: "Non-standard construction (Non-standard)", state: "refers-already", references: ["R7"] },
        { label: "Non-standard construction (Timber frame, Flat roof and Other)", state: "refers" },
      ]);
      expect(new Set(views.map(({ key }) => key)).size).toBe(2);
      expect(rulesOf(views).map(({ tests }) => tests.at(-1)![2])).toEqual(["Timber frame", "Flat roof", "Other"]);
    });

    it("does not come back when the person left it out, and the other answers keep their rules", () => {
      const rules = { levels: [7], leftOut: part };
      const views = nonStandard({ rules });
      expect(views).toMatchObject([{ state: "no-rule", reason: expect.stringContaining("You left out the rule") }, { state: "refers" }]);
      expect(nonStandard({ rules, without: [views[0]!.key] })).toMatchObject([{ state: "without" }, { state: "refers" }]);
    });

    it("keeps one row when all the answers have the same state", () => {
      expect(nonStandard({ rules: { levels: [7] } })).toMatchObject([{ label: "Non-standard construction", state: "refers" }]);
    });
  });

  it("still refers a cell that the person gave a price, and nothing else does", () => {
    const read = only("flat-roof");
    const item = read.items[0]!;
    const spec = { ...read, items: [{ ...item, cells: item.cells.map((cell) => (cell.state === "refer" ? { label: cell.label, when: cell.when, state: "built" as const, value: "20", edited: true as const } : cell)) }] };
    const accepted = [given([[on("MP_FlatRoof", "more-than", "50")]])];
    expect(viewsOf(spec, { read, rules: { levels: [7], accepted } })).toMatchObject([{ state: "refers-already", isPriced: true, references: ["R8"], cell: 1 }]);
    expect(viewsOf(spec, { read, rules: { levels: [7], leftOut: accepted } })).toEqual([]);
    expect(viewsOf(spec, { read })).toEqual([]);
  });

  it("does not come back when the person left it out", () => {
    const rules = { levels: [7], leftOut: [given([[on("MP_FlatRoof", "more-than", "50")]])] };
    const views = viewsOf(only("flat-roof"), { rules });
    expect(views).toMatchObject([{ state: "no-rule", reason: expect.stringContaining("You left out the rule") }]);
    expect(viewsOf(only("flat-roof"), { rules, without: [views[0]!.key] })).toMatchObject([{ state: "without" }]);
  });
});

it("gives no rule with the import with no rules, and asks for a level", () => {
  expect(viewsOf(only("flat-roof"), { rules: { withoutRules: true, levels: [7] } })).toMatchObject([{ state: "no-rule" }]);
  expect(viewsOf(only("flat-roof"), { rules: undefined })).toMatchObject([{ state: "needs-level" }]);
  expect(viewsOf(only("flat-roof"), { rules: undefined, level: 4 })).toMatchObject([{ state: "refers", level: 4 }]);
});

it("leaves the cells of a cover to the decision about the cover", () => {
  const noPrice = [{ cover: "Contents", chosenBy: [], state: "without" as const }];
  expect(viewsOf(only("contents-rate"), { noPrice })).toEqual([]);
  expect(viewsOf(only("contents-rate"), { noPrice: [{ cover: "Contents", chosenBy: [], state: "no-rule", reason: "" }] })).toHaveLength(2);
});

describe("a cell that refers for a number of rows", () => {
  const counted: QuestionSet = { ...set, questionPages: set.questionPages.map((page, index) => (index === 0 ? { ...page, questions: [...page.questions, { ...question("Breaks", "TableControl"), text: "Each break in the last 3 years" }] } : page)) };
  const band = (label: string, from: string, to?: string): RatingItem["cells"][number] => ({ label, when: [{ kind: "range", from, ...(to === undefined ? {} : { to }) }], state: "refer" });
  const spec = (...cells: RatingItem["cells"]): RatingSpec => ({ ...ITEMS, items: [{ ...itemOf(ITEMS, "contents-rate"), id: "breaks", label: "Breaks", basis: "loading", target: { kind: "policy" }, factors: [{ question: "Breaks_RowCount", kind: "range" }], cells }] });
  const rows = (test: RuleResultCondition["test"], count: string): RuleResultCondition => ({ question: "Breaks", measure: "row-count", test, answers: [count] });
  const views = (cells: RatingItem["cells"], more: Partial<ReferCellsInput> = {}) => viewsOf(spec(...cells), { set: counted, ...more });

  it("gets a rule that counts the rows of the table", () => {
    const own = views([band("Three or more", "3")]);
    expect(own).toMatchObject([{ state: "refers", level: 7 }]);
    expect(cellReferrals(own).map(({ result }) => result.rules)).toEqual([[[expect.objectContaining({ measure: "row-count", question: "Breaks", column: null, operator: "Greater_Than_Or_EqualTo", testValue: "3" })]]]);
    const [rule] = bundleRules(cellReferrals(own), { set: counted, authorityLevel: 0 });
    expect(rule!.rule.conditions[0]!.parameters.at(-1)).toMatchObject({ name: "QuestionName", value: "Breaks" });
  });

  it("gets one rule for two bands that touch", () => {
    expect(rulesOf(views([band("Three", "3", "3"), band("Four or more", "4")]))).toHaveLength(1);
  });

  it.each([["at-least", "3"], ["more-than", "2"]] as const)("gets no second rule when a rule of the specification has %s %s", (test, count) => {
    const own = views([band("Three or more", "3")], { rules: { levels: [7], accepted: [given([[rows(test, count)]], {}, {}, counted)] } });
    expect(own).toMatchObject([{ state: "refers-already", references: ["R8"] }]);
    expect(cellReferrals(own)).toEqual([]);
  });

  it("keeps its rule when the rule of the specification starts at a higher number", () => {
    expect(views([band("Three or more", "3")], { rules: { levels: [7], accepted: [given([[rows("at-least", "5")]], {}, {}, counted)] } })).toMatchObject([{ state: "refers" }]);
  });
});
