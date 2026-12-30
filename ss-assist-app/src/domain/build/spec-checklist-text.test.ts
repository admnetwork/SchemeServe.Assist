import { describe, expect, it } from "vitest";
import { checklistOf, fieldOf, kennel, list, q, rows, sectionsOf, when } from "../../../test/spec-kennel";
import { specChecklist, type Checklist } from "./spec-checklist";
import { LISTED_SCHEMA, MAX_LEAD_CHARS, MAX_QUOTE_CHARS, listInput, parseListed, sectionsToRead, textNotChecked, withTextReads, type ListedQuestion, type TextReads } from "./spec-checklist-text";
import { compareBuild } from "./spec-compare";
import { correctionInput } from "./spec-correct-input";
import { divideText } from "./spec-divide";
import { faultWords } from "./spec-fault-words";
import { setRequired } from "./spec-required";

// The questions that a model reads in the text of a specification (slice 11 Task 35, Part B). All texts are synthetic.

const listed = (quote: string, text: string, fields: Partial<ListedQuestion> = {}): ListedQuestion => ({ quote, text, type: "text", options: [], optionsQuote: "", required: "not said", requiredQuote: "", conditionQuote: "", conditionQuestion: "", conditionAnswers: [], placeQuote: "", ...fields });
const plan = (...sectionIds: string[]) => ({ pages: [{ sectionIds }] });

// The checklist of the bodies, with one list of questions for each section, in order.
function read(bodies: string[], ...lists: ListedQuestion[][]): Checklist {
  const sections = sectionsOf(...bodies);
  const reads: TextReads = Object.fromEntries(lists.map((questions, index) => [`section-${index + 1}`, { questions }]));
  return withTextReads(specChecklist(sections), sections, Object.keys(reads), reads);
}
const itemsOf = (checklist: Checklist) => checklist.sections.flatMap(({ items }) => items);
const modelOf = (checklist: Checklist, index = 0) => checklist.sections[index]!.model;
const faultsOf = (checklist: Checklist, build: ReturnType<typeof kennel>) => compareBuild(checklist, build).flatMap(({ faults }) => faults);

const YES_NO = "We ask if there is a dog at the kennel. ";
const DOG = listed("We ask if there is a dog", "Is there a dog at the kennel?", { type: "yes/no" });

describe("sectionsToRead", () => {
  const TABLE = rows("K1 | Kennel name | Text | Yes | ");

  it("takes a section on a page with text and no question of a table, in the order of the plan", () => {
    const checklist = checklistOf("Ask the breed of the dog.\n", TABLE, "Refer a kennel over 20 dogs.\n", "Ask the name of the owner.\n");
    expect(sectionsToRead(checklist, plan("section-4", "section-2", "section-1"))).toEqual(["section-4", "section-1"]);
  });

  it("takes a section with a table of questions only when its other text is more than an introduction", () => {
    const long = `${"These words say more. ".repeat(12)}\n\n`;
    expect(long.length).toBeGreaterThan(MAX_LEAD_CHARS);
    const other = "| Use | Limit |\n| --- | --- |\n| Guard | 4 |\n";
    const checklist = checklistOf(`These facts are about the kennel.\n\n${TABLE}`, long + TABLE, `Is there a vet?\n\n${TABLE}`, `${TABLE}\n${other}`);
    expect(sectionsToRead(checklist, plan("section-1", "section-2", "section-3", "section-4"))).toEqual(["section-2", "section-3", "section-4"]);
    expect(checklist.sections.map(textNotChecked)).toEqual([["These facts are about the kennel."], [], [], []]);
  });
});

describe("listInput", () => {
  it("gives the whole text of a section with no table", () => {
    const sections = sectionsOf("Ask the breed.\n");
    expect(listInput(specChecklist(sections), sections, "section-1")).toEqual({ section: { title: "1. Part", text: sections[0]!.text }, known: [] });
  });

  it("gives only the text that code did not read, with the questions that code has", () => {
    const sections = sectionsOf(`Is there a vet?\n\n${rows("K1 | Kennel name | Text | Yes | ")}\nAnd who is the vet?\n`);
    expect(listInput(specChecklist(sections), sections, "section-1")).toEqual({ section: { title: "1. Part", text: "Is there a vet?\n\nAnd who is the vet?" }, known: ["Kennel name"] });
  });
});

