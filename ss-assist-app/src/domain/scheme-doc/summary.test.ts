import { describe, expect, it } from "vitest";
import { rawRule } from "../../../test/chat-reads";
import { column, question, setWithPages } from "../../../test/question-set-builder";
import { endorsement, noteFor, notesLookup, ok, readsWith, refer } from "../../../test/scheme-facts";
import { schemeFacts } from "./facts";
import { buildSummary, checkSentences, decisionWordOf, hasFigures, parseSummary, sentItem, SUBJECTS, summaryInput, summaryUnits, unitsCover, type ModelGroup, type ModelSentence, type SummaryInput, type SummaryItem, type SummaryUnit } from "./summary";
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
    expect(first.rule).toMatchObject({ insurer: "Synthetic Fire", recordType: "All", status: "Quotation", tests: [{ value: "Retail" }] });
  });

  it("gives the values in words that a rule tests, and no Yes, No, or number", () => {
    const get = (testValue: string, operator = "Equal_To") => ({ type: "Get Answer", values: { QuestionName: "ShopType" }, operator, testValue });
    const conditions = [get("Yes"), get("no"), get("250000"), get("Thatch"), get("Garage;Barber\nFlorist, Pub", "Contained_In_List"), get("Jewel", "Contains"), get("^Lock.*|\\bSmith\\b", "Regular_Expression")];
    expect(shownOf(conditions)).toMatchObject({ tests: [{ value: "Thatch" }, { value: "Garage" }, { value: "Barber" }, { value: "Florist" }, { value: "Pub" }, { value: "Jewel", isStart: true }, { value: "Lock", isStart: true }, { value: "Smith", isStart: true }] });
    expect(shownOf(conditions)).not.toHaveProperty("notCompared");
  });

  const shownOf = (conditions: Parameters<typeof rawRule>[1]) => inputOf({ rules: ok([rawRule(5001, conditions, [{ type: "Decline", values: {} }])]) }).items.find(({ decision }) => decision)!.rule!;
  it.each<[string, string, string[], boolean]>([
    ["[ShopType]='Jeweller'", "true", ["Jeweller"], false],
    ['[ShopType]="Jeweller"', "true", ["Jeweller"], false],
    ["OR([ShopType]='Jeweller',[ShopType]='Not a shop')", "true", ["Jeweller", "Not a shop"], false],
    ["AND([ShopType]='Jeweller',[Other]<>'')", "true", ["Jeweller"], false],
    ["[ShopType]<>'Shop'", "true", [], true],
    ["AND([ShopType]='Jeweller',[Roof]<>'Slate')", "true", ["Jeweller"], true],
    ["NOT([ShopType]='Shop')", "true", [], true],
    ["[ShopType]='Shop'", "false", [], true],
    ["[Claims]>3", "true", [], false],
  ])("reads the texts of the formula %s, with the test value %s", (FormulaOne, testValue, values, isPart) => {
    const { tests, notCompared = false } = shownOf([{ type: "Formula", values: { FormulaOne }, testValue }]);
    expect([tests.map(({ value }) => value), notCompared]).toEqual([values, isPart]);
  });

  it.each<[string, string, string, object]>([
    ["[ShopType]", "Equal_To", "Jeweller", { tests: [{ value: "Jeweller" }] }],
    ["[ShopType]", "Not_Equal_To", "Jeweller", { tests: [], notCompared: true }],
    ["IF([ShopType]='Baker','Jeweller','Other')", "Equal_To", "Jeweller", { tests: [{ value: "Jeweller" }], notCompared: true }],
  ])("reads the test value of the formula %s, which gives a text, with %s", (FormulaOne, operator, testValue, expected) => {
    expect(shownOf([{ type: "Formula", values: { FormulaOne }, operator, testValue }])).toMatchObject(expected);
  });

  it.each(["Not_Equal_To", "Not_Contains", "In_File"])("takes no value of a test with %s, and marks the rule", (operator) => {
    const get = (testValue: string) => shownOf([{ type: "Get Answer", values: { QuestionName: "ShopType" }, operator, testValue }]);
    expect(get("Shop")).toMatchObject({ tests: [], notCompared: true });
    // A number is no value in words, so the line on the rules that code did not compare does not count it.
    expect(get("250")).not.toHaveProperty("notCompared");
  });
  it("takes no value of a pattern that turns the test", () => {
    expect(shownOf([{ type: "Get Answer", values: { QuestionName: "ShopType" }, operator: "Regular_Expression", testValue: "^(?!Shop)" }])).toMatchObject({ tests: [], notCompared: true });
  });

  it("marks an endorsement with an exclusion in its title or its wording", () => {
    const items = [endorsement(1), endorsement(2, 41, { title: "Flood Exclusion" }), endorsement(3, 0, { body: "<p>We exclude flood.</p>" })];
    expect(inputOf({ endorsements: ok({ items, reported: 3 }) }).items.flatMap(({ endorsement: shown }) => shown ?? [])).toEqual([
      { title: "SYN1: Synthetic wording 1", insurer: "Any insurer", hasExclusion: false },
      { title: "SYN2: Flood Exclusion", insurer: "Synthetic Mutual", hasExclusion: true },
      { title: "SYN3: Synthetic wording 3", insurer: "Any insurer", hasExclusion: true },
    ]);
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
  const group = { subject: "Construction", ids: ["F2"] };
  it("reads the sentences and the groups, and empty lists", () => {
    expect(parseSummary({ sentences: [sentence, { ...sentence, ids: [] }], groups: [group] })).toEqual({ sentences: [{ ...sentence, text: "The product covers shops." }, { ...sentence, text: "The product covers shops.", ids: [] }], groups: [group] });
    expect(parseSummary({ sentences: [], groups: [] })).toEqual({ sentences: [], groups: [] });
  });
  it("reads a group with no rule, so that the sentences of that reply are not lost", () => {
    const empty = { sentences: [{ ...sentence, text: "The product covers shops." }], groups: [{ ...group, ids: [] }] };
    expect(parseSummary(empty)).toEqual(empty);
  });
  it.each<[unknown]>([
    [null], [{}], [{ sentences: [] }], [{ sentences: [], groups: [], more: 1 }],
    ...[{ ...sentence, part: "refers" }, { ...sentence, text: " " }, { ...sentence, ids: [1] }, { ...sentence, more: 1 }].map((item): [unknown] => [{ sentences: [item], groups: [] }]),
    ...[{ subject: "Construction" }, { subject: "Roofs", ids: ["F2"] }, { subject: 1, ids: [] }, { ...group, decision: "refers" }].map((item): [unknown] => [{ sentences: [], groups: [item] }]),
  ])("gives null for another form: %j", (value) => {
    expect(parseSummary(value)).toBeNull();
  });
});

