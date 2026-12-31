import { describe, expect, it } from "vitest";
import { garage, garageSet, list } from "../../../../test/rating-fixed";
import { checkResult, type RuleResultCondition } from "../rules/result";
import type { RuleSource } from "../rules/record";
import { withParts } from "../built-parts";
import { ratingsPart } from "./hand-over-ratings";
import type { NoRate } from "./reply";
import { reviewRating, withTax } from "./review";
import { RATING_SETTINGS } from "./settings";

// The tables and the sections with an amount that the rating does not use (slice 12 Part B Task 24). The scheme is made up.

const set = garageSet(list("ToolKind", "Small", "Large"));
const GROUP = "These words are not in the rating";
const REASONS = ["question", "rule", "document", "test-case", "open-point", "summary", "method", "other-subject"] as const;
const table = (title: string, header: string, ...rows: string[]) => `## ${title}\n\n${[header, "| --- | --- |", ...rows].join("\n")}\n`;
const STOCK = table("4. Premiums by kind", "| Kind of stock | Premium |", "| Small tools | £6.50 |", "| Large tools | £9.50 |");

// more: the text after the last section. The reply gives each of its rows one reason.
function read(more: string, reason: NoRate["reason"] = "summary", own = set) {
  const rows = more.split("\n").filter((line) => line.startsWith("| ") && !line.includes("---")).filter((_, index) => index > 0);
  return garage(own, null, { "- A renewal": `- A renewal has an uplift of 5%\n\n${more}` }, (reply, id) => ({ ...reply, noRate: [...(reply.noRate ?? []), ...rows.flatMap((row) => { try { return [{ unitId: id(row), reason }]; } catch { return []; } })] }));
}
const review = (more: string, { reason, accepted = [], own = set }: { reason?: NoRate["reason"]; accepted?: RuleSource[]; own?: typeof set } = {}) =>
  reviewRating({ read: withTax(read(more, reason, own).spec), set: own, edits: [], settings: RATING_SETTINGS, cases: [], rules: { levels: [7], accepted } });
const tablesOf = (own: ReturnType<typeof review>) => own.open.filter(({ label, blocks }) => label === GROUP && blocks).flatMap(({ texts = [] }) => texts.filter(({ table: isTable }) => isTable !== undefined));
const rule = (question: string, test: RuleResultCondition["test"], answer: string, unitId = "other"): RuleSource => {
  const checked = checkResult({ unitId, kind: "refer", anyOf: [[{ question, measure: "answer", test, answers: [answer] }]], reason: `${question} needs a review`, authorityLevel: 7, endorsement: null, untested: null, untestedKinds: [] }, { set, endorsements: [] });
  if (!checked.ok) throw new Error(JSON.stringify(checked.faults));
  return { result: checked.result, reference: null };
};

