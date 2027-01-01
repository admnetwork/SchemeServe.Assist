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
  placesOf,
  suggestInput,
  undoSuggestion,
  withAccepted,
  writeQuestion,
  factsInput,
  recordFacts,
  type SuggestOutcome,
  type Suggestion,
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

// One quote in place of the list of them, which is also the form of an old reply.
type OneQuote = Omit<SuggestedQuestion, "quotes"> & { quote: string };
const BITE: OneQuote = { quote: "Decline a dog that has bitten a person", question: "Has the dog bitten a person?", controlType: "YesNo", options: [], table: "Dogs", page: null, reason: "The rule declines the dog." };
const COUNT: OneQuote = { quote: "Refer a kennel with more than 20 dogs", question: "How many dogs can the kennel hold?", controlType: "Number", options: [], table: null, page: "PageKennel", reason: "The rule needs the number." };
const listed = ({ quote, ...one }: { quote?: string }) => (quote === undefined ? one : { ...one, quotes: [quote] });
const reply = (suggestions: object[], notes: object[] = []) => ({ suggestions: suggestions.map(listed), notes }) as SuggestReply;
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
    expect(parseSuggestReply({ suggestions: [{ ...listed(BITE), quotes: [` ${BITE.quote}`, COUNT.quote, " "], question: ` ${BITE.question} ` }], notes: [{ question: "Heating", note: " A tick box fits. " }] })).toEqual({ ok: true, reply: { suggestions: [{ ...listed(BITE), quotes: [BITE.quote, COUNT.quote] }], notes: [{ question: "Heating", note: "A tick box fits." }] } });
  });

  it("reads a saved reply with one quote", () => {
    expect(parseSuggestReply({ suggestions: [BITE], notes: [] })).toEqual({ ok: true, reply: reply([BITE]) });
  });

  it.each([
    ["no object", "text"],
    ["a suggestion with one quote and a list of them", { suggestions: [{ ...BITE, quotes: [BITE.quote] }], notes: [] }],
    ["a quote that is not a text", { suggestions: [{ ...listed(BITE), quotes: [1] }], notes: [] }],
    ["quotes that are not a list", { suggestions: [{ ...listed(BITE), quotes: BITE.quote }], notes: [] }],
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

  it("drops a question that the set asks in the same words, and names the other question", () => {
    const { suggestions, dropped } = check({ ...COUNT, question: "kennel  Name?" }, COUNT);
    expect(suggestions.map(({ text }) => text)).toEqual([COUNT.question]);
    expect(dropped).toEqual([{ text: "kennel  Name?", why: "asked", same: "Kennel name" }]);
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

  describe("the places of the rules", () => {
    const wordsOf = (one: Suggestion) => placesOf(one).map(({ quote, mark }) => quote.slice(mark.start, mark.end));
    const both = (...quotes: string[]) => ({ ...listed(COUNT), quotes });

    it("has each rule that needs the answer, in the order of the specification", () => {
      const { suggestions, dropped } = check(both(BITE.quote, COUNT.quote));
      expect(dropped).toEqual([]);
      expect(suggestions).toHaveLength(1);
      expect(wordsOf(suggestions[0]!)).toEqual([COUNT.quote, BITE.quote]);
      expect(suggestions[0]!.at).toBeLessThan(suggestions[0]!.more![0]!.at);
      expect(suggestions[0]!).not.toHaveProperty("unused");
    });

    it("drops only the wrong quotes, and names them", () => {
      const [one] = check(both("Refer each zebra", COUNT.quote, "Decline")).suggestions;
      expect(wordsOf(one!)).toEqual([COUNT.quote]);
      expect(one!.unused).toEqual(["Refer each zebra", "Decline"]);
      expect(one!).not.toHaveProperty("more");
    });

    it("drops the suggestion when no quote is good, and gives each one", () => {
      expect(check(both("Refer each zebra", "Decline each cat"))).toMatchObject({ suggestions: [], dropped: [{ text: COUNT.question, why: "quote", quote: 'Refer each zebra", "Decline each cat' }] });
      expect(check(both()).dropped).toEqual([{ text: COUNT.question, why: "no-quote" }]);
    });

    it("has one place for two quotes that share words", () => {
      expect(wordsOf(check(both(COUNT.quote, "with more than 20 dogs")).suggestions[0]!)).toHaveLength(1);
    });

    it("reads the same words again as the next rule that has them", () => {
      const sections = sectionsOf("Ask the name.\n", "- Decline a wet kennel\n- Refer a cat\n- Decline a wet kennel\n");
      const all = sections.map(({ text }) => text).join("");
      const [one] = checkSuggestions(reply([both("Decline a wet kennel", "Decline a wet kennel", "Decline a wet kennel")]), SET, sections).suggestions;
      expect(placesOf(one!).map(({ at }) => at)).toEqual([all.indexOf("Decline a wet"), all.lastIndexOf("Decline a wet")]);
      expect(one!).not.toHaveProperty("unused");
    });

    it("joins two suggestions when the question, the type, and the answers agree", () => {
      const pick = (options: string[], quote: string, question = COUNT.question) => ({ ...COUNT, question, quote, controlType: "DropDown", options });
      const { suggestions, dropped } = check(pick(["Few", "Many"], BITE.quote), pick(["many", "Few"], COUNT.quote, "how many dogs can the kennel hold"));
      expect(dropped).toEqual([]);
      expect(suggestions).toHaveLength(1);
      expect(wordsOf(suggestions[0]!)).toEqual([COUNT.quote, BITE.quote]);
    });

    it.each<[string, object]>([
      ["type", { controlType: "Text" }],
      ["answers", { controlType: "DropDown", options: ["Few", "Many"] }],
      ["table", { table: "Dogs", page: null }],
    ])("keeps two suggestions with the same words when the %s does not agree", (_name, change) => {
      const { suggestions, dropped } = check({ ...COUNT, controlType: "DropDown", options: ["Few", "Some", "Many"] }, { ...COUNT, ...change });
      expect(dropped).toEqual([]);
      expect(suggestions).toHaveLength(2);
      expect(new Set(suggestions.map(({ id }) => id)).size).toBe(2);
      expect(suggestions.map(({ near }) => near)).toEqual([[COUNT.question], [COUNT.question]]);
    });

    it("puts two questions beside each other when any rule is the same", () => {
      const { suggestions } = check({ ...both(COUNT.quote, BITE.quote), question: "Largest number at night" }, { ...BITE, question: "Name of the vet" });
      expect(suggestions.map(({ near }) => near)).toEqual([["Name of the vet"], ["Largest number at night"]]);
    });

    it("goes with an accepted question", () => {
      const { suggestions } = check(both(COUNT.quote, BITE.quote));
      expect(withAccepted(SET, suggestions).added).toMatchObject([{ quote: suggestions[0]!.quote, more: [{ sectionId: "section-2", quote: suggestions[0]!.more![0]!.quote }] }]);
      expect(withAccepted(SET, check(COUNT).suggestions).added[0]).not.toHaveProperty("more");
    });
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

  // A clock limit failed on a busy machine. The time comes from the words of the set, so this counts the reads of its texts.
  it("reads the words of the set one time for all the suggestions", () => {
    const { set } = kennel({ operations: Array.from({ length: 5 }, (_, index) => q(`Q${index}`, `Has the kennel item${index} a door?`)) });
    let reads = 0;
    for (const question of questionsOf(set)) {
      const { text } = question;
      Object.defineProperty(question, "text", { get: () => ((reads += 1), text) });
    }
    const like = likeFinder(set);
    const before = reads;
    expect(before).toBeGreaterThan(0);
    const found = Array.from({ length: 20 }, (_, index) => like({ table: null, type: "YesNo", text: `Has the kennel item${index} a door?` }));
    expect(found).not.toContain(null);
    expect(reads).toBe(before);
  });

  // Two calls can ask for one choice in words that are not near.
  it("finds a question with the same answers and one equal word, also when one list has one more answer", () => {
    const { set } = kennel({ operations: [q("Bed", "How large a bed must the kennel give to each dog?", "DropDown", list("Small", "Medium", "Large"))] });
    const like = likeFinder(set);
    const bed = (...options: string[]) => ({ table: null, type: "DropDown", text: "Which bed does the owner take?", options });
    expect(like(bed("Small", "Medium", "Large", "Other"))).toBe("How large a bed must the kennel give to each dog?");
    expect(like(bed("Small", "Medium"))).toBeNull();
    expect(like(bed("Small", "Medium", "Straw", "Wool"))).toBeNull();
    expect(like({ ...bed("Small", "Medium", "Large"), text: "Which gate is there?" })).toBeNull();
    // Yes and No are the answers of many questions.
    expect(likeFinder(kennel({ operations: [q("Bed", "Is there a bed for each guest dog at night?", "DropDown", list("Yes", "No"))] }).set)(bed("Yes", "No"))).toBeNull();
  });

  it("does not say that a Yes/No question gives a limit, a number, or a date", () => {
    const { set } = kennel({ operations: [q("Liability", "Kennel liability required?", "YesNo")] });
    const like = likeFinder(set);
    const limit = (type: string, ...options: string[]) => ({ table: null, text: "Which kennel liability limit is required?", type, options });
    expect(like(limit("DropDown", "GBP 2,000,000", "GBP 5,000,000"))).toBeNull();
    expect(["Number", "Money", "Percentage", "DatePicker", "Postcode"].map((type) => like(limit(type)))).toEqual([null, null, null, null, null]);
    // The answer can be Yes or No here, so the person compares the two.
    expect(like(limit("DropDown", "GBP 2,000,000", "GBP 5,000,000", "Other"))).toBeNull();
    const same = [limit("YesNo"), limit("Text"), limit("DropDown", "Yes", "No", "Not known"), limit("DropDown", "No cover", "GBP 2,000,000", "GBP 5,000,000"), limit("DropDown", "None", "GBP 2,000,000", "GBP 5,000,000")];
    expect(same.map((one) => like(one))).toEqual(same.map(() => "Kennel liability required?"));
  });

  it("compares a Yes/No question with a list of two states, because the two can ask for one fact", () => {
    const { set } = kennel({ operations: [q("Occupied", "Is the kennel occupied?", "YesNo")] });
    expect(likeFinder(set)({ table: null, text: "Is the kennel occupied or unoccupied?", type: "DropDown", options: ["Occupied", "Unoccupied"] })).toBe("Is the kennel occupied?");
  });

  it.each(["YesNo", "YesNoDropDown", "yesno"])("knows the Yes/No control %s, also in a column", (controlType) => {
    const { set } = kennel({ operations: [q("Liability", "Kennel liability required?", "YesNo"), addTable("PageKennel", "Dogs", [], { text: "Dogs", columns: [item("Breed"), item("Cover", { text: "Dog liability required?" })] })] });
    for (const question of questionsOf(set)) {
      if (question.formName === "Liability") question.controlType = controlType;
      for (const column of question.columns) if (column.formName === "Cover") column.controlType = controlType;
    }
    const like = likeFinder(set);
    const limit = (text: string, table: string | null) => like({ table, text, type: "Money", options: [] });
    expect([limit("Which kennel liability limit is required?", null), limit("Which dog liability limit is required?", "Dogs")]).toEqual([null, null]);
  });

  it("finds the other question with a limit, when a Yes/No question is near too", () => {
    const { set } = kennel({ operations: [q("Liability", "Kennel liability required?", "YesNo"), q("Limit", "Kennel liability limit", "DropDown", list("GBP 2,000,000", "GBP 5,000,000"))] });
    expect(likeFinder(set)({ table: null, text: "Kennel liability limit required", type: "Money", options: [] })).toBe("Kennel liability limit");
  });

  it("names two suggestions with the same answers as near", () => {
    const one = (question: string, quote: string, ...options: string[]) => ({ ...BITE, question, quote, controlType: "DropDown", options, table: null, page: "PageKennel" });
    const quotes = SECTIONS.flatMap(({ text }) => text.split(/[.\n]/)).map((words) => words.trim()).filter((words) => words.split(" ").length > 3);
    const { suggestions } = checkSuggestions(reply([one("How large a bed must the kennel give to each dog?", quotes[0]!, "Small", "Medium", "Large"), one("Which bed does the owner take?", quotes[1]!, "Small", "Medium", "Large", "Other")]), SET, SECTIONS);
    expect(suggestions.map(({ near }) => near.length)).toEqual([1, 1]);
  });

  it("does not compare a question with its own table", () => {
    expect(likeFinder(SET)(check(BITE).suggestions[0]!)).toBeNull();
  });
});

describe("a rule that needs the country", () => {
  const { set } = kennel({ operations: [q("Postcode", "Postcode of the kennel", "Postcode")] });
  const country = { quote: COUNT.quote, question: "In which country is the kennel?", controlType: "DropDown", options: ["England", "Wales", "Other"], table: null, page: "PageKennel", reason: "The rule needs the country." };

  // A rule can test the country, and it cannot test a postcode. The person accepts the suggestion or not.
  it("offers its question also when the set has the postcode", () => {
    const { suggestions, dropped } = checkSuggestions(reply([country]), set, SECTIONS);
    expect(suggestions).toMatchObject([{ text: "In which country is the kennel?", type: "DropDown" }]);
    expect(dropped).toEqual([]);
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

  it("joins the places of the same question of two parts, whichever reply came first", () => {
    const same = { ...COUNT, quote: BITE.quote, reason: "Other." };
    const state = record(record(begin(), p2, good(same)), p1, good(COUNT));
    expect(state.suggestions).toMatchObject([{ text: COUNT.question, sectionId: "section-1", reason: COUNT.reason, more: [{ sectionId: "section-2" }] }]);
    expect(state.dropped).toEqual([]);
    expect(record(record(begin(), p1, good(COUNT)), p2, good(same)).suggestions).toEqual(state.suggestions);
  });

  it("adds the place of a later part to an accepted suggestion, and keeps its id", () => {
    const one = record(begin(), p1, good(COUNT));
    // The id of a suggestion from an earlier version has only the table and the text.
    const id = ":how many dogs can the kennel hold";
    const old = { ...one, suggestions: one.suggestions.map((item) => ({ ...item, id })), accepted: [id] };
    const state = record(old, p2, good({ ...COUNT, quote: BITE.quote }, { ...COUNT, controlType: "Text" }));
    expect(acceptedOf(state)).toMatchObject([{ id, type: "Number", sectionId: "section-1", more: [{ sectionId: "section-2" }] }]);
    expect(state.suggestions.map(({ type }) => type).sort()).toEqual(["Number", "Text"]);
    expect(state.dropped).toEqual([]);
  });

  it("does not add the second of two accepted questions with the same words", () => {
    const { suggestions } = check(COUNT, { ...COUNT, controlType: "Text" });
    expect(withAccepted(SET, suggestions)).toMatchObject({ added: [{ id: suggestions[0]!.id }], notAdded: [{ id: suggestions[1]!.id, why: "asked" }] });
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

describe("the call for the facts that the rules lack", () => {
  const ALL = SECTIONS.map(({ text }) => text).join("");
  const RULE = "| R2 | Decline a dog that has bitten a person |";
  const FACTS = [{ text: RULE, sectionTitle: "Rules", lead: "Each dog:", start: ALL.indexOf(RULE), fact: "No question says if the dog has bitten a person." }];
  const reply: SuggestReply = { suggestions: [{ quotes: ["Decline a dog that has bitten a person"], question: "Has the dog bitten a person?", controlType: "YesNo", options: [], table: "Dogs", page: null, reason: "The rule needs it." }], notes: [] };

  it("has only the texts of these rules, each with its missing fact", () => {
    expect(factsInput(SET, SECTIONS, FACTS)).toMatchObject({ sections: [{ title: "Rules", above: ["Each dog:"], text: RULE }], facts: [{ rule: RULE, fact: FACTS[0]!.fact }] });
  });

  it("adds its suggestions to the list, and they stay when another call ends later", () => {
    const state = recordFacts(beginSuggestions(undefined, SET, SECTIONS), SET, SECTIONS, reply);
    expect(state.suggestions.map(({ text }) => text)).toEqual(["Has the dog bitten a person?"]);
    const later = recordPart(state, SET, SECTIONS, openParts(state)[0]!.id, { reply: { suggestions: [], notes: [] } });
    expect(later.suggestions).toHaveLength(1);
    expect(recordFacts(undefined, SET, SECTIONS, reply).suggestions).toHaveLength(1);
  });
});

describe("a question that the person writes", () => {
  const ALL = SECTIONS.map(({ text }) => text).join("");
  const placeOf = (words: string) => ({ start: ALL.indexOf(words), end: ALL.indexOf(words) + words.length });
  const RULES = [placeOf("Decline a dog that has bitten a person"), placeOf("Refer a kennel with more than 20 dogs")];
  const written = { question: " Has the dog bitten a person? ", controlType: "YesNo", options: ["not used"], table: "Dogs", page: null };
  const write = (more: Partial<Parameters<typeof writeQuestion>[3]> = {}, state?: SuggestState) => writeQuestion(state, SET, SECTIONS, { ...written, ...more }, RULES);

  it("is an accepted suggestion with the place of each rule, and it goes in the set", () => {
    const result = write();
    if (!("id" in result)) throw new Error(result.why);
    const [own] = acceptedOf(result.state);
    expect(own).toMatchObject({ id: result.id, text: "Has the dog bitten a person?", type: "YesNo", options: [], table: "Dogs", isWritten: true });
    expect(placesOf(own!).map(({ quote, mark }) => quote.slice(mark.start, mark.end))).toEqual(["Refer a kennel with more than 20 dogs", "Decline a dog that has bitten a person"]);
    expect(withAccepted(SET, acceptedOf(result.state))).toMatchObject({ added: [{ id: result.id, table: "Dogs" }], notAdded: [] });
  });

  it("stays when a call ends later", () => {
    const result = write({}, beginSuggestions(undefined, SET, SECTIONS));
    if (!("id" in result)) throw new Error(result.why);
    const later = recordPart(result.state, SET, SECTIONS, openParts(result.state)[0]!.id, { reply: { suggestions: [], notes: [] } });
    expect(acceptedOf(later).map(({ id }) => id)).toEqual([result.id]);
  });

  it("says why it cannot be in the set, and changes nothing", () => {
    expect(write({ question: "  " })).toEqual({ why: "no-text" });
    expect(write({ question: " ?! " })).toEqual({ why: "no-text" });
    expect(write({ question: "Is it raced? <script>x()</script>" })).toEqual({ why: "unsafe" });
    expect(write({ controlType: "DropDown", options: ["North", "<img src=x onerror=y()>"] })).toEqual({ why: "unsafe" });
    expect(write({ question: "Is the dog < 5 years old?" })).toHaveProperty("id");
    expect(write({ controlType: "DropDown", options: ["One", "one", ""] })).toEqual({ why: "options" });
    expect(write({ controlType: "DropDown", options: ["One", "x".repeat(MAX_OPTION_CHARS + 1)] })).toEqual({ why: "long-option" });
    expect(write({ controlType: "Postcode" })).toEqual({ why: "type" });
    expect(write({ table: "Cats" })).toEqual({ why: "table" });
    expect(write({ question: "Type of heating", table: null, page: "PageKennel" })).toEqual({ why: "asked", same: "Type of heating" });
  });
});
