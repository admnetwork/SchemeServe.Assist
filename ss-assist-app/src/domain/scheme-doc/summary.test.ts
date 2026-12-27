import { describe, expect, it } from "vitest";
import { rawRule } from "../../../test/chat-reads";
import { endorsement, noteFor, notesLookup, ok, readsWith, refer } from "../../../test/scheme-facts";
import { schemeFacts } from "./facts";
import { buildSummary, checkSentences, hasFigures, parseSentences, sentItem, SUMMARY_PARTS, summaryInput, summaryUnits, unitsCover, type ModelSentence, type SummaryItem, type SummaryUnit } from "./summary";
import type { FactReads } from "./types";

// The items, the units, and the check of the summary (slice 13 Task 33). Every name and value is made up.

const factsOf = (over: Partial<FactReads> = {}) => schemeFacts(readsWith(over), (html) => html.replace(/<[^>]*>/g, "")).facts;
const inputOf = (over: Partial<FactReads> = {}) => summaryInput(factsOf(over));
const decline = (id: number, over = {}) => rawRule(id, [{ type: "Get Answer", values: { QuestionName: "ShopType" }, testValue: "Wholesale" }], [{ type: "Decline", values: { AuthLevel: "2", Reason: "Made-up decline" } }], over);
const noteOf = (kind: Parameters<typeof noteFor>[0], id: string, text?: string) => notesLookup(noteFor(kind, id, text));

describe("summaryInput", () => {
  it("gives the facts that the summary needs, each with an id of code, and leaves out the rates and the templates", () => {
    const { items } = inputOf({ rules: ok([refer(5001), decline(5002)]) });
    expect(new Set(items.map(({ kind }) => kind))).toEqual(new Set(["scheme", "insurer", "page", "question", "risk-group", "rule", "endorsement"]));
    expect(items.map(({ id }) => id)).toEqual(items.map((_, index) => `F${index + 1}`));
    const all = JSON.stringify(items.map(sentItem));
    expect(all).toContain("Synthetic shops");
    expect(all).toContain("Body &amp; text 1");
    expect(all).not.toContain("0.0375");
    expect(all).not.toContain("Synthetic schedule");
  });

  it("marks a rule that refers and a rule that declines, and gives its words and its reason", () => {
    const rules = inputOf({ rules: ok([refer(5001), decline(5002)]) }).items.filter(({ kind }) => kind === "rule");
    expect(rules.map(({ decides }) => decides)).toEqual([["refers"], ["declines"]]);
    expect(rules[0]!.text).toMatch(/^Rule: Refers when .*Retail/);
    expect(rules[0]!.text).toContain("Reason in the rule: Made-up reason");
    expect(rules[1]!.text).toMatch(/^Rule: Declines when /);
  });

  it("leaves out a rule that does not run, with its note, and counts both", () => {
    const { items, rulesOff, notesLeft } = inputOf({ rules: ok([refer(5001), refer(5002, 0, { enabled: false })]), notes: noteOf("rule", "5002") });
    expect(items.filter(({ kind }) => kind === "rule").map(({ source }) => source.id)).toEqual(["5001"]);
    expect([rulesOff, notesLeft]).toEqual([1, 1]);
    expect(items.some(({ kind }) => kind === "note")).toBe(false);
  });

  it("gives a note the id of its item, and never the name of its author", () => {
    const { items } = inputOf({ rules: ok([refer(5001)]), notes: noteOf("rule", "5001", "Made-up reason of the author.") });
    const note = items.find(({ kind }) => kind === "note")!;
    const rule = items.find(({ kind }) => kind === "rule")!;
    expect(sentItem(note)).toEqual({ id: "N1", kind: "note", text: "Made-up reason of the author.", about: rule.id });
    expect(JSON.stringify(items.map(sentItem))).not.toContain("synthetic.author");
  });

  it("does not send a note whose item is not in the facts, and counts it", () => {
    const { items, notesLeft } = inputOf({ rules: ok([refer(5001)]), notes: noteOf("rule", "5999") });
    expect(items.some(({ kind }) => kind === "note")).toBe(false);
    expect(notesLeft).toBe(1);
  });

  it("holds back a secret in a note, in an endorsement, and in a rule, as the chat does", () => {
    const { items, held } = inputOf({
      rules: ok([refer(5001), rawRule(5002, [], [{ type: "Send Http Post", values: { Url: "https://made-up.example", Password: "made-up-9-secret" } }])]),
      endorsements: ok({ items: [endorsement(1, 0, { body: "Account number: 12345678" })], reported: 1 }),
      notes: noteOf("rule", "5001", "Ask the insurer.\nPassword: hunter-2-two"),
    });
    const all = JSON.stringify(items.map(sentItem));
    for (const secret of ["hunter-2-two", "12345678", "made-up-9-secret"]) expect(all).not.toContain(secret);
    expect(all).toContain("Ask the insurer.");
    expect(all).toContain("a part that Assist held back");
    expect(held).toBe(2);
  });

  it("takes a list of facts and nothing else, so the facts of one insurer give the items of one insurer", () => {
    const facts = factsOf({ rules: ok([refer(5001, 5), refer(5002, 41)]) }).filter(({ mark }) => mark.insurer === "any" || mark.insurer === 41);
    const all = JSON.stringify(summaryInput(facts).items.map(sentItem));
    expect(all).toContain("Synthetic Mutual");
    expect(all).not.toContain("Synthetic Fire");
  });
});