describe("parseListed", () => {
  it("reads the form of the schema only", () => {
    expect(parseListed({ questions: [DOG] })).toEqual({ ok: true, questions: [DOG] });
    expect(parseListed({ questions: [] })).toEqual({ ok: true, questions: [] });
    for (const bad of [null, {}, { questions: [{ ...DOG, more: 1 }] }, { questions: [{ ...DOG, type: "colour" }] }, { questions: [{ ...DOG, required: "yes" }] }, { questions: [{ ...DOG, options: [1] }] }, { questions: [], note: "" }]) expect(parseListed(bad)).toEqual({ ok: false });
  });

  it("lets each text that can be empty be empty in the schema", () => {
    expect(JSON.stringify(LISTED_SCHEMA)).not.toContain("minLength");
  });
});

describe("the items", () => {
  it("has the words of the specification and their place in the whole text", () => {
    const bodies = ["Nothing here.\n", "Tell us the **breed** of each dog.\n"];
    const checklist = read(bodies, [], [listed("tell us the breed of each dog", "Breed of the dog")]);
    const all = sectionsOf(...bodies).map(({ text }) => text).join("");
    const [item] = itemsOf(checklist);
    expect(item).toMatchObject({ id: "section-2/item:1", text: "Breed of the dog", type: "text", options: null, required: null, condition: null, from: { by: "model", quote: "Tell us the **breed** of each dog" } });
    expect(all.slice(item!.from!.start, item!.from!.end)).toBe("Tell us the **breed** of each dog");
    expect(checklist.sections[1]!.notRead).toHaveLength(1);
  });

  it("refuses an item whose quote is not in the text, has other words, or is too long, and counts it", () => {
    const long = `The breed ${"and more of it ".repeat(60)}`.trim();
    expect(long.length).toBeGreaterThan(MAX_QUOTE_CHARS);
    const checklist = read([`Ask the breed of the dog. ${long}.\n`], [listed("Ask the colour", "Colour"), listed("", "Age"), listed("Ask the breed", "Date of the claim"), listed(long, "Breed")]);
    expect(itemsOf(checklist)).toEqual([]);
    expect(modelOf(checklist)).toEqual({ state: "read", dropped: [], refused: [{ text: "Colour", why: "no-quote" }, { text: "Age", why: "no-quote" }, { text: "Date of the claim", why: "other-words" }, { text: "Breed", why: "long-quote" }] });
  });

  it("refuses a question that its own sentence says is not needed, and shows the whole sentence", () => {
    const DATE = listed("need the date of birth", "Date of birth");
    const refused = (body: string, question = DATE) => (modelOf(read([body], [question])) as { refused: object[] }).refused;
    expect(refused("We do not need the date of birth.\n")).toEqual([{ text: "Date of birth", why: "not-asked", sentence: "We do not need the date of birth." }]);
    expect(refused("We don't need the date of birth.\n")).toHaveLength(1);
    expect(refused("We do not need the address, but we need the date of birth.\n")).toEqual([]);
    expect(refused("We do not need the date of birth unless the owner is a person.\n")).toEqual([]);
    expect(refused("If we do not have the age, we need the date of birth.\n")).toEqual([]);
  });

  it("takes two questions of one sentence, and no question two times", () => {
    const quote = "Ask the breed and the age of the dog";
    const checklist = read([`${quote}.\n`], [listed(quote, "Breed of the dog"), listed(quote, "Age of the dog"), listed(quote, "breed of the dog")]);
    expect(itemsOf(checklist).map(({ text }) => text)).toEqual(["Breed of the dog", "Age of the dog"]);
  });

  it("finds a quote that goes on after a page mark, and keeps the mark out of the words", () => {
    const checklist = read(["Ask the breed\nPage 2\nof the dog.\n"], [listed("Ask the breed of the dog", "Breed of the dog")]);
    expect(itemsOf(checklist)[0]!.from!.quote).toBe("Ask the breed of the dog");
  });

  it("adds to a table only a question of the text outside it", () => {
    const body = `${rows("K1 | Kennel name | Text | Yes | ")}\nIs there a vet at the kennel?\n`;
    const checklist = read([body], [listed("Kennel name", "Name of the kennel"), listed("Is there a vet", "Kennel name"), listed("Is there a vet", "Is there a vet at the kennel?")]);
    expect(itemsOf(checklist).map(({ id, text }) => [id, text])).toEqual([["section-1/item:1", "Kennel name"], ["section-1/item:2", "Is there a vet at the kennel?"]]);
    expect(modelOf(checklist)).toMatchObject({ refused: [{ text: "Name of the kennel", why: "no-quote" }] });
  });

  it("takes a row that code could not read out of the text that is left", () => {
    const body = `${rows("K1 | Kennel name | Text | Yes | ", " | Breed of the dog | | | ")}\nIs there a vet?\n`;
    expect(checklistOf(body).sections[0]!.notRead.map(({ kind }) => kind)).toContain("row");
    const checklist = read([body], [listed("Breed of the dog", "Breed of the dog")]);
    expect(checklist.sections[0]!.notRead.map(({ kind }) => kind)).toEqual(["text"]);
  });
});

