import { describe, expect, it } from "vitest";
import { specChecklist } from "./spec-checklist";
import type { ListedQuestion, TextReads } from "./spec-checklist-text";
import { MAX_ASKED_CHARS, askedAgainst, earlySections, leftOutAsks, noAsks, placeAsked, planQuestions } from "./spec-early-reads";
import type { SpecPlan } from "./spec-plan";
import { planNeeds } from "./spec-schedule";
import { specSections, type SpecSection } from "./spec-sections";

// The calls that list the questions in a text, before the plan is known (slice 11 Task 35). Synthetic values only.

const TEXTS = ["The owner gives a name.\n", "Each dog needs a breed.\n", "We never cover a dog that bites.\n"];
const sectionsWith = (...asks: (boolean | undefined)[]): SpecSection[] =>
  asks.map((one, index) => {
    const start = TEXTS.slice(0, index).join("").length;
    return { id: `section-${index + 1}`, title: `Title ${index + 1}`, start, end: start + TEXTS[index]!.length, text: TEXTS[index]!, isMadeTitle: true as const, ...(one === undefined ? {} : { asks: one }) };
  });
const early = (sections: SpecSection[]) => earlySections(specChecklist(sections), sections);

describe("earlySections", () => {
  it("gives the sections that ask, and the ones that nobody knows about", () => {
    expect(early(sectionsWith(true, undefined, false))).toEqual(["section-1", "section-2"]);
  });

  it("gives a section that asks nothing for the model, when its text has a question mark", () => {
    const [one, two] = sectionsWith(false, false);
    expect(early([{ ...one!, text: "Is there a dog?\n" }, two!])).toEqual(["section-1"]);
  });

  it.each([
    "Ask whether the kennel is in good order, and refer it when it is not.",
    "Whether the dog has a chip matters to us.",
    "We want the age of the dog.",
    "We also need the name of the vet.",
    "We need to know how the dog sleeps.",
    "Tell us about the fence.",
    "The owner must state the number of runs.",
    "The owner should confirm that the gate locks.",
    "Please give the date of the last visit.",
    "The questions are the breed and the age.",
    "The owner selects the kind of floor.",
  ])("gives a section that asks nothing for the model, when its words ask: %s", (text) => {
    const [one, two] = sectionsWith(false, false);
    expect(early([{ ...one!, text: `${text}\n` }, two!])).toEqual(["section-1"]);
  });

  it.each(["Refer it if the dog bites.", "We refer each kennel over 20 dogs.", "Decline a kennel with no fence, unless an underwriter agrees.", "We do not want racing dogs.", "The rate is 2% for a big dog."])("does not give a section that only has a rule: %s", (text) => {
    const [one] = sectionsWith(false);
    expect(early([{ ...one!, text: `${text}\n` }])).toEqual([]);
  });

  it("gives none for a specification with headings", () => {
    expect(early(specSections("1. Owner\nThe owner gives a name.\n2. Dogs\nEach dog needs a breed.\n"))).toEqual([]);
  });

  it("gives none for a section whose questions code read in a table", () => {
    const text = "| Ref | Question | Type | Required |\n| --- | --- | --- | --- |\n| K1 | Is there a dog? | Yes/No | Yes |\n";
    expect(early([{ id: "section-1", title: "Dogs", start: 0, end: text.length, text, isMadeTitle: true, asks: true }])).toEqual([]);
  });
});

const listed = (quote: string, text: string, more: Partial<ListedQuestion> = {}): ListedQuestion => ({ quote, text, type: "text", options: [], optionsQuote: "", required: "not said", requiredQuote: "", conditionQuote: "", conditionQuestion: "", conditionAnswers: [], placeQuote: "", ...more });

