import { describe, expect, it } from "vitest";
import { rawRule } from "../../../test/chat-reads";
import { column, question, setWithPages } from "../../../test/question-set-builder";
import { endorsement, noteFor, notesLookup, ok, readsWith, refer } from "../../../test/scheme-facts";
import { schemeFacts } from "./facts";
import { buildSummary, checkSentences, hasFigures, isSubject, parseSummary, sentItem, summaryInput, summaryUnits, unitsCover, type ModelGroup, type ModelSentence, type SummaryInput, type SummaryItem, type SummaryUnit } from "./summary";
import type { FactReads } from "./types";

// The items, the units, and the check of the summary (slice 13 Task 33). Every name and value is made up.

const factsOf = (over: Partial<FactReads> = {}) => schemeFacts(readsWith(over), (html) => html.replace(/<[^>]*>/g, "")).facts;
const inputOf = (over: Partial<FactReads> = {}) => summaryInput(factsOf(over));
const decline = (id: number, over = {}) => rawRule(id, [{ type: "Get Answer", values: { QuestionName: "ShopType" }, testValue: "Wholesale" }], [{ type: "Decline", values: { AuthLevel: "2", Reason: "Made-up decline" } }], over);
const noteOf = (kind: Parameters<typeof noteFor>[0], id: string, text?: string) => notesLookup(noteFor(kind, id, text));