describe("the parts of an item", () => {
  const one = (body: string, fields: Partial<ListedQuestion>, ...more: ListedQuestion[]) => {
    const checklist = read([`${body}\n`], [listed("the type of the fence", "Type of fence", { type: "dropdown", ...fields }), ...more]);
    return { item: itemsOf(checklist)[0]!, dropped: (modelOf(checklist) as { dropped: unknown[] }).dropped };
  };
  const FENCE = "We ask the type of the fence. It is wood, wire or stone.";

  it("takes the answers that their own quote lists, as an open list", () => {
    expect(one(FENCE, { options: ["Wood", "Wire", "Stone"], optionsQuote: "It is wood, wire or stone" })).toMatchObject({ item: { options: ["Wood", "Wire", "Stone"], optionsAre: { isOpen: true } }, dropped: [] });
  });

  it.each([
    ["an answer that is not in the quote", ["Wood", "Brick"], "It is wood, wire or stone"],
    ["one answer", ["Wood"], "It is wood, wire or stone"],
    ["a quote that is not in the text", ["Wood", "Wire"], "wood and wire only"],
  ])("refuses the list with %s, and counts it", (_name, options, optionsQuote) => {
    const { item, dropped } = one(FENCE, { options, optionsQuote });
    expect(item.options).toBeNull();
    expect(dropped).toEqual([{ itemId: "section-1/item:1", part: "options", text: options.join(", ") }]);
  });

  it.each<[string, string, Partial<ListedQuestion>, "required" | "optional" | null]>([
    ["a word of requirement", "We must have the type of the fence.", { required: "required", requiredQuote: "We must have the type of the fence" }, "required"],
    ["a word of option", "We ask the type of the fence. The fence type is optional.", { required: "optional", requiredQuote: "The fence type is optional" }, "optional"],
    ["the setting of another fact beside it", "The fax number is optional. We must have the type of the fence.", { required: "optional", requiredQuote: "The fax number is optional. We must have the type of the fence" }, null],
    ["a quote about another fact near it", "The fax number is optional. We must have the type of the fence.", { required: "optional", requiredQuote: "The fax number is optional" }, null],
    ["a quote that leaves out the word not", "For a company we do not need the type of the fence. Tell us the type of the fence.", { required: "required", requiredQuote: "need the type of the fence" }, null],
    ["the word optional about a cover", "We ask the type of the fence for the optional fence cover.", { required: "optional", requiredQuote: "the optional fence cover" }, null],
    ["another item of a list", "Tell us:\n- the type of the fence\n- the type of the gate (optional)", { required: "optional", requiredQuote: "the type of the gate (optional)" }, null],
    ["a next sentence that takes it back", "We need the type of the fence. It is optional for a farm.", { required: "required", requiredQuote: "We need the type of the fence" }, null],
    ["a next sentence about another fact", "We need the type of the fence. The fax number is optional.", { required: "required", requiredQuote: "We need the type of the fence" }, "required"],
    ["the other setting", "We ask the type of the fence, but it is not required.", { required: "required", requiredQuote: "the type of the fence, but it is not required" }, null],
    ["no such word", FENCE, { required: "required", requiredQuote: "We ask the type of the fence" }, null],
    ["no quote", FENCE, { required: "optional" }, null],
  ])("reads the setting with %s", (_name, body, fields, required) => {
    const { item, dropped } = one(body, fields);
    expect(item.required).toBe(required);
    expect(dropped).toHaveLength(required === null ? 1 : 0);
  });

  it("does not use a sentence about all answers, and shows it one time", () => {
    const words = "Every answer is needed before we quote, except where we say it is optional";
    const all = { required: "required", requiredQuote: words };
    const { item, dropped } = one(`We ask the type of the fence. ${words}. Tell us the colour.`, all, listed("Tell us the colour", "Colour", all));
    expect(item.required).toBeNull();
    expect(dropped).toEqual([{ itemId: "section-1/item:1", part: "general", text: `${words}.` }]);
  });

  it("keeps the words about the place, when they have a word of place", () => {
    const body = "For each kennel, we ask the type of the fence.";
    expect(one(body, { placeQuote: "For each kennel" }).item.notes).toBe("For each kennel");
    expect(one(body, { placeQuote: "we ask the type" })).toMatchObject({ item: { notes: null }, dropped: [{ part: "place" }] });
  });
});

