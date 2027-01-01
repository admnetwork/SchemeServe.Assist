import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { schemePlan } from "./scheme-plan";
import { specSections } from "./spec-sections";

// The plan of the whole scheme, from the text only (slice 11).

const sections = specSections(readFileSync("eval/e4/specification.txt", "utf8"));
const titles = (ids: readonly string[] | null) => (ids ?? []).map((id) => sections.find((one) => one.id === id)!.title);
const partOf = (plan: ReturnType<typeof schemePlan>, kind: string) => titles(plan.parts.find((one) => one.kind === kind)!.sectionIds);

it("finds the sections of the rules, the endorsements, the rating, and the documents before the page plan", () => {
  const plan = schemePlan(sections);
  expect(plan.parts.map(({ kind }) => kind)).toEqual(["questions", "rules", "endorsements", "rating", "documents"]);
  expect(plan.parts[0]).toEqual({ kind: "questions", sectionIds: null, pages: 0 });
  expect(partOf(plan, "rules")).toEqual(["7.1 Referral Rules", "7.2 Decline Rules", "7.3 Validation Warnings"]);
  expect(partOf(plan, "endorsements")).toEqual(["8. Endorsements", "8.1 Endorsement Trigger Rules"]);
  expect(partOf(plan, "rating")).toEqual(expect.arrayContaining(["6.2 Buildings Base Rates", "6.3 Contents Base Rates", "6.10 Renewal Rating"]));
  expect(plan.parts[4]).toMatchObject({ documents: ["statement", "schedule"] });
  // A section with no part of its own can still ask for something.
  expect(titles(plan.open)).toEqual(expect.arrayContaining(["5.1 Proposer and Broker Details", "13. Testing Scenarios"]));
});

it("gives each section a part, or names it as open, also after the page plan", () => {
  const asked = sections.filter(({ title }) => /^5\.\d/.test(title)).map(({ id }) => id);
  const plan = schemePlan(sections, { pages: [{ title: "Questions", sectionIds: asked }], notUsed: [] });
  expect(partOf(plan, "questions")).toHaveLength(6);
  const placed = new Set([...plan.parts.flatMap(({ sectionIds }) => sectionIds ?? []), ...plan.open]);
  expect(placed.size).toBe(sections.length);
  expect(plan.open.filter((id) => asked.includes(id))).toEqual([]);
});

it("finds no part in an empty specification", () => {
  expect(schemePlan([]).parts.map(({ sectionIds }) => sectionIds)).toEqual([null, [], [], [], []]);
});
