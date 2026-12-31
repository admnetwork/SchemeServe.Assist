import { describe, expect, it } from "vitest";
import { givenCell, givenItem } from "../../../../test/rating-read";
import { garageSet, readOf } from "../../../../test/rating-fixed";
import { withParts } from "../built-parts";
import { ratingsPart, RATINGS_HAND_OVER_TEXT as TEXT } from "./hand-over-ratings";
import { NO_RATING } from "./left-texts";
import type { GivenItem, NoRate } from "./reply";
import { reviewRating, withTax } from "./review";
import { RATING_SETTINGS } from "./settings";

// A specification with prices, and a model that gives no item that Assist can build (slice 12 Part B Task 24). The kite school is made up.

const set = garageSet();
const TABLE = "## 1. Lessons\n\n| Kind of lesson | Premium |\n| --- | --- |\n| Beach | £40 |\n| Sea | £90 |\n";
const SENTENCE = "## 2. Season\n\nThe premium for June is £12. Kites are fun. The fee doubles in July.\n";
const AREAS = "## 3. Areas\n\n| Area | Percentage |\n| --- | --- |\n| North | 30% |\n";
const PLAIN = "## 4. Notes\n\nThe certificate shows the premium.\n";

function read(text: string, reason: NoRate["reason"] = "summary", items: (id: (start: string) => string) => GivenItem[] = () => []) {
  const rows = text.split("\n").filter((line, index, all) => line !== "" && !line.startsWith("#") && !line.includes("---") && !(all[index + 1] ?? "").includes("---"));
  return readOf(`# Kite School\n\n${text}`, set, (id) => {
    const own = items(id);
    const used = own.flatMap(({ cells }) => cells.map(({ unitId }) => unitId));
    return { covers: [], items: own, noRate: rows.flatMap((row) => { try { return used.includes(id(row)) ? [] : [{ unitId: id(row), reason }]; } catch { return []; } }) };
  }).spec;
}
function look(spec: ReturnType<typeof read>, isAccepted = false) {
  const input = { read: withTax(spec), set, settings: RATING_SETTINGS, cases: [] };
  const first = reviewRating({ ...input, edits: [] });
  const review = isAccepted ? reviewRating({ ...input, edits: first.open.map(({ item, label, reason }) => ({ kind: "agree" as const, item, label, reason })) }) : first;
  const { reasons, notes } = withParts({ set, lookups: [] }, { ratings: ratingsPart({ review, settings: RATING_SETTINGS, units: [] }) }).added;
  return { review, reasons, notes: notes.join("\n") };
}

describe("A specification with prices and no rating", () => {
  it("names each table, each sentence with a price, and each section that was not sent", () => {
    const { review, reasons, notes } = look(read(`${TABLE}\n${SENTENCE}\n${AREAS}\n${PLAIN}`, "rule"));
    expect(review.read.items).toEqual([]);
    const [open, ...more] = review.open;
    expect(more).toEqual([]);
    expect(open).toMatchObject({ item: NO_RATING, blocks: true });
    expect(open!.texts!.map(({ label }) => label)).toEqual(["1. Lessons", "2. Season", "2. Season"]);
    expect(open!.texts![1]).toMatchObject({ text: "The premium for June is £12", note: "The model said that it is a rule." });
    expect(reasons).toEqual([TEXT.acceptNoRating]);
    for (const text of [TEXT.noRate, "£40 and £90", "The premium for June is £12", "The fee doubles in July", "it is a rule", '"3. Areas"']) expect(notes).toContain(text);
    expect(notes).not.toContain("Kites are fun");
    expect(notes).not.toContain("The certificate");
  });

  it("needs one answer, and then the hand over keeps the lines", () => {
    const { reasons, notes } = look(read(`${TABLE}\n${SENTENCE}`), true);
    expect(reasons).toEqual([]);
    expect(notes).toContain("£40 and £90");
    expect(notes).toContain("The premium for June is £12");
  });

  it("asks for an item with a price that Assist cannot build", () => {
    const spec = read("## 1. Lessons\n\nThe premium for a lesson is £40.\n", "summary", (id) => [givenItem("Lesson", "flat-premium", [givenCell(id("The premium"), "Lesson", "77")])]);
    const { reasons, notes } = look(spec);
    expect(reasons).toEqual([TEXT.acceptNoRating]);
    expect(notes).toContain("Lesson is not in the rating.");
    expect(look(spec, true).reasons).toEqual([]);
  });

  it("says that SchemeServe gives no price, and asks nothing, when the text has no price", () => {
    const { reasons, notes } = look(read(PLAIN));
    expect(reasons).toEqual([]);
    expect(notes).toContain("SchemeServe gives no price for this scheme before it has a rating");
  });

  it("names the sentences of each section when the rating has a tax only", () => {
    const spec = read(`${SENTENCE}\n## 5. Tax\n\nIPT is 12%.\n`, "summary", (id) => [givenItem("IPT", "tax", [givenCell(id("IPT"), "IPT", "12")])]);
    const { review } = look(spec);
    expect(review.read.items).toHaveLength(1);
    expect(review.open.flatMap(({ texts = [] }) => texts.map(({ text }) => text))).toContain("The premium for June is £12");
  });
});
