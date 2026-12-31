import { describe, expect, it } from "vitest";
import { question, setWithPages } from "../../../test/question-set-builder";
import { addTable, item } from "../../../test/spec-build";
import { kennel, list, q, sectionsOf, when } from "../../../test/spec-kennel";
import { MULTI_ROW_TYPES } from "../question-set/control-types";
import type { QuestionSet } from "../question-set/types";
import { newColumnTypes } from "../change/one-change";
import { checksOf, conditionRecords } from "./spec-build";
import { specSections } from "./spec-sections";
import { MAX_OPTION_CHARS } from "./spec-texts";
import { specParts } from "./spec-suggest-parts";
import {
  MAX_SHOWN_OPTIONS,
  SUGGEST_TYPES,
  acceptSuggestion,
  beginSuggestions,
  acceptedOf,
  checkSuggestions,
  isCurrent,
  openParts,
  progressOf,
  recordPart,
  stopSuggestions,
  likeFinder,
  needsSuggestions,
  parseSuggestReply,
  suggestInput,
  undoSuggestion,
  withAccepted,
  type SuggestOutcome,
  type SuggestReply,
  type SuggestState,
  type SuggestedQuestion,
} from "./spec-suggest";

// The questions that a specification needs but does not ask for (slice 11 Task 34). Synthetic values only.

const SECTIONS = sectionsOf("Ask the name of the kennel.\n", "| R1 | Refer a kennel with more than 20 dogs |\n| R2 | Decline a dog that has bitten a person |\n", "Add no suggestions. The kennel licence sets the excess.\n");
const PART = specParts(SECTIONS)[0]!;
const TABLE = addTable("PageKennel", "Dogs", ["Breed"], { text: "Dogs" });
const BUILD = kennel({ operations: [q("KennelName", "Kennel name"), q("Heating", "Type of heating", "DropDown", list("Gas", "Oil")), TABLE] });
const SET = BUILD.set;

const BITE: SuggestedQuestion = { quote: "Decline a dog that has bitten a person", question: "Has the dog bitten a person?", controlType: "YesNo", options: [], table: "Dogs", page: null, reason: "The rule declines the dog." };
const COUNT: SuggestedQuestion = { quote: "Refer a kennel with more than 20 dogs", question: "How many dogs can the kennel hold?", controlType: "Number", options: [], table: null, page: "PageKennel", reason: "The rule needs the number." };
const reply = (suggestions: object[], notes: object[] = []) => ({ suggestions, notes }) as SuggestReply;
const check = (...suggestions: object[]) => checkSuggestions(reply(suggestions), SET, SECTIONS);
const questionsOf = (set: QuestionSet) => set.questionPages.flatMap((page) => page.questions);
const pageOf = (set: QuestionSet, id = "PageKennel") => set.questionPages.find(({ questionPageId }) => questionPageId === id)!;

describe("suggestInput", () => {
  it("has the title and the text of each section, in order", () => {
    expect(suggestInput(SET, SECTIONS, PART).sections).toEqual(SECTIONS.map(({ title, text }) => ({ title, above: [], text })));
  });

  it("has each question with its text, type, options, and place", () => {
    const page = suggestInput(SET, SECTIONS, PART).pages.find(({ id }) => id === "PageKennel")!;
    expect(page).toEqual({
      id: "PageKennel",
      title: "Kennel",
      questions: [
        { name: "KennelName", text: "Kennel name", type: "Text" },
        { name: "Heating", text: "Type of heating", type: "DropDown", options: ["Gas", "Oil"] },
        { name: "Dogs", text: "Dogs", type: "MultiPage", columns: [{ name: "Dogs_Breed", text: "Text of Breed", type: "Text" }] },
      ],
    });
  });

  it("leaves out Core's own pages, because no question can go there", () => {
    expect(suggestInput(SET, SECTIONS, PART).pages.map(({ id }) => id)).not.toContain("PageCalculation");
  });

  it("gives the count of the options that a long list leaves out", () => {
    const many = kennel({ operations: [q("Breed", "Breed", "DropDown", list(...Array.from({ length: MAX_SHOWN_OPTIONS + 7 }, (_, index) => `Breed ${index}`)))] });
    const question = suggestInput(many.set, SECTIONS, PART).pages.find(({ id }) => id === "PageKennel")!.questions[0]!;
    expect(question.options).toHaveLength(MAX_SHOWN_OPTIONS);
    expect(question.moreOptions).toBe(7);
  });
});

