import { describe, expect, it } from "vitest";
import { caseNumbers } from "./case-number";

// The case numbers in the words of the person (slice 13 Task 17). All texts are made up.

const read = (text: string) => {
  const { clear, unclear } = caseNumbers(text);
  return [[...clear], [...unclear]];
};

describe("caseNumbers", () => {
  it.each<[string, number[]]>([
    ["Decline 700001", [700001]],
    ["Decline case 1234", [1234]],
    ["Decline case no 1234", [1234]],
    ["Decline case number: 1234.", [1234]],
    ["Decline case #12", [12]],
    ["Put 913377 on cover", [913377]],
    ["change 913377 to quotation", [913377]],
    ["Change the status of 913377 to lapsed", [913377]],
    ["Move 913377 back to draft", [913377]],
    ["Mark 913377 NTU", [913377]],
    ["we need more info from the broker on 914020", [914020]],
    ["We need more info for 914020, please.", [914020]],
    ["not taken up - 917004", [917004]],
    ["Decline case 700001, not case 700002", [700001, 700002]],
    ["Cancel case 700001 from 1 October 2026, the premium of 500 is too low", [700001]],
    ["not taken up - case 917004", [917004]],
    ["Decline case 2026", [2026]],
  ])("finds the case number in %j", (text, clear) => expect(read(text)).toEqual([clear, []]));

  it.each([
    "Decline it, the premium of 500 is too low",
    "The premium is £12,500.50, so decline it",
    "Decline it, the excess is 25000",
    "Decline it, 15% is too much",
    "Decline it, they owe 12000 pounds",
    "Lapse it from 1 October 2026",
    "Lapse it, it ended on 31/12/2026",
    "Lapse it, it ended on 2026-12-31",
    "Lapse it, they left in 2026",
    "Lapse it on the 1st at 10:30",
    "Decline it, the shop is in LS12 4AB",
    "Decline it, the flat is 12B",
    "Decline it, they have 3 claims",
  ])("finds no number of a case in %j", (text) => expect(read(text)).toEqual([[], []]));

  it.each<[string, number[]]>([
    ["Decline 1234", [1234]],
    ["Decline 12 please", [12]],
    ["Decline it, 500 is too low", [500]],
    ["Lapse number 77", [77]],
    // A number with the form of a case id counts only in the place of a case.
    ["Decline it, the claims came to 45000", [45000]],
    ["Decline it, they want cover for 45000", [45000]],
    ["Decline the claim for 45000", [45000]],
    ["Lapse policy 12345678", [12345678]],
    ["Lapse it on 20260501", [20260501]],
    ["We need more info on 20260501", [20260501]],
    ["We need more info on 01052026", [1052026]],
    ["Lapse 20260501", [20260501]],
    ["Set 45000 as the limit", [45000]],
    ["The insurer declined 45000 of the claims", [45000]],
    ["45000", [45000]],
  ])("does not guess in %j", (text, unclear) => expect(read(text)).toEqual([[], unclear]));

  it("does not take the second number of a list as clear", () => expect(read("Decline 700001 and 620001")).toEqual([[700001], [620001]]));

  it("makes a number clear when another part names it as a case", () => {
    expect(read("Decline 1234. I mean case 1234.")).toEqual([[1234], []]);
  });

  it("stays fast on a long text", () => {
    const started = performance.now();
    caseNumbers(`premium ${"of ".repeat(20_000)}${"1 ".repeat(20_000)}${"a1".repeat(20_000)}`);
    expect(performance.now() - started).toBeLessThan(1_000);
  });
});