describe("summaryUnits", () => {
  const many = (count: number) => inputOf({ rules: ok(Array.from({ length: count }, (_, index) => refer(5001 + index))), notes: notesLookup(...Array.from({ length: count / 10 }, (_, index) => noteFor("rule", String(5001 + index * 10)))) });

  it("puts each item of a large scheme in exactly one unit", () => {
    const { items } = many(2_000);
    const units = summaryUnits(items);
    expect(units.length).toBeGreaterThan(3);
    expect(unitsCover(units, items)).toBe(true);
    expect(units.flatMap((unit) => unit.items)).toHaveLength(items.length);
    expect(items.filter(({ kind }) => kind === "rule")).toHaveLength(2_000);
    expect(units.map(({ number }) => number)).toEqual(units.map((_, index) => index + 1));
  });

  it("keeps a note in the unit of its item, for each size", () => {
    const { items } = many(100);
    for (const size of [1, 700, 3_000]) {
      for (const unit of summaryUnits(items, size)) {
        const ids = new Set(unit.items.map(({ id }) => id));
        expect(unit.items.filter(({ about }) => about !== undefined && !ids.has(about))).toEqual([]);
      }
    }
  });

  it("does not cut an item that is longer than a unit", () => {
    const { items } = inputOf({ endorsements: ok({ items: [endorsement(1, 0, { body: `Start ${"word ".repeat(2_000)}end.` })], reported: 1 }) });
    const units = summaryUnits(items, 1_000);
    expect(unitsCover(units, items)).toBe(true);
    expect(units.flatMap((unit) => unit.items).find(({ kind }) => kind === "endorsement")!.text).toMatch(/end\.$/);
  });

  it("finds a unit that lost an item", () => {
    const { items } = many(100);
    const [first, ...rest] = summaryUnits(items, 3_000);
    expect(unitsCover(rest, items)).toBe(false);
    expect(unitsCover([{ items: first!.items.slice(1) }, ...rest], items)).toBe(false);
  });
});