describe("askedAgainst", () => {
  it("gives the questions of each section that asks nothing for the model", () => {
    const text = "The certificate must state the name of the owner.\n";
    const [one, two, three] = sectionsWith(false, true, false);
    const sections = [{ ...one!, text }, two!, three!];
    const reads = { "section-1": { questions: [listed("must state the name of the owner", "Name of the owner")] }, "section-2": { questions: [listed("Each dog needs a breed", "Breed")] }, "section-3": { questions: [] } };
    // The sentence is about a document, so the person sees the question in the closed list only.
    expect(askedAgainst(specChecklist(sections), sections, reads)).toEqual([]);
    expect(noAsks(specChecklist(sections), sections, reads)).toEqual([{ sectionId: "section-1", questions: [{ text: "Name of the owner", sentence: "The certificate must state the name of the owner." }] }]);
    expect(planQuestions(specChecklist(sections), sections, reads)[0]).toEqual({ id: "section-1", title: "Title 1", questions: [] });
  });

  it("keeps a question whose own sentence asks, and leaves out the one of a message or a rule", () => {
    const text = 'The rate is low. Ask whether the gate is in good order, and refer it when it is not. For an old kennel, say "Please confirm that the fence is safe." We also decline a dog that bites.\n';
    const reads = { "section-1": { questions: [listed("whether the gate is in good order", "Is the gate in good order?"), listed("Please confirm that the fence is safe", "Is the fence safe?"), listed("decline a dog that bites", "Is there a dog that bites?")] } };
    const read = (asks: boolean) => {
      const sections = [{ ...sectionsWith(asks)[0]!, text, end: text.length }];
      return { items: askedAgainst(specChecklist(sections), sections, reads), left: noAsks(specChecklist(sections), sections, reads)[0]!.questions.map((one) => one.text) };
    };
    expect(read(false)).toEqual({ items: [{ sectionId: "section-1", questions: ["Is the gate in good order?"] }], left: ["Is the fence safe?", "Is there a dog that bites?"] });
    // For a part that asks, only a sentence that is a rule and no more gives no question.
    expect(read(true)).toEqual({ items: [], left: ["Is there a dog that bites?"] });
  });
});

describe("planQuestions", () => {
  const input = (sections: SpecSection[], reads: TextReads) => planQuestions(specChecklist(sections), sections, reads);

  it("gives the questions of each section that a call read, also when there is none", () => {
    const reads = { "section-1": { questions: [listed("The owner gives a name", "Name of the owner")] }, "section-2": { questions: [] } };
    expect(input(sectionsWith(true, true, false), reads)).toEqual([
      { id: "section-1", title: "Title 1", questions: [{ text: "Name of the owner" }] },
      { id: "section-2", title: "Title 2", questions: [] },
      { id: "section-3", title: "Title 3", asks: false },
    ]);
  });

  it("gives only what the first call said when no call read the section", () => {
    expect(input(sectionsWith(true, undefined), { "section-1": { failure: "The call failed." } })).toEqual([{ id: "section-1", title: "Title 1", asks: true }, { id: "section-2", title: "Title 2" }]);
  });

  it("says that a section asks when its words ask, also when the first call said no and no call read it", () => {
    const [one, two] = sectionsWith(false, false);
    const sections = [{ ...one!, text: "Ask whether the dog bites.\n" }, two!];
    expect(input(sections, { "section-1": { failure: "The call failed." } })).toEqual([{ id: "section-1", title: "Title 1", asks: true }, { id: "section-2", title: "Title 2", asks: false }]);
  });

  it("says that a section asks when code refused its questions", () => {
    expect(input(sectionsWith(true), { "section-1": { questions: [listed("We ask the colour", "Colour")] } })).toEqual([{ id: "section-1", title: "Title 1", asks: true }]);
  });

  it("gives the words that say when a question applies", () => {
    const text = "We ask if there is a dog. If there is a dog, the owner gives a breed.\n";
    const sections: SpecSection[] = [{ id: "section-1", title: "Dogs", start: 0, end: text.length, text, isMadeTitle: true, asks: true }];
    const reads = { "section-1": { questions: [listed("the owner gives a breed", "Breed of the dog", { conditionQuote: "If there is a dog", conditionQuestion: "Which dog?", conditionAnswers: ["Yes"] })] } };
    expect(input(sections, reads)).toEqual([{ id: "section-1", title: "Dogs", questions: [{ text: "Breed of the dog", onlyWhen: "If there is a dog" }] }]);
  });

  it("keeps each text in the limit of the plan call", () => {
    const long = `Name of the owner ${"a".repeat(2 * MAX_ASKED_CHARS)}`;
    const [section] = input(sectionsWith(true), { "section-1": { questions: [listed("The owner gives a name", long)] } });
    expect(section!.questions![0]!.text).toHaveLength(MAX_ASKED_CHARS);
    expect(section!.questions![0]!.text.endsWith("\u2026")).toBe(true);
  });
});

