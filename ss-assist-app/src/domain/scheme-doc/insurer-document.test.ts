import { describe, expect, it } from "vitest";
import { endorsement, http, ofKind, ok, template } from "../../../test/scheme-facts";
import { AUTHOR, FABRIKANT, INTERNAL_IDS, MUTUAL, OTHERS, QUILLON, threeDocuments, threeEndorsements, threeFacts, threeRules, threeSet } from "../../../test/three-insurers";
import { rawRule } from "../../../test/chat-reads";
import { LAYER_TEXT, sectionTitle, specificationDocx, specificationFileName, specificationMarkdown, type Specification } from "./document";
import { insurerVersion, type InsurerChoice } from "./insurer";
import { insurerSpecification } from "./insurer-document";
import { amountsIn, docxTexts, LEFT_OUT_TEXT, markdownTexts, notShown, otherInsurerSearch, othersIn, withDecisions, type Decision } from "./other-insurer-check";
import { buildSummary, summaryInput, summaryUnits, type ModelSentence } from "./summary";
import { withSummary } from "./summary-section";
import type { FactReads, SchemeFacts } from "./types";

// The files for one insurer, and the search for data of the other insurers in them (slice 13 Task 34). Every name and value is made up.

const MADE = new Date("2026-12-27T08:05:30Z");
const ALL_NOTES = new Set(["scheme:40001", "page:Page1", "question:ShopType", "rule:5101", "rule:5103", "endorsement:8103", "rule:5999"]);

function make(choice: Partial<InsurerChoice> = {}, over: Partial<FactReads> = {}, sentence?: Omit<ModelSentence, "ids" | "part">, edit?: string) {
  const all: SchemeFacts = threeFacts(over);
  const version = insurerVersion(all, { insurerId: MUTUAL.insurerId, notes: new Set(), ratingValues: false, ...choice });
  const plain = insurerSpecification(version, MADE, choice.ratingValues ?? false);
  const input = summaryInput(version.facts.facts);
  const units = summaryUnits(input.items);
  const own = units[0]!.items.find(({ kind }) => kind === "scheme")!.id;
  const text = sentence?.text ?? "";
  const answers = units.map((unit) => ({ unit, answer: { sentences: [{ part: "covers" as const, text, ids: [own] }, { part: "covers" as const, text: "Synthetic Mutual has it.", ids: [own] }], groups: [] } }));
  const document = sentence === undefined ? plain : withSummary(plain, buildSummary(input, answers, edit === undefined ? undefined : new Map([[`covers\n${text}`, edit]])));
  return { all, version, document, search: otherInsurerSearch(all, version) };
}
const bothFiles = (document: Specification) => [...markdownTexts(specificationMarkdown(document)), ...docxTexts(specificationDocx(document)), specificationFileName(document, "docx")].join("\n");
const found = (over: Partial<FactReads>) => {
  const { document, search } = make({}, over);
  return othersIn(document, search);
};
const withReason = (Reason: string): Partial<FactReads> => ({ rules: ok([...threeRules(), rawRule(5120, [{ type: "Always Run" }], [{ type: "Refer", values: { Reason } }])]) });

