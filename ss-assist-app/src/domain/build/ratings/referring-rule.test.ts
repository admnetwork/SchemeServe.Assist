import { describe, expect, it } from "vitest";
import { given } from "../../../../test/rule-match";
import { kennelSet, kennelSpec } from "../../../../test/rating-kennel";
import { test } from "../../../../test/rule-result";
import { checkResult, type RuleResultCondition } from "../rules/result";
import type { ReviewItem } from "../rules/review";
import type { RatingItem } from "./items";
import { ruleFinder } from "./referring-rule";

// The rule that refers a cell of a rate table (slice 12 Task 20b). Synthetic values only.

const set = kennelSet();
const spec = kennelSpec();
const itemOf = (id: string): RatingItem => spec.items.find((item) => item.id === id)!;
function rule(quote: string, anyOf: RuleResultCondition[][], more: { state?: ReviewItem["state"]; kind?: "refer" | "decline" | "warning" } = {}) {
  const { state = "built", kind = "refer" } = more;
  const { quote: _quote, ...rest } = given(quote, { kind, anyOf, reason: quote, authorityLevel: null });
  const checked = checkResult({ ...rest, unitId: "u" }, { set, endorsements: [] });
  if (!checked.ok) throw new Error(checked.faults.map(({ text }) => text).join(" "));
  return { state, rule: { result: checked.result }, sources: [{ unit: { text: `- ${quote}.` }, quote: { start: 2, end: 2 + quote.length } }] } as unknown as ReviewItem;
}
const find = (rules: ReviewItem[], id: string, cell: number) => ruleFinder(set, rules)({ item: itemOf(id), cell });

describe("ruleFinder", () => {
  it("finds the rule that refers each case of the cell", () => {
    const other = rule("Refer another type of kennel", [[test("MP_KennelType", "is", "Other")]]);
    const dogs = rule("Refer more than 50 dogs", [[test("MP_NumberOfDogs", "more-than", "50")]]);
    expect(find([dogs, other], "kennel-buildings", 3)).toEqual({ text: "Refer another type of kennel", isOpen: false });
    expect([0, 1, 2].map((cell) => find([other, dogs], "dogs", cell)?.text)).toEqual([undefined, "Refer more than 50 dogs", "Refer more than 50 dogs"]);
  });

  it("finds no rule when the rule needs more, covers a part of the cell, warns, or is out", () => {
    const more = rule("Refer both", [[test("MP_NumberOfDogs", "more-than", "50"), test("MP_Alarm", "is", "None")]]);
    const part = rule("Refer more than 70 dogs", [[test("MP_NumberOfDogs", "more-than", "70")]]);
    const warns = rule("Warn over 50 dogs", [[test("MP_NumberOfDogs", "more-than", "50")]], { kind: "warning" });
    const out = rule("Refer more than 50 dogs", [[test("MP_NumberOfDogs", "more-than", "50")]], { state: "left-out" });
    expect(find([more, part, warns, out], "dogs", 1)).toBeUndefined();
  });

  it("says that a rule has an open decision, and takes a ready rule first", () => {
    const open = rule("Refer more than 50 dogs", [[test("MP_NumberOfDogs", "more-than", "50")]], { state: "decision" });
    const ready = rule("Decline more than 40 dogs", [[test("MP_NumberOfDogs", "more-than", "40")]], { kind: "decline" });
    expect(find([open], "dogs", 2)).toEqual({ text: "Refer more than 50 dogs", isOpen: true });
    expect(find([open, ready], "dogs", 2)).toEqual({ text: "Decline more than 40 dogs", isOpen: false });
  });
});
