import { describe, expect, it } from "vitest";
import { ACTURIS_FIXTURES, baseSet, loadActurisFixture } from "../../../test/acturis-units";
import { ALL_CHECKS, runChecks } from "../checks/run-checks";
import { buildNameIndex } from "../question-set/names";
import { isReservedName } from "../question-set/reserved-names";
import type { QuestionSet } from "../question-set/types";
import { buildFromUnits } from "./acturis-build";
import { CHOICE_GROUPS, NO_CHOICES, type BuildChoices } from "./choices";
import { coverageOf } from "./coverage";

// The build of the two approved workbooks on a synthetic base set (slice 11 Task 10).

const FAIL_CHECKS = ALL_CHECKS.filter((check) => check.level === "fail");

// The fail checks that did not pass, with their findings. The built set is a new set, so no saved name exists.
function notPassed(set: QuestionSet) {
  return runChecks({ set, nameIndex: buildNameIndex(set), version: "saved", savedNames: new Set(), riskGroupsRead: true }, FAIL_CHECKS)
    .filter((result) => result.state !== "passed")
    .map((result) => [result.id, result.state, result.findings]);
}

// The defaults, then each other option alone, then all the last options together.
const VARIANTS: [string, BuildChoices][] = [
  ["the defaults", NO_CHOICES],
  ...CHOICE_GROUPS.flatMap((group) =>
    group.options
      .filter((option) => option.id !== group.defaultOption)
      .map((option): [string, BuildChoices] => [`${group.id}: ${option.id}`, { groups: { [group.id]: option.id }, questions: {} }]),
  ),
  ["the last option of each group", { groups: Object.fromEntries(CHOICE_GROUPS.map((group) => [group.id, group.options[group.options.length - 1].id])), questions: {} }],
];

describe.each([
  {
    file: ACTURIS_FIXTURES.propertyOwners,
    total: 190,
    built: 68,
    notBuilt: { "next task": 121, "the row has no question": 1 },
    pages: [
      "Client Details",
      "Property Owner's Liability",
      "Employer's Liability",
      "Money",
      "Directors & Officers",
      "Legal Expenses",
      "Terrorism",
      "Land Liability",
      "Engineering - Unspecified Cover",
    ],
  },
  {
    file: ACTURIS_FIXTURES.commercialCombined,
    total: 338,
    built: 107,
    notBuilt: { "next task": 227, "the row has no question": 4 },
    pages: [
      "Client Details",
      "Public Liability",
      "Products Liability",
      "Employers Liability",
      "Money",
      "Legal Expenses",
      "Money 2",
      "Goods in Transit",
      "All Risks",
      "Legal Expenses 2",
      "Engineering Breakdown",
      "Fidelity",
      "Terrorism",
      "Floating Cover and Third Party Premises",
      "Cyber",
    ],
  },
])("the build of $file", ({ file, total, built, notBuilt, pages }) => {
  const { units } = loadActurisFixture(file);
  const ids = units.map((unit) => unit.id);
  const build = (choices: BuildChoices) => buildFromUnits({ units, base: baseSet(), choices });
  const defaults = build(NO_CHOICES);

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

  it("links each question of the set to one built unit, and each built unit to a question", () => {
    const inSet = defaults.set.questionPages.flatMap((page) => page.questions.map((question) => [page.questionPageId, question.formName]));
    expect(defaults.items.map((item) => [item.pageId, item.formName]).sort()).toEqual(inSet.sort());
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
    const names = result.items.map((item) => item.formName);
    expect(new Set(names.map((name) => name.toLowerCase())).size).toBe(names.length);
    for (const name of names) {
      expect(name).toMatch(/^[A-Z][A-Za-z0-9]{0,59}$/);
      expect(isReservedName(name)).toBe(false);
    }
    const key = (item: (typeof result.items)[number]) => `${item.unitIds[0]}/${item.answer ?? ""}`;
    const before = new Map(defaults.items.map((item) => [key(item), item.formName]));
    for (const item of result.items) if (before.has(key(item))) expect(item.formName).toBe(before.get(key(item)));
  });

  it("gives the same output for the same input", () => {
    expect(build(NO_CHOICES)).toEqual(defaults);
    expect(JSON.stringify(build(NO_CHOICES))).toBe(JSON.stringify(defaults));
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