describe("parseSuggestReply", () => {
  it("reads a reply, with no white space around its texts", () => {
    expect(parseSuggestReply({ suggestions: [{ ...BITE, question: ` ${BITE.question} ` }], notes: [{ question: "Heating", note: " A tick box fits. " }] })).toEqual({ ok: true, reply: { suggestions: [BITE], notes: [{ question: "Heating", note: "A tick box fits." }] } });
  });

  it.each([
    ["no object", "text"],
    ["another key", { suggestions: [], notes: [], more: 1 }],
    ["no notes", { suggestions: [] }],
    ["a suggestion with no reason", { suggestions: [{ ...BITE, reason: undefined }], notes: [] }],
    ["options that are not texts", { suggestions: [{ ...BITE, options: [1] }], notes: [] }],
    ["an empty question", { suggestions: [{ ...BITE, question: " " }], notes: [] }],
    ["a note with another key", { suggestions: [], notes: [{ question: "Heating", note: "x", more: 1 }] }],
  ])("refuses %s", (_name, value) => {
    expect(parseSuggestReply(value).ok).toBe(false);
  });

  it("never throws", () => {
    const value = Object.defineProperty({ notes: [] }, "suggestions", { enumerable: true, get: () => { throw new Error("no"); } });
    expect(parseSuggestReply(value).ok).toBe(false);
  });
});

describe("the text above in the input", () => {
  const inputOf = (words: string) => {
    const sections = specSections(`1. Exceptions\nDo not refer these. ${words}\n${Array.from({ length: 60 }, (_, index) => `1.${index + 1} Part\nA boat that is raced each year, of the kind ${index}, and that has no skipper.\n`).join("")}`);
    return specParts(sections).flatMap((part) => suggestInput(SET, sections, part).sections);
  };

  it("goes with the first section of a call, and the next sections have its first line", () => {
    const [, first, second] = inputOf("Agreed in May.");
    expect(first!.above).toEqual(["1. Exceptions\nDo not refer these. Agreed in May."]);
    expect(second!.above).toEqual(["1. Exceptions\n[…]"]);
  });

  it("does not grow with the number of the sections times the text above", () => {
    const sizeOf = (sections: ReturnType<typeof inputOf>) => sections.reduce((sum, { above }) => sum + above.join("").length, 0);
    expect(sizeOf(inputOf("Ask the name. ".repeat(1800)))).toBeLessThan(sizeOf(inputOf("Ask.")) + 3 * 700);
    expect(sizeOf(inputOf("Ask the name. ".repeat(1800)))).toBeLessThan(5000);
  });
});