describe("parseSentences", () => {
  const good = { part: "covers", text: " The product covers shops. ", ids: ["F1"] };
  it("reads the sentences, also with no id, and an empty list", () => {
    expect(parseSentences({ sentences: [good, { ...good, ids: [] }] })).toEqual([{ ...good, text: "The product covers shops." }, { ...good, text: "The product covers shops.", ids: [] }]);
    expect(parseSentences({ sentences: [] })).toEqual([]);
  });
  it.each([[null], [{}], [{ sentences: [{ ...good, part: "other" }] }], [{ sentences: [{ ...good, text: " " }] }], [{ sentences: [{ ...good, ids: [1] }] }], [{ sentences: [{ ...good, more: 1 }] }], [{ sentences: [], more: 1 }]])("gives null for another form: %j", (value) => {
    expect(parseSentences(value)).toBeNull();
  });
});

const item = (id: string, text: string, over: Partial<SummaryItem> = {}): SummaryItem => ({ id, kind: id.startsWith("N") ? "note" : "rule", text, source: { kind: "rule", id: id.slice(1) }, decides: [], ...over });
const ITEMS = [
  item("F1", "Scheme: Synthetic shops", { kind: "scheme" }),
  item("F2", "Rule: Refers when Flat roof is more than 30", { decides: ["refers"] }),
  item("F3", "Rule: Declines when Buildings sum insured is more than 250000", { decides: ["declines"] }),
  item("N1", "The insurer asked for 30% on 1 May 2024.", { about: "F2" }),
];
const UNIT: SummaryUnit = { number: 1, items: ITEMS };
const say = (part: ModelSentence["part"], text: string, ...ids: string[]): ModelSentence => ({ part, text, ids });
const refusalOf = (sentence: ModelSentence) => checkSentences(UNIT, [sentence])[0]!.refusal;

describe("checkSentences", () => {
  it.each<[string, ModelSentence, string | undefined]>([
    ["a sentence with its item", say("covers", "The product covers shops.", "F1"), undefined],
    ["no id", say("covers", "The product covers shops."), "no-item"],
    ["an id that does not exist", say("covers", "The product covers shops.", "F9"), "unknown-item"],
    ["one good id and one that does not exist", say("covers", "The product covers shops.", "F1", "F9"), "unknown-item"],
    ["a figure of its item", say("refers", "It refers a flat roof of more than 30%.", "F2"), undefined],
    ["a figure of another item", say("refers", "It refers a flat roof of more than £250,000.", "F2"), "figure"],
    ["an amount in another form", say("declines", "It declines a building of more than £250,000.", "F3"), undefined],
    ["a wrong amount", say("declines", "It declines a building of more than £25,000.", "F3"), "figure"],
    ["the words of an author", say("refers", "An author wrote that the insurer asked for 30%.", "N1"), undefined],
    ["a note as a fact", say("refers", "The insurer asked for 30%.", "N1"), "note"],
    ["a note as a fact, beside its rule", say("refers", "It refers a flat roof of more than 30% because the insurer asked for it.", "F2", "N1"), "note"],
    ["an author with no note", say("refers", "An author wrote that a flat roof of more than 30% refers.", "F2"), "note"],
    ["a rule that refers as a decline", say("declines", "It declines a flat roof of more than 30%.", "F2"), "decision"],
    ["a decline in the part of the referrals", say("refers", "A building of more than £250,000.", "F3"), "decision"],
    ["a referral with items that say nothing about it", say("covers", "It refers each shop.", "F1"), "decision"],
    ["one sentence for a rule that refers and one that declines", say("declines", "It declines a flat roof of more than 30%, and a building of more than £250,000.", "F2", "F3"), "decision"],
  ])("%s", (_name, sentence, refusal) => {
    expect(refusalOf(sentence)).toBe(refusal);
  });

  it("uses the items of the unit only", () => {
    expect(checkSentences({ items: ITEMS.slice(1) }, [say("covers", "The product covers shops.", "F1")])[0]!.refusal).toBe("unknown-item");
  });
});

