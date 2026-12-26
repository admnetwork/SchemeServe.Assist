import { expect, it } from "vitest";
import { rule, show } from "../../../../test/property-owners-set";
import { kennelRuleSet } from "../../../../test/rule-result";
import { shownWhen } from "./shown-when";

// The conditions that show a question, for the match call (slice 18 Task 6). All values are synthetic.

it("gives each hidden question, column, and page with the conditions in the words of a result", () => {
  const set = kennelRuleSet();
  const [first, second, last] = set.questionPages;
  const pages = [
    { ...first!, questionTriggers: [show("Notes", rule("Region", "EQUAL", "String", "North")), show("Notes", rule("Region", "EQUAL", "String", "South")), show("Fee", rule("Dogs", "GREATER_THAN", "Decimal", "5"), rule("FireCover", "EQUAL", "String", "checked"))] },
    { ...second!, questionTriggers: [show("Kennels_Built", rule("Kennels_Roof", "REGEX", "String", "^Turf\\*$"))] },
    { ...last!, questionTriggers: [show("AfterYN", rule("Region", "EQUAL", "String", "North"))] },
  ];
  const by = (question: string, test: string, answer: string) => ({ question, test, answer });
  expect(shownWhen({ ...set, questionPages: pages, pageTriggers: [{ action: "Hide", pageName: "Page2", rules: [rule("TruthYN", "EQUAL", "String", "No")] }] })).toEqual([
    { name: "Notes", action: "show", anyOf: [[by("Region", "is", "North")], [by("Region", "is", "South")]] },
    { name: "Fee", action: "show", anyOf: [[by("Dogs", "more-than", "5"), by("FireCover", "is", "ticked")]] },
    { name: "Kennels_Built", action: "show", anyOf: [[by("Kennels_Roof", "is", "Turf*")]] },
    { name: "Page2", action: "hide", anyOf: [[by("TruthYN", "is", "No")]] },
  ]);
});

it("keeps a pattern that is not one answer as it is", () => {
  const set = kennelRuleSet();
  const pages = set.questionPages.map((page, index) => (index === 0 ? { ...page, questionTriggers: [show("Notes", rule("Region", "REGEX", "String", "^(North|South)$"))] } : page));
  expect(shownWhen({ ...set, questionPages: pages })[0]!.anyOf).toEqual([[{ question: "Region", test: "regex", answer: "^(North|South)$" }]]);
});