describe("the files for one insurer", () => {
  it.each([["no rating values", false], ["rating values", true]])("have no data of another insurer and no internal id, with %s, each note, and a summary", (_name, ratingValues) => {
    const { document, search } = make({ ratingValues, notes: ALL_NOTES }, {}, { text: "The product is for Wholesale shops." });
    const text = bothFiles(document);
    expect(OTHERS.filter((other) => text.includes(other))).toEqual([]);
    expect([...INTERNAL_IDS, AUTHOR].filter((id) => new RegExp(`(?<![A-Za-z0-9])${id}(?![A-Za-z0-9])`).test(text))).toEqual([]);
    // No word says that the scheme can have more than one insurer, or that the document is an internal one.
    expect(text).not.toMatch(/any insurer|default insurer|other insurer|another insurer|insurers|not on the scheme|internal/i);
    expect(othersIn(document, search)).toEqual([]);
    expect(text).toContain("Warning on the sentence above: Rule 3 declines on Wholesale. Check this sentence.");
    expect(text).toContain("Refers: Other rules (1 rule)");
    expect(text).toContain("Rule 1: Refers when the answer to “Shop type” is Retail.");
    expect(text).toContain("Note of the author on rule 1, 24 December 2026");
    expect(text).toContain("Made-up trade reason");
  });

  it("give the count of the rules that are out, with no reason that names another insurer", () => {
    const text = bothFiles(make().document);
    expect(text).toContain("This document leaves out 11 rules of the scheme. The sender can tell you more.");
    expect(bothFiles(make({}, { rules: ok(threeRules().slice(0, 2)) }).document)).toContain("This document leaves out no rule of the scheme that Assist read.");
    expect(bothFiles(make({}, { rules: http(403) }).document)).toContain("Assist did not read all the rules");
  });

  it("say if they hold rating values", () => {
    expect(bothFiles(make({ ratingValues: true }).document)).toContain("This document holds rating values");
    const without = bothFiles(make({ ratingValues: false }).document);
    expect(without).toContain("This document holds no rating values");
    expect(without).toContain("Condition: Answer on “Shop type” (question 2)");
    expect(["31.75", "0.0375"].filter((figure) => without.includes(figure))).toEqual([]);
    expect(bothFiles(make({ ratingValues: true }).document)).toContain("0.0375");
  });

  it("have the insurer in the title, in the head of each page, and in the name of the file", () => {
    const { document } = make();
    expect(document.title).toBe("Product specification for Synthetic Mutual Limited: Synthetic shops");
    expect(specificationFileName(document, "md")).toBe("product-specification-for-synthetic-mutual-limited-2026-12-24.md");
    expect(docxTexts(specificationDocx(document)).join("\n")).toContain("For Synthetic Mutual Limited. Read started 24 December 2026, 10:00 UTC");
    expect(document.sections.map(sectionTitle)).toEqual(["The scheme", "Gaps (0 parts)", "Pages and questions (6 questions)", "Triggers of pages (1)", "Risk groups (2)", "Rules (4)", "Endorsements (2)", "Document templates (2)", "Ratings (1)"]);
    expect(bothFiles(document)).not.toContain(LAYER_TEXT.fact.what);
  });

  it("name a part that Assist did not read, and a list of the notes only with a note", () => {
    const { document } = make({ notes: new Set(["rule:5101"]) }, { endorsements: http(500) });
    expect(document.gapLine).toBe("1 part was not read in full: Endorsements.");
    expect(document.sections.map(({ id }) => id)).toContain("note-list");
    expect(bothFiles(document)).toContain("Assist did not read this part in full.");
  });
});