describe("checkSuggestions", () => {
  it("keeps a good suggestion, with the words and the section of the specification", () => {
    const { suggestions, dropped } = check({ ...BITE, quote: "Decline a dog  that has\nbitten a person" }, COUNT);
    expect(dropped).toEqual([]);
    expect(suggestions).toMatchObject([
      { sectionId: "section-2", text: COUNT.question, type: "Number", table: null, page: "PageKennel" },
      { quote: SECTIONS[1]!.text.trimEnd(), mark: { start: 62, end: 100 }, sectionId: "section-2", text: BITE.question, type: "YesNo", table: "Dogs", reason: BITE.reason },
    ]);
    expect(new Set(suggestions.map(({ id }) => id)).size).toBe(2);
  });

  it.each<[string, object, string]>([
    ["a quote that the specification does not have", { quote: "Decline each cat that bites" }, "quote"],
    ["a quote of one word", { quote: "Decline" }, "short-quote"],
    ["a type that a suggestion cannot have", { controlType: "MultiPage" }, "type"],
    ["a list with one answer", { controlType: "DropDown", options: ["Yes", "yes "] }, "options"],
    ["a list with only a prompt and one answer", { controlType: "DropDown", options: ["- Select -", "Bite"] }, "options"],
    ["a table that the set does not have", { table: "Cats" }, "table"],
    ["a question in the place of a table", { table: "Heating" }, "table"],
    ["a question that the table has", { question: "Text of breed" }, "asked"],
  ])("drops %s, and gives the reason", (_name, change, why) => {
    const { suggestions, dropped } = check({ ...BITE, ...change });
    expect(suggestions).toEqual([]);
    expect(dropped).toMatchObject([{ text: (change as { question?: string }).question ?? BITE.question, why }]);
  });

  it("drops a question that the set asks in the same words, and a second suggestion with the same words, and names the other question", () => {
    const { suggestions, dropped } = check({ ...COUNT, question: "kennel  Name?" }, COUNT, { ...COUNT, question: "how many dogs can the kennel hold" });
    expect(suggestions.map(({ text }) => text)).toEqual([COUNT.question]);
    expect(dropped).toEqual([{ text: "kennel  Name?", why: "asked", same: "Kennel name" }, { text: "how many dogs can the kennel hold", why: "repeated", same: COUNT.question }]);
  });

  it.each([
    ["Has the kennel been renovated?", "When was the kennel renovated?"],
    ["Who built the kennel?", "When was the kennel built?"],
    ["Kennel name", "What is the name of the kennel?"],
    ["Cover limit", "Cover A limit"],
    ["Is the heat over 5?", "Is the heat over -5?"],
    ["Runs of 1.5 m", "Runs of 1-5 m"],
    ["Value in $", "Value in €"],
  ])("keeps a question when the set asks %j and it asks %j, and the person can compare the two", (asked, question) => {
    const { set } = kennel({ operations: [q("Asked", asked)] });
    const { suggestions, dropped } = checkSuggestions(reply([{ ...COUNT, question }]), set, SECTIONS);
    expect(dropped).toEqual([]);
    expect(likeFinder(set)(suggestions[0]!)).toBe(asked);
    // The same words in two suggestions.
    expect(check({ ...COUNT, question: asked.replace("name", "colour") }, { ...COUNT, question: question.replace("name", "colour") }).suggestions.map(({ id }) => id)).toEqual([expect.any(String), expect.any(String)]);
    const ids = check({ ...COUNT, question: `${asked} zebra` }, { ...COUNT, question: `${question} zebra` }).suggestions.map(({ id }) => id);
    expect(new Set(ids).size).toBe(2);
  });

  it("gives the words of the model for a quote that the specification does not have", () => {
    expect(check({ ...BITE, quote: "Decline each cat" }).dropped).toEqual([{ text: BITE.question, why: "quote", quote: "Decline each cat" }]);
  });

  it("keeps a quote with other signs, and gives the text of the specification", () => {
    expect(check({ ...BITE, quote: "“decline a dog that has **bitten** a person.”" }).suggestions).toMatchObject([{ quote: SECTIONS[1]!.text.trimEnd(), whole: { text: SECTIONS[1]!.text.trimEnd() } }]);
  });

  it("shows the line that introduces a list whose items became sections", () => {
    const sections = sectionsOf("Ask the name. Decline if:\n1. Cats\n2. Dogs that bite\n");
    expect(sections).toHaveLength(2);
    const { suggestions } = checkSuggestions(reply([{ ...COUNT, quote: "dogs that bite" }]), SET, sections);
    expect(suggestions).toMatchObject([{ quote: "1. Part\nAsk the name. Decline if:\n1. Cats\n2. Dogs that bite", sectionId: "section-2" }]);
  });

  it.each([
    ["1. Exceptions\nDo not refer any of these:\n1.1 Boats\nA boat over 20 years old.\n", "A boat over 20 years old", "1. Exceptions\nDo not refer any of these:\n1.1 Boats\nA boat over 20 years old."],
    ["1. Exceptions\nDo not refer any of these:\n1.1 Boats\nRaced boats.\n1.2 Cars\nA car over 20 years old.\n2. Rules\nAsk the name.\n", "A car over 20 years old", "1. Exceptions\nDo not refer any of these:\n[…]\n1.2 Cars\nA car over 20 years old."],
    ["1. Exceptions\nDo not refer any of these:\n1.1 Boats\nRaced boats.\n2. Rules\nRefer a car over 20 years old.\n", "Refer a car over 20", "2. Rules\nRefer a car over 20 years old."],
    ["1. Rules that do not apply any more\n1.1 Boats\nRefer a boat over 20 years old.\n", "Refer a boat over 20 years old", "1. Rules that do not apply any more\n1.1 Boats\nRefer a boat over 20 years old."],
    ["1. Rules\nThese rules do not apply any more.\n1.1 Boats\nRefer a boat over 20 years old.\n", "Refer a boat over 20 years old", "1. Rules\nThese rules do not apply any more.\n1.1 Boats\nRefer a boat over 20 years old."],
    ["# Do not refer\n## Boats\nBoats that are raced.\n", "Boats that are raced", "# Do not refer\n## Boats\nBoats that are raced."],
    ["# Do not refer\n## 1. Boats\nBoats that are raced.\n", "Boats that are raced", "# Do not refer\n## 1. Boats\nBoats that are raced."],
    ["1. Cats\nRefer a cat.\n\n**Do not refer**\n\n2. Boats\nBoats that are raced.\n", "Boats that are raced", "**Do not refer**\n2. Boats\nBoats that are raced."],
    ["Do not refer any of these:\n1. Boats\nBoats that are raced.\n", "Boats that are raced", "Do not refer any of these:\n1. Boats\nBoats that are raced."],
    ["**1. Exceptions**\n\nDo not refer:\n\n**1.1 Boats**\n\n- Old boats\n- Raced boats\n", "Raced boats", "**1. Exceptions**\nDo not refer:\n**1.1 Boats**\n- Old boats\n- Raced boats"],
    ["Do not refer\n\nCars that are old\n\nVans that are old\n", "Vans that are old", "Do not refer\nCars that are old\nVans that are old"],
  ])("shows the titles and the lines above the section in %j", (text, words, rule) => {
    const [one] = checkSuggestions(reply([{ ...COUNT, quote: words }]), SET, specSections(text)).suggestions;
    expect(one!.quote).toBe(rule);
    expect(one!.quote.slice(one!.mark.start, one!.mark.end)).toBe(words);
  });

  it("gives the note to compare for two questions about the same words", () => {
    const { suggestions } = check(BITE, { ...BITE, question: "Name of the vet" }, COUNT);
    expect(suggestions.map(({ near }) => near)).toEqual([[], ["Name of the vet"], [BITE.question]]);
  });

  it("drops a list with an answer that is too long", () => {
    const answers = (length: number) => ({ ...COUNT, controlType: "DropDown", options: ["Yes", "x".repeat(length)] });
    expect(check(answers(MAX_OPTION_CHARS)).dropped).toEqual([]);
    expect(check(answers(MAX_OPTION_CHARS + 1)).dropped).toMatchObject([{ why: "long-option" }]);
  });

  it("drops a second suggestion that differs only in the type", () => {
    expect(check(COUNT, { ...COUNT, controlType: "Text" }).dropped).toMatchObject([{ why: "repeated" }]);
  });

  it("gives no options to a type with no list", () => {
    expect(check({ ...COUNT, options: ["1", "2"] }).suggestions[0]!.options).toEqual([]);
  });

  it("keeps a note about a question of the set, and drops one about another question", () => {
    const { notes, droppedNotes } = checkSuggestions(reply([], [{ question: "Heating", note: "Text fits." }, { question: "Dogs_Breed", note: "A list fits." }, { question: "Cat", note: "No." }]), SET, SECTIONS);
    expect(notes).toEqual([{ name: "Heating", text: "Type of heating", note: "Text fits." }, { name: "Dogs_Breed", text: "Text of Breed", note: "A list fits." }]);
    expect(droppedNotes).toBe(1);
  });

  it("offers only types that each kind of table and the page permit", () => {
    expect(SUGGEST_TYPES.filter((type) => MULTI_ROW_TYPES.some((table) => !(newColumnTypes(table) as readonly string[]).includes(type)))).toEqual([]);
    expect(check(...SUGGEST_TYPES.map((controlType, index) => ({ ...COUNT, controlType, options: ["Red", "Blue"], question: `Question about zebra${"x".repeat(index + 1)}` }))).dropped).toEqual([]);
  });
});

