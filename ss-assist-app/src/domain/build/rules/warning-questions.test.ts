import { describe, expect, it } from "vitest";
import { specification } from "../../../../test/property-owners-spec";
import { perfectBuild } from "../../../../test/property-owners-build";
import { rule } from "../../../../test/property-owners-set";
import { kennelRuleSet, ruleResult, test } from "../../../../test/rule-result";
import { checklistOf, kennel, q, rows } from "../../../../test/spec-kennel";
import { questionsInPlay } from "../../ingest/in-play";
import type { QuestionSet } from "../../question-set/types";
import { checksOf, newFailures } from "../spec-build";
import { compareBuild } from "../spec-compare";
import { CONDITION_REASON, controlsOf } from "../spec-conditions";
import { checkResult, type RuleResultCondition } from "./result";
import { countOnPage, answerFor, withWarnings, WARNING_REASON, type AcceptedWarning } from "./warning-questions";

// The question of each accepted warning (slice 18 Task 13). questionsInPlay follows the check of Core, so it proves when a question shows.
// All values are synthetic.

const optional = <T extends { required: boolean }>(field: T): T => ({ ...field, required: false });
const TEXTED = kennelRuleSet();
// The text of a question is not its form name, so that a reason can show which of them it uses.
const texted = <T extends { formName: string | null; text?: string | null }>(field: T): T => ({ ...field, text: field.formName === "Kennels" ? "The kennels" : `The ${field.formName}` });
const BASE: QuestionSet = { ...TEXTED, questionPages: TEXTED.questionPages.map((page) => ({ ...page, questions: page.questions.map((one) => ({ ...texted(one), columns: one.columns.map(texted) })) })) };
const SET: QuestionSet = {
  ...BASE,
  pageTriggers: [],
  questionPages: BASE.questionPages.map((page) => ({ ...page, questionTriggers: [], questions: page.questions.map((question) => ({ ...optional(question), columns: question.columns.map(optional) })) })),
};
const TEXT = "Please confirm the kennel is in good repair.";

function warning(anyOf: RuleResultCondition[][], more: Partial<AcceptedWarning> & { text?: string } = {}, set = SET): AcceptedWarning {
  const { text = TEXT, ...rest } = more;
  const checked = checkResult(ruleResult(anyOf, { kind: "warning", reason: text, authorityLevel: null }), { set, endorsements: [] });
  if (!checked.ok) throw new Error(checked.faults.map((fault) => fault.text).join(" "));
  return { id: "w1", result: checked.result, answer: "confirm", ...rest };
}
const fieldOf = (set: QuestionSet, name: string) => controlsOf(set).find((control) => control.name === name)?.field;
const shownIn = (set: QuestionSet, answers: Record<string, string>, names: readonly string[], type: "FirstPremium" | "Adjustment" = "FirstPremium") => {
  const { questions, unknown, issues } = questionsInPlay(set, answers, type);
  expect([unknown, issues]).toEqual([[], []]);
  return questions.filter(({ name }) => names.some((one) => name === one || name.startsWith(`${one}_Row#`))).map(({ name, required }) => `${name}${required ? "" : " optional"}`);
};