describe("placeAsked", () => {
  const many = (count: number): SpecSection[] => Array.from({ length: count }, (_, index) => ({ id: `section-${index + 1}`, title: `Title ${index + 1}`, start: index * 100, end: (index + 1) * 100, text: `Dog ${index + 1} needs a breed. `.padEnd(100, "."), isMadeTitle: true as const, asks: true }));
  const readsOf = (...numbers: number[]): TextReads => Object.fromEntries(numbers.map((n) => [`section-${n}`, { questions: [listed(`Dog ${n} needs a breed`, `Breed of dog ${n}`)] }]));
  const planWith = (pages: [string, number[]][], notUsed: number[], needs?: Record<string, string[]>): SpecPlan => ({ pages: pages.map(([title, ids]) => ({ title, sectionIds: ids.map((n) => `section-${n}`) })), notUsed: notUsed.map((n) => ({ sectionId: `section-${n}`, reason: `Reason ${n}.` })), ...(needs === undefined ? {} : { needs }) });
  const place = (count: number, plan: SpecPlan, reads: TextReads) => placeAsked(plan, specChecklist(many(count)), many(count), reads);

  it("puts a section with questions on the page of the nearest section before it that is on a page", () => {
    const { plan, placed } = place(5, planWith([["Owner", [1, 2]], ["Dogs", [5]]], [3, 4]), readsOf(1, 2, 4, 5));
    expect(plan).toEqual(planWith([["Owner", [1, 2, 4]], ["Dogs", [5]]], [3]));
    expect(placed).toEqual([{ sectionId: "section-4", page: "Owner", reason: "Reason 4." }]);
  });

  it("keeps the order of the text when more sections go to one place", () => {
    expect(place(5, planWith([["Owner", [2, 5]]], [1, 3, 4]), readsOf(1, 2, 3, 4, 5)).plan.pages).toEqual([{ title: "Owner", sectionIds: ["section-1", "section-2", "section-3", "section-4", "section-5"] }]);
  });

  it("uses the nearest section after it when none is before it", () => {
    const { plan, placed } = place(4, planWith([["Dogs", [4]], ["Owner", [3]]], [1, 2]), readsOf(1, 2));
    expect(plan.pages).toEqual([{ title: "Dogs", sectionIds: ["section-4"] }, { title: "Owner", sectionIds: ["section-1", "section-2", "section-3"] }]);
    expect(placed.map(({ sectionId, page }) => [sectionId, page])).toEqual([["section-1", "Owner"], ["section-2", "Owner"]]);
  });

  it("leaves a section with no question, with a failed call, or with no call on no page", () => {
    const plan = planWith([["Owner", [1]]], [2, 3, 4]);
    expect(place(4, plan, { "section-2": { questions: [] }, "section-3": { failure: "The call failed." } })).toEqual({ plan, placed: [], unclear: [] });
  });

  it("gives the section the needs of the one beside it, and never a circle", () => {
    const needs = { "section-1": [], "section-2": ["section-1"] };
    expect(place(3, planWith([["Dogs", [1, 2]]], [3], needs), readsOf(3)).plan.needs).toEqual({ ...needs, "section-3": ["section-2", "section-1"] });
    // A section of the plan already needs the section that the plan left out.
    const circle = place(3, planWith([["Dogs", [1, 2]]], [3], { ...needs, "section-1": ["section-3"] }), readsOf(3)).plan;
    expect(circle.needs!["section-3"]).toEqual([]);
    expect(planNeeds(circle)).not.toBeNull();
    expect(place(3, planWith([["Dogs", [2, 3]]], [1], { "section-2": [], "section-3": [] }), readsOf(1)).plan.needs!["section-1"]).toEqual([]);
  });

  it("adds the need for the section of the question that shows a table, with the questions that the calls gave", () => {
    const texts = ["Is there a dog?\n", "Give the walks of the dog. Show the table only if “Is there a dog” is Yes.\n"];
    const sections = texts.map((text, index): SpecSection => ({ id: `section-${index + 1}`, title: `Title ${index + 1}`, start: texts.slice(0, index).join("").length, end: texts.slice(0, index + 1).join("").length, text, isMadeTitle: true, asks: true }));
    const plan = planWith([["Dogs", [1, 2]]], [], { "section-1": [], "section-2": [] });
    const reads: TextReads = { "section-1": { questions: [{ ...listed("Is there a dog", "Is there a dog?"), type: "yes/no" }] } };
    expect(placeAsked(plan, specChecklist(sections), sections, reads).plan.needs).toEqual({ "section-1": [], "section-2": ["section-1"] });
    expect(placeAsked(plan, specChecklist(sections), sections, {}).plan).toEqual(plan);
  });

  it("adds no needs to a plan that has none", () => {
    expect(place(2, planWith([["Dogs", [1]]], [2]), readsOf(2)).plan).not.toHaveProperty("needs");
  });
});