describe("A table with an amount that no item uses", () => {
  it.each(REASONS)("gives one blocking line, with the reason %s of the model", (reason) => {
    const found = tablesOf(review(STOCK, { reason }));
    expect(found).toHaveLength(1);
    expect(found[0]!.label).toBe("4. Premiums by kind");
    expect(found[0]!.text).toContain('"Kind of stock | Premium" has 2 rows');
    expect(found[0]!.text).toContain("£6.50 and £9.50");
    expect(found[0]!.text).toContain("The model said");
  });

  it("gives a line for percentages, and for numbers under a header with a word of a price", () => {
    expect(tablesOf(review(table("4. Years of trade", "| Years | Loading |", "| 1 | 30% |", "| 2 | 15% |")))).toHaveLength(1);
    expect(tablesOf(review(table("4. Kinds", "| Kind | Rate per mille |", "| Small | 0.85 |", "| Large | 1.20 |")))[0]!.text).toContain("0.85 and 1.20");
  });

  it("gives no line for a table with no amount, and none for a table that an item uses in part", () => {
    expect(tablesOf(review(table("4. Premium notes", "| Item | Note |", "| Schedule | Shows the premium |")))).toEqual([]);
    expect(tablesOf(review(""))).toEqual([]);
  });

  // The sentence has a price, so the model gets the section. The table has no word of a price.
  const LIMITS = `${table("4. Questions about the stock", "| Question | Note |", "| Value of the stock (StockSI) | Refer over £80,000 |")}\nThe premium can be £1.\n`;
  const rowsOf = (own: ReturnType<typeof review>) => tablesOf(own).flatMap(({ table: one }) => one?.unitIds ?? []);
  it("leaves out a row only when an accepted rule comes from that row", () => {
    const [row] = rowsOf(review(LIMITS));
    expect(tablesOf(review(LIMITS, { accepted: [rule("MP_StockSI", "more-than", "80000", row)] }))).toEqual([]);
    expect(tablesOf(review(LIMITS, { accepted: [rule("MP_StockSI", "more-than", "80000")] }))).toHaveLength(1);
  });

  it.each([
    ["its text", table("4. Closed sites", "| Days closed | Action |", "| 31 to 90 days | 25% loading, referral, and endorsement |", "| 91 days or more | 50% loading, referral, and endorsement |")],
    ["its header", table("4. Closed sites", "| Days closed | Loading and referral |", "| 31 to 90 days | 25% |", "| 91 days or more | 50% |")],
    ["the title of its section", table("4. Loadings for closed sites", "| Days closed | Action |", "| 31 to 90 days | Refer, 25% |", "| 91 days or more | Refer, 50% |")],
  ])("stays when each row has its own accepted referral and a word of a price is in %s", (_, more) => {
    const rows = rowsOf(review(more, { reason: "rule" }));
    expect(rows).toHaveLength(2);
    const accepted = rows.map((row) => rule("MP_StockSI", "more-than", "80000", row));
    expect(tablesOf(review(more, { reason: "rule", accepted }))).toHaveLength(1);
  });

  it("stays when a rule of one of its two rows is accepted", () => {
    const [first] = rowsOf(review(STOCK));
    expect(tablesOf(review(STOCK, { accepted: [rule("MP_StockSI", "more-than", "80000", first)] }))).toHaveLength(1);
  });

  it("keeps a table of loadings when a rule or a question has the same numbers and the same word", () => {
    const own = garageSet({ ...list("GlassShare", "10%", "25%", "50%"), text: "Glass roof percentage" }, { ...list("TradeYears", "5 years", "10 years", "15 years"), text: "Trading years" });
    const roof = table("4. Loadings", "| Feature | Percentage |", "| Glass roof | 25% |");
    expect(tablesOf(review(roof, { own, accepted: [rule("MP_StockSI", "more-than", "25")] }))).toHaveLength(1);
    expect(tablesOf(review(roof, { own }))).toHaveLength(1);
    expect(tablesOf(review(table("4. Loadings", "| Business | Percentage |", "| 5 trading years | 5% |"), { own }))).toHaveLength(1);
  });

  it("needs no new answer when an accepted rule takes a table away", () => {
    const both = `${STOCK}\n${LIMITS.replace("4.", "5.")}`;
    const [open] = review(both).open.filter(({ label }) => label === GROUP);
    const edits = [{ kind: "agree" as const, item: open!.item, reason: open!.reason, label: open!.label }];
    const later = reviewRating({ read: withTax(read(both).spec), set, edits, settings: RATING_SETTINGS, cases: [], rules: { levels: [7], accepted: [rule("MP_StockSI", "more-than", "80000", rowsOf(review(LIMITS.replace("4.", "5.")))[0])] } });
    expect(later.open.filter(({ label }) => label === GROUP)).toEqual([]);
  });
});

describe("A section that the model does not get", () => {
  const notes = (more: string) => {
    const own = review(more);
    const part = ratingsPart({ review: own, settings: RATING_SETTINGS, units: [] });
    return { own, notes: withParts({ set, lookups: [] }, { ratings: part }).added.notes };
  };

  it.each([
    ["a table of percentages", table("4. Areas", "| Area | Percentage |", "| North | 30% |")],
    ["a table of amounts", table("4. Areas", "| Kind | Amount |", "| Small | £30 |")],
    ["a sentence", "## 4. Areas\n\nA site in the north adds 30%.\n"],
  ])("has its title on the page and in the hand over: %s", (_, more) => {
    const found = notes(more);
    expect(found.own.spec.notSent).toEqual(["4. Areas"]);
    expect(found.own.open.filter(({ blocks, texts }) => blocks && texts?.some(({ label }) => label === "4. Areas"))).toEqual([]);
    expect(found.notes.filter((note) => note.includes('"4. Areas"'))).toHaveLength(1);
  });

  it("has no line with no amount", () => expect(notes("## 4. Areas\n\nWe work in the north.\n").own.spec.notSent).toBeUndefined());
});