describe("withWarnings", () => {
  it("adds a required tick at the end of the page of the answer, with the text of the warning", () => {
    const { set, added, notAdded } = withWarnings(SET, [warning([[test("Dogs", "more-than", "5")]])]);
    expect(notAdded).toEqual([]);
    expect(added).toEqual([{ id: "w1", name: "WarningConfirmKennelGoodRepair", table: null, page: SET.questionPages[0]!.questionPageId, controlType: "CheckBox", isRequired: true }]);
    expect(set.questionPages[0]!.questions.at(-1)).toMatchObject({ formName: added[0]!.name, text: TEXT, controlType: "CheckBox", required: true });
    for (const [dogs, shows] of [["", []], ["5", []], ["6", [added[0]!.name]]] as const) expect(shownIn(set, { Dogs: dogs }, [added[0]!.name])).toEqual(shows);
  });

  it("gives a text box for details", () => {
    const { set, added } = withWarnings(SET, [warning([[test("Dogs", "more-than", "5")]], { answer: "details" })]);
    expect(fieldOf(set, added[0]!.name)).toMatchObject({ controlType: "TextArea", required: true });
  });

  it("puts a warning about a table in the table, and each row reads its own answers", () => {
    const { set, added } = withWarnings(SET, [warning([[test("Kennels_Value", "more-than", "1000000"), test("Kennels_HeatedYN", "is", "No"), test("LicenceYN", "is", "Yes")]])]);
    expect(added).toMatchObject([{ table: "Kennels", name: "Kennels_WarningConfirmKennelGoodRepair", controlType: "CheckBox" }]);
    const answers = { LicenceYN: "Yes", "Kennels_Value_Row#0": "2000000", "Kennels_HeatedYN_Row#0": "Yes", "Kennels_Value_Row#1": "2000000", "Kennels_HeatedYN_Row#1": "No", "Kennels_Value_Row#2": "5", "Kennels_HeatedYN_Row#2": "No" };
    expect(shownIn(set, answers, [added[0]!.name])).toEqual([`${added[0]!.name}_Row#1`]);
    expect(shownIn(set, { ...answers, LicenceYN: "No" }, [added[0]!.name])).toEqual([]);
  });

  it("does not show a warning on an empty year", () => {
    const { set, added } = withWarnings(SET, [warning([[test("Kennels_Built", "less-than", "1900")]])]);
    expect(shownIn(set, { "Kennels_Built_Row#0": "", "Kennels_Built_Row#1": "1850" }, [added[0]!.name])).toEqual([`${added[0]!.name}_Row#1`]);
  });

  it("uses a text box in a TableControl, because SchemeServe has no tick box there", () => {
    expect(withWarnings(SET, [warning([[test("Claims_HeatedYN", "is", "Yes")]])]).added).toMatchObject([{ table: "Claims", controlType: "TextArea" }]);
  });

  // SchemeServe prints a table as a whole, so a document cannot leave out one column by itself.
  it("keeps the question of a TableControl out of the documents, and only that one", () => {
    const { set, added } = withWarnings(SET, [warning([[test("Claims_HeatedYN", "is", "Yes")], [test("Kennels_HeatedYN", "is", "Yes")]])]);
    const excluded = set.questionPages.flatMap(({ questions }) => questions.flatMap(({ formName, columns }) => columns.filter(({ excludeOnDocuments }) => excludeOnDocuments).map((column) => `${formName}_${column.formName}`)));
    expect(added).toHaveLength(2);
    expect(excluded).toEqual(added.filter(({ table }) => table === "Claims").map(({ name }) => name));
  });

  it("gives one question for each table and one for the policy", () => {
    const { set, added } = withWarnings(SET, [warning([[test("VetYN", "is", "Yes")], [test("Kennels_HeatedYN", "is", "Yes")], [test("FenceYN", "is", "Yes")], [test("Loose_HeatedYN", "is", "Yes")]])]);
    expect(added.map(({ table }) => table)).toEqual([null, "Kennels", "Loose"]);
    const names = added.map(({ name }) => name);
    expect(new Set(names).size).toBe(3);
    expect(shownIn(set, { FenceYN: "Yes" }, names)).toEqual([names[0]]);
    expect(shownIn(set, { VetYN: "Yes" }, names)).toEqual([names[0]]);
    expect(shownIn(set, { "Kennels_HeatedYN_Row#0": "Yes" }, names)).toEqual([`${names[1]}_Row#0`]);
  });

  it("puts no question on a page that can hide, because SchemeServe would still ask for it", () => {
    const base = withPage(SET);
    const { set, added } = withWarnings(base, [warning([[test("VetYN", "is", "Yes")], [test("LateYN", "is", "Yes")]], {}, base)]);
    expect(added.map(({ page }) => page)).toEqual([SET.questionPages[0]!.questionPageId]);
    expect(shownIn(set, { LicenceYN: "Yes", LateYN: "Yes" }, [added[0]!.name])).toEqual([added[0]!.name]);
    expect(withWarnings(base, [warning([[test("LateYN", "is", "Yes")], [test("VetYN", "is", "Yes")]], {}, base)]).added).toMatchObject([{ page: added[0]!.page }]);
    expect(withWarnings(base, [warning([[test("LateYN", "is", "Yes")]], {}, base)]).notAdded).toEqual([{ id: "w1", reason: WARNING_REASON.hiddenPage }]);
  });

  it("asks on each quote type on which the answer shows", () => {
    const base = fields(SET, (field) => (field.formName === "VetYN" ? { ...field, showOnMtaQuote: false } : field));
    const { set, added, notAdded } = withWarnings(base, [warning([[test("VetYN", "is", "Yes")], [test("FenceYN", "is", "Yes")]], {}, base)]);
    expect(notAdded).toEqual([]);
    expect(added.map(({ name }) => (fieldOf(set, name) as { showOnMtaQuote: boolean }).showOnMtaQuote)).toEqual([false, true]);
    expect(shownIn(set, { VetYN: "Yes", FenceYN: "Yes" }, added.map(({ name }) => name), "Adjustment")).toEqual([added[1]!.name]);
  });

  it("builds is-not, at-most, and one of two answers", () => {
    const { set, added, notAdded } = withWarnings(SET, [
      warning([[test("Region", "is-not", "North")]], { id: "a" }),
      warning([[test("Dogs", "at-most", "5")]], { id: "b" }),
      warning([[test("Region", "is", "North", "East")]], { id: "c" }),
    ]);
    expect(notAdded).toEqual([]);
    const [a, b, c] = added.map(({ name }) => name);
    expect(shownIn(set, { Region: "East", Dogs: "" }, [a!, b!, c!])).toEqual([a, c]);
    expect(shownIn(set, { Region: "", Dogs: "5" }, [a!, b!, c!])).toEqual([b]);
  });

  it("adds nothing, and says why, for a condition that a question cannot have", () => {
    const measured = (name: string, measure: "row-count" | "total") => ({ ...test(name, "more-than", "2"), measure });
    const reasonOf = (...anyOf: RuleResultCondition[][]) => {
      const given = withWarnings(SET, [warning(anyOf)]);
      expect(given).toMatchObject({ added: [] });
      expect(given.set).toBe(SET);
      return given.notAdded[0]!.reason;
    };
    const good = [test("VetYN", "is", "Yes")];
    const unticked = [test("FireCover", "is-not", "ticked")];
    expect(reasonOf([measured("Kennels", "row-count")])).toBe(WARNING_REASON.count("The kennels"));
    // The other entry alone would lose cases, so the reason says that one part stops the whole warning.
    expect(reasonOf(good, [measured("Kennels_Value", "total")])).toBe(WARNING_REASON.part(WARNING_REASON.total("The Value")));
    expect(reasonOf(unticked)).toBe(CONDITION_REASON.fromStart);
    for (const anyOf of [[good, unticked], [unticked, good]]) expect(reasonOf(...anyOf)).toBe(WARNING_REASON.part(CONDITION_REASON.fromStart));
    expect(reasonOf([test("Region", "is-not", "North", "South", "East")])).toBe(WARNING_REASON.noOther("The Region"));
    const many = Array.from({ length: 101 }, (_, index) => String(index + 1));
    expect(reasonOf([test("Dogs", "is", ...many)])).toBe(CONDITION_REASON.tooMany(101));
  });

  it("builds a limit of 0, and a box with no tick beside a condition that needs an answer", () => {
    const { set, added, notAdded } = withWarnings(SET, [warning([[test("Dogs", "is", "0")]]), warning([[test("LicenceYN", "is", "Yes"), test("FireCover", "is-not", "ticked")]], { id: "w2" })]);
    expect(notAdded).toEqual([]);
    const names = added.map(({ name }) => name);
    expect(shownIn(set, {}, names)).toEqual([]);
    expect(shownIn(set, { Dogs: "0", LicenceYN: "Yes" }, names)).toEqual(names);
    expect(shownIn(set, { Dogs: "1", LicenceYN: "Yes", FireCover: "checked" }, names)).toEqual([]);
  });

  it("adds no second question with the text of a question that the page or the table has", () => {
    const base = fields(SET, (field) => (field.formName === "Notes" ? { ...field, text: TEXT.toUpperCase() } : field));
    expect(withWarnings(base, [warning([[test("Dogs", "more-than", "5")]], {}, base)]).notAdded).toEqual([{ id: "w1", reason: WARNING_REASON.asked(TEXT.toUpperCase()) }]);
    expect(withWarnings(base, [warning([[test("Kennels_HeatedYN", "is", "Yes")]], {}, base)]).notAdded).toEqual([]);
  });

  it("gives two warnings with one name different names, and adds no failed check", () => {
    const { set, added } = withWarnings(SET, [warning([[test("Dogs", "more-than", "5")]]), warning([[test("VetYN", "is", "No")]], { id: "w2" })]);
    expect(added.map(({ id, name }) => [id, name])).toEqual([["w1", "WarningConfirmKennelGoodRepair"], ["w2", "WarningConfirmKennelGoodRepair2"]]);
    expect(newFailures(checksOf(SET, {}), checksOf(set, {}))).toEqual([]);
  });

  it("changes only what it adds, and gives the same set back with no warning", () => {
    const before = JSON.stringify(SET);
    const { set, added } = withWarnings(SET, [warning([[test("Kennels_HeatedYN", "is", "Yes")]]), warning([[test("Dogs", "more-than", "5")]], { id: "w2" })]);
    expect(JSON.stringify(SET)).toBe(before);
    expect(withWarnings(SET, []).set).toBe(SET);
    const names = new Set(added.map(({ name }) => name));
    const left = set.questionPages.map((page) => ({
      ...page,
      questionTriggers: page.questionTriggers.filter(({ targetQuestion }) => !names.has(targetQuestion ?? "")),
      questions: page.questions.filter(({ formName }) => !names.has(formName ?? "")).map((question) => ({ ...question, columns: question.columns.filter(({ formName }) => !names.has(`${question.formName}_${formName}`)) })),
    }));
    expect({ ...set, questionPages: left }).toEqual(SET);
  });
});

