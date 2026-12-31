import { describe, expect, it } from "vitest";
import { isOtherBlock } from "../../../../test/rating-amounts";
import { question } from "../../../../test/question-set-builder";
import { list, readOf, yesNo } from "../../../../test/rating-fixed";
import { caseOf, COVERS, itemsOf, netsOf, review as reviewOf, school, set as schoolSet, TEXT } from "../../../../test/rating-school";
import type { NoRate } from "./reply";
import type { QuestionSet } from "../../question-set/types";
import { ratingReferrals, ratingsPart } from "./hand-over-ratings";
import { LEFT_TEXTS } from "./left-texts";
import { reviewRating, withTax } from "./review";
import { RATING_SETTINGS } from "./settings";
import { rateUnits } from "./units";
import { specSections } from "../spec-sections";
import { EACH_CASE } from "./unpriced";

// A rating with no price that each case pays (slice 12 Part B Task 24). The client chooses the saddles and the tickets, and each one has a rate.
// The scheme is made up.

const STABLES = "- The stables: £2.00 for each £1,000 of the value";
const withQuestions = (...own: ReturnType<typeof question>[]): QuestionSet => ({ ...schoolSet, questionPages: schoolSet.questionPages.map((page, index) => (index === 0 ? { ...page, questions: [...page.questions, ...own] } : page)) });
const trophies = withQuestions(yesNo("TrophyYN", "Do you want cover for trophies?"));
const read = (line: string, set: QuestionSet = schoolSet, more = "", reason: NoRate["reason"] = "other-subject") =>
  readOf(TEXT().replace(STABLES, line) + more, set, (id) => ({ covers: COVERS.slice(1), items: itemsOf((start) => (start === "- The stables" ? "" : id(start))).filter(({ label }) => label !== "Stables"), noRate: more.includes("The riders") ? [{ unitId: id("The riders"), reason }] : [] }));
const review = (got: ReturnType<typeof read>, set: QuestionSet = schoolSet, more: Partial<typeof RATING_SETTINGS> = {}) =>
  reviewRating({ read: withTax(got.spec), set, edits: [], settings: { ...RATING_SETTINGS, ...more }, cases: [{ id: "a", label: "", priced: caseOf({ SaddlesYN: "Yes", SaddleValue: "40000", TicketsYN: "No" }) }], rules: { levels: [7] } });
const asked = (found: ReturnType<typeof review>) => found.open.filter(({ label }) => label === EACH_CASE);
const views = (found: ReturnType<typeof review>) => found.noPrice.map(({ cover, state, always }) => [cover, state, always ?? false]);