describe("the search for the other insurers", () => {
  it.each([
    ["the full name", "Ask Fabrikant Fire & Marine plc first"],
    ["the name with no legal form", "Ask Fabrikant Fire and Marine first"],
    ["another legal form", "Ask Fabrikant Fire & Marine Limited first"],
    ["another case", "Ask FABRIKANT FIRE & MARINE first"],
    ["accents", "Ask Fábrikant Fïre & Marine first"],
    ["hyphens", "Ask Fabrikant-Fire-Marine first"],
    ["a line break", "Ask Fabrikant Fire &\nMarine first"],
    ["a word that a hyphen breaks", "Ask Fabri-\nkant Fire & Marine first"],
    ["the first words only", "Ask Quillon first"],
    ["the first word of a name with more own words", "Ask Fabrikant first"],
    ["a name with no space", "Ask QuillonAssurance first"],
    ["the id of an insurer", "Ask insurer 7005 first"],
    ["the code of an endorsement", "Add FAB9 first"],
    ["a code that Assist cannot place", "Add UNK-3 first"],
    ["the name of a document", "Send the Quillon  certificate"],
    ["the id of a rule", "See rule 5103"],
    ["the id of the scheme", "See 40001"],
    ["a system id", "See StockItems"],
    ["the name of an author", "Ask Colleague Name"],
  ])("finds %s", (_name, text) => {
    const [one, ...more] = found(withReason(text));
    expect(more).toEqual([]);
    expect(one!.places).toEqual(["Rules, Rule 2"]);
    expect(one!.text).toContain("Reason");
    expect(one!.names.length).toBeGreaterThan(0);
  });

  it.each([["a part of a word", "The fabrikants of FAB99 and MUT1"], ["the name of this insurer", "Ask Synthetic Mutual Ltd"], ["an amount", "Over £5,103 or 5103.5"], ["a document of this insurer", "Send the General schedule"]])("does not find %s", (_name, text) => {
    expect(found(withReason(text))).toEqual([]);
  });

  it("keeps two names apart when one is a part of the other", () => {
    const insurers = ok([{ insurerId: 7041, name: "Synthetic Mutual Fire" }, { insurerId: 7005, name: "Synthetic Mutual" }, { insurerId: 7063, name: "Synthetic Mutual Fire & Marine" }]);
    const names = (text: string) => found({ ...withReason(text), insurers }).flatMap((one) => one.names);
    expect(names("Ask Synthetic Mutual Fire")).toEqual([]);
    expect(names("Ask Synthetic Mutual")).toEqual(["insurer “Synthetic Mutual”"]);
    expect(names("Ask Synthetic Mutual Fire & Marine")).toEqual(["insurer “Synthetic Mutual Fire & Marine”"]);
  });

  // Each kind of item and each place of free text, one at a time.
  const NAME = "Quillon Assurance";
  const set = (change: Parameters<typeof threeSet>[0]) => ({ questionSet: ok(threeSet(change)), publishedSet: ok(threeSet(change)) });
  it.each<[string, Partial<FactReads>, Partial<InsurerChoice>]>([
    ["the name of the scheme", { scheme: { schemeId: 40001, name: `Shops of ${NAME}`, version: "saved" } }, {}],
    ["the title of a page", set((made) => void (made.questionPages[0]!.pageTitle = NAME)), {}],
    ["the text of a question", set((made) => void (made.questionPages[0]!.questions[0]!.text = `Is ${NAME} the holder?`)), {}],
    ["an option", set((made) => void (made.questionPages[0]!.questions[1]!.options![0] = { key: "1", value: NAME })), {}],
    ["a help text", set((made) => void (made.questionPages[0]!.questions[0]!.helpText = NAME)), {}],
    ["an information text", set((made) => void (made.questionPages[0]!.questions[0]!.infoText = NAME)), {}],
    ["the help of a column", set((made) => void (made.questionPages[0]!.questions[2]!.columns[0]!.helpText = NAME)), {}],
    ["the value of a trigger", set((made) => void (made.questionPages[0]!.questionTriggers[0]!.rules[0]!.testValue = NAME)), {}],
    ["the name of a risk group", set((made) => void (made.riskGroups[1]!.name = NAME)), {}],
    ["the name of a charge", set((made) => void (made.riskGroups[0]!.modifiers[0]!.text = NAME)), { ratingValues: true }],
    ["the value of a rule", { rules: ok([rawRule(5101, [{ type: "Get Answer", values: { QuestionName: "ShopType" }, testValue: NAME }], [{ type: "Refer", values: {} }])]) }, {}],
    ["the title of an endorsement", { endorsements: ok({ items: [endorsement(8101, 0, { title: NAME, body: "Made-up" })], reported: 1 }) }, {}],
    ["the wording of an endorsement", { endorsements: ok({ items: [endorsement(8101, 0, { title: "Made-up", body: `<p>Send it to ${NAME}</p>` })], reported: 1 }) }, {}],
    ["the name of a document for each insurer", { documents: ok({ items: [...threeDocuments(), { ...template(8205), name: `Schedule of ${NAME}` }], reported: 5 }) }, {}],
  ])("looks in %s, in the document and in the two files", (_name, over, choice) => {
    const { document, search } = make(choice, over);
    const list = othersIn(document, search);
    expect(list.length).toBeGreaterThan(0);
    expect(new Set(list.flatMap(({ names }) => names))).toEqual(new Set([`insurer “${QUILLON.name}”`]));
    // The person leaves each text out. Then no file has the name.
    const clean = withDecisions(document, search, new Map(list.map(({ key }): [string, Decision] => [key, "leave"])));
    expect(othersIn(clean, search)).toEqual([]);
    expect(bothFiles(clean)).not.toMatch(/quillon/i);
    expect(bothFiles(clean)).toContain(list.every(({ places }) => places.includes("Title")) ? "Product specification for" : LEFT_OUT_TEXT);
  });

  it("looks in a note that the person picked", () => {
    const base = threeFacts();
    const facts = { ...base, facts: base.facts.map((fact) => (fact.kind === "note" && fact.source.id === "5101" ? { ...fact, data: { ...fact.data, text: `First line\n\nAgreed with ${NAME}` } } : fact)) };
    const version = insurerVersion(facts, { insurerId: 7041, notes: new Set(["rule:5101"]) });
    const document = insurerSpecification(version, MADE, false);
    expect(othersIn(document, otherInsurerSearch(facts, version)).map(({ places }) => places)).toEqual([["Rules, Rule 1"]]);
  });

  it("looks in a sentence of the model and in the text of a person", () => {
    const { document, search } = make({}, {}, { text: "It covers shops." }, `It covers shops of ${FABRIKANT.name}.`);
    const list = othersIn(document, search);
    expect(list.map(({ places }) => places)).toEqual([["Summary, What the product covers"]]);
    const again = make({}, {}, { text: "It covers shops." }, `It covers old shops of ${FABRIKANT.name}.`);
    // A changed text has another key, so a decision on the old text does not count.
    expect(othersIn(again.document, again.search)[0]!.key).not.toBe(list[0]!.key);
  });

  it("says which names it cannot look for", () => {
    const blind = (over: Partial<FactReads>) => make({}, over).search.blind.join(" ");
    expect(blind({})).toBe("");
    expect(blind({ insurers: ok([{ ...FABRIKANT, name: "" }, MUTUAL]) })).toContain("insurer 7005");
    expect(blind({ insurers: ok([{ ...FABRIKANT, name: "Synthetic Mutual Ltd" }, MUTUAL]) })).toContain("insurer 7005");
    expect(blind({ endorsements: http(500) })).toContain("endorsements");
    expect(blind({ endorsements: ok({ items: [...threeEndorsements(), endorsement(8109, 7005, { identifier: "7" })], reported: 6 }) })).toContain("“7”");
  });
});

