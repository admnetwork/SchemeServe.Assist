import { describe, expect, it } from "vitest";
import { given } from "../../../test/rule-match";
import { test } from "../../../test/rule-result";
import { decline, listSpec, refer, reviewSet, runMatch, type Replies } from "../../../test/rules-review";
import { matchedUnits, type MatchedUnit } from "../../domain/build/rules/match";
import { buildReview, type ReviewPair } from "../../domain/build/rules/review";
import { NO_CHOICES } from "../../domain/build/rules/review-choice";
import { specSections } from "../../domain/build/spec-sections";
import { cellsOf, countsOf, decidedCount, entriesOf, filtered, groupsOf, namesOf, NO_FILTERS, NOT_SEEN, sameRow, seenNow, withMade, type Made, type Row } from "./rules-review-list";

// The list of the review of the rules (slice 18 Task 8b). Synthetic values only.

const SET = reviewSet();
const unitsOf = (text: string, replies: Replies = {}) => matchedUnits(runMatch(specSections(text), replies, SET), SET);
function reviewOf(text: string, units: readonly MatchedUnit[]) {
  const review = buildReview({ units, set: SET, endorsements: { built: [], refused: [], unread: [] }, sections: specSections(text), pictures: [], toPlain: (html) => html }, NO_CHOICES);
  return { ...review, rows: review.items.map((item): Row => ({ ...item, suggestionIds: [] })) };
}
const over = (n: number) => given(`Refer over ${n}`, { anyOf: [[test("Dogs", "more-than", String(n))]], reason: `Over ${n}`, authorityLevel: null });
const FOUR = listSpec("Refer over 20", "Refer over 30", "Refer over 40", "Decline no vet");
const REVIEW = reviewOf(FOUR, unitsOf(FOUR, { "- Refer over 20": [over(20)], "- Refer over 30": [over(30)], "- Refer over 40": [over(40)], "- Decline": [decline("Decline no vet", "VetYN")] }));
const [A, B, C, D] = REVIEW.rows as [Row, Row, Row, Row];
const pair = (a: Row, b: Row, more: Partial<ReviewPair> = {}): ReviewPair => ({ id: `${a.id}/${b.id}`, kind: "limits", isClosedInside: false, itemIds: [a.id, b.id], chosen: null, isOpen: true, ...more });
// A and C are not a pair, but B links them.
const CHAIN = [pair(A, B), pair(B, C)];

describe("three linked rules", () => {
  it("are one entry with two choices, and each rule is there one time", () => {
    const entries = entriesOf(REVIEW.rows, CHAIN);
    expect(entries.map(({ items, pairs }) => [items.map(({ id }) => id), pairs.length])).toEqual([[[A.id, B.id, C.id], 2], [[D.id], 0]]);
  });

  it("stay together when the filter agrees with one of them", () => {
    const [entry, ...others] = filtered(entriesOf(REVIEW.rows, CHAIN), { ...NO_FILTERS, search: "OVER 40" }, new Set());
    expect(entry!.items).toHaveLength(3);
    expect(others).toEqual([]);
  });

  it("are in the group of the decisions, and the group counts rules and not entries", () => {
    const seen = seenNow(NOT_SEEN, REVIEW.units, REVIEW.rows);
    expect(groupsOf(entriesOf(REVIEW.rows, CHAIN), seen, new Set()).map(({ id, entries, count }) => [id, entries.length, count])).toEqual([["decisions", 1, 3], ["decline", 1, 1]]);
  });

  it("give one decision for each choice of the person that still applies", () => {
    const chosen = [pair(A, B, { chosen: A.id, isOpen: false }), CHAIN[1]!];
    const done = (row: Row, choice: Row["choice"] = {}): Row => ({ ...row, choice, can: { ...row.can, setBack: true } });
    const one: Made[] = [{ about: "pair", ids: chosen.map(({ id }) => id) }];
    expect(decidedCount(one, [A, B, C], chosen)).toBe(1);
    expect(decidedCount(withMade(one, { about: "level", ids: [B.id] }), [A, done(B, { level: 4 }), C], chosen)).toBe(2);
    // One choice for two rules, and then another one for one of them.
    const out = [done(A, { isLeftOut: true }), done(B, { isLeftOut: true })];
    const group: Made[] = [{ about: "build", ids: [A.id, B.id] }];
    expect(decidedCount(group, out, [])).toBe(1);
    expect(decidedCount(withMade(group, { about: "build", ids: [B.id] }), out, [])).toBe(2);
    expect(decidedCount(withMade(withMade(group, { about: "build", ids: [B.id] }), group[0]!), out, [])).toBe(1);
    // Set back.
    expect(decidedCount(group, [A, B], [])).toBe(0);
    expect(decidedCount([{ about: "measured-at", ids: [A.id] }], [done(A, { measuredAt: "start" }), B], [])).toBe(1);
    expect(decidedCount([{ about: "amount", ids: [A.id] }], [done(A, { amounts: { "Fee Greater_Than 5": "Dogs" } }), B], [])).toBe(1);
    expect(decidedCount([{ about: "endorsement", ids: [A.id] }], [done(A, { endorsement: "E1" }), B], [])).toBe(1);
  });
});