describe("A rating with no price that each case pays", () => {
  it.each([
    "- The starting price comes from the number of horses",
    "- Each pony adds a charge of its own",
    "- The premium depends on the size of the yard",
    "- The rates for the ponies will follow",
    "- We send the price list for the ponies later",
    "- The premiums for the ponies are in another file",
  ])("refers each case by default for: %s", (line) => {
    const got = read(line);
    const found = review(got);
    expect([got.aside, got.wrong]).toEqual([[], []]);
    // 0.50% of 40,000
    expect(netsOf(found)).toEqual(["200.00"]);
    expect(views(found)).toEqual([["The base premium", "refers", true]]);
    expect(asked(found)).toEqual([expect.objectContaining({ does: "Refer each case", reason: `Each case of this scheme refers to an underwriter, because the rating has no price that each case pays. The specification says: "${line.slice(2)}" (1. Rates). You can take out this rule.` })]);
    expect(asked(found)[0]!.blocks).toBeUndefined();
    expect(ratingReferrals(found).filter(({ result }) => result.rules.some((tests) => tests.length === 0))).toHaveLength(1);
  });

  const table = (header: string, ...rows: string[]) => `\n## 9. Ponies\n\n| ${header} |\n| --- | --- |\n${rows.map((row) => `| ${row} |`).join("\n")}\n`;
  it.each([
    ["an empty column", table("Pony | Base premium", "Small | ", "Large | ")],
    ["TBC", table("Pony | Premium", "Small | TBC", "Large | tbc")],
    ...["POA", "As agreed", "See schedule", "Awaited", "To be decided", "£ TBC", "Rate TBC", "TBC by insurer"].map((cell): [string, string] => [cell, table("Pony | Premium", `Small | ${cell}`)]),
    ["to follow", table("Pony | Rate", "Small | to follow")],
    ["a line", table("Pony | Price", "Small | -", "Large | -")],
    ["a sign only", table("Pony | Charge", "Small | £", "Large | £")],
    ["a row with a price label", table("Item | Amount", "Base premium | TBC")],
    ["an empty cell beside a price label", table("Item | Amount", "Base premium | ")],
    ["a label with a sign", "\n## 9. Ponies\n\nBase premium: £\n"],
    ["a label with TBC", "\n## 9. Ponies\n\n- Base premium: TBC\n"],
    ["a label with to be confirmed", "\n## 9. Ponies\n\n- Base premium: to be confirmed\n"],
  ])("refers each case for a price with no amount: %s", (_, more) => {
    const found = review(read("", schoolSet, more));
    expect(views(found)).toEqual([["The base premium", "refers", true]]);
    expect(asked(found)).toHaveLength(1);
    expect(asked(found)[0]!.reason).toContain("(9. Ponies)");
  });

  it("names a table one time", () => {
    expect(asked(review(read("", schoolSet, table("Pony | Base premium", "Small | ", "Large | ", "Tall | "))))[0]!.reason).toContain('The specification says: "Pony | Base premium: Small, with no amount in 3 rows" (9. Ponies). You');
  });

  it.each([
    ["a table with a price in another row", table("Pony | Premium", "Small | £15", "Large | -")],
    ["a table of a cover with a price", table("Tickets | Premium", "Small | TBC")],
    ["a section of a cover with a price", table("Zone | Premium", "North | TBC").replace("9. Ponies", "9. Tickets")],
    ["an empty result beside a filled rate", "\n## 9. Ponies\n\n| Pony | Rate | Premium |\n| --- | --- | --- |\n| Small | 0.5% | |\n| Large | 0.7% | |\n"],
    ...["N/A", "Refer", "£0.00"].map((cell): [string, string] => [cell, table("Pony | Premium", `Small | ${cell}`)]),
    ["a column that is about a rate", table("Pony | Affects the rate", "Small | -")],
    ["a table of questions", table("Question | Rate", "How many ponies | -")],
    ["a table of documents", table("Document | Charge", "Photo of the pony | -")],
    ["a table with no price column", table("Pony | Note", "Small | -")],
    ["a minimum", table("Pony | Minimum premium", "Small | TBC")],
    ["a loading", "\n## 9. Ponies\n\n- Loading rate: TBC\n"],
    ["a line before a list", "\n## 9. Ponies\n\nPremiums:\n\n- Ponies are small\n"],
    ["a title in a table", table("Item | Note", "Premiums | ", "Ponies | small")],
  ])("refers no case for %s", (_, more) => {
    expect(views(review(read("", schoolSet, more)))).toEqual([]);
  });

  it("refers only the cover when the row names one with its own question", () => {
    expect(views(review(read("", trophies, table("Cover | Premium", "Trophies | TBC")), trophies))).toEqual([["Trophies", "refers", false]]);
  });

  it("gives a price when the person takes the rule out", () => {
    const found = review(read("- Each pony adds a charge of its own"), schoolSet, { pricedWithout: ["The base premium"] });
    expect([views(found), asked(found)]).toEqual([[["The base premium", "without", true]], []]);
  });

  it("finds the text in a section that the model did not get", () => {
    const got = read("", schoolSet, "\n## 9. Ponies\n\nEach pony adds a charge of its own.\n");
    expect(asked(review(got))).toHaveLength(1);
  });

  it.each([
    "",
    "- The premium is the total of the covers that the client chooses",
    "- The client pays a premium for each cover",
    "- The premium is due before the cover starts",
    "- We do not refund the premium",
    "- The saddles have a premium by their value",
    "- The premium depends on previous claims",
    "- The office looks at a new yard first, and then the rider gets a price",
    "- The rates are as follows",
    "- The ponies do not have a charge",
    "- Each policy has a minimum premium",
  ])("refers no case when the client chooses the covers and each one has a price: %s", (line) => {
    const found = review(read(line));
    expect([views(found), asked(found)]).toEqual([[], []]);
  });

  it("refers no case when one cover has a price in each case", () => {
    const found = reviewOf([], school(undefined, undefined, COVERS, schoolSet, (all) => all.replace(STABLES, `${STABLES}\n- Each pony adds a charge of its own`)));
    expect([views(found), asked(found)]).toEqual([[], []]);
  });

  it("refers only the cover when the text names one with its own question", () => {
    const found = review(read("- The trophies have a premium of their own, and it comes later", trophies), trophies);
    expect([views(found), asked(found)]).toEqual([[["Trophies", "refers", false]], []]);
    expect(found.noPrice[0]!.chosenBy).toEqual([{ question: "TrophyYN", answer: "Yes" }]);
  });

  it("does not take a question about another thing for the question of a cover", () => {
    const set = withQuestions(yesNo("PonyYN", "Is each pony healthy?"), list("Pony", "Small", "Large"));
    expect(views(review(read("- Each pony adds a charge of its own", set), set))).toEqual([["The base premium", "refers", true]]);
  });
});