describe("the condition", () => {
  const breedWhen = (words: string, answers: string[], question = DOG.text, more: Partial<ListedQuestion> = {}) => listed("the breed", "Breed", { conditionQuote: words, conditionQuestion: question, conditionAnswers: answers, ...more });
  const first = (body: string, ...questions: ListedQuestion[]) => {
    const checklist = read([`${body}\n`], questions);
    return { item: itemsOf(checklist)[0]!, model: modelOf(checklist) };
  };

  it("names a question and its answers when the words support both", () => {
    const { item } = first(`${YES_NO}If there is a dog, we need the breed.`, breedWhen("If there is a dog", ["Yes"], DOG.text, { required: "required", requiredQuote: "we need the breed" }), DOG);
    expect(item).toMatchObject({ required: "conditional", condition: "If there is a dog", shownBy: { itemId: "section-1/item:2", answers: ["Yes"] } });
    expect(item.doubt).toBeUndefined();
  });

  it("finds the answers of a list in plain words, also of another section", () => {
    const USE = listed("The use of the kennel is", "Use of the kennel", { type: "dropdown", options: ["Private home", "Boarding", "Breeding"], optionsQuote: "The use of the kennel is private home, boarding or breeding" });
    const bodies = ["The use of the kennel is private home, boarding or breeding.\n", "We ask for the licence. It is for boarding and breeding.\n"];
    const licence = listed("We ask for the licence", "Licence number", { conditionQuote: "It is for boarding and breeding", conditionQuestion: "Use of the kennel", conditionAnswers: ["Boarding", "Breeding"] });
    expect(itemsOf(read(bodies, [USE], [licence]))[1]).toMatchObject({ condition: "It is for boarding and breeding", required: null, shownBy: { itemId: "section-1/item:1", answers: ["Boarding", "Breeding"] } });
  });

  it.each<[string, string, ListedQuestion]>([
    ["a question that the checklist does not have", "If there is a dog", breedWhen("If there is a dog", ["Yes"], "Is there a cat?")],
    ["an answer that the question does not have", "If there is a dog", breedWhen("If there is a dog", ["Maybe"])],
    ["the opposite answer", "If there is no dog", breedWhen("If there is no dog", ["Yes"])],
    ["words about something else", "If you know it", breedWhen("If you know it", ["Yes"])],
    ["its own question", "If there is a dog", breedWhen("If there is a dog", ["Yes"], "Breed")],
  ])("is a doubt with %s, and never a guess", (_name, words, question) => {
    const { item } = first(`${YES_NO}${words}, we need the breed.`, question, DOG);
    expect(item).toMatchObject({ condition: null, required: null, doubt: { text: words, canHide: true } });
    expect(item.shownBy).toBeUndefined();
  });

  it("counts a condition whose quote is not in the text", () => {
    const { item, model } = first(`${YES_NO}We need the breed.`, breedWhen("Only for big dogs", ["Yes"]), DOG);
    expect(item).toMatchObject({ condition: null, required: null });
    expect(model).toMatchObject({ dropped: [{ part: "condition", text: "Only for big dogs" }] });
  });

  it("has a doubt when the model leaves out the condition that is in its quote", () => {
    const { item } = first("If there is a dog, we need the breed.", listed("If there is a dog, we need the breed", "Breed", { required: "required", requiredQuote: "we need the breed" }));
    expect(item).toMatchObject({ required: null, doubt: { text: "If there is a dog, we need the breed" } });
  });

  it.each([
    ["code cannot read the condition", "If you know it, we need the breed.", breedWhen("If you know it", ["Yes"], DOG.text, { required: "required", requiredQuote: "we need the breed" })],
    ["the quote of the condition is not in the text", "We need the breed.", breedWhen("Only for big dogs", ["Yes"], DOG.text, { required: "required", requiredQuote: "We need the breed" })],
  ])("keeps the words that say that it is required when %s", (_name, words, question) => {
    const { item } = first(`${YES_NO}${words}`, question, DOG);
    expect(item).toMatchObject({ required: null, requiredWords: words });
  });

  it("does not read a condition in a title that a model made", () => {
    const text = "Some words about the owner.\n\nWe need the breed of the dog.\n";
    const { sections } = divideText(text, [{ quote: "Some words about", title: "Owner" }, { quote: "We need the breed", title: "Asked if there is a dog" }]);
    const checklist = withTextReads(specChecklist(sections), sections, ["section-2"], { "section-2": { questions: [listed("We need the breed", "Breed of the dog", { required: "required", requiredQuote: "We need the breed" })] } });
    expect(itemsOf(checklist)[0]).toMatchObject({ required: "required", condition: null });
    expect(itemsOf(checklist)[0]!.doubt).toBeUndefined();
  });
});