describe("the last look at the file", () => {
  it("finds a text of another insurer that no list showed, and accepts a text that the person kept", () => {
    const { document, search } = make({}, withReason(`Ask ${QUILLON.name} first\n\nand then wait | or not`));
    expect(othersIn(document, search)).toHaveLength(1);
    const files = [markdownTexts(specificationMarkdown(document)), docxTexts(specificationDocx(document))];
    for (const texts of files) {
      expect(texts.some((text) => text.includes("Quillon"))).toBe(true);
      expect(notShown(document, search, texts)).toEqual([]);
      expect(notShown(document, search, [...texts, `Footer of ${QUILLON.name}`])).toEqual([`insurer “${QUILLON.name}”`]);
    }
    // Another path puts the name in the file only.
    const other = make().document;
    expect(notShown(other, search, files[1]!)).toEqual([`insurer “${QUILLON.name}”`]);
  });
});

describe("a text that the person kept", () => {
  it("does not stop the file, in each kind of place and with each sign of Markdown", () => {
    const NAME = "Quillon | *Assurance*\n\n- line & <b>two</b>\n> [Quillon](x) 7063";
    const change = (made: ReturnType<typeof threeSet>) => {
      made.questionPages[0]!.pageTitle = NAME;
      const [first, , table] = made.questionPages[0]!.questions;
      Object.assign(first!, { text: NAME, helpText: NAME, infoText: NAME });
      table!.columns[0]!.helpText = NAME;
      made.riskGroups[1]!.name = NAME;
    };
    const base = threeFacts({ ...withReason(NAME), scheme: { schemeId: 40001, name: NAME, version: "saved" }, questionSet: ok(threeSet(change)), publishedSet: ok(threeSet(change)), documents: ok({ items: [...threeDocuments(), { ...template(8205), name: NAME }], reported: 5 }) });
    const all = { ...base, facts: base.facts.map((fact) => (fact.kind === "note" ? { ...fact, data: { ...fact.data, text: NAME } } : fact)) };
    const version = insurerVersion(all, { insurerId: MUTUAL.insurerId, notes: ALL_NOTES, ratingValues: true });
    const document = insurerSpecification(version, MADE, true);
    const search = otherInsurerSearch(all, version);
    expect(othersIn(document, search).length).toBeGreaterThan(5);
    expect(notShown(document, search, markdownTexts(specificationMarkdown(document)))).toEqual([]);
    expect(notShown(document, search, docxTexts(specificationDocx(document)))).toEqual([]);
    const clean = withDecisions(document, search, new Map(othersIn(document, search).map(({ key }): [string, Decision] => [key, "leave"])));
    expect(bothFiles(clean)).not.toMatch(/quillon/i);
  });
});

describe("the amounts", () => {
  it.each([["£250", true], ["250 GBP", true], ["€ 40", true], ["7.5%", true], ["5 per cent", true], ["250 days", false], ["Rule 5", false]])("finds %s: %s", (amount, isFound) => {
    const { document } = make({}, withReason(`Made-up ${amount} here`));
    expect(amountsIn(document).filter(({ text }) => text.includes("Made-up")).length > 0).toBe(isFound);
  });

  it("are looked for in the reasons, the wordings, and the help texts", () => {
    const change = (made: ReturnType<typeof threeSet>) => {
      made.questionPages[0]!.questions[0]!.helpText = "Up to £10";
      made.questionPages[0]!.questions[2]!.columns[0]!.helpText = "Up to £20";
    };
    const { document } = make({}, { ...withReason("Over £30"), questionSet: ok(threeSet(change)), publishedSet: ok(threeSet(change)) });
    const list = amountsIn(document);
    expect(list.map(({ places }) => places[0])).toEqual(["Pages and questions, Question 1: Shop name", "Pages and questions, Question 3: Stock items", "Rules, Rule 2", "Endorsements, Endorsement 2: MUT1: Excess wording"]);
    const { search } = make();
    const clean = withDecisions(document, search, new Map(list.map(({ key }): [string, Decision] => [key, "leave"])));
    expect(amountsIn(clean)).toEqual([]);
  });
});

it("has a fixture with an item of each insurer in each part", () => {
  const facts = threeFacts();
  expect(ofKind(facts, "rating")).toHaveLength(3);
  expect(ofKind(facts, "endorsement")).toHaveLength(5);
});