describe("summaryInput", () => {
  it("gives the facts that the summary needs, each with an id of code, and leaves out the rates and the templates", () => {
    const { items } = inputOf({ rules: ok([refer(5001), decline(5002)]) });
    expect(new Set(items.map(({ kind }) => kind))).toEqual(new Set(["scheme", "insurer", "page", "question", "risk-group", "decision-rule", "endorsement"]));
    expect(items.map(({ id }) => id)).toEqual(items.map((_, index) => `F${index + 1}`));
    const all = JSON.stringify(items.map(sentItem));
    expect(all).toContain("Synthetic shops");
    expect(all).toContain("Body &amp; text 1");
    expect(all).not.toContain("0.0375");
    expect(all).not.toContain("Synthetic schedule");
  });

  it("marks each rule that refers or declines, and gives its words, its reason, and its scope", () => {
    const both = rawRule(5003, [], [{ type: "Refer", values: {} }, { type: "Decline", values: {} }]);
    const other = rawRule(5004, [], [{ type: "Include Endorsement", values: { EndorsementValue: "SYN1" } }]);
    const rules = inputOf({ rules: ok([refer(5001, 5), decline(5002), both, other]) }).items.filter(({ source }) => source.kind === "rule");
    expect(rules.map(({ kind, decision, source }) => [source.id, kind, decision]).sort()).toEqual([["5001", "decision-rule", "refers"], ["5002", "decision-rule", "declines"], ["5003", "decision-rule", "both"], ["5004", "rule", undefined]]);
    const first = rules.find(({ source }) => source.id === "5001")!;
    expect(first.text).toMatch(/^Rule: Refers when .*Retail/);
    expect(first.text).toContain("Reason in the rule: Made-up reason");
    expect(first.text).toContain("Insurer: Synthetic Fire");
    expect(first.rule).toMatchObject({ insurer: "Synthetic Fire", recordType: "All" });
  });

  it("leaves out a rule that does not run, with its note, and counts both", () => {
    const { items, rulesOff, notesLeft } = inputOf({ rules: ok([refer(5001), refer(5002, 0, { enabled: false })]), notes: noteOf("rule", "5002") });
    expect(items.filter(({ kind }) => kind === "decision-rule").map(({ source }) => source.id)).toEqual(["5001"]);
    expect([rulesOff, notesLeft]).toEqual([1, 1]);
    expect(items.some(({ kind }) => kind === "note")).toBe(false);
  });

  it("gives a note the id of its item, and never the name of its author", () => {
    const { items } = inputOf({ rules: ok([refer(5001)]), notes: noteOf("rule", "5001", "Made-up reason of the author.") });
    const note = items.find(({ kind }) => kind === "note")!;
    const rule = items.find(({ kind }) => kind === "decision-rule")!;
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
    // The note, the endorsement, and the rule.
    expect(held).toBe(3);
  });

  it("leaves out a question, a page, and a column that a trigger always hides, and counts them", () => {
    const hide = (kind: "question" | "page", target: string) => ({ kind: "trigger" as const, source: { kind: "trigger" as const, id: `t/${target}` }, mark: { insurer: "any" as const }, data: { action: "Show", targetKind: kind, target, conditions: [], hidden: true as const } });
    const named = (name: string, text: string) => ({ ...question(name), text });
    const set = ok(setWithPages([named("Terrorism", "Terrorism cover"), named("Trade", "Trade of the shop"), { ...question("Stock", "TableControl", [{ ...column("Secret"), text: "Hidden column" }, { ...column("Kind"), text: "Kind of stock" }]), text: "Stock" }], [named("Marine", "Marine cover")]) as unknown);
    const facts = factsOf({ questionSet: set, publishedSet: set });
    const { items, hidden } = summaryInput([...facts, hide("question", "terrorism"), hide("question", "Stock_Secret"), hide("page", "Page2")]);
    const all = JSON.stringify(items.map(sentItem));
    for (const text of ["Terrorism cover", "Hidden column", "Marine cover"]) {
      expect(JSON.stringify(summaryInput(facts).items)).toContain(text);
      expect(all).not.toContain(text);
    }
    for (const text of ["Trade of the shop", "Kind of stock"]) expect(all).toContain(text);
    // Two questions, one question that lost a column, and one page.
    expect(hidden).toBe(4);
  });

  it("holds back a secret in the name of an insurer at each place", () => {
    const insurers = ok([{ insurerId: 5, name: "Password: hunter-2-two" }]);
    expect(JSON.stringify(inputOf({ insurers, rules: ok([refer(5001, 5)]) }).items.map(sentItem))).not.toContain("hunter-2-two");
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
    expect(items.filter(({ kind }) => kind === "decision-rule")).toHaveLength(2_000);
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

describe("parseSummary", () => {
  const sentence = { part: "covers", text: " The product covers shops. ", ids: ["F1"] };
  const group = { subject: " Roof ", ids: ["F2"] };
  it("reads the sentences and the groups, and empty lists", () => {
    expect(parseSummary({ sentences: [sentence, { ...sentence, ids: [] }], groups: [group] })).toEqual({ sentences: [{ ...sentence, text: "The product covers shops." }, { ...sentence, text: "The product covers shops.", ids: [] }], groups: [{ subject: "Roof", ids: ["F2"] }] });
    expect(parseSummary({ sentences: [], groups: [] })).toEqual({ sentences: [], groups: [] });
  });
  it.each<[unknown]>([
    [null], [{}], [{ sentences: [] }], [{ sentences: [], groups: [], more: 1 }],
    ...[{ ...sentence, part: "refers" }, { ...sentence, text: " " }, { ...sentence, ids: [1] }, { ...sentence, more: 1 }].map((item): [unknown] => [{ sentences: [item], groups: [] }]),
    ...[{ subject: "Roof" }, { subject: 1, ids: [] }, { ...group, decision: "refers" }].map((item): [unknown] => [{ sentences: [], groups: [item] }]),
  ])("gives null for another form: %j", (value) => {
    expect(parseSummary(value)).toBeNull();
  });
});

const item = (id: string, text: string, over: Partial<SummaryItem> = {}): SummaryItem => ({ id, kind: id.startsWith("N") ? "note" : over.decision ? "decision-rule" : "rule", text, source: { kind: "rule", id: id.slice(1) }, ...(over.decision ? { rule: { words: text, insurer: "Any insurer", recordType: "All" } } : {}), ...over });
const INSURERS = ["Synthetic Fire Limited", "Synthetic Mutual"];
const say = (text: string, ...ids: string[]): ModelSentence => ({ part: "covers", text, ids });

// The items of the review of 2026-12-27.
const ITEMS = [
  item("F1", "Rule: Refers when the answer to “Has an insurer ever declined cover?” is Yes", { decision: "refers" }),
  item("F2", "Rule: Refers when the answer to “Claims” is over 1\nInsurer: Synthetic Fire Limited", { decision: "refers" }),
  item("F3", "Rule: Refers when the answer to “Buildings sum insured” is over 5000000", { decision: "refers" }),
  item("F5", "Rule: Declines when the answer to “Flat roof” is Yes", { decision: "declines" }),
  item("F6", "Endorsement: X\nWording: We may decline a claim when the alarm is off.", { kind: "endorsement" }),
  item("F7", "Question: Employees\nOptions: 1-5; 6-10; 11+", { kind: "question" }),
  item("F8", "Rule: Refers when the answer to “Trade” is Roofer", { decision: "refers" }),
  item("F10", "Scheme: Synthetic shops", { kind: "scheme" }),
  item("F11", "Rule: Sets the excess to £250 when the answer to “Claims” is over 1\nInsurer: Synthetic Fire Limited"),
  item("F12", "Rule: Sets the fee when the sum is over 1000000"),
  item("N1", "The insurer asked for 30% on 1 May 2024.", { about: "F11" }),
];
const UNIT: SummaryUnit = { number: 1, items: ITEMS };

describe("checkSentences", () => {
  it.each<[string, ModelSentence, string | undefined]>([
    ["a sentence with its item", say("The product covers shops.", "F10"), undefined],
    ["no id", say("The product covers shops."), "no-item"],
    ["an id that does not exist", say("The product covers shops.", "F10", "F99"), "unknown-item"],
    ["the options of a question as a range in words", say("The product is for shops with 1 to 5 employees.", "F7"), undefined],
    ["an open option", say("The product is for shops with 11 or more employees.", "F7"), undefined],
    ["a wrong amount", say("The excess is £2,500.", "F11"), "figure"],
    ["the right amount", say("The excess is £250 when claims are over 1.", "F11"), undefined],
    ["the words of an author", say("An author wrote that the insurer asked for 30%.", "N1"), undefined],
    ["a note as a fact", say("The insurer asked for 30%.", "N1"), "note"],
    ["an author with no note", say("An author wrote that the excess is £250.", "F11"), "note"],
    // The false sentences of the review.
    ["a referral as a decline", say("The product declines a customer whom another insurer declined.", "F1"), "decision"],
    ["a decline from a wording", say("The product declines each shop with no alarm.", "F6"), "decision"],
    ["a decline in other words", say("The product does not accept roofers.", "F8"), "decision"],
    ["a referral that is denied", say("The product does not refer roofers.", "F8"), "decision"],
    ["a decline that is turned", say("The product declines a building with no flat roof.", "F5"), "decision"],
    ["a sentence that names all rules", say("The product covers shops.", "F1", "F2", "F3", "F5", "F8"), "decision"],
    ["a good sentence that also names a rule that refers", say("The product covers shops.", "F10", "F8"), "decision"],
    ["the wrong insurer", say("For Synthetic Mutual, the excess is £250.", "F11"), "insurer"],
    ["the right insurer, with no legal form", say("For Synthetic Fire, the excess is £250.", "F11"), undefined],
    ["a number word that code cannot read", say("The product covers up to fifty employees.", "F7"), "figure"],
    ["over a hundred", say("The excess applies when claims are over a hundred.", "F11"), "figure"],
    ["over one, with an item that has no 1", say("The fee applies when the sum is over one.", "F12"), "figure"],
  ])("%s", (_name, sentence, refusal) => {
    expect(checkSentences(UNIT, [sentence], INSURERS)[0]!.refusal).toBe(refusal);
  });

  it.each(["refer", "refers", "referred", "referring", "referral", "referrals", "decline", "declining", "accepts", "acceptable", "unacceptable", "accepted", "acceptance", "excludes", "excluded", "exclusion", "exclusions", "refuses", "refusal", "rejected", "rejection", "Declines"])("refuses the word %s", (word) => {
    expect(checkSentences(UNIT, [say(`The product ${word} shops.`, "F10")], INSURERS)[0]!.refusal).toBe("decision");
  });

  it("permits a word that only looks like a decision", () => {
    expect(checkSentences(UNIT, [say("The product covers a reference library and a referee.", "F10")], INSURERS)[0]!.refusal).toBeUndefined();
  });

  it("uses the items of the unit only", () => {
    expect(checkSentences({ items: ITEMS.slice(0, 3) }, [say("The product covers shops.", "F10")], INSURERS)[0]!.refusal).toBe("unknown-item");
  });
});

describe("hasFigures", () => {
  it.each<[string, string, boolean]>([
    ["more than three claims", "Claims is more than 3", true],
    ["more than four claims", "Claims is more than 3", false],
    ["2 claims", "from 2026", false],
    ["£2,000,000", "Limit: £2 million", true],
    ["£2 million", "Limit: 2000000", true],
    ["30%", "£30", false],
    ["30%", "Percentage of the roof is more than 30", true],
    ["on 1 May 2024", "from 2024-05-01", true],
    ["on 2 May 2024", "from 2024-05-01", false],
    ["3 billion pounds", "more than 3", false],
    ["cover for 24/7 shops", "Open 24/7", true],
    ["cover for 24/6 shops", "Open 24/7", false],
    ["class B2", "Class B2 or C3", true],
    ["class B3", "Class B2 or C3", false],
    ["1 to 5 employees", "1-5; 6-10", true],
    ["1–5 employees", "1 to 5", true],
    ["2 to 5 employees", "1-5; 6-10", false],
    ["up to fifty employees", "1-5; 6-10", false],
    ["up to fifty employees", "Up to fifty", true],
    ["one location", "1 location", true],
    ["one location", "10 locations", false],
    ["half of the roof", "The roof", false],
    ["no figure at all", "nothing", true],
  ])("%s, with the item “%s”: %s", (sentence, text, expected) => {
    expect(hasFigures(sentence, [text])).toBe(expected);
  });
});

describe("isSubject", () => {
  it.each<[string, boolean]>([
    ["Roof and construction", true],
    ["Claims history", true],
    ["The construction of the roof and of the walls", false],
    ["Claims over 3", false],
    ["Fifty employees", false],
    ["Two claims", false],
    ["Declined trades", false],
    ["Not accepted", false],
    ["Exclusions", false],
    ["Synthetic Mutual rules", false],
    ["Synthetic Fire", false],
    ["", false],
    ["...", false],
  ])("%s: %s", (subject, expected) => {
    expect(isSubject(subject, INSURERS)).toBe(expected);
  });
});

const inputWith = (items: readonly SummaryItem[]): SummaryInput => ({ items, insurers: INSURERS, rulesOff: 0, notesLeft: 0, hidden: 0, held: 0 });
const unitOf = (number: number, ...items: SummaryItem[]): SummaryUnit => ({ number, items });
const byId = (id: string) => ITEMS.find((one) => one.id === id)!;
const DECIDING = ITEMS.filter(({ decision }) => decision !== undefined);
const answerOf = (sentences: ModelSentence[], groups: ModelGroup[] = []) => ({ sentences, groups });
const shape = (summary: ReturnType<typeof buildSummary>) => summary.groups.map(({ decision, subject, rules }) => [decision, subject, rules.map(({ id }) => id)]);

describe("the groups of buildSummary", () => {
  const build = (...groups: ModelGroup[]) => buildSummary(inputWith(ITEMS), [{ unit: UNIT, answer: answerOf([], groups) }]);

  it("takes the decision from the rules, and makes two groups of one with both kinds", () => {
    expect(shape(build({ subject: "Roof", ids: ["F3", "F5"] }, { subject: "History", ids: ["F1", "F2", "F8"] }))).toEqual([["refers", "History", ["F1", "F2", "F8"]], ["refers", "Roof", ["F3"]], ["declines", "Roof", ["F5"]]]);
  });

  it("puts a rule that the model left out, or put in two groups, in “Other rules”", () => {
    const summary = build({ subject: "History", ids: ["F1", "F2"] }, { subject: "Trade", ids: ["F2", "F8"] }, { subject: "Roof", ids: ["F5"] });
    expect(shape(summary)).toEqual([["refers", "History", ["F1"]], ["refers", "Trade", ["F8"]], ["refers", null, ["F2", "F3"]], ["declines", "Roof", ["F5"]]]);
    expect(summary.other).toEqual({ "no-answer": 0, "left-out": 1, twice: 1, subject: 0 });
  });

  it("puts the rules of a bad subject in “Other rules”, and gives the subject", () => {
    const summary = build({ subject: "Declined roofs", ids: DECIDING.map(({ id }) => id) });
    expect(shape(summary)).toEqual([["refers", null, ["F1", "F2", "F3", "F8"]], ["declines", null, ["F5"]]]);
    expect([summary.other.subject, summary.failedSubjects]).toEqual([5, ["Declined roofs"]]);
  });

  it("does not take an id that is no rule of a decision", () => {
    expect(shape(build({ subject: "Shops", ids: ["F10", "F11", "N1", "F99"] }))).toEqual([["refers", null, ["F1", "F2", "F3", "F8"]], ["declines", null, ["F5"]]]);
  });

  it("joins the groups of two units with the same subject, and shows the rules of a unit with no answer", () => {
    const answers = [
      { unit: unitOf(1, byId("F1")), answer: answerOf([], [{ subject: "Claims history", ids: ["F1"] }]) },
      { unit: unitOf(2, byId("F2")), answer: answerOf([], [{ subject: "claims  History", ids: ["F2"] }]) },
      { unit: unitOf(3, byId("F3"), byId("F5")), answer: null },
    ];
    const summary = buildSummary(inputWith(ITEMS), answers);
    expect(shape(summary)).toEqual([["refers", "Claims history", ["F1", "F2"]], ["refers", null, ["F3"]], ["declines", null, ["F5"]]]);
    expect(summary.other["no-answer"]).toBe(2);
  });

  it("has each rule in exactly one group, for each answer of the model", () => {
    const ids = [...ITEMS.map(({ id }) => id), "F99"];
    const subjects = ["Roof", "Claims history", "Declined", "Trade 2", "roof", ""];
    // A fixed row of numbers, so that a failure comes again.
    let seed = 7;
    const next = (limit: number) => (seed = (seed * 48_271) % 2_147_483_647) % limit;
    for (let round = 0; round < 200; round += 1) {
      const groups = Array.from({ length: next(5) }, () => ({ subject: subjects[next(subjects.length)]!, ids: Array.from({ length: next(6) }, () => ids[next(ids.length)]!) }));
      const summary = build(...groups);
      expect(summary.groups.flatMap(({ rules }) => rules.map(({ id }) => id)).sort()).toEqual(DECIDING.map(({ id }) => id).sort());
      expect(summary.groups.every(({ decision, rules }) => rules.every((rule) => rule.decision === decision))).toBe(true);
      expect(summary.deciding).toBe(DECIDING.length);
    }
  });

  it("keeps the edit of a subject, and an empty text gives the subject of the model back", () => {
    const groups = [{ subject: "Roof", ids: ["F3", "F5"] }];
    const edited = (text: string) => buildSummary(inputWith(ITEMS), [{ unit: UNIT, answer: answerOf([], groups) }], new Map([["refers\n roof ", text]])).groups.filter(({ original }) => original !== null);
    expect(edited("My roofs").map(({ subject, isEdited }) => [subject, isEdited])).toEqual([["My roofs", true], ["Roof", false]]);
    expect(edited(" ").map(({ subject, isEdited }) => [subject, isEdited])).toEqual([["Roof", false], ["Roof", false]]);
  });
});

describe("the sentences of buildSummary", () => {
  const shops = say("The product covers shops.", "F10");

  it("counts the refused sentences by reason, and does not show them", () => {
    const summary = buildSummary(inputWith(ITEMS), [{ unit: UNIT, answer: answerOf([shops, say("Shops."), say("Shops.", "F99"), say("The excess is £9.", "F11"), say("It refers shops.", "F10"), say("For Synthetic Mutual.", "F10")]) }]);
    expect(summary.sentences.map(({ text }) => text)).toEqual([shops.text]);
    expect(summary.refused).toEqual({ "no-item": 1, "unknown-item": 1, decision: 1, insurer: 1, figure: 1, note: 0 });
  });

  it("names a unit with no answer, and a unit where no sentence shows", () => {
    const scheme = byId("F10");
    const answers = [
      { unit: unitOf(1, scheme), answer: null },
      { unit: unitOf(2, scheme), answer: answerOf([]) },
      { unit: unitOf(3, scheme), answer: answerOf([say("Shops.")]) },
      { unit: unitOf(4, scheme), answer: answerOf([shops]) },
      // The rules of this unit show in their groups, and no sentence can be about them.
      { unit: unitOf(5, byId("F1"), item("N2", "Made-up", { about: "F1" })), answer: answerOf([]) },
    ];
    expect(buildSummary(inputWith(ITEMS), answers).units.map(({ state }) => state)).toEqual(["no-answer", "no-sentence", "no-sentence", "answered", "answered"]);
  });

  it("keeps an edit when a unit with the same sentence answers later", () => {
    const [first, second] = [byId("F10"), item("F50", "Scheme: Synthetic shops", { kind: "scheme" })];
    const edits = new Map([[`covers\n${shops.text}`, "My careful text with 99%."]]);
    const build = (isLate: boolean) => buildSummary(inputWith([first, second]), [{ unit: unitOf(1, first), answer: isLate ? answerOf([shops]) : null }, { unit: unitOf(2, second), answer: answerOf([{ ...shops, ids: ["F50"] }]) }], edits).sentences;
    expect(build(false)).toEqual([expect.objectContaining({ text: "My careful text with 99%.", original: shops.text, isEdited: true })]);
    expect(build(true)).toEqual([expect.objectContaining({ text: "My careful text with 99%.", isEdited: true, items: [first, second] })]);
  });

  it("gives no mark of an edit for the same text", () => {
    expect(buildSummary(inputWith(ITEMS), [{ unit: UNIT, answer: answerOf([shops]) }], new Map([[`covers\n${shops.text}`, shops.text]])).sentences[0]!.isEdited).toBe(false);
  });
});
