import { describe, expect, it } from "vitest";
import { ACTURIS_FIXTURES, loadActurisFixture, makeUnits } from "../../../test/acturis-units";
import { CHOICE_GROUPS, GROUPS, NO_CHOICES, countGroups, defaultReasons, resolveChoices, resolveRefusedRows, type BuildChoices, type ChoiceGroupId, type OptionId } from "./choices";
import { CONVENTIONS, limitsOf, reasonsOf } from "./conventions";
import type { FailedUnit, QuestionUnit } from "./units";

const dropDown = (answers: string[]) => ({ question: "Kind", type: "Drop Down" as const, answers });

function resolved(units: QuestionUnit[], choices: BuildChoices = NO_CHOICES) {
  const { byUnit, problems } = resolveChoices(units, choices);
  const short = units.map((unit) => {
    const item = byUnit.get(unit.id);
    return item?.kind === "option" ? `${item.group}:${item.option.id}:${item.from}` : item?.kind === "leave-out" ? `out:${item.reason}` : item?.kind;
  });
  return { short, problems: problems.map(({ kind, unitId, group, option }) => ({ kind, unitId, group, option })) };
}

describe("CHOICE_GROUPS", () => {
  it("has the groups, the options, and the defaults of docs/acturis-conventions.md that Tasks 10 to 12 build", () => {
    expect(CHOICE_GROUPS.map((group) => [group.id, group.defaultOption, group.options.map((option) => option.id)])).toEqual([
      ["short-drop-down", "text", ["text", "drop-down"]],
      ["currency-question", "text", ["text", "money"]],
      ["number-question", "text", ["text", "number"]],
      ["percentage-question", "text", ["text", "percentage"]],
      ["currency-column", "money", ["money", "text"]],
      ["number-column", "number", ["number", "text"]],
      ["percentage-column", "percentage", ["percentage", "text"]],
      ["multiple-answers", "check-boxes-off", ["check-boxes-off", "check-boxes-on", "text"]],
      ["long-list", "lookup", ["lookup", "text"]],
    ]);
  });

  it("names no person in a reason or a limit that the view shows", () => {
    const texts = [...CONVENTIONS].flatMap(({ id }) => [...reasonsOf([id]), ...limitsOf(id)]);
    expect(texts.length).toBeGreaterThan(5);
    for (const text of texts) expect(text).not.toMatch(/James|Nic\b|Ben\b/);
  });

  it("gives a reason for each default in plain words, also when the default of a group changes", () => {
    for (const group of GROUPS) {
      expect(defaultReasons(group).length).toBeGreaterThan(0);
      expect(defaultReasons(group).join(" ")).not.toMatch(/[a-z]-[a-z]+-[a-z]/);
    }
    const longList = GROUPS.find((group) => group.id === "long-list")!;
    expect(defaultReasons({ ...longList, defaultOption: "lookup" })[0]).toContain("A Power List can have thousands of answers.");
    expect(defaultReasons({ ...longList, defaultOption: "text" })).toEqual([expect.stringContaining("SchemeServe accepts each answer on a Text")]);
  });

  it("gives each group its reason in the conventions, and a text option that needs no answers", () => {
    const ids = new Set<string>(CONVENTIONS.map((convention) => convention.id));
    for (const group of CHOICE_GROUPS) {
      expect(group.conventions.length).toBeGreaterThan(0);
      for (const id of group.conventions) expect(ids.has(id)).toBe(true);
      expect(group.options.find((option) => option.id === "text")).toMatchObject({ controlType: "Text" });
    }
  });
});

