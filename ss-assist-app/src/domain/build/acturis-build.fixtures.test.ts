import { describe, expect, it } from "vitest";
import { ACTURIS_FIXTURES, baseSet, loadActurisFixture } from "../../../test/acturis-units";
import { ALL_CHECKS, runChecks } from "../checks/run-checks";
import { buildNameIndex } from "../question-set/names";
import { isReservedName } from "../question-set/reserved-names";
import type { QuestionSet } from "../question-set/types";
import { buildFromUnits } from "./acturis-build";
import { CHOICE_GROUPS, NO_CHOICES, type BuildChoices } from "./choices";
import { coverageOf } from "./coverage";

// The build of the two approved workbooks on a synthetic base set (slice 11 Tasks 10 and 11).

const FAIL_CHECKS = ALL_CHECKS.filter((check) => check.level === "fail");

// The fail checks that did not pass, with their findings. The built set is a new set, so no saved name exists.
function notPassed(set: QuestionSet) {
  return runChecks({ set, nameIndex: buildNameIndex(set), version: "saved", savedNames: new Set(), riskGroupsRead: true }, FAIL_CHECKS)
    .filter((result) => result.state !== "passed")
    .map((result) => [result.id, result.state, result.findings]);
}

// The defaults, then each other option alone, then all the last options together.
type Variant = Omit<BuildChoices, "repeats"> & { repeats?: "one" };
const VARIANTS: [string, Variant][] = [
  ["the defaults", { groups: {}, questions: {} }],
  ...CHOICE_GROUPS.flatMap((group) =>
    group.options
      .filter((option) => option.id !== group.defaultOption)
      .map((option): [string, Variant] => [`${group.id}: ${option.id}`, { groups: { [group.id]: option.id }, questions: {} }]),
  ),
  ["one instance and one row of each part", { groups: {}, questions: {}, repeats: "one" }],
  ["the last option of each group", { groups: Object.fromEntries(CHOICE_GROUPS.map((group) => [group.id, group.options[group.options.length - 1].id])), questions: {} }],
];