it("says which section has no result, and does not change the checklist of code", () => {
  const sections = sectionsOf("Ask the breed.\n", "Ask the age.\n", rows("K1 | Kennel name | Text | Yes | "));
  const code = specChecklist(sections);
  const before = structuredClone(code);
  const checklist = withTextReads(code, sections, ["section-1", "section-2"], { "section-1": { failure: "The call failed." } });
  expect(checklist.sections.map(({ model }) => model)).toEqual([{ state: "failed", why: "The call failed." }, { state: "not-run" }, undefined]);
  expect(code).toEqual(before);
});

describe("the compare with such an item", () => {
  const BODY = "We must have the breed of the dog. We ask the type of the fence. It is wood, wire, stone or brick.\n";
  const BREED = listed("We must have the breed of the dog", "Breed of the dog", { required: "required", requiredQuote: "We must have the breed of the dog" });
  const FENCE = listed("the type of the fence", "Type of fence", { type: "dropdown", options: ["Wood", "Wire", "Stone", "Brick"], optionsQuote: "It is wood, wire, stone or brick" });

  it("shows a missing question with its quote, and tells the correction where it comes from", () => {
    const checklist = read([BODY], [BREED]);
    const build = kennel({ operations: [q("Vet", "Name of the vet")] });
    const [fault] = faultsOf(checklist, build);
    expect(fault).toMatchObject({ kind: "missing", text: "Breed of the dog" });
    expect(faultWords(fault!, itemsOf(checklist)[0], { text: "", type: "" })).toContain('Its words in the specification: "We must have the breed of the dog".');
    expect(correctionInput(build, checklist, sectionsOf(BODY)[0]!, [fault!]).faults[0]!.text).toContain("A model read this question in the text of the section");
  });

  it("shows the whole sentence when the quote is a part of it", () => {
    const body = "The address, the breed of the dog and the colour are not things that we ask.\n";
    const checklist = read([body], [listed("the breed of the dog", "Breed of the dog")]);
    const [fault] = faultsOf(checklist, kennel({ operations: [q("Vet", "Name of the vet")] }));
    expect(faultWords(fault!, itemsOf(checklist)[0], { text: "", type: "" })).toContain('Its sentence: "The address, the breed of the dog and the colour are not things that we ask."');
  });

  it("takes the reason of the reply for a question that is not built", () => {
    const checklist = read([BODY], [BREED]);
    const [compared] = compareBuild(checklist, kennel({ operations: [q("Vet", "Name of the vet")], notBuilt: "The question \"Breed of the dog\" is not built." }));
    expect(compared).toMatchObject({ faults: [], leftOut: [{ text: "Breed of the dog" }] });
  });

  it("never calls a question of the build invented, also when the model found no question", () => {
    for (const questions of [[BREED], []]) {
      const [compared] = compareBuild(read([BODY], questions), kennel({ operations: [q("Breed", "Breed of the dog"), q("Vet", "Name of the vet")] }));
      expect(compared!.faults.filter(({ kind }) => kind === "invented")).toEqual([]);
    }
  });

  it("gives a question in near words for the person, and no fault, also when another item has it", () => {
    const again = listed("the breed of the dog", "Which breed is the dog?");
    const [compared] = compareBuild(read([BODY], [BREED, again]), kennel({ operations: [q("Breed", "Breed of the dog")] }));
    expect(compared!.faults).toEqual([]);
    expect(compared!.unsure).toMatchObject([{ why: "reworded", item: { text: "Which breed is the dog?" } }]);
  });

  it("gives a fault for the missing answers only when the build has at least half of them, and none for other answers", () => {
    const of = (...answers: string[]) => faultsOf(read([BODY], [FENCE]), kennel({ operations: [q("Fence", "Type of fence", "DropDown", list(...answers))] }));
    expect(of("Wood", "Wire", "Stone")).toMatchObject([{ kind: "options", missing: ["Brick"], added: [] }]);
    expect(of("Wood", "Hedge", "Wall")).toEqual([]);
    expect(of("Wood", "Wire", "Stone", "Brick", "Hedge")).toEqual([]);
  });

  it("gives another type to the person only", () => {
    const [compared] = compareBuild(read([BODY], [BREED]), kennel({ operations: [q("Breed", "Breed of the dog", "DatePicker")] }));
    expect(compared!.faults).toEqual([]);
    expect(compared!.notChecked).toMatchObject([{ what: "type", text: 'The specification gives the type "text", and the build has a date.'  }]);
  });

  it("never sets a required setting, and gives a fault for the one that the words give", () => {
    const operations = [q("Breed", "Breed of the dog", "Text", { required: false }), q("Fence", "Type of fence", "DropDown", { ...list("Wood", "Wire", "Stone", "Brick"), required: false })];
    const checklist = read([BODY], [BREED, FENCE]);
    const { build, changes } = setRequired(kennel({ operations }), checklist);
    expect(changes).toEqual([]);
    expect(fieldOf(build, "Breed")).toMatchObject({ required: false });
    expect(faultsOf(checklist, build)).toMatchObject([{ kind: "required", name: "Breed", expected: true, by: "model" }]);
  });

  describe("with a condition", () => {
    const WITH = `${YES_NO}If there is a dog, we need the breed.\n`;
    const breed = listed("we need the breed", "Breed", { required: "required", requiredQuote: "we need the breed", conditionQuote: "If there is a dog", conditionQuestion: DOG.text, conditionAnswers: ["Yes"] });
    const operations = [q("DogYN", DOG.text, "YesNo"), q("Cat", "Is there a cat?", "YesNo"), q("Breed", "Breed")];

    it("gives a fault when the question always shows, and does not make it optional", () => {
      const build = kennel({ operations });
      const checklist = read([WITH], [breed, DOG]);
      expect(faultsOf(checklist, build)).toMatchObject([{ kind: "condition", why: "none", asked: "If there is a dog" }]);
      expect(setRequired(build, checklist).changes).toEqual([]);
    });

    it("gives no fault for the same condition, and only a doubt for another one", () => {
      const checklist = read([WITH], [breed, DOG]);
      expect(faultsOf(checklist, kennel({ operations, conditions: [when("DogYN", ["Yes"], "Breed")] }))).toEqual([]);
      const [compared] = compareBuild(checklist, kennel({ operations, conditions: [when("Cat", ["Yes"], "Breed")] }));
      expect(compared!.faults).toEqual([]);
      expect(compared!.notChecked).toMatchObject([{ what: "condition", text: "If there is a dog" }]);
    });

    it("gives no fault for a condition that is a doubt", () => {
      expect(faultsOf(read([WITH], [{ ...breed, conditionQuestion: "Is there a horse?" }, DOG]), kennel({ operations }))).toEqual([]);
    });
  });
});