describe("An amount beside a word for a charge", () => {
  const section = (text: string) => specSections(`# A\n\n## Bibs\n\nThe riders wear bibs.\n\n${text}\n`);

  it.each(["We hand them out because we charge £45 for each set.", "Each set costs £45.", "The cost of a set is £45.", "A set is charged at £45.", "The price is £45.", "| Set | Cost |\n| --- | --- |\n| Red | 45 |"])("sends the section: %s", (text) => {
    expect(rateUnits(section(text)).notSent.map(({ text: own }) => own)).toEqual(["# A"]);
  });

  it("does not send a limit that is beside no word for a charge", () => {
    expect(rateUnits(section("We cover up to £500 of bibs. The rider pays the cost.")).groups).toEqual([]);
  });

  it.each(["other-subject", "document", "rule"] as const)("blocks when the model gives no item for it and says: %s", (reason) => {
    const found = review(read("", schoolSet, "\n## 9. Bibs\n\nThe riders wear bibs, because we charge £45 for each set.\n", reason));
    const [left] = found.open.filter(({ label }) => label === LEFT_TEXTS);
    expect([left?.blocks, left?.reason.includes("we charge £45 for each set")]).toEqual([true, true]);
  });
});

describe("The hand-over after the person agreed", () => {
  it("names each charge with no price", () => {
    const more = "\n## 9. Bibs\n\nThe riders wear bibs, because we charge £45 for each set. Bibs are red.\n";
    const got = read(`${STABLES.replace("£2.00 for each £1,000 of the value", "each pony adds a charge of its own")}`, schoolSet, more);
    const first = review(got);
    const edits = first.open.filter(({ label }) => label === LEFT_TEXTS).map(({ item, label, reason }) => ({ kind: "agree" as const, item, label, reason }));
    expect(edits).toHaveLength(1);
    const found = reviewRating({ read: withTax(got.spec), set: schoolSet, edits, settings: RATING_SETTINGS, cases: [], rules: { levels: [7] } });
    expect(found.open.filter(isOtherBlock)).toEqual([]);
    const part = ratingsPart({ review: found, settings: RATING_SETTINGS, units: [] })({ set: schoolSet, parts: { rules: [] } } as never);
    const [note] = (part.notes ?? []).filter((text) => text.startsWith("The rating does not use these texts about a charge"));
    expect(note).toContain('"The stables: each pony adds a charge of its own" (1. Rates)');
    expect(note).toContain('"The riders wear bibs, because we charge £45 for each set" (9. Bibs)');
    expect(note).not.toContain("Bibs are red");
  });
});