// An extra page that shows only when LicenceYN is Yes.
function withPage(set: QuestionSet): QuestionSet {
  const [first, ...rest] = set.questionPages;
  const late = { ...first!, questionPageId: "PageLate", pageTitle: "Late", questions: [{ ...first!.questions.find(({ formName }) => formName === "VetYN")!, formName: "LateYN" }] };
  return { ...set, questionPages: [first!, late, ...rest], pageTriggers: [{ action: "Show", pageName: "PageLate", rules: [rule("LicenceYN", "EQUAL", "String", "Yes")] }] };
}

function fields(set: QuestionSet, change: (field: QuestionSet["questionPages"][number]["questions"][number]) => QuestionSet["questionPages"][number]["questions"][number]): QuestionSet {
  return { ...set, questionPages: set.questionPages.map((page) => ({ ...page, questions: page.questions.map(change) })) };
}

describe("answerFor", () => {
  it.each([
    ["Please confirm the kennel is in good repair.", "confirm"],
    ["Please confirm that all dogs have a licence.", "confirm"],
    ["Please check claims details are complete before submission.", "confirm"],
    ["Please review the exposure and confirm this is within authority.", "confirm"],
    ["Please check the heating arrangements.", "confirm"],
    ["At least one kennel must be selected", "confirm"],
    ["Please confirm the roof condition, age, and maintenance arrangements.", "details"],
    ["Please provide the date of the last inspection.", "details"],
    ["Give details of the claims.", "details"],
    ["Please check the alarm and describe any faults.", "details"],
    ["Why is the kennel empty?", "details"],
    ["Please confirm whether the kennel is listed.", "details"],
    ["Please confirm if there is a sprinkler system.", "details"],
    ["Please confirm who has access to the kennel.", "details"],
    ["Confirm which rooms are heated.", "details"],
    ["Please confirm the date the roof was last replaced.", "details"],
    ["Please confirm the number of dogs that are kept.", "details"],
    ["Confirm name of alarm company", "details"],
    ["Please confirm the start date is correct.", "confirm"],
    ["Confirm alarm is serviced annually", "confirm"],
    ["Please confirm the alarm is set if the kennel is empty.", "confirm"],
    ["Please confirm the documents that we need.", "details"],
    ["Please note that high value items need a safe.", "confirm"],
    ["Note: cover is subject to survey.", "confirm"],
    ["State aid rules apply to this kennel.", "confirm"],
    ["Please check the walls and state of repair.", "confirm"],
    ["State the year of the last survey.", "details"],
    ["Refer to the guide, and list all dogs.", "details"],
    ["Please identify the tenant.", "details"],
    ["Please outline the security measures.", "details"],
    ["Please obtain a survey before the start of cover.", "confirm"],
    ["Please check that the broker did provide details.", "confirm"],
  ])("%s: %s", (text, answer) => expect(answerFor(text)).toBe(answer));
});

