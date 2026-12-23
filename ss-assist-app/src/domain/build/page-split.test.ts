import { describe, expect, it } from "vitest";
import { REFERENCE_SOURCE, referenceSet } from "../../../test/acturis-reference";
import { ACTURIS_FIXTURES, baseSet, loadActurisFixture, makeUnits, type UnitFields } from "../../../test/acturis-units";
import { buildFromUnits } from "./acturis-build";
import { NO_CHOICES, type BuildChoices } from "./choices";
import { buildWithFixedPages } from "./fixed-pages";

// The page split (slice 11 Task 25): two or more sections on one page.

const id = (row: number) => `risk-capture:${row}`;
const split = (pages: Record<string, string>, more: Partial<BuildChoices> = {}): BuildChoices => ({ ...NO_CHOICES, ...more, pages });
const ROWS: UnitFields[] = [
  { question: "Trade" },
  { part: ["Money"], question: "Excess" },
  { part: ["Glass"], question: "Excess" },
  { part: ["Glass", "Pane"], max: 3, question: "Size" },
  { part: ["Premises"], max: 5, question: "Name" },
  { part: ["Cyber"], question: "Excess" },
];
const build = (choices: BuildChoices) => buildFromUnits({ units: makeUnits(...ROWS), base: baseSet(), choices });
const pagesOf = (choices: BuildChoices) => build(choices).set.questionPages.map((page) => [page.pageTitle, page.questions.map((question) => question.formName)]);

const OWN = [["Client Details", ["SynthProductTrade"]], ["Money", ["MoneyExcess"]], ["Glass", ["GlassExcess"]], ["Pane", ["Pane"]], ["Premises", ["Premises"]], ["Cyber", ["CyberExcess"]]];

describe("the page split", () => {
  it("gives each section its own page by default", () => {
    expect(pagesOf(NO_CHOICES)).toEqual(OWN);
    expect(build(NO_CHOICES).sections.map(({ name, firstUnitId, onPageOf, canShare }) => [name, firstUnitId, onPageOf, canShare])).toEqual([
      ["Client Details", id(2), null, true],
      ["Money", id(3), null, true],
      ["Glass", id(4), null, true],
      ["Premises", id(6), null, false],
      ["Cyber", id(7), null, true],
    ]);
  });

  it("puts two or more sections on one page, in the order of the source, and renames nothing", () => {
    const choices = split({ [id(3)]: id(4), [id(7)]: id(4) });
    expect(pagesOf(choices)).toEqual([OWN[0], ["Glass", ["MoneyExcess", "GlassExcess", "CyberExcess"]], OWN[3], OWN[4]]);
    const { sections, items, problems, set, records } = build(choices);
    expect(problems).toEqual([]);
    expect(sections[1]).toMatchObject({ name: "Money", title: "Glass", pageId: sections[2].pageId, onPageOf: id(4), built: true });
    for (const item of items) expect(set.questionPages.map((page) => page.questionPageId)).toContain(item.pageId);
    expect(records.every((record) => record.state === "built")).toBe(true);
    const ids = new Map(build(NO_CHOICES).set.questionPages.map((page) => [page.pageTitle, page.questionPageId]));
    for (const page of set.questionPages) expect(page.questionPageId).toBe(ids.get(page.pageTitle));
  });

  it("follows a section that also uses another page", () => {
    expect(pagesOf(split({ [id(3)]: id(4), [id(4)]: id(7) }))).toEqual([OWN[0], OWN[3], OWN[4], ["Cyber", ["MoneyExcess", "GlassExcess", "CyberExcess"]]]);
  });

  it("keeps the page when each question of its own section is left out", () => {
    const { set, sections } = build(split({ [id(3)]: id(4) }, { questions: { [id(4)]: { kind: "leave-out", reason: "Not used." } } }));
    expect(set.questionPages[1]).toMatchObject({ pageTitle: "Glass", questions: [{ formName: "MoneyExcess" }] });
    expect(sections.map((section) => section.built)).toEqual([true, true, false, true, true]);
  });

  it("keeps a MultiPage as the only question on its page, and reports the choice", () => {
    for (const choices of [split({ [id(3)]: id(6) }), split({ [id(6)]: id(3) })]) {
      expect(pagesOf(choices)).toEqual(OWN);
      expect(build(choices).problems).toMatchObject([{ kind: "page-not-allowed", blocks: true, message: expect.stringContaining("A MultiPage must be the only question on its page.") }]);
    }
  });

  it("reports a section that does not exist, and a circle", () => {
    const unknown = split({ [id(3)]: id(99), ["constructor"]: id(3), [id(5)]: id(3) });
    expect(pagesOf(unknown)).toEqual(OWN);
    expect(build(unknown).problems.map((problem) => [problem.kind, problem.partId, problem.blocks])).toEqual([id(3), "constructor", id(5)].map((part) => ["unknown-section", part, true]));
    const circle = split({ [id(3)]: id(4), [id(4)]: id(3) });
    expect(pagesOf(circle)).toEqual(OWN);
    expect(build(circle).problems.map((problem) => [problem.kind, problem.partId])).toEqual([["page-not-allowed", id(3)], ["page-not-allowed", id(4)]]);
  });

  it("accepts a section that names itself", () => {
    expect(build(split({ [id(3)]: id(3) })).problems).toEqual([]);
  });

  it("still points the triggers of the fixed pages at a question of Client Details", () => {
    const { units } = loadActurisFixture(ACTURIS_FIXTURES.propertyOwners);
    const reference = { source: REFERENCE_SOURCE, set: referenceSet() };
    const [details, , liability] = buildFromUnits({ units, base: baseSet(), choices: NO_CHOICES }).sections;
    const triggers = (choices: BuildChoices) => buildWithFixedPages({ units, reference, choices }).set.pageTriggers;
    expect(liability.canShare).toBe(true);
    expect(triggers(split({ [details.firstUnitId]: liability.firstUnitId }))).toEqual(triggers(NO_CHOICES));
  });
});