describe("one box that holds more than one thing", () => {
  const BODY = "Is the boat insured now? We want one box for the name, the size, and the colour of the boat.\n";
  const THINGS = [listed("the name", "Name of the boat"), listed("the size", "Size of the boat", { type: "number" }), listed("the colour of the boat", "Colour of the boat")];
  const NOW = listed("Is the boat insured now", "Is the boat insured now?", { type: "yes/no" });
  const textsOf = (checklist: Checklist) => itemsOf(checklist).map(({ text }) => text);

  it("is one question, and the other ones ask for nothing", () => {
    const checklist = read([BODY], [NOW, ...THINGS]);
    expect(itemsOf(checklist)).toMatchObject([{ text: "Is the boat insured now?" }, { text: "Name, size, and colour of the boat", type: null, from: { quote: "the name, the size, and the colour of the boat" } }]);
    const all = sectionsOf(BODY).map(({ text }) => text).join("");
    const { start, end } = itemsOf(checklist)[1]!.from!;
    expect(all.slice(start, end)).toBe("the name, the size, and the colour of the boat");
    expect(modelOf(checklist)).toMatchObject({ refused: [{ text: "Name of the boat", why: "in-one-box" }, { text: "Size of the boat", why: "in-one-box" }, { text: "Colour of the boat", why: "in-one-box" }] });
  });

  it("gives no missing fault for a build with the one box", () => {
    const three = [listed("the owner", "Who is the owner?"), listed("the length", "Length in metres", { type: "number" }), listed("the colour of the boat", "Colour of the hull")];
    const build = kennel({ operations: [q("BoatText", "Owner, length and colour of the boat", "TextArea")] });
    expect(faultsOf(read(["We want one box for the owner, the length, and the colour of the boat.\n"], three), build)).toEqual([]);
    expect(faultsOf(read(["We want the owner, the length, and the colour of the boat.\n"], three), build)).toMatchObject([{ kind: "missing", text: "Length in metres" }, { kind: "missing", text: "Colour of the hull" }]);
  });

  it("keeps the question of the model that already has all the things", () => {
    const whole = listed("one box for the name, the size, and the colour of the boat", "Name, size and colour", { type: "text area" });
    expect(itemsOf(read([BODY], [whole, ...THINGS]))).toMatchObject([{ text: "Name, size and colour", type: "text area" }]);
  });

  it("changes nothing when a thing has answers of its own, or when the text has no such box", () => {
    expect(textsOf(read([BODY], [THINGS[0]!, listed("the size", "Size of the boat", { options: ["Small", "Large"] })]))).toHaveLength(2);
    expect(textsOf(read(["We want the name, the size, and the colour of the boat.\n"], THINGS))).toHaveLength(3);
    expect(textsOf(read(["We want one box for the name, another for the size, and one for the colour of the boat.\n"], THINGS))).toHaveLength(3);
  });
});