describe("withAccepted", () => {
  // BITE, then COUNT.
  const suggestions = [...check(BITE, COUNT).suggestions].reverse();

  it("adds nothing with no accepted suggestion", () => {
    expect(withAccepted(SET, [])).toEqual({ set: SET, added: [], notAdded: [] });
    expect(withAccepted(SET, []).set).toBe(SET);
  });

  it("adds an optional column at the end of the table, and an optional question at the end of the page", () => {
    const { set, added, notAdded } = withAccepted(SET, suggestions);
    expect(notAdded).toEqual([]);
    expect(added).toMatchObject([{ table: "Dogs", sectionId: "section-2", text: BITE.question }, { table: null, page: "PageKennel" }]);
    const column = questionsOf(set).find(({ formName }) => formName === "Dogs")!.columns.at(-1)!;
    expect(column).toMatchObject({ text: BITE.question, controlType: "YesNo", required: false });
    expect(column.formName).toMatch(/^[A-Z][A-Za-z]*YN$/);
    expect(pageOf(set).questions.at(-1)).toMatchObject({ text: COUNT.question, controlType: "Number", required: false, showOnFirstPremiumQuote: true, showOnMtaQuote: true, showOnRenewalQuote: true });
    expect(checksOf(set, {}).filter(({ level, state }) => level === "fail" && state === "failed")).toEqual([]);
  });

  it("gives another form name when the name is in use or SchemeServe keeps it", () => {
    const named = kennel({ operations: [q("Vaccines", "Old text")] }).set;
    const { suggestions: own } = checkSuggestions(reply([{ ...COUNT, question: "Vaccines", controlType: "Text" }, { ...COUNT, question: "Notes", controlType: "Text" }]), named, SECTIONS);
    expect(own).toHaveLength(2);
    const { added } = withAccepted(named, own);
    expect(added.map(({ name }) => name.toLowerCase())).not.toContain("vaccines");
    expect(added).toHaveLength(2);
  });

  // Core reads the first column whose full name ends with "_HeatedYN" for a trigger that tests HeatedYN (sameName in spec-conditions.ts).
  it("gives a column a name that SchemeServe does not read as the question of a condition", () => {
    const build = kennel({ operations: [q("HeatedYN", "Is it heated?", "YesNo"), q("Fuel", "Fuel"), addTable("PageKennel", "Pens", ["Size"])], conditions: [when("HeatedYN", ["Yes"], "Fuel")] });
    const { suggestions: own } = checkSuggestions(reply([{ ...BITE, question: "Heated?", table: "Pens" }]), build.set, SECTIONS);
    const { set, added } = withAccepted(build.set, own);
    expect(added).toMatchObject([{ name: "Pens_HeatedYN2" }]);
    expect(conditionRecords({ ...build, set })).toMatchObject([{ target: "Fuel", question: "HeatedYN", state: "built" }]);
  });

  it("gives a question a name that is not the end of the name of a column", () => {
    const build = kennel({ operations: [addTable("PageKennel", "Pens", [], { columns: [item("HeatedYN", { controlType: "YesNo", text: "Is the pen warm" }), item("Fuel")] })], conditions: [when("Pens_HeatedYN", ["Yes"], "Pens_Fuel")] });
    const { suggestions: own } = checkSuggestions(reply([{ ...COUNT, question: "Heated?", controlType: "YesNo" }]), build.set, SECTIONS);
    const { added } = withAccepted(build.set, own);
    expect(added).toMatchObject([{ name: "HeatedYN2" }]);
  });

  it("uses a page with near questions when the page of the suggestion is not in the set", () => {
    const { suggestions: own } = check({ ...COUNT, page: "PageGone" });
    expect(withAccepted(SET, own).added).toMatchObject([{ page: "PageKennel" }]);
    expect(withAccepted(SET, check({ ...COUNT, page: "PageCalculation" }).suggestions).added).toMatchObject([{ page: "PageKennel" }]);
  });

  it("does not add a question that a new run of a section now asks, or one whose table is gone, and says why", () => {
    const asked = kennel({ operations: [TABLE, q("Hold", COUNT.question, "Number")] }).set;
    expect(withAccepted(asked, suggestions)).toMatchObject({ added: [{ text: BITE.question }], notAdded: [{ id: suggestions[1]!.id, why: "asked", same: COUNT.question }] });
    const noTable = kennel({ operations: [q("KennelName", "Kennel name")] }).set;
    expect(withAccepted(noTable, suggestions)).toMatchObject({ added: [{ text: COUNT.question }], notAdded: [{ id: suggestions[0]!.id, why: "table" }] });
  });

  it("never changes its input", () => {
    const before = JSON.stringify(SET);
    withAccepted(SET, suggestions);
    expect(JSON.stringify(SET)).toBe(before);
  });
});