describe("leftOutAsks", () => {
  const plan = (...ids: string[]) => ({ notUsed: ids.map((sectionId) => ({ sectionId })) });
  const asks = (sections: SpecSection[], ids: string[], reads: Parameters<typeof leftOutAsks>[3]) => leftOutAsks(specChecklist(sections), sections, plan(...ids), reads);

  it("gives a section whose words ask, when the first call said no and no call read it", () => {
    const [one] = sectionsWith(false);
    expect(asks([{ ...one!, text: "Ask whether the dog bites.\n" }], ["section-1"], {})).toEqual([{ sectionId: "section-1", questions: null }]);
  });

  it("gives the questions that the model read in a section on no page", () => {
    const sections = sectionsWith(true, true, false);
    const reads = { "section-1": { questions: [listed("The owner gives a name", "Name of the owner")] }, "section-2": { questions: [listed("Each dog needs a breed", "Breed of the dog")] } };
    expect(asks(sections, ["section-2", "section-3"], reads)).toEqual([{ sectionId: "section-2", questions: ["Breed of the dog"] }]);
  });

  it("says that a section asks when no call read it, and is silent when the call found nothing", () => {
    expect(asks(sectionsWith(true, true, false), ["section-1", "section-2", "section-3"], { "section-2": { questions: [] } })).toEqual([{ sectionId: "section-1", questions: null }]);
    // A failed call that finds the sections does not say which ones ask.
    expect(asks(sectionsWith(undefined), ["section-1"], {})).toEqual([{ sectionId: "section-1", questions: null }]);
    expect(asks([{ ...sectionsWith(false)[0]!, text: "Is there a dog?\n" }], ["section-1"], {})).toEqual([{ sectionId: "section-1", questions: null }]);
    expect(asks(sectionsWith(true), ["section-1"], { "section-1": { failure: "The call failed." } })).toEqual([{ sectionId: "section-1", questions: null }]);
  });

  it("does not hide questions that code refused", () => {
    expect(asks(sectionsWith(true), ["section-1"], { "section-1": { questions: [listed("We ask the colour", "Colour")] } })).toEqual([{ sectionId: "section-1", questions: null }]);
  });
});
