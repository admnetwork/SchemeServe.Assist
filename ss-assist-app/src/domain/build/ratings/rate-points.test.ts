import { describe, expect, it } from "vitest";
import { question } from "../../../../test/question-set-builder";
import { answers, givenCell, givenItem, type UnitId } from "../../../../test/rating-read";
import { caseOf, COVERS, rate, schoolSet } from "../../../../test/rating-school";
import { list, readOf } from "../../../../test/rating-fixed";
import type { QuestionSet } from "../../question-set/types";
import { changeResult, type RatingEdit } from "./edits";
import type { GivenItem } from "./reply";
import { reviewRating, withTax } from "./review";
import { RATING_SETTINGS } from "./settings";

// A percentage that the text adds to the rate, and not to the premium (slice 12 Part B Task 24). Each text is made up. The hand calculations
// are in the comments.

const base = schoolSet();
const set: QuestionSet = { ...base, questionPages: base.questionPages.map((page, index) => (index === 0 ? { ...page, questions: [...page.questions, list("Leather", "Plain", "Stitched"), { ...question("ShowsYN", "YesNo"), text: "Are the saddles used at shows?" }] } : page)) };
const yesNo = (id: UnitId, start: string, value: string, more: Partial<GivenItem> = {}): GivenItem =>
  givenItem("Shows", "loading", [givenCell(id(start), "Shows", value, [answers("Yes")]), givenCell(id(start), "No shows", null, [answers("No")], { result: "no-change" })], { covers: ["Saddles"], factors: [{ question: "ShowsYN", fact: "Shows" }], ...more });
const read = (words: string, value = "0.15", more: Partial<GivenItem> = {}) => readOf(`# Riding School Scheme\n\n## 1. Saddle rates\n\n| Leather | Rate, % of the value |\n| --- | --- |\n| Plain | 0.50% |\n| Stitched | 0.80% |\n\n${words}\n\n- Previous claims: 10% loading\n`, set, (id) => ({
  covers: [COVERS[1]!],
  items: [
    givenItem("Saddles", "percent-of-sum-insured", [givenCell(id("| Plain"), "Plain", "0.50", [answers("Plain")]), givenCell(id("| Stitched"), "Stitched", "0.80", [answers("Stitched")])], { target: "cover", cover: "Saddles", factors: [{ question: "Leather", fact: "The leather" }] }),
    yesNo(id, words.slice(0, 12), value, more),
    givenItem("Previous claims", "loading", [givenCell(id("- Previous"), "Claims", "10", [answers("Yes")]), givenCell(id("- Previous"), "None", null, [answers("No")], { result: "no-change" })], { covers: ["Saddles"], factors: [{ question: "ClaimsYN", fact: "Claims" }] }),
  ],
}));
const own = (Leather: string, ShowsYN: string, ClaimsYN = "No") => caseOf({ SaddleValue: "100000", Leather, ShowsYN, ClaimsYN });
const cases = [own("Plain", "No"), own("Plain", "Yes"), own("Stitched", "Yes", "Yes")];
const reviewOf = (got: ReturnType<typeof read>, change: (edits: RatingEdit[]) => RatingEdit[] = (edits) => edits) => {
  const tax = withTax(got.spec);
  return reviewRating({ read: tax, set, edits: change(changeResult(tax, [], "ipt", 0, { state: "built", value: "12" })), settings: RATING_SETTINGS, cases: cases.map((priced, index) => ({ id: `${index}`, label: "", priced })), rules: { levels: [7] } });
};
const nets = (found: ReturnType<typeof reviewOf>) => found.examples.map(({ now }) => ("amounts" in now ? now.amounts.net : now.text));
const asked = (found: ReturnType<typeof reviewOf>) => found.open.filter(({ reason }) => /(?:to|on) the rate/.test(reason)).map(({ reason, does, blocks }) => [reason, does, blocks]);

