import { describe, expect, it } from "vitest";
import { ACTURIS_FIXTURES, baseSet, loadActurisFixture, makeUnits, type UnitFields } from "../../../test/acturis-units";
import { question } from "../../../test/question-set-builder";
import { buildNameIndex } from "../question-set/names";
import { buildFromUnits, type ActurisBuild } from "./acturis-build";
import { NO_CHOICES, type BuildChoices, type MultiPageChoice } from "./choices";

// The settings of a MultiPage that the person can change: the key question, the link text, and the system id
// (slice 11 Task 25).

function build(rows: UnitFields[], choices: BuildChoices = NO_CHOICES, base = baseSet()) {
  return buildFromUnits({ units: makeUnits(...rows), base, choices });
}

const id = (row: number) => `risk-capture:${row}`;
const settings = (multiPages: Record<string, MultiPageChoice>, more: Partial<BuildChoices> = {}): BuildChoices => ({ ...NO_CHOICES, ...more, multiPages });
const tables = ({ set }: ActurisBuild) => set.questionPages.flatMap((page) => page.questions.filter((item) => item.controlType === "MultiPage"));
const keysOf = (built: ActurisBuild) => tables(built).map((table) => table.columns.filter((column) => column.key === true).map((column) => column.formName));

const PREMISES: UnitFields = { part: ["Premises"], max: 5 };
const ROWS: UnitFields[] = [
  { question: "Trade" },
  { ...PREMISES, question: "Home", type: "Address" },
  { ...PREMISES, question: "Name" },
  { ...PREMISES, question: "Facts", type: "Multiple Answers", answers: ["None", "Listed"] },
  { part: ["Premises", "Item"], max: 3, question: "Kind" },
  { part: ["Staff"], max: 4, question: "Role" },
];

describe("the key question that the person chooses", () => {
  it("replaces the suggestion, and the MultiPage has one key question", () => {
    const built = build(ROWS, settings({ [id(3)]: { keyQuestion: { unitId: id(4) } } }));
    expect(built.problems).toEqual([]);
    expect(keysOf(built)).toEqual([["PremisesName"], ["StaffRole"]]);
    expect(built.parts[0].keyQuestion).toEqual({
      value: { unitId: id(4), formName: "PremisesName", text: "Name" },
      from: "person",
      suggestion: { unitId: id(3), formName: "PremisesHome", text: "Home" },
    });
    expect(built.parts[1].keyQuestion?.from).toBe("suggestion");
  });

  it("can be a CheckBox that is on", () => {
    const chosen = settings({ [id(3)]: { keyQuestion: { unitId: id(5), answer: "Listed" } } }, { groups: { "multiple-answers": "check-boxes-on" } });
    expect(keysOf(build(ROWS, chosen))[0]).toEqual(["PremisesFactsListed"]);
  });

  it.each([
    ["a question that is not in the MultiPage", { unitId: id(2) }, "key-not-found"],
    ["a question of another MultiPage", { unitId: id(7) }, "key-not-found"],
    ["an answer that the question does not have", { unitId: id(5), answer: "Other" }, "key-not-found"],
    ["a CheckBox that is off", { unitId: id(5), answer: "None" }, "key-not-allowed"],
    ["a column of a nested repeat", { unitId: id(6), instance: 1 }, "key-not-allowed"],
  ])("is not %s, and the build reports that", (_, keyQuestion, kind) => {
    const built = build(ROWS, settings({ [id(3)]: { keyQuestion } }));
    expect(built.problems).toMatchObject([{ kind, partId: id(3), blocks: true }]);
    expect(built.problems[0].message).toContain('The build uses the suggestion "Home".');
    expect(keysOf(built)[0]).toEqual(["PremisesHome"]);
    expect(built.parts[0].keyQuestion?.from).toBe("suggestion");
  });

  it("goes back to the suggestion with a report when a later choice removes the question or its answer", () => {
    const out = { questions: { [id(4)]: { kind: "leave-out" as const, reason: "Not used." } } };
    const removed = build(ROWS, settings({ [id(3)]: { keyQuestion: { unitId: id(4) } } }, out));
    expect(removed.problems.map((problem) => [problem.kind, problem.blocks])).toEqual([["key-not-found", true]]);
    expect(keysOf(removed)[0]).toEqual(["PremisesHome"]);
    const asText = build(ROWS, settings({ [id(3)]: { keyQuestion: { unitId: id(5), answer: "Listed" } } }, { groups: { "multiple-answers": "text" } }));
    expect(asText.problems.map((problem) => problem.kind)).toEqual(["key-not-found"]);
    expect(keysOf(asText)[0]).toEqual(["PremisesHome"]);
  });

  it("offers each column that can identify a row, and no other", () => {
    expect(build(ROWS).parts[0].keyOptions.map((option) => option.formName)).toEqual(["PremisesHome", "PremisesName"]);
    const on = build(ROWS, { groups: { "multiple-answers": "check-boxes-on" }, questions: {} });
    expect(on.parts[0].keyOptions).toContainEqual({ unitId: id(5), answer: "None", formName: "PremisesFactsNone", text: "None" });
  });

  it("is no problem while the MultiPage has no column", () => {
    const out = { [id(7)]: { kind: "leave-out" as const, reason: "Not used." } };
    const built = build(ROWS, settings({ [id(7)]: { keyQuestion: { unitId: id(7) } } }, { questions: out }));
    expect(built.problems).toEqual([]);
    expect(built.parts[1]).toMatchObject({ built: false, keyQuestion: null, keyOptions: [] });
  });
});

