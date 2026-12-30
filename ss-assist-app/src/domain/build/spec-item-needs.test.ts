import { describe, expect, it } from "vitest";
import { sectionsOf } from "../../../test/spec-kennel";
import { specChecklist } from "./spec-checklist";
import { withTextReads, type ListedQuestion } from "./spec-checklist-text";
import { unclearItems, withItemNeeds } from "./spec-item-needs";
import type { SpecPlan } from "./spec-plan";

// The need for the table of the items, from a sentence such as "Cover is arranged boat by boat" (slice 11 Task 35). Synthetic values only.

const EACH = "Cover is arranged boat by boat, with some optional covers at policy level where we say so.";
const listed = (text: string): ListedQuestion => ({ quote: text, text, type: "text", options: [], optionsQuote: "", required: "not said", requiredQuote: "", conditionQuote: "", conditionQuestion: "", conditionAnswers: [], placeQuote: "" });
// Each section asks its questions, one in each sentence.
const checklistOf = (first: string, ...asked: string[][]) => {
  const sections = sectionsOf(...asked.map((texts, index) => `${index === 0 ? `${first}\n` : ""}${texts.map((text) => `${text}.`).join(" ")}\n`));
  return withTextReads(specChecklist(sections), sections, sections.map(({ id }) => id), Object.fromEntries(asked.map((texts, index) => [`section-${index + 1}`, { questions: texts.map(listed) }])));
};
const ASKED = [["Name of the owner"], ["Name of each boat"], ["Age of the boat"], ["Hull cover"], ["Hull sum insured"], ["Name of the broker"]];
const planOf = (needs: Record<number, number[]>): SpecPlan => ({ pages: [{ title: "All", sectionIds: ASKED.map((_, index) => `section-${index + 1}`) }], notUsed: [], needs: Object.fromEntries(ASKED.map((_, index) => [`section-${index + 1}`, (needs[index + 1] ?? []).map((one) => `section-${one}`)])) });
const needsOf = ({ needs }: SpecPlan) => Object.fromEntries(Object.entries(needs ?? {}).filter(([, own]) => own.length > 0).map(([id, own]) => [Number(id.slice(8)), own.map((one) => Number(one.slice(8)))]));

describe("withItemNeeds", () => {
  it("gives each later section of the covers the need for the section that makes the table", () => {
    const plan = planOf({ 3: [2] });
    expect(needsOf(withItemNeeds(plan, checklistOf(EACH, ...ASKED)))).toEqual({ 3: [2], 4: [2], 5: [2] });
    expect(needsOf(plan)).toEqual({ 3: [2] });
  });

  it("adds no need that a section has through another one", () => {
    expect(needsOf(withItemNeeds(planOf({ 3: [2], 5: [4] }), checklistOf(EACH, ...ASKED)))).toEqual({ 3: [2], 4: [2], 5: [4] });
  });

  it("adds the need to each later section with questions for a sentence about the questions", () => {
    expect(needsOf(withItemNeeds(planOf({ 3: [2] }), checklistOf("The questions are asked for each boat.", ...ASKED)))).toEqual({ 3: [2], 4: [2], 5: [2], 6: [2] });
  });

  it("makes no circle", () => {
    const next = withItemNeeds(planOf({ 3: [2], 2: [5] }), checklistOf(EACH, ...ASKED));
    expect(needsOf(next)).toEqual({ 2: [5], 3: [2], 4: [2] });
  });

  it.each([
    ["no general sentence", "We ask about boats.", planOf({ 3: [2] })],
    ["a sentence about some cases only", "Cover is arranged boat by boat if the client asks for it.", planOf({ 3: [2] })],
    ["no certain section for the table", EACH, planOf({})],
    ["needs that are not usable", EACH, planOf({ 2: [3], 3: [2] })],
    ["no needs", EACH, { ...planOf({}), needs: undefined } as SpecPlan],
  ])("changes nothing with %s", (_, first, plan) => {
    expect(withItemNeeds(plan, checklistOf(first, ...ASKED))).toBe(plan);
  });
});

describe("unclearItems", () => {
  it("names the sections when more than one can make the table of the items, or none", () => {
    expect(unclearItems(planOf({ 3: [2] }), checklistOf(EACH, ...ASKED))).toEqual([]);
    expect(unclearItems(planOf({ 3: [2], 4: [3] }), checklistOf(EACH, ...ASKED))).toEqual([{ noun: "boat", sectionIds: ["section-2", "section-3"] }]);
    expect(unclearItems(planOf({}), checklistOf(EACH.replaceAll("boat", "vessel"), ...ASKED))).toEqual([{ noun: "vessel", sectionIds: [] }]);
  });

  it("is empty when no general sentence is about a question, or when the sections run one after the other", () => {
    expect(unclearItems(planOf({}), checklistOf("We ask about boats.", ...ASKED))).toEqual([]);
    expect(unclearItems({ ...planOf({}), needs: undefined } as SpecPlan, checklistOf(EACH, ...ASKED))).toEqual([]);
  });
});
