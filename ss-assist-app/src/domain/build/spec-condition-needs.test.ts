import { describe, expect, it } from "vitest";
import { sectionsOf } from "../../../test/spec-kennel";
import { specChecklist } from "./spec-checklist";
import { withConditionNeeds } from "./spec-condition-needs";
import type { SpecPlan } from "./spec-plan";

// The needs that the conditions of the specification give (slice 11 Task 39). Synthetic values only.

const asks = (...list: string[]) => `| Ref | Question | Answer type | Required | Condition | System ID |\n| --- | --- | --- | --- | --- | --- |\n${list.map((row) => `| ${row} |`).join("\n")}\n`;
const KENNEL = asks("K1 | Does the kennel board dogs? | Yes/No | Yes |  | BoardsDogs", "K2 | Type of kennel | Dropdown: Indoor; Outdoor | Yes |  | KennelType");
const HEATING = asks("K3 | Heating cost | Money | Yes | K2 is Indoor | HeatingCost");
const DOGS = asks("K4 | Name of the dog | Text | Yes |  | DogName");
const planOf = (count: number, needs: Record<number, number[]> = {}): SpecPlan => {
  const ids = Array.from({ length: count }, (_, index) => `section-${index + 1}`);
  return { pages: [{ title: "All", sectionIds: ids }], notUsed: [], needs: Object.fromEntries(ids.map((id, index) => [id, (needs[index + 1] ?? []).map((one) => `section-${one}`)])) };
};
const needsOf = ({ needs }: SpecPlan) => Object.fromEntries(Object.entries(needs ?? {}).filter(([, own]) => own.length > 0).map(([id, own]) => [Number(id.slice(8)), own.map((one) => Number(one.slice(8)))]));
const added = (plan: SpecPlan, ...bodies: string[]) => needsOf(withConditionNeeds(plan, specChecklist(sectionsOf(...bodies))));

describe("withConditionNeeds", () => {
  it("gives a section the need for the section of the question that a condition names", () => {
    const plan = planOf(3);
    expect(added(plan, KENNEL, HEATING, DOGS)).toEqual({ 2: [1] });
    expect(needsOf(plan)).toEqual({});
  });

  it.each([
    "Show the table only if “Does the kennel board dogs” is Yes.",
    "The table is optional. Show the table only if “Does the kennel board dogs” (system ID BoardsDogs) is Yes.",
    "This table is only shown when K1 is Yes.",
    "If K1 is Yes, please complete the table.",
    "Only ask for this list where K1 = Yes.",
  ])("reads the condition of a table in the text beside it: %s", (sentence) => {
    expect(added(planOf(2), KENNEL, `${DOGS}\n${sentence}\n`)).toEqual({ 2: [1] });
    expect(added(planOf(2), KENNEL, `${sentence}\n\n${DOGS}`)).toEqual({ 2: [1] });
  });

  it("keeps what the plan gave, and adds no need that a section has through another one", () => {
    expect(added(planOf(3, { 2: [3] }), KENNEL, HEATING, DOGS)).toEqual({ 2: [3, 1] });
    expect(added(planOf(3, { 2: [3], 3: [1] }), KENNEL, HEATING, DOGS)).toEqual({ 2: [3], 3: [1] });
  });

  it("also adds the need for a later section", () => {
    expect(added(planOf(2), HEATING, KENNEL)).toEqual({ 1: [2] });
  });

  it("makes no circle, and the later section then sees the earlier one", () => {
    const first = asks("K1 | Type of kennel | Dropdown: Indoor; Outdoor | Yes |  | KennelType", "K5 | Number of walks | Number | Yes | K6 is Yes | Walks");
    const second = asks("K3 | Heating cost | Money | Yes | K1 is Indoor | HeatingCost", "K6 | Are the dogs walked? | Yes/No | Yes |  | Walked");
    expect(added(planOf(2), first, second)).toEqual({ 2: [1] });
    // The need of the plan wins.
    expect(added(planOf(2, { 1: [2] }), first, second)).toEqual({ 1: [2] });
  });

  it.each([
    ["words that name no question for certain", KENNEL, HEATING.replace("K2 is Indoor", "Where the kennel is heated")],
    ["an answer that the question does not have", KENNEL, HEATING.replace("K2 is Indoor", "K2 is Heated")],
    ["a text that two questions have", `${KENNEL}${asks("K7 | Type of kennel | Dropdown: Indoor; Outdoor | Yes |  | OtherType").split("\n").at(2)}\n`, HEATING.replace("K2 is Indoor", "Type of kennel is Indoor")],
    ["a table with two questions in its condition", KENNEL, `${DOGS}\nShow the table only if K1 is Yes and K2 is Indoor.\n`],
    ["a sentence about a part of the table", KENNEL, `${DOGS}\nIf K1 is Yes, refer the table to an underwriter.\n`],
  ])("adds nothing for %s", (_, first, second) => {
    const plan = planOf(2);
    expect(withConditionNeeds(plan, specChecklist(sectionsOf(first, second)))).toBe(plan);
  });

  it("changes nothing when the sections run one after the other, or when the plan does not use the section", () => {
    const checklist = specChecklist(sectionsOf(KENNEL, HEATING));
    const serial: SpecPlan = { ...planOf(2), needs: undefined };
    expect(withConditionNeeds(serial, checklist)).toBe(serial);
    const without: SpecPlan = { pages: [{ title: "All", sectionIds: ["section-2"] }], notUsed: [{ sectionId: "section-1", reason: "It asks nothing." }], needs: { "section-2": [] } };
    expect(withConditionNeeds(without, checklist)).toBe(without);
  });
});