describe("A percentage that goes on the rate", () => {
  it.each([
    "For saddles used at shows we add 0.15% to the rate.",
    "For saddles used at shows, the price has a further 0.15% on top of each rate above.",
    "Saddles used at shows: the rate is 0.15 percentage points higher.",
  ])("gives each rate a second row, and asks: %s", (words) => {
    const got = read(words);
    expect([got.aside, got.wrong]).toEqual([[], []]);
    const found = reviewOf(got);
    expect([found.faults, found.notEqual]).toEqual([[], []]);
    // 100,000 x 0.50% = 500. 100,000 x 0.65% = 650. 100,000 x 0.95% x 1.10 = 1,045.
    expect(nets(found)).toEqual(["500.00", "650.00", "1045.00"]);
    expect(asked(found)).toEqual([[`The specification says: "${words.slice(0, -1)}". The rating adds 0.15% to the rate, so 0.50% becomes 0.65%. It is no percentage of the premium. Say if this is correct.`, "Add it to the rate", true]]);
  });

  it("follows a change of the first rate", () => {
    const got = read("For saddles used at shows we add 0.15% to the rate.");
    const { id } = got.spec.items.find(({ target }) => target.kind === "cover")!;
    const found = reviewOf(got, (edits) => changeResult(got.spec, edits, id, 0, { state: "built", value: "0.40" }));
    // 100,000 x 0.40% = 400. 100,000 x 0.55% = 550.
    expect(nets(found).slice(0, 2)).toEqual(["400.00", "550.00"]);
    expect(found.notEqual).toEqual([]);
  });

  it("blocks when it cannot build it", () => {
    const found = reviewOf(read("For saddles used at shows we add 0.15% to the rate.", "0.15", { covers: null }));
    expect(asked(found)).toEqual([['The specification says: "For saddles used at shows we add 0.15% to the rate". Assist cannot add it to the rate here, so the rating uses 0.15% of the premium, and the price is then wrong. Leave this item out, or change the rates.', "Use a percentage of the premium", true]]);
  });

  // No word of the text decides this. The size does: a loading of 0.15% beside a rate of 0.80% changes the premium by almost nothing.
  it.each([
    ["For saddles used at shows, the saddle rate is 0.15% higher.", "0.15", null],
    ["A 0.15% increase in the saddle rate applies to saddles used at shows.", "0.15", null],
    ["Saddles used at shows cost an extra 0.15%.", "0.15", null],
    ["Saddles used at shows cost an extra 0.80%.", "0.80", ["Saddles"]],
    ["Saddles used at shows: load by 0.15%.", "0.15", ["Saddles"]],
  ])("blocks a percentage that is not larger than the rate, in each form of words: %s", (words, value, covers) => {
    const found = reviewOf(read(words, value, { covers }));
    expect(asked(found)).toEqual([[`The specification says: "${words.slice(0, -1)}". The rating uses ${value}% of the premium. The largest rate of these covers is 0.80%, so the text can mean that ${value}% goes on the rate, and the price is then wrong. Say if this is correct, or change the rates.`, "Use a percentage of the premium", true]]);
  });

  // The loading of 0.81% is larger than each rate, and it is still almost nothing beside the premium.
  it("blocks each percentage below 1%", () => {
    const [entry, ...others] = asked(reviewOf(read("Saddles used at shows cost an extra 0.81%.", "0.81")));
    expect([entry![2], others]).toEqual([true, []]);
    expect(entry![0]).toContain("The rating uses 0.81% of the premium. This is almost nothing, so the text can mean that 0.81% goes on the rate");
  });

  it.each([
    ["Saddles used at shows: 0.20% more.", "0.20", "4.00", 1],
    ["Saddles used at shows: 1.5% more.", "1.5", "20.00", 1],
    ["Saddles used at shows: 2.5% more.", "2.5", "20.00", 0],
    ["Saddles used at shows: add 1.5% to the premium.", "1.5", "20.00", 0],
  ])("compares with a rate for each £1,000 as a percentage: %s", (words, value, rateOf, count) => {
    const got = readOf(`# Riding School Scheme\n\n## 1. Saddle rates\n\n- Saddles: £${rateOf} for each £1,000 of the value\n\n${words}\n`, set, (id) => ({ covers: [COVERS[1]!], items: [rate("Saddles", "rate-per-1000", id("- Saddles"), rateOf), yesNo(id, words.slice(0, 12), value)] }));
    expect(asked(reviewOf(got as ReturnType<typeof read>))).toHaveLength(count);
  });

  it.each([
    ["For saddles used at shows we add 0.15% to the premium.", "0.15"],
    ["Saddles used at shows: a loading of 0.15% of the premium.", "0.15"],
  ])("asks nothing when the text says that it is on the premium: %s", (words, value) => {
    expect(asked(reviewOf(read(words, value)))).toEqual([]);
  });

  it("still asks when the words about the premium are for another number", () => {
    expect(asked(reviewOf(read("Saddles used at shows cost 0.15% more, and never less than 10% of the premium.", "0.15")))).toHaveLength(1);
    expect(reviewOf(read("Saddles used at shows: a loading of 0.15% of the premium rate.", "0.15")).open.filter(({ blocks, reason }) => blocks && reason.includes('0.15% is a percentage of "the premium rate"'))).toHaveLength(1);
  });

  it.each([["Saddles used at shows cost an extra 2%.", "2"]])("asks nothing for a percentage that is larger than each rate: %s", (words, value) => {
    expect(asked(reviewOf(read(words, value)))).toEqual([]);
  });

  // One rate for all of the saddles, and one loading of the text.
  const plain = (rateText: string, basis: GivenItem["basis"], rateOf: string, words: string, value: string) =>
    readOf(`# Riding School Scheme\n\n## 1. Saddle rates\n\n- Saddles: ${rateText}\n\n${words}\n`, set, (id) => ({ covers: [COVERS[1]!], items: [rate("Saddles", basis, id("- Saddles"), rateOf), yesNo(id, words.slice(0, 12), value)] })) as ReturnType<typeof read>;

  // 0.45% is more than ten times each of these rates, and it still goes on the rate.
  it.each<[string, GivenItem["basis"], string, string, string]>([
    ["£0.20 for each £1,000 of the value", "rate-per-1000", "0.20", "For saddles used at shows we add 0.45% to the rate.", "0.45"],
    ["0.04% of the value", "percent-of-sum-insured", "0.04", "For saddles used at shows we add 0.45% to the rate.", "0.45"],
    ["0.04% of the value", "percent-of-sum-insured", "0.04", "For saddles used at shows, increase the rate by 0.45%.", "0.45"],
    ["0.04% of the value", "percent-of-sum-insured", "0.04", "For saddles used at shows we add 3% to the saddle rate.", "3"],
  ])("blocks a percentage on the rate that is ten times the rate or more: %s, %s, %s, %s", (rateText, basis, rateOf, words, value) => {
    expect(asked(reviewOf(plain(rateText, basis, rateOf, words, value)))).toMatchObject([[expect.stringContaining(words.slice(0, -1)), "Use a percentage of the premium", true]]);
  });

  it.each([
    ["Saddles used at shows cost an extra 2.5% of the value of the saddles.", "2.5", "the value of the saddles"],
    ["Saddles used at shows: another 12 per cent of what the saddles are worth, for each year.", "12", "what the saddles are worth"],
    ["Saddles used at shows cost 2.5% of the premium rate more.", "2.5", "the premium rate more"],
  ])("blocks a percentage of another thing than the premium, whatever its size: %s", (words, value, thing) => {
    const found = reviewOf(plain("0.40% of the value", "percent-of-sum-insured", "0.40", words, value));
    expect(found.open.filter(({ reason }) => reason.includes("is a percentage of")).map(({ reason, blocks }) => [reason, blocks])).toEqual([[`The specification says: "${words.slice(0, -1)}". There, ${value}% is a percentage of "${thing}". The rating uses ${value}% of the premium, and the price is then wrong. Say if this is correct, or change the rates.`, true]]);
  });

  it.each([
    ["Saddles used at shows: a loading of 12% of the premium.", "12"],
    ["Saddles used at shows cost 12% of the saddle premium more.", "12"],
    ["Saddles used at shows cost 12% more. Of the clients, few have them.", "12"],
    ["Saddles used at shows cost 12% more, when over 5% of the value is on show.", "12"],
  ])("asks nothing about a percentage of the premium, or of another number: %s", (words, value) => {
    expect(reviewOf(plain("0.40% of the value", "percent-of-sum-insured", "0.40", words, value)).open.filter(({ reason }) => /is a percentage of|on the rate/.test(reason))).toEqual([]);
  });

  it("reads what the header of the column says", () => {
    const table = (header: string) => readOf(`# Riding School Scheme\n\n## 1. Saddle rates\n\n- Saddles: 0.40% of the value\n\n| Shows, % of the year | ${header} |\n| --- | --- |\n| Used at shows | 2.5% |\n`, set, (id) => ({ covers: [COVERS[1]!], items: [rate("Saddles", "percent-of-sum-insured", id("- Saddles"), "0.40"), yesNo(id, "| Used at", "2.5")] })) as ReturnType<typeof read>;
    const things = (header: string) => reviewOf(table(header)).open.flatMap(({ reason }) => /is a percentage of "([^"]*)"/.exec(reason)?.[1] ?? []);
    expect([things("Loading, % of the value"), things("Loading, % of the premium"), things("Loading")]).toEqual([["the value"], [], []]);
  });

  it.each([["For saddles used at shows we add 15% to the premium.", "15"], ["For saddles used at shows we add 15% to the rate.", "15"]])("keeps a percentage of the premium: %s", (words, value) => {
    const found = reviewOf(read(words, value));
    // 500 x 1.15 = 575. 800 x 1.15 x 1.10 = 1,012.
    expect(nets(found)).toEqual(["500.00", "575.00", "1012.00"]);
    // "To the rate" can be 15 points, so the person says it.
    expect(asked(found).map(([reason, , blocks]) => [reason, blocks])).toEqual(words.includes("premium") ? [] : [['The specification says: "For saddles used at shows we add 15% to the rate". The rating uses 15% of the premium. The text can also mean that 15% goes on the rate, and the price is then wrong. Say if this is correct, or change the rates.', true]]);
  });
});