it("makes one entry of the items of one text", () => {
  const rows = [{ ...A, textId: "t" }, D, { ...C, textId: "t" }];
  expect(entriesOf(rows, []).map(({ items }) => items.map(({ id }) => id))).toEqual([[A.id, C.id], [D.id]]);
});

it("gives two items with the same words different names", () => {
  const same = [A, { ...A, id: "x" }, { ...A, id: "y", sources: [{ ...A.sources[0]!, reference: "R7" }] }, D];
  const names = [...namesOf(same).values()];
  expect(new Set(names).size).toBe(4);
  expect(names[2]).toMatch(/ \(R7\)$/);
  // An item with its own words has no addition.
  expect(names[3]).not.toMatch(/\)$/);
});

describe("a row of a table", () => {
  const TABLE = "## 1. Rules\n\n| Rule ref | Referral trigger | Note |\n| --- | --- | --- |\n| R1 | Refer  more than 20 dogs | |\n";
  const { unit } = unitsOf(TABLE)[0]!;

  it("has its filled cells with their headings, and the marks at the quoted words", () => {
    const start = unit.text.indexOf("more than 20");
    expect(cellsOf(unit, { start, end: start + "more than 20".length })).toEqual([
      { heading: "Rule ref", text: "R1", marks: [] },
      { heading: "Referral trigger", text: "Refer  more than 20 dogs", marks: [{ start: 7, end: 19 }] },
    ]);
  });

  it("marks each cell of words that go over a border, and is null for a text with no cells", () => {
    const start = unit.text.indexOf("R1");
    expect(cellsOf(unit, { start, end: start + 10 })!.map(({ marks }) => marks.length)).toEqual([1, 1]);
    expect(cellsOf({ ...unit, cells: [], header: [] }, null)).toBeNull();
    expect(cellsOf({ ...unit, cells: ["Not in the text"] }, null)).toBeNull();
  });
});

it("counts each text one time, also a text that waits with an earlier result", () => {
  const text = listSpec("Refer no vet", "Refer no fence", "Nothing here");
  const units = unitsOf(text, { "- Refer no vet": [refer("Refer no vet", "VetYN")], "- Refer no fence": null });
  expect(countsOf(reviewOf(text, units))).toEqual({ needsDecision: 1, built: 1, leftOut: 0, notBuilt: 0, notRead: 0, noRule: 1, total: 3 });
  const again = units.map((one, index): MatchedUnit => (index === 0 ? { ...one, state: "waiting" } : one));
  expect(countsOf(reviewOf(text, again))).toEqual({ needsDecision: 1, built: 0, leftOut: 0, notBuilt: 0, notRead: 1, noRule: 1, total: 3 });
  // A text that waits with an open decision is not read, and it counts one time.
  const open = unitsOf(text, { "- Refer no vet": [refer("Refer no vet", "VetYN", { authorityLevel: null })], "- Refer no fence": null }).map((one, index): MatchedUnit => (index === 0 ? { ...one, state: "waiting" } : one));
  expect(countsOf(reviewOf(text, open))).toEqual({ needsDecision: 1, built: 0, leftOut: 0, notBuilt: 0, notRead: 1, noRule: 1, total: 3 });
});

it("knows an item with the same content, so that only a changed item draws again", () => {
  expect(sameRow(A, structuredClone(A))).toBe(true);
  expect(sameRow(A, { ...A, state: "left-out" })).toBe(false);
});