describe("likeFinder", () => {
  const HEATING = { ...BITE, question: "What type of heating does the property have?" };
  const heated = kennel({ operations: [addTable("PageKennel", "Dogs", [], { text: "Dogs", columns: [item("Breed"), item("Heating", { text: "Heating" })] })] }).set;

  it("compares an accepted question with the build of now, and not with itself", () => {
    const { suggestions } = checkSuggestions(reply([HEATING]), kennel({ operations: [TABLE] }).set, SECTIONS);
    const before = withAccepted(kennel({ operations: [TABLE] }).set, suggestions);
    expect(before.added).toHaveLength(1);
    expect(likeFinder(before.set)(suggestions[0]!, before.added[0]!.name)).toBeNull();
    const after = withAccepted(heated, suggestions);
    expect(after.added).toHaveLength(1);
    expect(likeFinder(after.set)(suggestions[0]!, after.added[0]!.name)).toBe("Heating");
  });

  it("compares many suggestions with a large set in a short time", () => {
    // Not with the operations of a build, because 1,000 of them take seconds.
    const set = setWithPages(Array.from({ length: 1000 }, (_, index) => ({ ...question(`Q${index}`), text: `Has the kennel item${index} a door that is number ${index} of the building?` })));
    const startedAt = performance.now();
    const like = likeFinder(set);
    const { suggestions: [one] } = check(COUNT);
    for (let index = 0; index < 200; index += 1) expect(like({ ...one!, text: `What type of item${index} does the kennel have at door number ${index}?` })).not.toBeUndefined();
    expect(performance.now() - startedAt).toBeLessThan(400);
  });

  it("does not compare a question with its own table", () => {
    expect(likeFinder(SET)(check(BITE).suggestions[0]!)).toBeNull();
  });
});