const item = (id: string, text: string, over: Partial<SummaryItem> = {}): SummaryItem => ({ id, kind: id.startsWith("N") ? "note" : over.decision ? "decision-rule" : "rule", text, source: { kind: "rule", id: id.slice(1) }, ...(over.decision ? { rule: { words: text, insurer: "Any insurer", recordType: "All", status: "Quotation", tests: [] } } : {}), ...over });
const INSURERS = ["Testley Underwriting Limited", "Synthetic Fire Limited", "Synthetic Mutual", "Synthetic Fire & Marine"];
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
  item("F13", "Rule: Sets the excess to £250\nInsurer: Synthetic Fire & Marine"),
  item("F14", "Question: What is the trade of the shop?\nOptions: Bakery; Jeweller; Garage", { kind: "question" }),
  item("F15", "Page: The shop", { kind: "page" }),
  item("F17", "Question: Is the rate more than 1.5 times the last one?", { kind: "question" }),
  item("F18", "Question: Trade for Synthetic Mutual and Testley Underwriting Limited", { kind: "question" }),
  item("N1", "The insurer asked for 30% on 1 May 2024.", { about: "F11" }),
  item("F16", "Rule: Sets the excess to £250\nInsurer: Testley Underwriting Limited"),
  item("N4", "We made this product for small shops with one location.", { about: "F10" }),
  item("N3", "Roofers cost us too much.", { about: "F8" }),
];
const UNIT: SummaryUnit = { number: 1, items: ITEMS };

