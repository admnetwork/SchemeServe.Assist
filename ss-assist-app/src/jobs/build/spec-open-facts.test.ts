import { expect, it } from "vitest";
import { RATINGS_HAND_OVER_TEXT } from "../../domain/build/ratings/hand-over-ratings";
import { openDocumentItems, openPlanPoints, openRates, openRules, openSuggestPoints, ruleCheckOf } from "./spec-open-facts";

// The points that the parts of a build show as open and that block nothing. Synthetic values only.

const as = <T,>(value: unknown) => value as T;

it("counts the rules that Assist cannot build, and not those that wait or that the person left out", () => {
  const items = [{ state: "not-built", open: [] }, { state: "not-built", open: ["waiting"] }, { state: "built", open: [] }, { state: "left-out", open: [] }];
  expect(openRules(as({ items, notes: [], units: [] }))).toBe(1);
  const notes = [{ isAboutRules: true, isMissedRow: false }, { isAboutRules: false, isMissedRow: true }, { isAboutRules: false, isMissedRow: false }];
  const units = [{ state: "done", openLines: ["a"] }, { state: "done", openLines: [] }, { state: "waiting", openLines: ["b"] }];
  expect(openRules(as({ items: [], notes, units }))).toBe(3);
});

it("gives the state of the check against the whole specification while it is not complete", () => {
  const states = [{ check: undefined, missing: 0 }, { check: "running", missing: 1 }, { check: "failed", missing: 0 }, { check: "done", missing: 2 }, { check: "done", missing: 0 }] as const;
  expect(states.map(ruleCheckOf)).toEqual([undefined, "running", "failed", "missing", undefined]);
});

it("counts each part that the rating does not have, and each default", () => {
  const review = { read: { items: [], notSent: ["Fees"] }, notBuilt: [{}], noRow: [], open: [{ kind: "ipt" }, { kind: "check", blocks: false }, { kind: "check", blocks: true }], places: [{ state: "spec-changed" }, { state: "spec-changed", whenNow: {} }] };
  const units = [{ state: "not-built", unit: { sectionTitle: "Rates" } }, { state: "not-built", unit: { sectionTitle: "Rates" } }, { state: "item", unit: { sectionTitle: "Dogs" } }];
  expect(openRates(as({ job: { review }, units }), [])).toBe(5);
  expect(openRates(as({ job: { review }, units }), [RATINGS_HAND_OVER_TEXT.noCharge(["Admin fee"]), RATINGS_HAND_OVER_TEXT.route])).toBe(6);
});

it("counts a match that is not certain and an item that a default leaves out, and not a choice of the person", () => {
  const items = [
    { id: "a", state: "built", reason: null, isCertain: false },
    { id: "b", state: "not-built", reason: "off", isCertain: true },
    { id: "c", state: "not-built", reason: "off", isCertain: true },
    { id: "d", state: "not-built", reason: "left-out", isCertain: true },
  ];
  expect(openDocumentItems(as({ items: [...items, { id: "e", state: "not-built", reason: "rules", isCertain: true }], mentions: [{}] }), as([items[1], { ...items[2], state: "built", reason: null }]))).toBe(4);
});

it("counts what the plan leaves to check", () => {
  const spec = { build: { pages: [{ sections: [{ sectionId: "s1", state: "built" }] }] }, leftOut: {}, buildsAgain: [], askedAgainst: [{}], placed: [{}], noAsks: [{ sectionId: "s1" }, { sectionId: "s2" }], division: { by: "model", failedParts: 2, generalNotUsed: 1, changesNotUsed: 1 } };
  expect(openPlanPoints(as(spec))).toBe(7);
  expect(openPlanPoints(as({ ...spec, division: { by: "code", failedParts: 0, generalNotUsed: 0, changesNotUsed: 0 } }))).toBe(4);
});

it("counts the look for missing questions that this build did not have, one time", () => {
  const spec = { suggest: undefined, result: { suggested: { notAdded: [{}] } }, askedTwice: { names: new Map() }, canSuggestAgain: true, work: undefined };
  expect(openSuggestPoints(as(spec), 0)).toBe(2);
  expect(openSuggestPoints(as(spec), 3)).toBe(1);
  expect(openSuggestPoints(as({ ...spec, work: { step: "suggest" } }), 0)).toBe(1);
});