// Section 7.3 of the test specification, on the set that a right build of it gives.
describe("the six warnings of the test specification", () => {
  const start = specification.indexOf("### 7.3");
  const wordings = specification.slice(start, specification.indexOf("\n## ", start)).split("\n").filter((line) => line.startsWith("| ")).slice(2).map((line) => line.split("|")[2]!.trim());
  const [cover, large, small] = [test("Prop_FC1", "is", "Yes"), test("Prop_FP20", "more-than", "1000000"), test("Prop_FP21", "more-than", "250000")];
  const triggers: RuleResultCondition[][][] = [
    [[cover, large, test("Prop_FP23", "is", "No")]],
    [[test("Prop_FC2", "is", "Yes"), small]],
    [[test("Prop_FP8", "more-than", "25")]],
    [[test("Prop_FP6", "less-than", "1900")]],
    [[test("FCL1", "is", "Yes")], [test("Prop_FP29", "is", "Yes")]],
    [[test("Prop_FP16", "is", "Yes")]],
  ];
  const base = perfectBuild();
  const accepted = triggers.map((anyOf, index) => warning(anyOf, { id: `w${index + 1}`, text: wordings[index]!, answer: answerFor(wordings[index]!) }, base));
  const { set, added, notAdded } = withWarnings(base, accepted);

  it("are all built, five in the property table and the one about claims in both places", () => {
    expect(wordings).toHaveLength(6);
    expect(notAdded).toEqual([]);
    expect(added.map(({ id, table, controlType }) => [id, table, controlType])).toEqual([
      ["w1", "Prop", "CheckBox"],
      ["w2", "Prop", "CheckBox"],
      ["w3", "Prop", "TextArea"],
      ["w4", "Prop", "CheckBox"],
      ["w5", null, "CheckBox"],
      ["w5", "Prop", "CheckBox"],
      ["w6", "Prop", "CheckBox"],
    ]);
    expect(added.map(({ name }) => fieldOf(set, name)?.text)).toEqual([...wordings.slice(0, 5), wordings[4], wordings[5]]);
  });

  it("show for the property that starts them, and for no other one", () => {
    const old = { FC1: "Yes", FP20: "1500000", FP23: "No", FC2: "Yes", FP21: "250001", FP8: "26", FP6: "1899", FP29: "Yes", FP16: "Yes" };
    const plain = { FC1: "Yes", FP20: "1000000", FP23: "No", FC2: "Yes", FP21: "250000", FP8: "25", FP6: "1900", FP29: "No", FP16: "No" };
    const rowOf = (answers: Record<string, string>, index: number) => Object.fromEntries(Object.entries(answers).map(([name, value]) => [`Prop_${name}_Row#${index}`, value]));
    const names = added.map(({ name }) => name);
    const inRow = added.filter(({ table }) => table !== null).map(({ name }) => `${name}_Row#1`);
    const shown = shownIn(set, { FCL1: "No", ...rowOf(plain, 0), ...rowOf(old, 1), ...rowOf({}, 2) }, names);
    expect([...shown].sort()).toEqual([...inRow].sort());
    expect(shownIn(set, { FCL1: "Yes" }, names)).toEqual([added[4]!.name]);
    expect(shownIn(set, {}, names)).toEqual([]);
  });
});