describe("the group of a question", () => {
  it.each([
    ["a Drop Down of 100 answers", dropDown(Array.from({ length: 100 }, (_, n) => `A${n}`)), "short-drop-down:text:default"],
    ["a Drop Down of 101 answers", dropDown(Array.from({ length: 101 }, (_, n) => `A${n}`)), "long-list:lookup:default"],
    ["a Yes/No row", dropDown(["No", "Yes"]), "fixed"],
    ["a Drop Down with Yes only", dropDown(["Yes"]), "short-drop-down:text:default"],
    ["a Power List", { question: "Kind", type: "Power List" as const, answers: ["A"] }, "long-list:lookup:default"],
    ["a Currency", { question: "Sum", type: "Currency 0.dp" as const }, "currency-question:text:default"],
    ["a Number", { question: "Count", type: "Number 0.dp" as const }, "number-question:text:default"],
    ["a Percentage", { question: "Share", type: "Percentage 2.dp" as const }, "percentage-question:text:default"],
    ["Multiple Answers", { question: "Which", type: "Multiple Answers" as const, answers: ["A"] }, "multiple-answers:check-boxes-off:default"],
    ["a Text", { question: "Name" }, "fixed"],
    ["a row with no question", { question: "", type: null }, "fixed"],
  ])("finds the group of %s", (_, fields, expected) => {
    expect(resolved(makeUnits(fields)).short).toEqual([expected]);
  });

  it("puts the amounts of a repeated part in the groups for a MultiPage, and keeps its short drop-downs", () => {
    const part = ["Premises"];
    const units = makeUnits({ part, max: 5, question: "Sum", type: "Currency 0.dp" }, { part: ["Premises", "Contents"], question: "Sum", type: "Currency 0.dp" }, { part, max: 5, ...dropDown(["A"]) });
    expect(resolved(units).short).toEqual(["currency-column:money:default", "currency-column:money:default", "short-drop-down:text:default"]);
  });

  // docs/acturis-conventions.md counts 59 Drop Downs in Property Owners. One of them is the long list of 975 answers.
  // The read of the workbooks is here, and not in the test, so that it does not count for the time limit of the test.
  const propertyOwners = loadActurisFixture(ACTURIS_FIXTURES.propertyOwners).units;
  const commercialCombined = loadActurisFixture(ACTURIS_FIXTURES.commercialCombined).units;
  it("counts the questions of each group in the fixtures, as docs/acturis-conventions.md gives them", () => {
    expect(countGroups(propertyOwners)).toEqual({
      "short-drop-down": 58, "currency-question": 5, "number-question": 0, "percentage-question": 0, "multiple-answers": 11,
      "currency-column": 16, "number-column": 8, "percentage-column": 10, "long-list": 3,
    });
    expect(countGroups(commercialCombined)).toEqual({
      "short-drop-down": 48, "currency-question": 54, "number-question": 3, "percentage-question": 4, "multiple-answers": 19,
      "currency-column": 34, "number-column": 31, "percentage-column": 15, "long-list": 6,
    });
  });
});

describe("resolveRefusedRows", () => {
  const row = (number: number): FailedUnit => ({ id: `risk-capture:${number}`, sheet: "risk-capture", questionRow: number, answerRows: [], code: "answer-type", reason: "Unknown type.", part: "Money", question: "Sum", partPath: [], triggers: [] });

  it("gives a row the state not built when the person gave a reason", () => {
    expect(resolveRefusedRows([row(3), row(4)], { ...NO_CHOICES, refusedRows: { "risk-capture:4": " Not needed. " } })).toEqual({
      records: [{ unitId: "risk-capture:3", state: "failed", reason: "Unknown type." }, { unitId: "risk-capture:4", state: "not-built", reason: "Not needed." }],
      problems: [],
    });
  });

  it("keeps a row failed with an empty reason, and reports that and an unknown row", () => {
    const { records, problems } = resolveRefusedRows([row(3)], { ...NO_CHOICES, refusedRows: { "risk-capture:3": " ", "with-answers:9": "x" } });
    expect(records.map((record) => record.state)).toEqual(["failed"]);
    expect(problems.map((problem) => [problem.kind, problem.blocks, problem.message])).toEqual([
      ["no-reason", true, 'The choice not to build row 3 of the sheet "Risk capture" has no reason. Give a reason.'],
      ["unknown-row", true, 'A choice names row 9 of the sheet "Risk capture with answers", which Assist did not refuse.'],
    ]);
  });
});

