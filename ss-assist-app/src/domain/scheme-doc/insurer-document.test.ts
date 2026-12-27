import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { endorsement, http, noteFor, notesLookup, ofKind, ok, rawRating, template } from "../../../test/scheme-facts";
import { AUTHOR, FABRIKANT, HARD_INSURERS, INTERNAL_IDS, MUTUAL, OTHERS, QUILLON, threeDocuments, threeEndorsements, threeFacts, threeRules, threeSet } from "../../../test/three-insurers";
import { rawRule } from "../../../test/chat-reads";
import { LAYER_TEXT, sectionTitle, specificationDocx, specificationFileName, specificationMarkdown, type Specification } from "./document";
import { insurerVersion, ratingsWithout, type InsurerChoice } from "./insurer";
import { fixedTexts, insurerSpecification } from "./insurer-document";
import { countedPlaces, insurerWordPlaces, placesToSee, fieldsOf, warningsIn, othersNow, placesOf, type OtherInsurerSearch, amountsIn, amountsInSummary, docxTexts, keptTexts, LEAVE, leavesOf, markdownTexts, notShown, otherInsurerSearch, othersIn, othersInSummary, withoutSentences, type Match } from "./other-insurer-check";
import { buildSummary, summaryInput, summaryUnits, type ModelSentence } from "./summary";
import { withSummary } from "./summary-section";
import type { FactReads, SchemeFacts } from "./types";

// The files for one insurer, and the search for data of the other insurers in them (slice 13 Task 34). Every name and value is made up.

const MADE = new Date("2026-12-27T08:05:30Z");
const ALL_NOTES = new Set(["scheme:40001", "page:Page1", "question:ShopType", "rule:5101", "rule:5103", "endorsement:8103", "rule:5999"]);

function make(choice: Partial<InsurerChoice> = {}, over: Partial<FactReads> = {}, sentence?: Omit<ModelSentence, "ids" | "part">, edit?: string, all: SchemeFacts = threeFacts(over)) {
  const hasValues = choice.ratingValues ?? false;
  const given = { insurerId: MUTUAL.insurerId, notes: new Set<string>(), ratingValues: false, ...choice };
  const version = insurerVersion(all, given);
  const plain = insurerSpecification(version, MADE, hasValues);
  const input = summaryInput(version.facts.facts);
  const units = summaryUnits(input.items);
  const own = units[0]!.items.find(({ kind }) => kind === "scheme")!.id;
  const text = sentence?.text ?? "";
  const answers = units.map((unit) => ({ unit, answer: { sentences: [{ part: "covers" as const, text, ids: [own] }, { part: "covers" as const, text: "Synthetic Mutual has it.", ids: [own] }], groups: [] } }));
  const summary = sentence === undefined ? undefined : buildSummary(input, answers, edit === undefined ? undefined : new Map([[`covers\n${text}`, edit]]));
  const document = summary === undefined ? plain : withSummary(plain, summary);
  const search = otherInsurerSearch(all, version, fixedTexts(version, MADE, hasValues));
  const matches = [...othersIn(version, all, search), ...(summary ? othersInSummary(summary, search) : [])];
  // What the person does on the page: one decision for each match.
  const leaveOut = (some: readonly Match[] = matches): Specification => {
    const decisions = new Map(some.map(({ key }) => [key, LEAVE]));
    const next = insurerSpecification(insurerVersion(all, { ...given, leave: leavesOf(decisions, hasValues) }), MADE, hasValues);
    return summary === undefined ? next : withSummary(next, withoutSentences(summary, some, decisions));
  };
  const kept = keptTexts(version, summary, search, matches, new Map(matches.map(({ key, approval }) => [key, approval])));
  return { all, version, document, search, matches, amounts: [...amountsIn(version, all), ...(summary ? amountsInSummary(summary) : [])], leaveOut, kept };
}
const bothFiles = (document: Specification) => [...markdownTexts(specificationMarkdown(document)), ...docxTexts(specificationDocx(document)), specificationFileName(document, "docx")].join("\n");
const found = (over: Partial<FactReads>) => make({}, over).matches;
// All that the page shows to the person in place of a match.
const blindOf = ({ words, unknown }: OtherInsurerSearch): string => [...words.map(({ word, of }) => `“${word}” ${of}`), ...unknown].join("\n");
const nameOf = ({ source, field, place }: Match) => [source ? `${source.kind} ${source.id}` : place, field].filter(Boolean).join(" ");
const withReason = (Reason: string): Partial<FactReads> => ({ rules: ok([...threeRules(), rawRule(5120, [{ type: "Always Run" }], [{ type: "Refer", values: { Reason } }])]) });

const RATE = { name: "SetRate", parameter: "BasicPremiumTotal", value: "0.0375" };
const rated = (conditions: Parameters<typeof rawRating>[1], actions: Parameters<typeof rawRating>[2] = [RATE]): Partial<FactReads> => ({ ratingRecords: new Map([[9001, ok(rawRating(9001, conditions, actions, { insurerId: 7041 }))]]) });