describe("what the view says about a warning", () => {
  it("has the required flag that the question has in the set", () => {
    const outside = [test("Region", "is", "North"), test("Claims_Inspected", "is-not", "ticked")];
    const flags = [[test("Claims_Roof", "is", "Thatch")], outside].map((tests) => {
      const { set, added } = withWarnings(SET, [warning([tests])]);
      expect(added.map(({ isRequired }) => isRequired)).toEqual(added.map(({ name }) => fieldOf(set, name)?.required));
      return added.map(({ table, isRequired }) => [table, isRequired]);
    });
    expect(flags).toEqual([[["Claims", true]], [["Claims", false]]]);
  });

  it("counts the questions on a page, also those in a table of the page", () => {
    const { set, added } = withWarnings(SET, [warning([[test("Claims_Roof", "is", "Thatch")]])]);
    const pageOf = set.questionPages.find(({ questions }) => questions.some(({ formName }) => formName === "Claims"))!;
    expect(set.questionPages.map(({ questionPageId }) => countOnPage(set, added, questionPageId))).toEqual(set.questionPages.map((page) => (page === pageOf ? 1 : 0)));
  });
});

describe("the compare of slice 11", () => {
  it("does not call the question of a warning invented, because the build does not get it", () => {
    const checklist = checklistOf(rows("K1 | Kennel name | Text | Yes | ", "K2 | Is it heated? | Yes/No | Yes | "));
    const build = kennel({ operations: [q("Name", "Kennel name"), q("HeatedYN", "Is it heated?", "YesNo")] });
    const faults = () => compareBuild(checklist, build).flatMap((section) => section.faults);
    expect(faults()).toEqual([]);
    const { set, added } = withWarnings(build.set, [warning([[test("HeatedYN", "is", "No")]], {}, build.set)]);
    expect(added).toHaveLength(1);
    expect(fieldOf(set, added[0]!.name)).toBeDefined();
    expect(fieldOf(build.set, added[0]!.name)).toBeUndefined();
    expect(faults()).toEqual([]);
  });
});