describe("the link text that the person gives", () => {
  it("replaces the suggestion, without the spaces around it", () => {
    const built = build(ROWS, settings({ [id(3)]: { linkText: " Add premises " } }));
    expect(tables(built).map((table) => table.linkText)).toEqual(["Add premises", "Add another Staff"]);
    expect(built.parts[0].linkText).toEqual({ value: "Add premises", from: "person", suggestion: "Add another Premises" });
  });

  it("cannot be empty", () => {
    const built = build(ROWS, settings({ [id(3)]: { linkText: "  " } }));
    expect(built.problems).toMatchObject([{ kind: "link-text-not-allowed", partId: id(3), blocks: true }]);
    expect(tables(built)[0].linkText).toBe("Add another Premises");
  });
});

describe("the system id that the person gives", () => {
  const withId = (systemId: string, rows = ROWS, base = baseSet()) => build(rows, settings({ [id(3)]: { systemId } }), base);

  it("replaces the suggestion, and changes no other name", () => {
    const [before, after] = [build(ROWS), withId(" MP ")];
    expect(after.problems).toEqual([]);
    expect(tables(after).map((table) => table.formName)).toEqual(["MP", "Staff"]);
    expect(after.parts[0].systemId).toEqual({ value: "MP", from: "person", suggestion: "Premises" });
    expect(after.items.map((item) => item.formName)).toEqual(before.items.map((item) => item.formName));
    expect(new Set(after.items.filter((item) => item.pageId === after.parts[0].pageId).map((item) => item.multiPage))).toEqual(new Set(["MP"]));
  });

  it("can differ from the suggestion only in case", () => {
    expect(withId("premises").parts[0].systemId).toMatchObject({ value: "premises", from: "person" });
  });

  const composite = baseSet();
  composite.questionPages[0].questions.push(question("MP_PremisesHome_Postcode"));
  const column = baseSet();
  column.questionPages[0].questions.push(question("mp_ItemKind3"));
  const rowCount = baseSet();
  rowCount.questionPages[0].questions.push(question("MP_RowCount"));
  it.each([
    ["is empty", "  ", "cannot be empty", baseSet()],
    ["has a space", "My id", "only letters, digits, underscores, and parentheses", baseSet()],
    ["is too long", "A".repeat(81), "up to 80 characters", baseSet()],
    ["is reserved, in another case", "policyreference", 'keeps the name "policyreference"', baseSet()],
    ["is the name of a question, in another case", "SYNTHPRODUCTTRADE", 'already has the name "SYNTHPRODUCTTRADE"', baseSet()],
    ["is the own name of a column", "PremisesName", 'already has the name "PremisesName"', baseSet()],
    ["is the name of another MultiPage", "Staff", 'already has the name "Staff"', baseSet()],
    ["is a name of the reference scheme", "SynthReferenceNumber", 'already has the name "SynthReferenceNumber"', baseSet()],
    ["gives a composite name that is in use", "MP", 'already has the name "MP_PremisesHome_Postcode"', composite],
    ["gives a column name that is in use", "MP", 'already has the name "MP_ItemKind3"', column],
    ["gives the name of a row count that is in use", "MP", 'already has the name "MP_RowCount"', rowCount],
  ])("is not used when it %s, and the build reports that", (_, systemId, text, base) => {
    const built = withId(systemId, ROWS, base);
    expect(built.problems).toMatchObject([{ kind: "system-id-not-allowed", partId: id(3), blocks: true }]);
    expect(built.problems[0].message).toContain(text);
    expect(built.parts[0].systemId).toMatchObject({ from: "suggestion", value: built.parts[0].systemId.suggestion });
    expect(tables(built)[0].formName).toBe("Premises");
  });

  it("is not used when it makes a reserved column name", () => {
    const rows: UnitFields[] = [{ question: "Trade" }, { part: ["Bank"], max: 3, question: "Account name" }];
    const built = build(rows, settings({ [id(3)]: { systemId: "DD" } }));
    expect(built.problems.map((problem) => problem.message)).toEqual(['The build cannot use the system id "DD". SchemeServe keeps the name "DD_BankAccountName" for its own use. The build uses the suggestion "Bank".']);
  });

  // Core makes the answers "<question>_RowCount" and "<question>_DeletedRowCount" for each MultiPage.
  it.each(["Staff_RowCount", "staff_deletedrowcount"])("is not used when it is a row count of another MultiPage: %s", (systemId) => {
    const built = withId(systemId);
    expect(built.problems).toMatchObject([{ kind: "system-id-not-allowed", partId: id(3), blocks: true, message: expect.stringContaining(`already has the name "${systemId}"`) }]);
    expect(tables(built).map((table) => table.formName)).toEqual(["Premises", "Staff"]);
  });

  it.each([["A", "a_rowcount"], ["A_DeletedRowCount", "a"]])("does not clash with the row count of the other system id that the person gives: %s and %s", (first, second) => {
    const built = build(ROWS, settings({ [id(3)]: { systemId: first }, [id(7)]: { systemId: second } }));
    expect(built.problems.map((problem) => [problem.kind, problem.partId])).toEqual([["system-id-not-allowed", id(7)]]);
    expect(tables(built).map((table) => table.formName)).toEqual([first, "Staff"]);
  });

  it("can be a row count of a suggestion that another MultiPage does not use now", () => {
    const built = build(ROWS, settings({ [id(3)]: { systemId: "Staff_RowCount" }, [id(7)]: { systemId: "SM" } }));
    expect(built.problems).toEqual([]);
  });

  it("is not used when it is a row count of a MultiPage of the reference scheme, and a suggestion makes no such name", () => {
    const base = baseSet();
    base.questionPages[0].questions.push({ ...tables(build(ROWS))[1], formName: "Team" }, question("staff_rowcount"));
    expect(withId("team_RowCount", ROWS, base).problems[0]?.message).toContain('already has the name "team_RowCount"');
    expect(build(ROWS, NO_CHOICES, base).parts.map((part) => part.systemId.value)).toEqual(["Premises", "Staff2"]);
  });

  it("can take the suggested name of a MultiPage that has another system id now, in each order", () => {
    const first = build(ROWS, settings({ [id(3)]: { systemId: "Staff" }, [id(7)]: { systemId: "SM" } }));
    expect([first.problems, tables(first).map((table) => table.formName)]).toEqual([[], ["Staff", "SM"]]);
    const second = build(ROWS, settings({ [id(3)]: { systemId: "MP" }, [id(7)]: { systemId: "Premises" } }));
    expect([second.problems, tables(second).map((table) => table.formName)]).toEqual([[], ["MP", "Premises"]]);
  });

  it("goes to the first MultiPage when two ask for it", () => {
    const built = build(ROWS, settings({ [id(3)]: { systemId: "MP" }, [id(7)]: { systemId: "mp" } }));
    expect(built.problems.map((problem) => problem.partId)).toEqual([id(7)]);
    expect(tables(built).map((table) => table.formName)).toEqual(["MP", "Staff"]);
  });
});