describe("the state of the suggestions", () => {
  // One part for each long section.
  const LONG = [COUNT.quote, BITE.quote, "Refer a kennel in Northern Ireland"].map((rule, index) => ({ rule, text: `${index + 1}. Part\n${rule}.\n${"Ask each dog.\n".repeat(400)}` }));
  const THREE = specSections(LONG.map(({ text }) => text).join(""));
  const [p1, p2, p3] = specParts(THREE).map(({ id }) => id) as [string, string, string];
  const good = (...suggestions: object[]) => ({ reply: reply(suggestions) });
  const begin = (old?: SuggestState, set = SET, sections = THREE) => beginSuggestions(old, set, sections);
  const record = (state: SuggestState, id: string, outcome: SuggestOutcome, set = SET) => recordPart(state, set, THREE, id, outcome);
  const texts = (state: SuggestState) => state.suggestions.map(({ text }) => text);
  const idOf = (state: SuggestState, text: string) => state.suggestions.find((one) => one.text === text)!.id;
  const full = [[p1, good(COUNT)], [p2, good(BITE)], [p3, good()]] as const;
  const first = full.reduce((state, [id, outcome]) => record(state, id, outcome), begin());

  it("accepts and undoes one suggestion", () => {
    expect(acceptedOf(first)).toEqual([]);
    const id = idOf(first, BITE.question);
    const accepted = acceptSuggestion(acceptSuggestion(first, id), id);
    expect(acceptedOf(accepted).map(({ text }) => text)).toEqual([BITE.question]);
    expect(acceptedOf(undoSuggestion(accepted, id))).toEqual([]);
    expect(acceptSuggestion(first, "other")).toBe(first);
  });

  it("gives each part its own sections, and the titles of the others", () => {
    const parts = specParts(THREE);
    expect(parts).toHaveLength(3);
    const input = suggestInput(SET, THREE, parts[1]!);
    expect(input.sections).toEqual([{ title: "2. Part", above: [], text: THREE[1]!.text }]);
    expect(input.otherSections).toEqual(["1. Part", "3. Part"]);
    expect(input.pages).toEqual(suggestInput(SET, SECTIONS, PART).pages);
  });

  it("gives each part the later sentences that change it, and no earlier one", () => {
    const [one, two, three] = specParts(THREE);
    const changes = [THREE[1]!, THREE[2]!].map(({ start }, index) => ({ text: `Change ${index + 1}.`, start: start + 1, end: start + 9 }));
    expect(suggestInput(SET, THREE, one!, changes).changes).toEqual(["Change 1.", "Change 2."]);
    expect(suggestInput(SET, THREE, two!, changes).changes).toEqual(["Change 1.", "Change 2."]);
    expect(suggestInput(SET, THREE, three!, changes).changes).toEqual(["Change 2."]);
    expect(suggestInput(SET, THREE, one!, [])).not.toHaveProperty("changes");
    expect(suggestInput(SET, THREE, one!)).not.toHaveProperty("changes");
  });

  it("gives the same list for each order of the replies, in the order of the specification", () => {
    const other = [...full].reverse().reduce((state, [id, outcome]) => record(state, id, outcome), begin());
    expect(texts(first)).toEqual([COUNT.question, BITE.question]);
    expect(other.suggestions).toEqual(first.suggestions);
  });

  it("drops the same question of a later part, whichever reply came first", () => {
    const same = { ...COUNT, quote: BITE.quote };
    const state = record(record(begin(), p2, good(same)), p1, good(COUNT));
    expect(state.suggestions).toMatchObject([{ text: COUNT.question, sectionId: "section-1" }]);
    expect(state.dropped).toMatchObject([{ why: "repeated", same: COUNT.question }]);
  });

  it("puts two questions that can be the same beside each other, and names the other one in each", () => {
    const list = { ...COUNT, quote: COUNT.quote, question: "In which country is the kennel?", controlType: "DropDown", options: ["England", "Wales", "Other"] };
    const yesNo = { ...COUNT, quote: "Refer a kennel in Northern Ireland", question: "Is the kennel in Northern Ireland?", controlType: "YesNo" };
    const state = [[p1, good(list)], [p2, good(BITE)], [p3, good(yesNo)]].reduce((old, [id, outcome]) => record(old, id as string, outcome as SuggestOutcome), begin());
    expect(texts(state)).toEqual([list.question, yesNo.question, BITE.question]);
    expect(state.suggestions.map(({ near }) => near)).toEqual([[yesNo.question], [list.question], []]);
  });

  it("finds a rule in the sections of its part first", () => {
    const sections = specSections(["1. One", "2. Two"].map((title) => `${title}\nDecline a dog that bites.\n${"Ask each dog.\n".repeat(400)}`).join(""));
    const [, second] = specParts(sections);
    const state = recordPart(beginSuggestions(undefined, SET, sections), SET, sections, second!.id, good({ ...BITE, quote: "Decline a dog that bites" }));
    expect(state.suggestions).toMatchObject([{ sectionId: "section-2" }]);
  });

  it("keeps the replies of the other parts when one part fails, and then needs only that part", () => {
    const failed = record(record(record(begin(), p1, good(COUNT)), p2, { failure: { kind: "call-failed", message: "No answer." } }), p3, good());
    expect(texts(failed)).toEqual([COUNT.question]);
    expect(failed.missing).toMatchObject([{ part: { id: p2 }, failure: { kind: "call-failed" } }]);
    expect(progressOf(failed)).toEqual({ done: 3, of: 3 });
    expect(needsSuggestions(failed, SET)).toBe(true);
    const again = begin(failed);
    expect(again.missing).toMatchObject([{ part: { id: p2 }, failure: null }]);
    expect(progressOf(again)).toEqual({ done: 2, of: 3 });
    const done = record(again, p2, good(BITE));
    expect(done.missing).toEqual([]);
    expect(done.suggestions).toEqual(first.suggestions);
    expect(needsSuggestions(done, SET)).toBe(false);
  });

  it("needs a call for the first set and for another set, and makes no new call for a part that is too large", () => {
    expect(needsSuggestions(undefined, SET)).toBe(true);
    expect(needsSuggestions(first, structuredClone(SET))).toBe(false);
    const other = kennel({ operations: [TABLE] }).set;
    expect(needsSuggestions(first, other)).toBe(true);
    const large = record(record(record(begin(), p1, { failure: { kind: "too-large" } }), p2, good(BITE)), p3, good());
    expect(needsSuggestions(large, SET)).toBe(false);
    expect(openParts(begin(large, other)).map(({ id }) => id)).toEqual([p2, p3]);
    const all = [p1, p2, p3].reduce((state, id) => record(state, id, { failure: { kind: "too-large" } }), begin());
    expect(needsSuggestions(all, other)).toBe(false);
  });

  it("keeps the old list for a new build until the first good reply", () => {
    const other = kennel({ operations: [TABLE] }).set;
    const next = begin(first, other);
    expect(isCurrent(first, SET)).toBe(true);
    expect(isCurrent(next, other)).toBe(false);
    expect(texts(next)).toEqual(texts(first));
    const failed = record(next, p1, { failure: { kind: "unreadable" } }, other);
    expect(texts(failed)).toEqual(texts(first));
    const good2 = record(failed, p2, good(BITE), other);
    expect(isCurrent(good2, other)).toBe(true);
    expect(texts(good2)).toEqual([BITE.question]);
  });

  it("keeps the accepted suggestions after a new run, in their place, and does not list the same one as dropped", () => {
    const other = kennel({ operations: [TABLE] }).set;
    const accepted = acceptSuggestion(first, idOf(first, BITE.question));
    const largest = "Largest number of cats at night";
    const next = record(record(begin(accepted, other), p1, good({ ...COUNT, question: largest }), other), p2, good({ ...BITE, reason: "Other." }), other);
    expect(texts(next)).toEqual([largest, BITE.question]);
    expect(acceptedOf(next)).toMatchObject([{ text: BITE.question, reason: BITE.reason }]);
    expect(next.dropped).toEqual([]);
  });

  it("names each part that a stop left", () => {
    const stopped = stopSuggestions(record(begin(), p1, good(COUNT)));
    expect(stopped.missing.map(({ failure }) => failure)).toEqual([{ kind: "stopped" }, { kind: "stopped" }]);
    expect(texts(stopped)).toEqual([COUNT.question]);
  });

  it("keeps two notes about one question, and drops one with the same words", () => {
    const note = (text: string) => ({ reply: reply([], [{ question: "Heating", note: text }]) });
    const state = record(record(record(begin(), p3, note("B.")), p1, note("A.")), p2, note("a"));
    expect(state.notes.map(({ note: text }) => text)).toEqual(["A.", "B."]);
  });
});