describe.each([
  {
    file: ACTURIS_FIXTURES.propertyOwners,
    total: 190,
    built: 186,
    notBuilt: { "next task": 3, "the row has no question": 1 },
    pages: [
      "Client Details",
      "Core Premises Cover Sections",
      "Property Owner's Liability",
      "Employer's Liability",
      "Employee Group",
      "Money",
      "Directors & Officers",
      "Legal Expenses",
      "Terrorism",
      "Land Liability",
      "Engineering - Unspecified Cover",
    ],
    size: { pages: 11, questions: 87, columns: 355 },
    keys: [
      "CorePremisesCoverSectionsPremisesAddress",
      "EmployeeGroupEmployeeCategory",
    ],
    parts: [
      ["Core Premises Cover Sections", 280, 349, [["Content Item", 5], ["Commercial Occupant(s)", 20], ["Residential Occupant(s)", 20]]],
      ["Employee Group", 10, 6, []],
    ],
  },
  {
    file: ACTURIS_FIXTURES.commercialCombined,
    total: 338,
    built: 328,
    notBuilt: { "next task": 6, "the row has no question": 4 },
    pages: [
      "Client Details",
      "Trade",
      "Employee Group",
      "Material Damage",
      "Public Liability",
      "Products Liability",
      "Employers Liability",
      "Main Cover",
      "Additional Cover",
      "Money",
      "Money in Locked Safe Out of Hours",
      "Money in Locked Safe Out of Hours 2",
      "Legal Expenses",
      "Money 2",
      "Money in Locked Safe Out of Hours 3",
      "Money in Locked Safe Out of Hours 4",
      "Goods in Transit",
      "All Risks",
      "All Risks Item",
      "Legal Expenses 2",
      "Personal Accident Group",
      "Engineering Breakdown",
      "Fidelity",
      "Terrorism",
      "Floating Cover and Third Party Premises",
      "Stock at Third Party Premises",
      "Cyber",
    ],
    size: { pages: 27, questions: 150, columns: 466 },
    keys: [
      "TradeElectronicProductsAreManufactured",
      "EmployeeGroupEmployeeType",
      "MaterialDamageRiskAddress",
      "MainCoverCoverBasis",
      "AdditionalCoverCoverBasis",
      "MoneyInLockedSafeOutOfHoursSafeLocation",
      "MoneyInLockedSafeOutOfHoursSafeLocation2",
      "MoneyInLockedSafeOutOfHoursSafeLocation3",
      "MoneyInLockedSafeOutOfHoursSafeLocation4",
      "AllRisksItemItemType",
      "PersonalAccidentGroupGroupName",
      "StockAtThirdPartyPremisesThirdPartyPremisesAddress",
    ],
    parts: [
      ["Trade", 3, 184, [["Entertainment Activity", 20]]],
      ["Employee Group", 40, 9, []],
      ["Material Damage", 30, 243, [["Loss of Licence", 4], ["Target Stock Item", 10]]],
      ["Main Cover", 8, 3, []],
      ["Additional Cover", 3, 3, []],
      ["Money in Locked Safe Out of Hours", 3, 2, []],
      ["Money in Locked Safe Out of Hours 2", 3, 2, []],
      ["Money in Locked Safe Out of Hours 3", 3, 2, []],
      ["Money in Locked Safe Out of Hours 4", 3, 2, []],
      ["All Risks Item", 10, 4, []],
      ["Personal Accident Group", 12, 10, []],
      ["Stock at Third Party Premises", 3, 2, []],
    ],
  },
])("the build of $file", ({ file, total, built, notBuilt, pages, size, parts, keys }) => {
  const { units } = loadActurisFixture(file);
  const ids = units.map((unit) => unit.id);
  const defaults = buildFromUnits({ units, base: baseSet(), choices: NO_CHOICES });
  // The ids of the repeated parts differ between the files, so the variant gives only the word "one".
  const oneOfEach = Object.fromEntries(defaults.parts.flatMap((part) => [part, ...part.nested]).map((part) => [part.firstUnitId, 1]));
  const build = ({ repeats, ...choices }: Variant) => buildFromUnits({ units, base: baseSet(), choices: { ...choices, ...(repeats === "one" ? { repeats: oneOfEach } : {}) } });

  it("gives each unit a state, and the totals match", () => {
    const coverage = coverageOf(ids, defaults.records);
    const reasons: Record<string, number> = {};
    for (const unit of coverage.open) reasons[unit.reason ?? ""] = (reasons[unit.reason ?? ""] ?? 0) + 1;
    expect(defaults.records.map((record) => record.unitId)).toEqual(ids);
    expect(coverage).toMatchObject({ total, errors: [], blocked: false, counts: { built, merged: 0, failed: 0 } });
    expect(reasons).toEqual(notBuilt);
    expect(built + Object.values<number>(notBuilt).reduce((sum, count) => sum + count, 0)).toBe(total);
  });

  it("makes the pages of the sections", () => {
    expect(defaults.set.questionPages.map((page) => page.pageTitle)).toEqual(pages);
  });

  it("records the repeat limits, and the size of the set", () => {
    expect(defaults.parts.map((part) => [part.title, part.limit, part.columns, part.nested.map((item) => [item.path[item.path.length - 1], item.limit])])).toEqual(parts);
    for (const part of defaults.parts) {
      expect(part.rowLimit).toBe(part.limit);
      const page = defaults.set.questionPages.find((item) => item.questionPageId === part.pageId);
      expect(page?.questions).toMatchObject([{ formName: part.systemId.value, controlType: "MultiPage", maxPageLimit: part.limit, linkText: part.linkText.value }]);
    }
    expect(defaults.size).toMatchObject(size);
    expect(defaults.size.bytes).toBe(Buffer.byteLength(JSON.stringify(defaults.set)));
  });

  it.each(VARIANTS)("gives each MultiPage one key question with %s", (_, choices) => {
    const { set } = build(choices);
    const tables = set.questionPages.flatMap((page) => page.questions.filter((question) => question.controlType === "MultiPage"));
    expect(tables.map((table) => table.columns.filter((column) => column.key === true).map((column) => column.formName))).toEqual(keys.map((key) => [key]));
  });

  it("links each question and column of the set to one built unit, and each built unit to a question or a column", () => {
    const inSet = defaults.set.questionPages.flatMap((page) =>
      page.questions.flatMap((question) =>
        question.controlType === "MultiPage"
          ? question.columns.map((column) => [page.questionPageId, question.formName, column.formName])
          : [[page.questionPageId, "", question.formName]],
      ),
    );
    expect(defaults.items.map((item) => [item.pageId, item.multiPage ?? "", item.formName]).sort()).toEqual(inSet.sort());
    for (const item of defaults.items) expect(item.unitIds).toHaveLength(1);
    const builtIds = defaults.records.filter((record) => record.state === "built").map((record) => record.unitId);
    expect(new Set(defaults.items.flatMap((item) => item.unitIds))).toEqual(new Set(builtIds));
  });

  it.each(VARIANTS)("passes each fail check with %s", (_, choices) => {
    const result = build(choices);
    expect(result.problems).toEqual([]);
    expect(notPassed(result.set)).toEqual([]);
    // Task 13 adds pages of the base set after the built pages. The names and the page ids do not clash.
    const joined = { ...result.set, questionPages: [...result.set.questionPages, ...baseSet().questionPages] };
    expect(notPassed(joined)).toEqual([]);
    const pageIds = joined.questionPages.map((page) => page.questionPageId);
    expect(new Set(pageIds).size).toBe(pageIds.length);
  });

  it.each(VARIANTS)("gives unique and valid names with %s, and does not rename a question that keeps its option", (_, choices) => {
    const result = build(choices);
    const names = [...result.items.map((item) => item.formName), ...result.parts.filter((part) => part.built).map((part) => part.systemId.value)];
    const inTables = result.items.flatMap((item) => (item.multiPage === undefined ? [] : [`${item.multiPage}_${item.formName}`]));
    expect(inTables.filter(isReservedName)).toEqual([]);
    const all = [...buildNameIndex(result.set).entries].map((entry) => entry.name.toLowerCase());
    expect(new Set(all).size).toBe(all.length);
    expect(new Set(names.map((name) => name.toLowerCase())).size).toBe(names.length);
    for (const name of names) {
      expect(name).toMatch(/^[A-Z][A-Za-z0-9]{0,59}$/);
      expect(isReservedName(name)).toBe(false);
    }
    const key = (item: (typeof result.items)[number]) => `${item.unitIds[0]}/${item.answer ?? ""}/${item.instance ?? ""}`;
    const before = new Map(defaults.items.map((item) => [key(item), item.formName]));
    for (const item of result.items) if (before.has(key(item))) expect(item.formName).toBe(before.get(key(item)));
  });

  it("gives the same output for the same input", () => {
    expect(build({ groups: {}, questions: {} })).toEqual(defaults);
    expect(JSON.stringify(build({ groups: {}, questions: {} }))).toBe(JSON.stringify(defaults));
  });
});