// The person must not take the words of another sentence for the condition of the question (slice 11 Task 35).
it("says that the specification has no words for a condition, also when another sentence has words of a condition", () => {
  const build = kennel({ operations: [q("BiteYN", "Did a dog bite a person?", "YesNo"), q("StaffCount", "Number of staff", "Number")], conditions: [when("BiteYN", ["Yes"], "StaffCount")] });
  const linesOf = (body: string, ...more: ListedQuestion[]) => {
    const sections = sectionsOf(body);
    const list = withTextReads(specChecklist(sections), sections, ["section-1"], { "section-1": { questions: [listed("Did a dog bite a person", "Did a dog bite a person?", { type: "yes/no" }), listed("the number of staff", "Number of staff", { type: "number" }), ...more] } });
    return compareBuild(list, build).flatMap(({ notChecked }) => notChecked).filter(({ name, what }) => name === "StaffCount" && what === "condition").map(({ text }) => text);
  };
  const [line] = linesOf("Did a dog bite a person? The kennel is closed if the vet says so. We use the number of staff.\n");
  expect(line).toMatch(/^The build has a condition for this question\. The specification has no words for it that code can find\. The nearest words in the specification are: ".*if the vet says so/);
  // The sentence before can ask for another question. Its condition is then not for this one.
  expect(linesOf("Did a dog bite a person? If so, give us the date. We use the number of staff.\n", listed("give us the date", "Date of the event", { type: "date" }))[0]).toMatch(/no words for it/);
  for (const words of ["If so, we need the number of staff.", "Where there was a bite, we need the number of staff.", "If yes, ask these. We need the number of staff.", "If the answer is yes, more questions follow. We need the number of staff."]) {
    const lines = linesOf(`Did a dog bite a person? ${words}\n`);
    expect(lines).toHaveLength(1);
    expect(lines[0]).not.toMatch(/no words for it/);
  }
  // Words that name the question of the condition can be the right ones.
  expect(linesOf("Did a dog bite a person? If a dog did bite a person, tell the vet. We use the number of staff.\n")[0]).not.toMatch(/no words for it/);
});

// A complete question in the text can start with a real condition. Code then changes no setting from these words without a line.
describe("a question in the text that starts with a condition", () => {
  it.each([true, false].flatMap((required) => ["not said", "required", "optional"].flatMap((setting) => ['Ask: "If the kennel is let, who is the tenant?" We need this.', "If the kennel is let, who is the tenant? We need this."].map((text) => [required, setting, text] as const))))("keeps the setting of the build (%s) and gives a line, when the model reads %s: %s", (required, setting, text) => {
    const sections = sectionsOf(`${text}\n`);
    const question = listed("If the kennel is let, who is the tenant?", "If the kennel is let, who is the tenant?", { required: setting as ListedQuestion["required"], requiredQuote: setting === "required" ? "We need this" : "" });
    const checklist = withTextReads(specChecklist(sections), sections, ["section-1"], { "section-1": { questions: [question] } });
    const build = kennel({ operations: [q("Tenant", "If the kennel is let, who is the tenant?", "Text", { required })] });
    const next = setRequired(build, checklist);
    expect(next.changes).toEqual([]);
    expect(next.build.set).toEqual(build.set);
    expect(compareBuild(checklist, build)[0]!.notChecked).toContainEqual(expect.objectContaining({ what: "condition", text: expect.stringContaining("If the kennel is let") }));
  });
});
