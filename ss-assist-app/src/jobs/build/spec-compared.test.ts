import { expect, it } from "vitest";
import { checklistOf, kennel, q, rows } from "../../../test/spec-kennel";
import { startCorrections } from "../../domain/build/spec-correct-loop";
import { pageToCompare, restToCompare, settledCount, settledOf, type ToCompare } from "./spec-compared";
import type { SpecChecks } from "./spec-checks";
import type { SpecBuildState } from "./useSpecBuild";

// "I have compared this" (slice 19 Task 16). The specification is made up.

const corrections = { ...startCorrections(kennel({ operations: [q("KennelName", "Kennel name")] }), checklistOf(rows("K1 | Kennel name | Text | Yes | "))), next: null };
const sections = [{ id: "section-1", title: "Kennel", text: "Ask the name." }];
const checks: SpecChecks = { total: 3, bySection: new Map([["section-1", 2]]) };
const specOf = (over: object = {}) =>
  ({ work: undefined, corrections, compared: {}, sections, build: corrections.build, decideSections: new Map(), notCheckedCounts: { decide: 0, compare: 0 }, askedTwice: { groups: [], names: new Map() }, ...over }) as unknown as SpecBuildState;
const page = { key: "plan:Kennel", sections: [{ sectionId: "section-1", state: "built", items: [], notBuilt: null }], page: corrections.build.set.questionPages[0] } as unknown as Parameters<typeof pageToCompare>[1];
const signed = (item: ToCompare) => ({ compared: { [item.key]: item.sign } });

it("takes the answer of the person for the same page only", () => {
  const first = pageToCompare(specOf(), page, checks);
  expect(first).toMatchObject({ count: 2, compared: "no" });
  const answer = signed(first);
  expect(pageToCompare(specOf(answer), page, checks).compared).toBe("yes");
  const renamed = { ...page, page: { ...page.page!, pageTitle: "Kennels" } };
  expect(pageToCompare(specOf(answer), renamed, checks).compared).toBe("changed");
  expect(pageToCompare(specOf({ ...answer, sections: [{ ...sections[0], text: "Ask the age." }] }), page, checks).compared).toBe("changed");
  expect(pageToCompare(specOf(answer), page, { total: 4, bySection: new Map([["section-1", 3]]) }).compared).toBe("changed");
});

it("gives nothing to compare while the build runs, and before the end of the correction", () => {
  for (const over of [{ work: { step: "sections" } }, { corrections: undefined }, { corrections: { ...corrections, next: { round: 1, sectionId: "section-1" } } }]) {
    expect(pageToCompare(specOf(over), page, checks).count).toBe(0);
    expect(restToCompare(specOf(over), [], checks).count).toBe(0);
  }
});

it("gives each point that no page has to the last tick, without the questions that two sections built", () => {
  const spec = specOf({ notCheckedCounts: { decide: 2, compare: 1 }, askedTwice: { groups: [{ state: "open" }, { state: "kept" }], names: new Map() } });
  const own = pageToCompare(spec, page, checks);
  const rest = restToCompare(spec, [{ toCompare: own }], checks);
  // 3 checks, 1 to decide, and 1 to compare, without the 2 of the page.
  expect(rest.count).toBe(3);
  expect(rest.kinds).toEqual({ decide: 1, compare: 1, faults: 0, checks: 1 });
  const settled = settledOf([{ ...own, compared: "yes" }, rest]);
  expect(settled).toEqual(own.kinds);
  expect(settledCount(settledOf([own, rest].map((item) => ({ ...item, compared: "yes" as const }))))).toBe(5);
});

const SUBJECTS = Array.from({ length: 44 }, (_one, index) => index + 1);

it("compares a build of 44 pages one time, and not one time for each page", () => {
  // openFaults compares the build and reads the answers of the model.
  let reads = 0;
  const own = Object.defineProperty({ ...corrections }, "answers", { get: () => ((reads += 1), corrections.answers) });
  const pages = SUBJECTS.map((n) => pageToCompare(specOf({ corrections: own }), { ...page, key: `plan:${n}` }, checks));
  restToCompare(specOf({ corrections: own }), pages.slice(0, 1).map((toCompare) => ({ toCompare })), checks);
  expect(pages).toHaveLength(44);
  expect(reads).toBeLessThan(6);
});