describe("hasFigures", () => {
  it.each<[string, string, boolean]>([
    ["more than three claims", "Claims is more than 3", true],
    ["more than four claims", "Claims is more than 3", false],
    ["2 claims", "from 2026", false],
    ["£2,000,000", "Limit: £2 million", true],
    ["30%", "£30", false],
    ["30%", "Percentage of the roof is more than 30", true],
    ["on 1 May 2024", "from 2024-05-01", true],
    ["on 2 May 2024", "from 2024-05-01", false],
    ["3 billion pounds", "more than 3", false],
    ["cover for 24/7 shops", "Open 24/7", true],
    ["cover for 24/6 shops", "Open 24/7", false],
    ["class B2", "Class B2 or C3", true],
    ["class B3", "Class B2 or C3", false],
    ["1 location", "shops with one location", true],
    ["no figure at all", "nothing", true],
  ])("%s, with the item “%s”: %s", (sentence, text, expected) => {
    expect(hasFigures(sentence, [text])).toBe(expected);
  });
});

describe("buildSummary", () => {
  const input = { items: ITEMS, rulesOff: 0, notesLeft: 0, held: 0 };
  const unit = (number: number, ...items: SummaryItem[]): SummaryUnit => ({ number, items });
  const [scheme, flat, building] = ITEMS as [SummaryItem, SummaryItem, SummaryItem];
  const flatRoof = say("refers", "It refers a flat roof of more than 30%.", "F2");

  it("counts the refused sentences by reason, and does not show them", () => {
    const summary = buildSummary(input, [{ unit: UNIT, sentences: [flatRoof, say("covers", "Shops."), say("covers", "Shops.", "F9"), say("declines", "More than £9.", "F3")] }]);
    expect(summary.sentences.map(({ text }) => text)).toEqual([flatRoof.text]);
    expect(summary.refused).toEqual({ "no-item": 1, "unknown-item": 1, figure: 1, note: 0, decision: 0 });
  });

  it("names a unit with no answer, a unit with an empty list, and a unit where each sentence was refused", () => {
    const answers = [
      { unit: unit(1, scheme), sentences: null },
      { unit: unit(2, flat), sentences: [] },
      { unit: unit(3, building), sentences: [say("declines", "It declines more than £9.", "F3")] },
      { unit: unit(4, scheme), sentences: [say("covers", "The product covers shops.", "F1")] },
    ];
    expect(buildSummary(input, answers).units.map(({ state }) => state)).toEqual(["no-answer", "no-sentence", "no-sentence", "answered"]);
  });

  it("lists each rule that refers or declines and that no sentence names", () => {
    const summary = buildSummary(input, [{ unit: UNIT, sentences: [flatRoof] }]);
    expect([summary.deciding, summary.unnamed.map(({ id }) => id)]).toEqual([2, ["F3"]]);
    // A sentence that the person removed names nothing.
    expect(buildSummary(input, [{ unit: UNIT, sentences: [flatRoof] }], new Map([["1/1", " "]])).unnamed.map(({ id }) => id)).toEqual(["F2", "F3"]);
  });

  it("keeps the edit of a person, without the mark of the model", () => {
    const [edited, same] = [new Map([["1/1", "My own text with 99%."]]), new Map([["1/1", flatRoof.text]])].map((edits) => buildSummary(input, [{ unit: UNIT, sentences: [flatRoof] }], edits).sentences[0]!);
    expect(edited).toMatchObject({ text: "My own text with 99%.", original: flatRoof.text, isEdited: true });
    expect(same!.isEdited).toBe(false);
  });

  it("joins the same sentence of two units, with the items of both", () => {
    const other = item("F8", flat.text, { decides: ["refers"] });
    const { sentences } = buildSummary({ ...input, items: [...ITEMS, other] }, [{ unit: UNIT, sentences: [flatRoof] }, { unit: unit(2, other), sentences: [{ ...flatRoof, ids: ["F8"] }] }]);
    expect(sentences.map(({ items }) => items.map(({ id }) => id))).toEqual([["F2", "F8"]]);
  });

  it("has the four parts in a fixed order", () => {
    expect(SUMMARY_PARTS).toEqual(["covers", "audience", "refers", "declines"]);
  });
});