describe("the premises of Property Owners", () => {
  const { units } = loadActurisFixture(ACTURIS_FIXTURES.propertyOwners);
  const build = (choices: BuildChoices) => buildFromUnits({ units, base: baseSet(), choices });

  // docs/acturis-conventions.md, "Facts about the workbooks", counts 206 columns with one instance and 370 with all. Both
  // counts have one column for each answer of a Multiple Answers question, and a column for each long list. Two long
  // lists are in the part, and one of them is in the commercial occupants (20 instances). Task 12 adds them.
  it("gets the documented number of columns, less the long lists", () => {
    const defaults = build(NO_CHOICES);
    const [premises] = defaults.parts;
    const repeats = Object.fromEntries(premises.nested.map((part) => [part.firstUnitId, 1]));
    expect(premises.columns).toBe(370 - 1 - 20);
    expect(build({ groups: {}, questions: {}, repeats }).parts[0].columns).toBe(206 - 2);
    const inPremises = new Set(premises.unitIds);
    expect(defaults.records.filter((record) => inPremises.has(record.unitId) && record.reason === "next task")).toHaveLength(2);
  });

  it("gives each question of the premises and of the commercial occupants a state", () => {
    const { records, items } = build(NO_CHOICES);
    const part = units.filter((unit) => unit.partPath[unit.partPath.length - 1] === "Commercial Occupant(s)").map((unit) => unit.id);
    expect(records.filter((record) => part.includes(record.unitId)).map((record) => record.state)).toEqual(["built", "not-built", "built"]);
    const names = items.filter((item) => item.unitIds[0] === part[0]);
    expect(names.map((item) => item.instance)).toEqual(Array.from({ length: 20 }, (_, index) => index + 1));
    expect(names[19].formName).toBe("CommercialOccupantSName20");
  });
});

describe("the copies of a block in the fixtures", () => {
  it("builds both partner blocks of Property Owners", () => {
    const { units } = loadActurisFixture(ACTURIS_FIXTURES.propertyOwners);
    const { items } = buildFromUnits({ units, base: baseSet(), choices: NO_CHOICES });
    const surnames = units.filter((unit) => unit.question === "Surname 1").map((unit) => unit.id);
    expect(surnames).toHaveLength(2);
    expect(items.filter((item) => surnames.includes(item.unitIds[0])).map((item) => item.formName)).toEqual(["PropertyOwnersSurname1", "PropertyOwnersSurname12"]);
  });
});