describe("resolveChoices", () => {
  const units = makeUnits(dropDown(["A", "B"]), dropDown(["A", "B"]), { question: "Name" });
  const [first, , text] = units.map((unit) => unit.id);

  it("uses the choice for the question, then the choice for the group, then the default", () => {
    expect(resolved(units).short).toEqual(["short-drop-down:text:default", "short-drop-down:text:default", "fixed"]);
    expect(resolved(units, { groups: { "short-drop-down": "drop-down" }, questions: { [first]: { kind: "option", option: "text" } } })).toEqual({
      short: ["short-drop-down:text:question", "short-drop-down:drop-down:group", "fixed"],
      problems: [],
    });
  });

  it("leaves out a question of any kind with a reason", () => {
    expect(resolved(units, { groups: {}, questions: { [text]: { kind: "leave-out", reason: " Not used here. " } } })).toEqual({
      short: ["short-drop-down:text:default", "short-drop-down:text:default", "out:Not used here."],
      problems: [],
    });
  });

  it("reports a choice that it cannot use, and falls back to the choice for the group", () => {
    const groups = { "short-drop-down": "drop-down" } as const;
    const result = resolved(units, {
      groups,
      questions: {
        "risk-capture:999": { kind: "leave-out", reason: "x" },
        ["constructor"]: { kind: "option", option: "text" } as const,
        [first]: { kind: "option", option: "money" },
        "risk-capture:3": { kind: "leave-out", reason: "  " },
        [text]: { kind: "option", option: "text" },
      },
    });
    expect(result.short).toEqual(["short-drop-down:drop-down:group", "short-drop-down:drop-down:group", "fixed"]);
    expect(result.problems).toEqual([
      { kind: "unknown-unit", unitId: "risk-capture:999" },
      { kind: "unknown-unit", unitId: "constructor" },
      { kind: "option-not-allowed", unitId: first, group: "short-drop-down", option: "money" },
      { kind: "no-reason", unitId: "risk-capture:3" },
      { kind: "no-choice", unitId: text, option: "text" },
    ]);
  });

  it("reports a group that does not exist and an option that the group does not have", () => {
    const groups = { "short-drop-down": "money", other: "text", toString: "text" } as unknown as Partial<Record<ChoiceGroupId, OptionId>>;
    const result = resolved(units, { groups, questions: {} });
    expect(result.short[0]).toBe("short-drop-down:text:default");
    expect(result.problems).toEqual([
      { kind: "option-not-allowed", group: "short-drop-down", option: "money" },
      { kind: "unknown-group", group: "other" },
      { kind: "unknown-group", group: "toString" },
    ]);
  });

  it("uses Text for a question with no answers when the option needs answers, and reports it", () => {
    const empty = makeUnits(dropDown([]), { question: "Which", type: "Multiple Answers" });
    expect(resolved(empty, { groups: { "short-drop-down": "drop-down" }, questions: {} })).toEqual({
      short: ["short-drop-down:text:group", "multiple-answers:text:default"],
      problems: [
        { kind: "needs-answers", unitId: empty[0].id, group: "short-drop-down", option: "drop-down" },
        { kind: "needs-answers", unitId: empty[1].id, group: "multiple-answers", option: "check-boxes-off" },
      ],
    });
  });

  it("gives a needs-answers text that is true for a default, a choice, and a question in a repeated part", () => {
    const rows = makeUnits({ question: "Which", type: "Multiple Answers" }, { part: ["Premises"], max: 5, ...dropDown([]) });
    const { problems } = resolveChoices(rows, { groups: { "short-drop-down": "drop-down" }, questions: {} });
    expect(problems.map((problem) => problem.message)).toEqual([
      'The workbook gives no answers for the question "Which" (row 2), and the option "CheckBoxes, off for new business, adjustment, and renewal" needs answers. The build makes it a Text.',
      'The workbook gives no answers for the question "Kind" (row 3), and the option "DropDown with options" needs answers. The build makes it a Text. To accept that, choose "Text" for this question.',
    ]);
    // Nobody asked for the default, so only the second one blocks.
    expect(problems.map((problem) => problem.blocks)).toEqual([false, true]);
    const accepted = resolveChoices(rows, { groups: { "short-drop-down": "drop-down" }, questions: { [rows[1].id]: { kind: "option", option: "text" } } });
    expect(accepted.problems.map((problem) => problem.blocks)).toEqual([false]);
  });

  it("gives each problem a text that names its unit, group, or option", () => {
    const { problems } = resolveChoices(units, { groups: {}, questions: { "risk-capture:999": { kind: "option", option: "text" } } });
    expect(problems[0].message).toBe("A choice names the question risk-capture:999, which is not in the source.");
  });
});