describe("the files for one insurer", () => {
  it("say what they hold of the ratings, and nothing false when a factor or a rating has no place in them", () => {
    const row = (over: Partial<FactReads>, ratingValues: boolean) => markdownTexts(specificationMarkdown(make({ ratingValues }, over).document)).find((text) => /^This document holds/.test(text));
    const gone = rated([{ name: "Answer", parameter: "GoneQuestion", value: "Yes" }]);
    for (const over of [{}, gone]) expect(row(over, false)).toBe("This document holds no rating values. It gives names of rating factors, and no figure of a rating. A text can have an amount. A rating can have a factor that this document does not show.");
    expect(row({}, true)).toMatch(/^This document holds rating values/);
    // The charges and the rules can still have a figure.
    expect(row(gone, true)).toBe("This document holds no values of a rating. A charge or a rule can have a figure. A rating can have a factor that this document does not show.");
  });

  it("speak only of the rules and the endorsements of this document in the summary", () => {
    const text = (over: Partial<FactReads>) => bothFiles(make({}, over, { text: "It covers shops." }).document);
    const none = text({ rules: ok([]), endorsements: ok({ items: [], reported: 0 }) });
    for (const line of ["No rule in this document only refers.", "No rule in this document only declines."]) expect(none).toContain(line);
    expect(none).not.toContain("These endorsements have");
    const some = text({ endorsements: ok({ items: [endorsement(8101, 0, { title: "Flood exclusion" })], reported: 1 }) });
    expect(some).toContain("These endorsements have a word such as “exclusion”.");
    expect(some).toContain("Endorsement 1: SYN8101: Flood exclusion.");
    for (const one of [none, some]) expect(one).toContain("The model does not write about exclusions. Read all the endorsements, because an endorsement can limit the cover.");
    expect(`${none}${some}`).not.toMatch(/that Assist read, and that|in those that it read/);
  });

  it("have no text for the person who makes them, and say what a reader needs on the sentences of the model", () => {
    const made = make({}, {}, { text: "The product is for Wholesale shops." }, undefined);
    const text = bothFiles(made.document);
    expect(text).toContain("A model wrote the sentences from the items that stand after them.");
    expect(text).toContain("Read the items, because the items decide.");
    expect(text).toContain("A model chose the subject of each rule. The words of the rule decide.");
    expect(text).toContain("The product is for Wholesale shops. (Items: the scheme.)");
    expect(text).not.toMatch(/Warning on|Check this sentence|Assist refused|Assist did not check|did not compare|No sentence names|did not go to the model|What the summary does not have|Written by the model|Code (?:wrote|checked)|A person removed|exactly one group/);
    const edited = bothFiles(make({}, {}, { text: "It covers shops." }, "My words on shops.").document);
    expect(edited).toContain("My words on shops. (A person changed this sentence. Items: the scheme.)");
    expect(edited).not.toMatch(/Edited by a person|did not check/);
  });

  it("have the text of a question beside its number in the summary", () => {
    const { version, document } = make();
    const input = summaryInput(version.facts.facts);
    const question = input.items.find(({ kind }) => kind === "question")!;
    const units = summaryUnits(input.items);
    const summary = buildSummary(input, units.map((unit) => ({ unit, answer: { sentences: [{ part: "audience" as const, text: "The product asks about the shop.", ids: [question.id] }], groups: [] } })));
    expect(bothFiles(withSummary(document, summary))).toContain("The product asks about the shop. (Items: question 1 (Shop name).)");
  });

  it("keep the first lines of a section with what follows them", () => {
    const { document } = make();
    const xml = strFromU8(unzipSync(specificationDocx(document))["word/document.xml"]!);
    const lines = xml.split("</w:p>").filter((one) => one.includes("These facts come from the record"));
    expect(lines.length).toBeGreaterThan(5);
    for (const line of lines) expect(line).toContain("<w:keepNext/>");
  });

  it("have the record type in words, in the summary and in a row of a rating", () => {
    const text = bothFiles(make({ ratingValues: true }, { ...rated([{ name: "RecordType", value: "FirstPremium" }]), rules: ok([rawRule(5101, [{ type: "Always Run" }], [{ type: "Refer", values: { Reason: "x" } }], { caseRecordType: "FirstPremium" })]) }, { text: "It covers shops." }).document);
    expect(text).toContain("Record type: First premium. Status");
    expect(text).toContain("Record type = First premium");
    expect(text).not.toContain("FirstPremium");
  });

  it.each([["no rating values", false], ["rating values", true]])("have no data of another insurer and no internal id, with %s, each note, and a summary", (_name, ratingValues) => {
    const { document, matches } = make({ ratingValues, notes: ALL_NOTES }, {}, { text: "The product is for Wholesale shops." });
    const text = bothFiles(document);
    expect(OTHERS.filter((other) => text.includes(other))).toEqual([]);
    expect([...INTERNAL_IDS, AUTHOR].filter((id) => new RegExp(`(?<![A-Za-z0-9])${id}(?![A-Za-z0-9])`).test(text))).toEqual([]);
    // No word says that the scheme can have more than one insurer, or that the document is an internal one.
    expect(text).not.toMatch(/any insurer|default insurer|other insurer|another insurer|insurers|not on the scheme|internal/i);
    expect(matches).toEqual([]);
    expect(text).toContain("Refers: Other rules (1 rule)");
    expect(text).toContain("Rule 1: Refers when the answer to “Shop type” is Retail.");
    expect(text).toContain("Note of the author on rule 1, 24 December 2026");
    expect(text).toContain("Made-up trade reason");
  });

  it("give the count of the rules that are out, with no reason that names another insurer", () => {
    const text = bothFiles(make().document);
    expect(text).toContain("This document leaves out 11 rules of the scheme.");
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

  it("say in each version that a question or a page can have a condition that is not there", () => {
    const text = "A question or a page can have a condition that this document does not show.";
    const noTriggers = ok(threeSet(({ questionPages }) => questionPages.forEach((page) => void (page.questionTriggers = []))));
    for (const over of [{}, { questionSet: noTriggers, publishedSet: noTriggers }]) {
      const { document } = make({}, over);
      expect(JSON.stringify(document.sections.find(({ id }) => id === "gaps"))).toContain(text);
      expect(bothFiles(document).split(text)).toHaveLength(3);
    }
  });

  it("say that a rating has no values, when a row needs an item that the document does not have", () => {
    const record = rawRating(9001, [{ name: "Answer", parameter: "GoneQuestion", value: "Yes" }], [{ name: "SetRate", parameter: "BasicPremiumTotal", value: "0.0375" }], { insurerId: 7041 });
    const files = (ratingValues: boolean, over = {}) => bothFiles(make({ ratingValues }, over).document).match(/This document does not have the values of this rating\./g)?.length ?? 0;
    expect(files(true, { ratingRecords: new Map([[9001, ok(record)]]) })).toBe(2);
    expect(files(true)).toBe(0);
    expect(files(false, { ratingRecords: new Map([[9001, ok(record)]]) })).toBe(0);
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
    ["a longer word", "Fabrikants terms apply"],
    ["an address of an email", "Email claims@fabrikantcommercial.example"],
    ["HTML signs", "Ask Fabrikant Fire &amp; Marine first"],
    ["an HTML sign in a word", "Ask &#81;uillon first"],
    ["an HTML tag in a word", "Ask Qu<b>ill</b>on first"],
    ["an address in an HTML tag", '<a href="https://quillon.example">Terms</a>'],
    ["letters with a space", "Ask Q u i l l o n first"],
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
    expect(nameOf(one!)).toBe("rule 5120");
    expect(one!.names.length).toBeGreaterThan(0);
  });

  it.each([["another code", "The wording of FAB99 and MUT1"], ["the name of this insurer", "Ask Synthetic Mutual Ltd"], ["an amount", "Over £5,103 or 5103.5"], ["a document of this insurer", "Send the General schedule"]])("does not find %s", (_name, text) => {
    expect(found(withReason(text))).toEqual([]);
  });

  it.each([
    ["Legal & General Insurance Ltd", "Ask Legal & General first"],
    ["Royal & Sun Alliance Insurance plc", "Ask Royal & Sun Alliance first"],
    ["Royal & Sun Alliance Insurance plc", "Ask Royal Sun first"],
    ["First Central Insurance Ltd", "Ask First Central first"],
    ["Great Eastern Life", "Ask Great Eastern first"],
  ])("finds the short trade name of %s: %s", (name, text) => {
    const over = { ...withReason(text), insurers: ok([MUTUAL, { ...FABRIKANT, name }]) };
    expect(found(over).flatMap(({ names }) => names)).toEqual([`insurer “${name}”`]);
    // One normal word alone stays in the list.
    const [word] = name.split(" ");
    expect(found({ ...over, ...withReason(`Ask ${word} here`) })).toEqual([]);
    expect(make({}, over).search.words.map((one) => one.word)).toContain(word);
  });

  it("looks again after the decisions, and asks for a text that is new", () => {
    const { all, version, search } = make({}, withReason("Ask Quillon first"));
    const change = (words: string) => ({ ...version, facts: { ...version.facts, facts: version.facts.facts.map((fact) => (fact.kind === "page" && fact.data.id === "1" ? { ...fact, data: { ...fact.data, title: words } } : fact)) } }) as typeof version;
    const now = (after: typeof version, before = version) => othersNow(before, after, all, search).map((one) => [nameOf(one), one.texts]);
    expect(now(version)).toEqual([["rule 5120", expect.anything()]]);
    expect(now(change("Page of Quillon"))).toEqual([["rule 5120", expect.anything()], ["page Page1 title", ["Page of Quillon"]]]);
    expect(now(change("New page of Quillon"), change("Page of Quillon"))).toContainEqual(["page Page1 title", ["New page of Quillon"]]);
    // A new number of a question is no new text.
    expect(now(change("Quillon (question 4)"), change("Quillon (question 5)"))).toContainEqual(["page Page1 title", ["Quillon (question 5)"]]);
  });

  it("keeps two names apart when one is a part of the other", () => {
    const insurers = ok([{ insurerId: 7041, name: "Synthetic Mutual Fire" }, { insurerId: 7005, name: "Synthetic Mutual" }, { insurerId: 7063, name: "Synthetic Mutual Fire & Marine" }]);
    const names = (text: string) => found({ ...withReason(text), insurers }).flatMap((one) => one.names);
    expect(names("Ask Synthetic Mutual Fire")).toEqual([]);
    expect(names("Ask Synthetic Mutual")).toEqual(["insurer “Synthetic Mutual”"]);
    expect(names("Ask Synthetic Mutual Fire & Marine")).toEqual(["insurer “Synthetic Mutual Fire & Marine”"]);
  });

  // The names of normal words. sign is a name of a match, or a word that the person must look for.
  it.each([
    ["Ask Synthetic General first", "insurer “Synthetic General Insurance Ltd”"],
    ["Ask Royal Moon first", "insurer “Royal Moon Alliance Insurance plc”"],
    ["Ask Royal &amp; Moon Alliance first", "insurer “Royal Moon Alliance Insurance plc”"],
    ["Ask Moon first", "insurer “Royal Moon Alliance Insurance plc”"],
    ["Ask AQ UK first", "insurer “AQ UK Ltd”"],
  ])("finds a name of normal words: %s", (text, name) => {
    expect(found({ ...withReason(text), insurers: ok(HARD_INSURERS) }).flatMap(({ names }) => names)).toEqual([name]);
  });

  it("asks the person to look for each word that it does not look for", () => {
    const { search } = make({}, { insurers: ok(HARD_INSURERS) });
    for (const word of ["Royal", "Alliance", "Synthetic", "General", "AQ"]) expect(blindOf(search)).toContain(`“${word}”`);
  });

  it("has no data of the insurers with names of normal words in the files", () => {
    const { document, matches } = make({ ratingValues: true, notes: ALL_NOTES }, { insurers: ok(HARD_INSURERS) });
    expect(matches).toEqual([]);
    expect(bothFiles(document)).not.toMatch(/Royal|Moon|Alliance|Synthetic General|AQ/);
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
    ["the name of a risk group", set((made) => void (made.riskGroups[1]!.name = NAME)), {}],
    ["the name of a charge", set((made) => void (made.riskGroups[0]!.modifiers[0]!.text = NAME)), { ratingValues: true }],
    ["the title of an endorsement", { endorsements: ok({ items: [endorsement(8101, 0, { title: NAME, body: "Made-up" })], reported: 1 }) }, {}],
    ["the wording of an endorsement", { endorsements: ok({ items: [endorsement(8101, 0, { title: "Made-up", body: `<p>Send it to ${NAME}</p>` })], reported: 1 }) }, {}],
    ["the name of a document for each insurer", { documents: ok({ items: [...threeDocuments(), { ...template(8205), name: `Schedule of ${NAME}` }], reported: 5 }) }, {}],
  ])("looks in %s, in the document and in the two files", (_name, over, choice) => {
    const { matches, document, leaveOut } = make(choice, over);
    expect(matches.length).toBeGreaterThan(0);
    expect(new Set(matches.flatMap(({ names }) => names))).toEqual(new Set([`insurer “${QUILLON.name}”`]));
    expect(bothFiles(document)).toMatch(/quillon/i);
    // The person leaves each one out. Then no file has the name, and no file says that something is not there.
    expect(bothFiles(leaveOut())).not.toMatch(/quillon|left out by/i);
  });

  it("looks in a note that the person picked", () => {
    const base = threeFacts();
    const facts = { ...base, facts: base.facts.map((fact) => (fact.kind === "note" && fact.source.id === "5101" ? { ...fact, data: { ...fact.data, text: `First line\n\nAgreed with ${NAME}` } } : fact)) };
    const { matches, leaveOut } = make({ notes: new Set(["rule:5101"]) }, {}, undefined, undefined, facts);
    expect(matches.map(({ place, source }) => [place, source!.id])).toEqual([["note", "5101"]]);
    expect(bothFiles(leaveOut())).toContain("Made-up trade reason");
    expect(bothFiles(leaveOut())).not.toContain("First line");
  });

  it("looks in a sentence of the model and in the text of a person", () => {
    const { matches, leaveOut } = make({}, {}, { text: "It covers shops." }, `It covers shops of ${FABRIKANT.name}.`);
    expect(matches.map(({ place }) => place)).toEqual(["Summary, What the product covers"]);
    expect(bothFiles(leaveOut())).not.toMatch(/It covers|Fabrikant/);
    // A changed text has another key, so a decision on the old text does not count.
    expect(make({}, {}, { text: "It covers shops." }, `It covers old shops of ${FABRIKANT.name}.`).matches[0]!.key).not.toBe(matches[0]!.key);
  });

  it("shows each place in one long text", () => {
    const body = `<p>Ask Quillon for a form. ${"Made-up filler text. ".repeat(30)}The Quillon rate is 12% or £5. ${"More filler text. ".repeat(30)}It is 13%.</p>`;
    const { matches, amounts } = make({}, { endorsements: ok({ items: [endorsement(8101, 0, { identifier: "GEN1", title: "General", body })], reported: 1 }) });
    expect(matches).toHaveLength(1);
    expect(matches[0]!.texts).toHaveLength(2);
    expect(amounts[0]!.texts).toHaveLength(2);
  });

  // The cases of the review with normal words and short numbers. The person must look for each one.
  it.each([["SHOP", 0], ["FIRE", 0], ["EL", 0], ["CODE", 0], ["101", 0]])("looks for the code %s only as a code", (identifier, count) => {
    const over = (Reason: string) => ({ ...withReason(Reason), endorsements: ok({ items: [...threeEndorsements(), endorsement(8300, 7005, { identifier, title: "Obsidian terms" })], reported: 6 }) });
    const { matches, search } = make({}, over("The shop had a fire, and an el or a code is there for 101 days"));
    expect(matches).toHaveLength(count);
    expect(blindOf(search)).toContain(`“${identifier}”`);
    expect(found(over(`Add endorsement ${identifier.toLowerCase()} first`))).toHaveLength(1);
    if (!/^\d/.test(identifier)) expect(found(over(`Add ${identifier} first`))).toHaveLength(1);
  });

  it("says which names it cannot look for", () => {
    const blind = (over: Partial<FactReads>) => blindOf(make({}, over).search);
    expect(blind({ insurers: ok([{ ...FABRIKANT, name: "Fabrikant Insurance" }, MUTUAL]) })).toBe("");
    expect(blind({ insurers: ok([{ ...FABRIKANT, name: "" }, MUTUAL]) })).toContain("insurer 7005");
    expect(blind({ insurers: ok([{ ...FABRIKANT, name: "Synthetic Mutual Ltd" }, MUTUAL]) })).toContain("insurer 7005");
    expect(blind({ endorsements: http(500) })).toContain("endorsements");
    expect(blind({ endorsements: ok({ items: [...threeEndorsements(), endorsement(8109, 7005, { identifier: "7" })], reported: 6 }) })).toContain("“7”");
  });
});

describe("the places of the normal words", () => {
  const words = [{ word: "Fire", of: "insurer “Fire Shop”" }, { word: "SHOP", of: "endorsement “SHOP”" }, { word: "Shop", of: "insurer “Fire Shop”" }, { word: "AQ", of: "insurer “AQ”" }, { word: "101", of: "endorsement “101”" }, { word: "Synthetic", of: "insurer “Synthetic General”" }];
  const count = (...texts: string[]) => Object.fromEntries(placesOf({ words }, { ...MUTUAL, onScheme: true }, texts).map(({ word, places }) => [word, places.length]));

  it("have each place, in each form of the word, and not the name of this insurer", () => {
    expect(count("A shop, or shops, and a bookshop", "FIRE&amp;shop", "Synthetic Mutual Limited", "Synthetic terms for 101 aq", "1010 aqua")).toEqual({ Fire: 1, SHOP: 3, AQ: 1, 101: 1, Synthetic: 1 });
  });

  it("have the words around the place", () => {
    const [fire] = placesOf({ words }, { ...MUTUAL, onScheme: true }, [`${"a ".repeat(60)}fire ${"b ".repeat(60)}`]);
    expect(fire!.places[0]!.text).toMatch(/^…[a ]{40}fire [b ]{39}…$/);
  });

  it("show one time with a count, and the ones that look like a name come first", () => {
    const [fire] = placesOf({ words }, { ...MUTUAL, onScheme: true }, ["Is there a fire alarm?", "Fire risk too high", "Reason: Fire risk", "Is there a fire alarm?", "Ask Fire first", "Is there a fire alarm?"]);
    expect(countedPlaces(fire!.places)).toEqual([{ text: "Ask Fire first", count: 1 }, { text: "Is there a fire alarm?", count: 3 }, { text: "Fire risk too high", count: 1 }, { text: "Reason: Fire risk", count: 1 }]);
  });

  // The lines that the person must look at for a word, from the document as the page shows it.
  function firstGroup(over: Partial<FactReads>, other = "Royal Insurance plc", choice: Partial<InsurerChoice> = {}): string[] {
    const { document, version, search } = make({ notes: ALL_NOTES, ...choice }, { insurers: ok([MUTUAL, { ...FABRIKANT, name: other }, QUILLON]), ...over });
    const own = new Set(fixedTexts(version, MADE, choice.ratingValues ?? false));
    const texts = markdownTexts(specificationMarkdown(document)).filter((text) => !own.has(text));
    return placesOf(search, version.insurer, texts, fieldsOf(version)).flatMap((one) => countedPlaces(placesToSee(one)).map(({ text }) => text));
  }
  const setWith = (change: Parameters<typeof threeSet>[0]): Partial<FactReads> => ({ questionSet: ok(threeSet(change)), publishedSet: ok(threeSet(change)) });
  type Shown = ReturnType<typeof threeSet>["questionPages"][number]["questions"][number];
  const question = (index: number, change: Partial<Shown>) => setWith(({ questionPages }) => void Object.assign(questionPages[0]!.questions[index]!, change));
  const reason = (Reason: string): Partial<FactReads> => ({ rules: ok([rawRule(5101, [{ type: "Always Run" }], [{ type: "Refer", values: { Reason } }])]) });
  const wording = (title: string, body: string): Partial<FactReads> => ({ endorsements: ok({ items: [endorsement(8101, 0, { identifier: "G1", title, body })], reported: 1 }) });
  const options = (...values: string[]) => question(1, { options: values.map((value) => ({ key: value, value })) } as Partial<Shown>);

  it.each<[string, Partial<FactReads>, string[]]>([
    ["the name of a document", { documents: ok({ items: [{ ...template(8201), name: "Royal policy wording", insurerId: 0 }], reported: 1 }) }, ["Document: Royal policy wording"]],
    ["the title of an endorsement", wording("Royal cyber terms", "Text"), ["Endorsement: Royal cyber terms"]],
    ["the title of a page", setWith(({ questionPages }) => void (questionPages[0]!.pageTitle = "Royal questions")), ["Page: Royal questions"]],
    ["the name of a risk group", setWith(({ riskGroups }) => void (riskGroups[1]!.name = "Royal section")), ["Risk group: Royal section"]],
    ["the title of a column", setWith(({ questionPages }) => void (questionPages[0]!.questions[2]!.columns![0]!.text = "Royal rate")), ["Column: Royal rate"]],
    ["a question in sentence case", question(0, { text: "Is the risk with Royal now?" }), ["Question: Is the risk with Royal now?"]],
    ["the options with the word alone or at the start", options("Royal", "Sun terms", "Royal terms"), ["Option: Royal", "Option: Royal terms"]],
    ["an option in sentence case", options("With Royal", "Other"), ["Option: With Royal"]],
    ["a sign ( in a reason", reason("Outside our terms (Royal)"), ["Reason: Outside our terms (Royal)"]],
    ["a sign : in a reason", reason("Authority: Royal"), ["Reason: Authority: Royal"]],
    ["a sign ; in a reason", reason("Too old for the market; Royal has the lead"), ["Reason: Too old for the market; Royal has the lead"]],
    ["a sign “ in a reason", reason("The “Royal” terms apply"), ["Reason: The “Royal” terms apply"]],
    ["the first word of a reason", reason("Royal declines this"), ["Reason: Royal declines this"]],
    ["the first word of a help text", question(0, { helpText: "Royal needs this answer" }), ["Help text: Royal needs this answer"]],
    ["a word in a wording", wording("Terms", "Cover of Royal applies."), ["Wording: Cover of Royal applies."]],
  ])("look like a name in %s", (_name, over, lines) => {
    expect(firstGroup(over)).toEqual(lines);
  });

  it("look like a name in a note, also as the first word of a sentence", () => {
    const text = "First line.\n\nRoyal left the panel. The market is small.";
    expect(firstGroup({ notes: notesLookup(noteFor("rule", "5101", text)) })).toEqual(["Royal left the panel. The market is small."]);
  });

  it("look like a name in the name of an excess and of a charge", () => {
    expect(firstGroup(setWith(({ riskGroups }) => void (riskGroups[0]!.modifiers[0]!.text = "Royal discount")), undefined, { ratingValues: true })).toEqual(["Charge: Royal discount"]);
    expect(firstGroup(rated([{ name: "Answer", parameter: "ShopType", value: "Retail" }], [{ name: "SetExcess", parameter: "Royal excess", value: "250" }]), undefined, { ratingValues: true })).toEqual(["Excess: Royal excess"]);
  });

  it("look like a name in each place, when the name starts with a digit", () => {
    expect(firstGroup(reason("Ask 101 first"), "101 Insurance plc")).toEqual(["Reason: Ask 101 first"]);
    // The numbers that Assist gives to the items are no places of a name.
    expect(firstGroup({ rules: ok(Array.from({ length: 101 }, (_, index) => rawRule(50000 + index, [{ type: "Always Run" }], [{ type: "Refer", values: { Reason: "Old" } }]))) }, "101 Insurance plc")).toEqual([]);
  });

  it("are one line when the document has the same title in many places", () => {
    const rules = Array.from({ length: 30 }, (_, index) => rawRule(5201 + index, [{ type: "Get Answer", values: { QuestionName: "ShopName" }, testValue: "x" }], [{ type: "Include Endorsement", values: { EndorsementValue: "G1" } }]));
    expect(firstGroup({ ...question(0, { text: "Is the risk with Royal now?" }), ...wording("Royal cyber terms", "Text"), rules: ok(rules) })).toEqual(["Question: Is the risk with Royal now?", "Endorsement: Royal cyber terms"]);
  });

  // The known limits. The page and the plan name them.
  it.each<[string, Partial<FactReads>]>([
    ["a name in small letters", reason("Ask royal first")],
    ["the first word of a sentence in a wording", wording("Terms", "Royal pays the claim. Royal agrees.")],
    ["the first word of a question", question(0, { text: "Royal policy number?" })],
    ["a question with a capital letter in most words", question(0, { text: "Your Royal Policy Number" })],
  ])("are in the closed list for %s", (_name, over) => {
    expect(firstGroup(over)).toEqual([]);
  });

  it("need a look at the names, and at each place of a word about insurers", () => {
    const { version } = make();
    const [shop] = placesOf({ words: [{ word: "Shop", of: "insurer “Shop Ltd”" }] }, { ...MUTUAL, onScheme: true }, ["Ask Shop first", "The shop is old"]);
    expect(placesToSee(shop!).map(({ text }) => text)).toEqual(["Ask Shop first"]);
    const panel = insurerWordPlaces(version, ["Panel B has no capacity"]).find(({ word }) => word === "panel")!;
    expect(placesToSee(panel).map(({ text }) => text)).toEqual(["Panel B has no capacity"]);
  });

  it("have the words insurer, underwriter, carrier, and panel in each free text, and in no other text", () => {
    const change = (made: ReturnType<typeof threeSet>) => void Object.assign(made.questionPages[0]!.questions[0]!, { helpText: "Ask the carrier" });
    const all = threeFacts({ rules: ok([rawRule(5101, [{ type: "Always Run" }], [{ type: "Refer", values: { Reason: "Panel B has no capacity for this" } }])]), endorsements: ok({ items: [endorsement(8101, 0, { identifier: "GEN1", title: "The insurer", body: "The other underwriters agree" })], reported: 1 }), questionSet: ok(threeSet(change)), publishedSet: ok(threeSet(change)) });
    const { version } = make({}, {}, undefined, undefined, all);
    expect(insurerWordPlaces(version, ["Our insurers agree"]).map(({ word, places }) => [word, places.map(({ text }) => text)])).toEqual([
      ["insurer", ["Our insurers agree"]], ["underwriter", ["The other underwriters agree"]], ["carrier", ["Ask the carrier"]], ["panel", ["Panel B has no capacity for this"]],
    ]);
  });
});

describe("the last look at the file", () => {
  it("finds a text of another insurer that the person did not keep, and accepts a text that the person kept", () => {
    const { document, matches, search, kept } = make({}, withReason(`Ask ${QUILLON.name} first\n\nand then wait | or not`));
    expect(matches).toHaveLength(1);
    const files = [markdownTexts(specificationMarkdown(document)), docxTexts(specificationDocx(document))];
    for (const texts of files) {
      expect(texts.some((text) => text.includes("Quillon"))).toBe(true);
      expect(notShown(search, kept, texts)).toEqual([]);
      expect(notShown(search, [], texts)).toEqual([`insurer “${QUILLON.name}”`]);
      expect(notShown(search, kept, [...texts, `Footer of ${QUILLON.name}`])).toEqual([`insurer “${QUILLON.name}”`]);
    }
  });

  it("accepts a kept text of one word only where it stands alone or beside its label", () => {
    const { search } = make();
    const names = (text: string) => notShown(search, ["Quillon"], [text]);
    for (const text of ["Quillon", "Page 1: Quillon", "Options: Retail; Quillon; Other", "Show: the page “Quillon” (page 1), when it is so", "Charge: Quillon; basis rate; risk group Quillon", "Quillon (Edited by a person."]) expect(names(text)).toEqual([]);
    for (const text of ["Footer of Quillon", "Ask Quillon Assurance Ltd", "Quillon rate 0.2", "QUILLON"]) expect(names(text)).toEqual([`insurer “${QUILLON.name}”`]);
  });

  it.each<[string, Partial<FactReads>]>([
    ["one condition", rated([{ name: "Answer", parameter: "ShopType", value: "Quillon" }])],
    ["two conditions in one cell", rated([{ name: "Answer", parameter: "ShopType", value: "Quillon" }, { name: "Answer", parameter: "ShopName", value: "Retail|Quillon" }])],
    ["an excess", rated([{ name: "Answer", parameter: "ShopType", value: "Retail" }], [RATE, { name: "AddExcess", parameter: "Quillon", value: "250" }, { name: "SetExcess:Quillon", value: "100" }])],
  ])("accepts a kept word in a row of a rating: %s", (_name, over) => {
    const { document, search, kept, matches } = make({ ratingValues: true }, over);
    expect(matches.map(({ place }) => place)).toEqual(["rating-values"]);
    for (const texts of [markdownTexts(specificationMarkdown(document)), docxTexts(specificationDocx(document))]) {
      expect(notShown(search, [], texts)).toHaveLength(1);
      expect(notShown(search, kept, texts)).toEqual([]);
    }
  });

  // The words of Assist cannot stop the file, because the search does not look for a name that they have.
  it.each([["a document Document templates", { documents: ok({ items: [...threeDocuments(), { ...template(8400), name: "Document templates", insurerId: 7005 }], reported: 5 }) }, "Document templates"], ["an insurer Model Summary", { insurers: ok([MUTUAL, { insurerId: 7005, name: "What The Product Covers" }]) }, "What the product covers"]])("does not stop at the words of Assist: %s", (_name, over, words) => {
    const { document, search, kept } = make({}, over, { text: "It covers shops." });
    expect(notShown(search, kept, [...markdownTexts(specificationMarkdown(document)), ...docxTexts(specificationDocx(document))])).toEqual([]);
    expect(search.words.map(({ word }) => word)).toContain(words);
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
    const { document, search, matches, kept, leaveOut } = make({ notes: ALL_NOTES, ratingValues: true }, {}, undefined, undefined, all);
    expect(matches.length).toBeGreaterThan(5);
    expect(notShown(search, kept, markdownTexts(specificationMarkdown(document)))).toEqual([]);
    expect(notShown(search, kept, docxTexts(specificationDocx(document)))).toEqual([]);
    expect(bothFiles(leaveOut())).not.toMatch(/quillon/i);
  });
});

describe("the amounts", () => {
  it.each([["£250", true], ["250 GBP", true], ["€ 40", true], ["7.5%", true], ["5 per cent", true], ["250 days", false], ["Rule 5", false]])("finds %s: %s", (amount, isFound) => {
    const { amounts } = make({}, withReason(`Made-up ${amount} here`));
    expect(amounts.some(({ texts }) => texts.some((text) => text.includes("Made-up")))).toBe(isFound);
  });

  it("are looked for in the reasons, the wordings, and the help texts", () => {
    const change = (made: ReturnType<typeof threeSet>) => {
      made.questionPages[0]!.questions[0]!.helpText = "Up to £10";
      made.questionPages[0]!.questions[2]!.columns[0]!.helpText = "Up to £20";
    };
    const { amounts, leaveOut } = make({}, { ...withReason("Over £30"), questionSet: ok(threeSet(change)), publishedSet: ok(threeSet(change)) });
    expect(amounts.map(nameOf)).toEqual(["question ShopName help", "question StockItems columns.0.help", "rule 5120", "endorsement 8102"]);
    expect(bothFiles(leaveOut(amounts))).not.toMatch(/£|%/);
  });
});

describe("a warning on a sentence", () => {
  it("is a match with the sentence and the reason, and the person can leave the sentence out", () => {
    const { version } = make();
    const input = summaryInput(version.facts.facts);
    const scheme = input.items.find(({ kind }) => kind === "scheme")!.id;
    const summary = buildSummary(input, summaryUnits(input.items).map((unit) => ({ unit, answer: { sentences: [{ part: "covers" as const, text: "It is for Wholesale shops.", ids: [scheme] }, { part: "covers" as const, text: "It covers shops.", ids: [scheme] }], groups: [] } })));
    const matches = warningsIn(summary);
    expect(matches.map(({ texts }) => texts)).toEqual([["It is for Wholesale shops.", "Rule 3 declines on Wholesale. Check this sentence."]]);
    const left = withoutSentences(summary, matches, new Map([[matches[0]!.key, LEAVE]]));
    expect(left.sentences.map(({ text }) => text)).toEqual(["", "It covers shops."]);
    // The decision is not one on the facts.
    expect(leavesOf(new Map([[matches[0]!.key, LEAVE]]), false)).toEqual([]);
  });
});

describe("the ratings with no values", () => {
  const without = (over: Partial<FactReads>) => {
    const { all, version } = make({ ratingValues: true }, over);
    const { all: count, without: some } = ratingsWithout(all, version);
    return [count, some.map(({ source, items }) => [source.id, items.map(({ text, why }) => [text, why])])];
  };

  it("are those of this insurer only, each with its reason", () => {
    expect(without({})).toEqual([1, []]);
    expect(without(rated([{ name: "Answer", parameter: "GoneQuestion", value: "Yes" }]))).toEqual([1, [["9001", [["table 1, row 1: Answer GoneQuestion Yes", "names"]]]]]);
    // Assist held back a part of the rating, so the whole rating stays out.
    const [count, some] = without({ ratingRecords: new Map([[9001, http(500)]]) });
    expect([count, (some as unknown[]).length]).toEqual([1, 1]);
  });
});

it("has a fixture with an item of each insurer in each part", () => {
  const facts = threeFacts();
  expect(ofKind(facts, "rating")).toHaveLength(3);
  expect(ofKind(facts, "endorsement")).toHaveLength(5);
});