it("reports the settings of a part that is not a MultiPage", () => {
  const built = build(ROWS, settings({ [id(6)]: { linkText: "x" }, ["constructor"]: { systemId: "x" } }));
  expect(built.problems.map(({ kind, partId, blocks }) => [kind, partId, blocks])).toEqual([["unknown-part", id(6), true], ["unknown-part", "constructor", true]]);
});

describe("the settings of a part that starts at the same row as its nested repeat", () => {
  it("apply, because the nested repeat is not a MultiPage", () => {
    const built = build([{ part: ["Premises", "Item"], max: 3, question: "Kind" }, { ...PREMISES, question: "Name" }], settings({ [id(2)]: { systemId: "MP", linkText: "Add", keyQuestion: { unitId: id(3) } } }));
    expect(built.problems).toEqual([]);
    expect(built.parts[0]).toMatchObject({ ambiguous: true, systemId: { value: "MP" }, linkText: { value: "Add" } });
  });
});

it("gives valid and unique names in Commercial Combined with a short system id for each MultiPage", () => {
  const { units } = loadActurisFixture(ACTURIS_FIXTURES.commercialCombined);
  const { parts } = buildFromUnits({ units, base: baseSet(), choices: NO_CHOICES });
  const multiPages = Object.fromEntries(parts.map((part, index) => [part.firstUnitId, { systemId: `M${index}` }]));
  const built = buildFromUnits({ units, base: baseSet(), choices: settings(multiPages) });
  expect(built.problems).toEqual([]);
  expect(built.parts.map((part) => part.systemId.value)).toEqual(parts.map((_, index) => `M${index}`));
  const names = buildNameIndex(built.set).entries.map((entry) => entry.name.toLowerCase());
  expect(new Set(names).size).toBe(names.length);
});