describe("checkSentences", () => {
  it.each<[string, ModelSentence, string | undefined]>([
    ["a sentence with its item", say("The product covers shops.", "F10"), undefined],
    ["no id", say("The product covers shops."), "no-item"],
    ["an id that does not exist", say("The product covers shops.", "F10", "F99"), "unknown-item"],
    ["the options of a question as a range in words", say("The product asks if the shop has 1 to 5 employees.", "F7"), undefined],
    ["an open option", say("The product asks about 11 or more employees.", "F7"), undefined],
    ["a wrong amount", say("The excess is £2,500.", "F11"), "figure"],
    ["the right amount", say("The excess is £250 when claims are over 1.", "F11"), undefined],
    ["the words of an author", say("An author wrote that the insurer asked for 30%.", "N1"), undefined],
    ["a note as a fact", say("The insurer asked for 30%.", "N1"), "note"],
    ["a note about a rule that refers", say("An author wrote that roofers cost too much.", "N3"), "decision"],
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
    ["the shorter name of another insurer", say("For Synthetic Fire, the excess is £250.", "F13"), "insurer"],
    ["the longer name", say("For Synthetic Fire & Marine, the excess is £250.", "F13"), undefined],
    ["an option as the audience", say("The product is for bakers, jewellers, and garages.", "F14"), "question"],
    ["a question and its page as the cover", say("The product covers the trade of the shop.", "F14", "F15"), "question"],
    ["a question as a question", say("The product asks about the trade of the shop.", "F14", "F15"), undefined],
    ...["what trade the shop has", "which trade the shop has", "how many employees there are", "when the shop opened", "where the shop is", "who owns the shop", "whether the shop is open"].map((words): [string, ModelSentence, string | undefined] => [`a question with “${words}”`, say(`The product asks ${words}.`, "F14"), undefined]),
    ["an audience with a question word", say("The product is for bakers, which the shop asks.", "F14"), "question"],
    ["a question word with no “asks”", say("The product is for bakers who own what they sell.", "F14"), "question"],
    // A second statement behind "asks" (the last review).
    ...[
      "The product asks about the trade and is for jewellers.", "The product asks about the trade, and it is only for jewellers.", "The product asks how many staff there are, and it covers jewellers.",
      "The product asks about the trade and insures jewellers.", "The product asks about the trade, which includes jewellers.", "The product asks about the trade and also provides cover for jewellers.",
      "The product asks about the trade. It is for jewellers.", "The product asks about the trade. Jewellers are welcome.", "The product is for jewellers and asks how many staff there are.", "The shop asks about the trade.",
      "For jewellers, the product asks about the trade.",
    ].map((text): [string, ModelSentence, string | undefined] => [`refused: ${text}`, say(text, "F14"), "question"]),
    ...[
      "The product asks if the building is listed and is occupied.", "The product asks about the building: its roof, its age, and its sum insured.", "The product asks about claims and if the rate is over 1.5 times the last one.",
    ].map((text): [string, ModelSentence, string | undefined] => [`permitted: ${text}`, say(text, "F14", "F17"), undefined]),
    ["a question for one insurer", say("For Synthetic Mutual, the product asks about the trade.", "F18"), undefined],
    ["a question for one insurer, with its legal form", say("For Testley Underwriting Limited only, the product asks how many staff there are.", "F18"), undefined],
    ["a question beside a fact", say("The product is for shops of each trade.", "F10", "F14"), undefined],
    ["a decision word in the name of an insurer", say("For Testley Underwriting Limited, the excess is £250.", "F16"), undefined],
    ["a decision beside the name of an insurer", say("Testley Underwriting Limited declines shops.", "F16"), "decision"],
    ["the decision word of an insurer that no item names", say("For Testley Underwriting, the excess is £250.", "F11"), "insurer"],
    ["the words of a note, in digits", say("An author wrote that the product is for small shops with 1 location.", "N4", "F10"), undefined],
    ["a number word that code cannot read", say("The product covers up to fifty employees.", "F7"), "figure"],
    ["over a hundred", say("The excess applies when claims are over a hundred.", "F11"), "figure"],
    ["over one, with an item that has no 1", say("The fee applies when the sum is over one.", "F12"), "figure"],
  ])("%s", (_name, sentence, refusal) => {
    expect(checkSentences(UNIT, [sentence], INSURERS)[0]!.refusal).toBe(refusal);
  });

  it.each<[string, string]>([
    ...["refer", "refers", "referred", "referring", "referral", "referrals"].map((word): [string, string] => [word, "refer"]),
    ...["decline", "declining", "Declines"].map((word): [string, string] => [word, "decline"]),
    ...["accepts", "acceptable", "unacceptable", "acceptance"].map((word): [string, string] => [word, "accept"]),
    ...["excludes", "excluded", "exclusions"].map((word): [string, string] => [word, "exclude"]),
    ["refusal", "refuse"], ["rejection", "reject"],
    ["goes to an underwriter for", "underwriter"], ["needs underwriting for", "underwriter"],
    ["needs approval for", "approval"], ["approves", "approval"],
    ["has eligible", "eligible"], ["has ineligible", "eligible"], ["has no appetite for", "appetite"],
    ["does not cover", "not cover"], ["doesn’t cover", "not cover"], ["never covers", "not cover"], ["gives no cover for", "not cover"], ["has not been covered for", "not cover"],
    ["is not available for", "not available"], ["is unavailable for", "not available"],
    ["does not insure", "not insure"], ["cannot insure", "not insure"],
    ["turns away", "turn away"], ["turned some away from", "turn away"],
  ])("refuses the words “%s”", (words, kind) => {
    const text = `The product ${words} shops.`;
    expect(decisionWordOf(text)).toBe(kind);
    expect(checkSentences(UNIT, [say(text, "F10")], INSURERS)[0]!.refusal).toBe("decision");
  });

  it("permits a word that only looks like a decision", () => {
    expect(checkSentences(UNIT, [say("The product covers a reference library, a referee, and shops that are not large.", "F10")], INSURERS)[0]!.refusal).toBeUndefined();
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
    // A number word of an item is a figure too, as that of the sentence is.
    ["1 location", "shops with one location", true],
    ["one location", "shops with one location", true],
    ["10 locations", "shops with one location", false],
    ["2 locations", "shops with one location", false],
    ["1 location", "shops with ten locations", false],
    ["3 employees", "up to three employees", true],
    ["30 employees", "up to thirty employees", true],
    ["thirty employees", "up to 30 employees", true],
    ["3 employees", "up to thirty employees", false],
    ["30 employees", "up to thirty-five employees", false],
    ["1 shop", "No one can open the shop, and each one has a lock.", false],
    ["1 shop", "a one-off event", false],
    ["1 shop", "one hundred shops", false],
    ["one hundred shops", "one hundred shops", true],
    ["28 days", "within twenty-eight days", true],
    ["28 days", "within twenty eight days", true],
    ["twenty-eight days", "within 28 days", true],
    ["twenty-eight days", "within twenty-eight days", true],
    ["8 days", "within twenty-eight days", false],
    ["20 days", "within twenty-eight days", false],
    ["twenty-eight days", "within 20 or 8 days", false],
    ["5 employees", "up to thirty-five employees", false],
    ["35 employees", "up to thirty-five employees", true],
    ["1 claim", "one of the following trades", false],
  ])("%s, with the item “%s”: %s", (sentence, text, expected) => {
    expect(hasFigures(sentence, [text])).toBe(expected);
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

  it("has at most 15 subjects, and “Other” comes last", () => {
    expect(SUBJECTS.length).toBeLessThanOrEqual(15);
    expect(SUBJECTS.at(-1)).toBe("Other");
  });

  it("takes the decision from the rules, and makes two groups of one with both kinds", () => {
    expect(shape(build({ subject: "Construction", ids: ["F3", "F5"] }, { subject: "Claims", ids: ["F1", "F2", "F8"] }))).toEqual([["refers", "Claims", ["F1", "F2", "F8"]], ["refers", "Construction", ["F3"]], ["declines", "Construction", ["F5"]]]);
  });

  it("puts the rules with no subject, with two, and with “Other” in one group, and counts each reason", () => {
    const summary = build({ subject: "Claims", ids: ["F1", "F2"] }, { subject: "Trade or occupation", ids: ["F2"] }, { subject: "Other", ids: ["F8"] }, { subject: "Construction", ids: ["F5"] });
    expect(shape(summary)).toEqual([["refers", "Claims", ["F1"]], ["refers", "Other", ["F2", "F3", "F8"]], ["declines", "Construction", ["F5"]]]);
    expect(summary.other).toEqual({ "no-answer": 0, "left-out": 1, twice: 1, other: 1 });
  });

  it("does not take an id that is no rule of a decision", () => {
    expect(shape(build({ subject: "Claims", ids: ["F10", "F11", "N1", "F99"] }))).toEqual([["refers", "Other", ["F1", "F2", "F3", "F8"]], ["declines", "Other", ["F5"]]]);
  });

  it("joins the groups of two units with the same subject, and shows the rules of a unit with no answer", () => {
    const answers = [
      { unit: unitOf(1, byId("F1")), answer: answerOf([], [{ subject: "Claims", ids: ["F1"] }]) },
      { unit: unitOf(2, byId("F2")), answer: answerOf([], [{ subject: "Claims", ids: ["F2"] }]) },
      { unit: unitOf(3, byId("F3"), byId("F5")), answer: null },
    ];
    const summary = buildSummary(inputWith(ITEMS), answers);
    expect(shape(summary)).toEqual([["refers", "Claims", ["F1", "F2"]], ["refers", "Other", ["F3"]], ["declines", "Other", ["F5"]]]);
    expect(summary.other["no-answer"]).toBe(2);
  });

  it("has each rule in exactly one group, for each answer of the model", () => {
    const ids = [...ITEMS.map(({ id }) => id), "F99"];
    // A fixed row of numbers, so that a failure comes again.
    let seed = 7;
    const next = (limit: number) => (seed = (seed * 48_271) % 2_147_483_647) % limit;
    for (let round = 0; round < 200; round += 1) {
      const groups = Array.from({ length: next(5) }, () => ({ subject: SUBJECTS[next(SUBJECTS.length)]!, ids: Array.from({ length: next(6) }, () => ids[next(ids.length)]!) }));
      const summary = build(...groups);
      expect(summary.groups.flatMap(({ rules }) => rules.map(({ id }) => id)).sort()).toEqual(DECIDING.map(({ id }) => id).sort());
      expect(summary.groups.every(({ decision, rules }) => rules.every((rule) => rule.decision === decision))).toBe(true);
      expect(summary.deciding).toBe(DECIDING.length);
    }
  });
});

describe("the warnings of buildSummary", () => {
  const rule = (id: string, value: string, over: Partial<SummaryItem> = {}, isStart?: true) => item(id, `Rule on ${value}`, { decision: "declines", rule: { words: "", insurer: "Any insurer", recordType: "All", status: "Quotation", tests: [{ value, ...(isStart ? { isStart } : {}) }] }, ...over });
  const scheme = byId("F10");
  const warningsOf = (text: string, rules: SummaryItem[], edit?: string) =>
    buildSummary(inputWith([scheme, ...rules]), [{ unit: unitOf(1, scheme), answer: answerOf([say(text, "F10")]) }, { unit: unitOf(2, ...rules), answer: null }], edit === undefined ? undefined : new Map([[`covers\n${text}`, edit]])).sentences[0]!.warnings;

  it("finds the value of a rule of another unit, also when that unit has no answer", () => {
    const rules = [rule("F60", "Jeweller"), rule("F61", "jeweller"), rule("F62", "Florist")];
    expect(warningsOf("The product is for bakers, jewellers, and garages.", rules)).toEqual([{ decision: "declines", values: ["Jeweller"], rules: [rules[0], rules[1]] }]);
  });

  it.each<[string, string, boolean]>([
    ["a thatched roof", "Thatch", true],
    ["bakers", "Bakery", true],
    ["fish and chip shops", "Fish and chip shop", true],
    ["a roof of felt that is on timber", "Felt on timber", true],
    ["fish shops", "Fish and chip shop", false],
    ["carpets", "Car", false],
    ["florists", "Jeweller", false],
    ["jewellers", "Jeweller", true],
    ["bakers", "Baker", true],
    ["bakeries", "Baker", true],
    ["butchers", "Butcher", true],
    ["roofing", "Roofer", true],
    ["wholesalers", "Wholesale", true],
    ["builders", "Builder", true],
    ["buildings of brick", "Building", true],
    ["cafes", "Café", true],
    ["take-away shops", "Takeaway", true],
    ["takeaways", "Take-away", true],
    ["off licence shops", "Off-licence", true],
    ["a roof that is flat", "Thatch", false],
    ["the premium of the shop", "Premises", false],
    ["decorating", "Decorator", true],
    ["decorators", "Decorating", true],
    ["floristry", "Florist", true],
    ["wooden buildings", "Wood", true],
    ["cities", "City", true],
    ["cookies", "Cookie", true],
    ["direct sales", "Director", false],
    ["a building of brick", "Builder", false],
    ["shops with more storeys", "Store", false],
    ["storm damage", "Store", false],
    ["storm damage", "Storage", false],
    ["contract works", "Contractor", false],
    ["contents and other property", "Other", false],
    ["none, any, unknown, and not known", "None", false],
    ["none, any, unknown, and not known", "Not known", false],
    ["things that are not applicable", "Not applicable", false],
    ["the trade of the shop", "Other trade", false],
    ["other trades", "Other trade", true],
  ])("“%s” and the value “%s”: %s", (words, value, expected) => {
    expect(warningsOf(`The product is for ${words}.`, [rule("F60", value)])).toHaveLength(expected ? 1 : 0);
  });

  it("compares the text of the person, and not the sentence that it replaced", () => {
    expect(warningsOf("The product is for shops.", [rule("F60", "Jeweller")], "It is for jewellers.")).toHaveLength(1);
    expect(warningsOf("The product is for jewellers.", [rule("F60", "Jeweller")], "It is for shops.")).toEqual([]);
  });

  it.each(["that", "this", "there", "then", "than", "when", "what", "which", "with", "from", "have", "only", "other", "each"])("gives no warning for the common word “%s” alone", (word) => {
    expect(warningsOf(`The product is for shops ${word}.`, [rule("F60", word)])).toEqual([]);
  });

  it("compares the start of a word for a part of a text and for a pattern, and not for a whole value", () => {
    expect(warningsOf("The product is for jewellery shops.", [rule("F60", "Jewel", {}, true)])).toHaveLength(1);
    expect(warningsOf("The product is for jewellery shops.", [rule("F60", "Jewel")])).toEqual([]);
    expect(warningsOf("The product covers public liability.", [rule("F60", "Pub", {}, true)])).toEqual([]);
  });

  it("joins the values and the rules of one decision, and keeps two decisions apart", () => {
    const rules = [rule("F60", "Jeweller"), rule("F61", "Florist"), rule("F62", "Jeweller", { decision: "refers" })];
    expect(warningsOf("The product is for jewellers and florists.", rules)).toEqual([
      { decision: "refers", values: ["Jeweller"], rules: [rules[2]] },
      { decision: "declines", values: ["Jeweller", "Florist"], rules: [rules[0], rules[1]] },
    ]);
  });

  it("gives no warning when the model only says what the product asks, and compares that sentence after an edit", () => {
    const thatch = rule("F60", "Thatch");
    const warned = (text: string, ids: string[], edit?: string) => buildSummary(inputWith([...ITEMS, thatch]), [{ unit: UNIT, answer: answerOf([say(text, ...ids)]) }], edit === undefined ? undefined : new Map([[`covers\n${text}`, edit]])).sentences[0]!.warnings.length;
    const asks = "The product asks if the roof has thatch.";
    expect(warned(asks, ["F14", "F15"])).toBe(0);
    expect(warned(asks, ["F14", "F10"])).toBe(1);
    expect(warned(asks, ["F14"], "The product asks for thatch.")).toBe(1);
  });

  it("counts the rules with a value that code did not compare", () => {
    const part = rule("F60", "Jeweller");
    expect(buildSummary(inputWith([{ ...part, rule: { ...part.rule!, notCompared: true } }, rule("F61", "Florist")]), []).notCompared).toBe(1);
  });
});

describe("the sentences of buildSummary", () => {
  const shops = say("The product covers shops.", "F10");

  it("counts the refused sentences by reason, and does not show them", () => {
    const summary = buildSummary(inputWith(ITEMS), [{ unit: UNIT, answer: answerOf([shops, say("Shops."), say("Shops.", "F99"), say("The excess is £9.", "F11"), say("It refers shops.", "F10"), say("For Synthetic Mutual.", "F10")]) }]);
    expect(summary.sentences.map(({ text }) => text)).toEqual([shops.text]);
    expect(summary.refused).toEqual({ "no-item": 1, "unknown-item": 1, decision: 1, insurer: 1, figure: 1, question: 0, note: 0 });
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

  it("gives the items of each kind that no shown sentence names", () => {
    const [second, lost] = [item("F70", "Endorsement: Y", { kind: "endorsement" }), item("F71", "Question: Lost", { kind: "question" })];
    const input = inputWith([...ITEMS, second, lost]);
    const answers = [{ unit: UNIT, answer: answerOf([say("The product asks about the trade of the shop.", "F14"), say("The product asks about 77 employees.", "F7"), say("An alarm is a condition.", "F6")]) }, { unit: unitOf(2, second, lost), answer: null }];
    const shapeOf = (edits?: ReadonlyMap<string, string>) => buildSummary(input, answers, edits).unnamed.map(({ kind, all, items }) => [kind, all, items.map(({ id }) => id)]);
    // F7 is in a refused sentence only. The unit of F70 and F71 has no answer.
    expect(shapeOf()).toEqual([["question", 5, ["F7", "F17", "F18", "F71"]], ["page", 1, ["F15"]], ["endorsement", 2, ["F70"]], ["rule", 4, ["F11", "F12", "F13", "F16"]], ["note", 3, ["N1", "N4", "N3"]]]);
    // The person can write another text, so an edited sentence no longer counts.
    expect(shapeOf(new Map([["covers\nAn alarm is a condition.", "The product covers theft."]]))[2]).toEqual(["endorsement", 2, ["F6", "F70"]]);
    // A sentence that the person removed names nothing.
    expect(shapeOf(new Map([["covers\nAn alarm is a condition.", " "]]))[2]).toEqual(["endorsement", 2, ["F6", "F70"]]);
  });

  it("gives no mark of an edit for the same text", () => {
    expect(buildSummary(inputWith(ITEMS), [{ unit: UNIT, answer: answerOf([shops]) }], new Map([[`covers\n${shops.text}`, shops.text]])).sentences[0]!.isEdited).toBe(false);
  });
});
