import { describe, expect, it } from "vitest";
import { addPage, addQuestion, addTable, item } from "../../../test/spec-build";
import { kennel, list, q, rows, sectionsOf, when, type Reply } from "../../../test/spec-kennel";
import { askedTwice, notesOfKept, type TwiceChoice } from "./spec-asked-twice";
import { specChecklist } from "./spec-checklist";
import type { Change } from "./spec-changes";

// Two calls can build one question on two pages (slice 11). All values are synthetic.

const YARD = addPage("PageYard", "Yard");
const onYard = (name: string, text: string, controlType: string, fields: object = {}) => addQuestion("PageYard", name, { text, controlType, required: true, ...fields });
const [HAS, COUNT] = ["Does the kennel keep any geese?", "How many geese does the kennel keep?"];
const first: Reply = { operations: [q("GeeseYN", HAS, "YesNo"), q("GeeseCount", COUNT, "Number")], conditions: [when("GeeseYN", ["Yes"], "GeeseCount")] };
const second: Reply = { operations: [YARD, onYard("HasGeeseYN", HAS, "YesNo"), onYard("NumberOfGeese", COUNT, "Number")], conditions: [when("HasGeeseYN", ["Yes"], "NumberOfGeese")] };
const BODIES = ["The kennel has dogs.\n", "The kennel has a yard.\n", "I forgot the geese. Ask if the kennel keeps any geese, and how many.\n"];

function run(replies: Reply[], { bodies = BODIES, choices = {}, changes }: { bodies?: string[]; choices?: Record<string, TwiceChoice>; changes?: (at: (words: string) => number) => Change[] } = {}) {
  const sections = sectionsOf(...bodies);
  const text = sections.map((one) => one.text);
  const at = (words: string) => sections[text.findIndex((one) => one.includes(words))]!.start + 1;
  const build = kennel(...replies);
  const made = askedTwice({ build, checklist: specChecklist(sections), sections, changes: changes?.(at), choices: new Map(Object.entries(choices)) });
  const names = made.set.questionPages.flatMap(({ questions }) => questions).flatMap((one) => [one.formName!, ...one.columns.map(({ formName }) => `${one.formName}_${formName}`)]);
  return { ...made, gone: made.names, build, names, json: JSON.stringify(made.set) };
}
const LATER = "Ask if the kennel keeps any geese, and how many.";
const later = (at: (words: string) => number): Change[] => [{ text: LATER, start: at("forgot"), end: at("forgot") + 5 } as Change];
const has = (names: readonly string[], ...wanted: string[]) => wanted.map((name) => names.includes(name));

describe("a question that two calls built", () => {
  it("keeps the first one and its follow-up question, and has one group for both", () => {
    const { names, groups, json } = run([first, second], { changes: later });
    expect(has(names, "GeeseYN", "GeeseCount", "HasGeeseYN", "NumberOfGeese")).toEqual([true, true, false, false]);
    expect(groups).toMatchObject([{ state: "kept", kept: "section-1", sides: [{ sectionId: "section-1", page: "Kennel" }, { sectionId: "section-2", page: "Yard" }], questions: [{ text: HAS }, { text: COUNT }] }]);
    expect(json).not.toMatch(/HasGeeseYN|NumberOfGeese/);
    // The page had only these questions.
    expect(json).not.toContain("PageYard");
  });

  it("keeps the one of the section that holds the sentence", () => {
    const empty: Reply = { operations: [q("DogName", "Name of the dog")] };
    expect(run([first, empty, second], { changes: later }).groups).toMatchObject([{ kept: "section-3" }]);
    // That section built none.
    expect(run([first, second, empty], { changes: later }).groups).toMatchObject([{ kept: "section-1" }]);
  });

  it("does as the person chose", () => {
    const { groups: [group] } = run([first, second], { changes: later });
    const other = run([first, second], { changes: later, choices: { [group!.id]: { keep: "section-2" } } });
    expect(has(other.names, "GeeseYN", "GeeseCount", "HasGeeseYN", "NumberOfGeese")).toEqual([false, false, true, true]);
    expect(other.json).not.toMatch(/"GeeseYN|"GeeseCount/);
    const both = run([first, second], { changes: later, choices: { [group!.id]: { keep: "both" } } });
    expect(both.set).toBe(both.build.set);
    expect(both.groups).toMatchObject([{ state: "both", kept: null }]);
  });

  it("points each condition of another question and of a page to the one that stays", () => {
    const more: Reply = { ...second, operations: [...second.operations!, onYard("GooseFence", "Is the goose fence high?", "YesNo"), addPage("PagePond", "Pond"), addQuestion("PagePond", "PondDepth", { text: "Depth of the pond", controlType: "Number" })], conditions: [...second.conditions!, when("HasGeeseYN", ["Yes"], "GooseFence")] };
    const build = kennel(first, more);
    const rules = build.set.questionPages.flatMap(({ questionTriggers }) => questionTriggers).find(({ targetQuestion }) => targetQuestion === "GooseFence")!.rules;
    const set = { ...build.set, pageTriggers: [{ action: "Show" as const, pageName: "PagePond", rules }] };
    const sections = sectionsOf(...BODIES);
    const made = askedTwice({ build: { ...build, set }, checklist: specChecklist(sections), sections, changes: later((words) => sections.find(({ text }) => text.includes(words))!.start + 1), choices: new Map() });
    expect(made.groups).toMatchObject([{ state: "kept", kept: "section-1" }]);
    expect(JSON.stringify(made.set)).not.toMatch(/HasGeeseYN|NumberOfGeese/);
    const tested = [...made.set.questionPages.flatMap(({ questionTriggers }) => questionTriggers), ...made.set.pageTriggers].map((one) => ["targetQuestion" in one ? one.targetQuestion : one.pageName, one.rules[0]!.testQuestionName]);
    expect(tested).toEqual([["GeeseCount", "GeeseYN"], ["GooseFence", "GeeseYN"], ["PagePond", "GeeseYN"]]);
  });
});

it("gives a note about a question that goes to the one that stays", () => {
  const { gone } = run([first, second], { changes: later });
  const note = (name: string, words: string) => ({ name, text: HAS, note: words });
  expect(notesOfKept([note("GeeseYN", "Say what a goose is."), note("HasGeeseYN", "Say what a goose is."), note("HasGeeseYN", "Ask it on the first page.")], gone)).toEqual([note("GeeseYN", "Say what a goose is."), note("GeeseYN", "Ask it on the first page.")]);
});

describe("two questions that code cannot join", () => {
  const isOpen = (made: ReturnType<typeof run>) => (expect(made.set).toBe(made.build.set), made.groups.map(({ state, why }) => [state, why]));

  it("asks when the conditions differ, and shows both", () => {
    const always: Reply = { operations: [YARD, onYard("HasGeeseYN", HAS, "YesNo"), onYard("NumberOfGeese", COUNT, "Number")] };
    const made = run([first, always], { changes: later });
    expect(isOpen(made)).toEqual([["open", "conditions"]]);
    expect(made.groups[0]!.questions[1]!.copies.map(({ shows }) => shows)).toEqual([`"${HAS}" is Yes`, null]);
    const chosen = run([first, always], { changes: later, choices: { [made.groups[0]!.id]: { keep: "section-2" } } });
    expect(has(chosen.names, "GeeseYN", "NumberOfGeese")).toEqual([false, true]);
    expect(chosen.json).not.toMatch(/"GeeseYN|"GeeseCount/);
  });

  it("asks when a question on an earlier page would then wait for a later one", () => {
    const early: Reply = { ...first, operations: [...first.operations!, q("GooseFence", "Is the goose fence high?", "YesNo")], conditions: [...first.conditions!, when("GeeseYN", ["Yes"], "GooseFence")] };
    const bodies = ["The kennel has dogs.\n", `The kennel has a yard. ${LATER}\n`];
    const changes = (at: (words: string) => number): Change[] => [{ text: LATER, start: at("yard"), end: at("yard") + 5 } as Change];
    expect(isOpen(run([early, second], { changes, bodies }))).toEqual([["open", "order"]]);
  });

  it.each([
    ["type", onYard("HasGeese", HAS, "Text")],
    ["options", onYard("HasGeese", HAS, "Radio", list("Yes", "Some"))],
  ])("has no group when the %s differs", (_, other) => {
    const made = run([{ operations: [q("GeeseYN", HAS, "Radio", list("Yes", "No"))] }, { operations: [YARD, other] }]);
    expect(isOpen(made)).toEqual([]);
  });

  it("has no group for a question of the policy and a column of a table", () => {
    const [name, text] = ["Coat", "Colour of the coat"];
    const table = addTable("PageYard", "Dogs", [name], { text: "Dogs", columns: [item("DogName", { text: "Name" }), item(name, { text, controlType: "Text" })] });
    expect(isOpen(run([{ operations: [q("CoatColour", text)] }, { operations: [YARD, table] }]))).toEqual([]);
  });

  it("joins two columns of one table", () => {
    const table = addTable("PageKennel", "Dogs", [], { text: "Dogs", columns: [item("DogName", { text: "Name" }), item("Coat", { text: "Colour of the coat" })] });
    const more = { op: "add-columns", formName: "Dogs", columns: [item("CoatColour", { text: "Colour of the coat" })] };
    const bodies = ["Each dog.\n", "Each dog again.\n", "Ask for the colour of the coat.\n"];
    const made = run([{ operations: [table] }, { operations: [more] }], { bodies, changes: (at) => [{ text: "Ask for the colour of the coat.", start: at("colour"), end: at("colour") + 5 } as Change] });
    expect(made.groups).toMatchObject([{ state: "kept", kept: "section-1" }]);
    expect(has(made.names, "Dogs_Coat", "Dogs_CoatColour")).toEqual([true, false]);
  });
});

// The review of 2026-12-31. Two questions with the same words can be about two things.
describe("two questions with the same words and no proof that they are one", () => {
  const states = (made: ReturnType<typeof run>) => (expect(made.gone.size).toBe(0), made.groups.map(({ state, why }) => [state, why]));
  const names = [{ operations: [q("OwnerName", "Full name")] }, { operations: [YARD, onYard("DriverName", "Full name", "Text")] }];
  const sentence = (text: string) => (at: (words: string) => number): Change[] => [{ text, start: at(text), end: at(text) + 5 } as Change];

  it("gives no line when the two texts name two persons or two things", () => {
    const births = names.map(({ operations }, index) => ({ operations: [...operations, (index === 0 ? q : onYard)(index === 0 ? "OwnerDob" : "DriverDob", "Date of birth", "DatePicker")] }));
    expect(states(run(births, { bodies: ["Ask for the full name and the date of birth of the owner.\n", "For the driver, ask for the full name and the date of birth.\n"] }))).toEqual([]);
    expect(states(run(names, { bodies: [rows("A1 | Full name of the owner | Text | Yes | "), rows("B1 | Full name of the driver | Text | Yes | ")] }))).toEqual([]);
    const sums = [{ operations: [q("BuildSum", "Sum insured", "Money")] }, { operations: [YARD, onYard("ContSum", "Sum insured", "Money")] }];
    expect(states(run(sums, { bodies: ["Ask for the sum insured of the buildings.\n", "Ask for the sum insured of the contents.\n"] }))).toEqual([]);
  });

  it("asks when the texts do not say it", () => {
    for (const bodies of [[rows("A1 | Full name | Text | Yes | "), rows("B1 | Full name | Text | Yes | ")], ["The owner:\n\n- Full name\n", "The driver:\n\n- Full name\n"], [rows("A1 | Full name | Text | Yes | "), rows("B1 | Full name of the driver | Text | Yes | ")]]) expect(states(run(names, { bodies }))).toEqual([["open", "proof"]]);
    const made = run(names, { bodies: ["The owner:\n\n- Full name\n", "Dogs.\n"] });
    expect(made.groups[0]!.questions[0]!.copies.map(({ words }) => words)).toEqual(["Full name", null]);
  });

  it("does not take a later sentence as proof when it is about only one of the two", () => {
    const more = "One more: ask for the full name of the driver.";
    // Section 1 asks for it too.
    expect(states(run(names, { bodies: ["Ask for the full name of the owner.\n", `${more}\n`], changes: sentence(more) }))).toEqual([]);
    expect(states(run(names, { bodies: ["Full name, please.\n", `${more}\n`], changes: sentence(more) }))).toEqual([["open", "proof"]]);
    // No section asks for it, but the sentence names the driver.
    expect(states(run(names, { bodies: ["Dogs.\n", "Cats.\n", `${more}\n`], changes: sentence(more) }))).toEqual([["open", "proof"]]);
  });

  it("does not take a sentence before one of the sections, or one that takes a question back, as proof", () => {
    const early = [{ operations: [q("DogName", "Name of the dog")] }, ...names.map((one) => ({ operations: one.operations }))];
    const text = "Ask for the full name.";
    expect(states(run(early, { bodies: [`${text}\n`, "Dogs.\n", "Cats.\n"], changes: sentence(text) }))).toEqual([["open", "proof"]]);
    const back = "Do not ask for the full name.";
    expect(states(run(names, { bodies: ["Dogs.\n", "Cats.\n", `${back}\n`], changes: sentence(back) }))).toEqual([["open", "proof"]]);
  });

  it("never joins the tick boxes of one question", () => {
    const ticks = (add: typeof onYard, start: string, ...words: string[]) => words.map((word) => add(start + word, word, "CheckBox", { required: false }));
    const boxes = [{ operations: ticks(q as typeof onYard, "Loss", "Fire", "Theft", "Flood") }, { operations: [YARD, ...ticks(onYard, "Want", "Fire", "Theft", "Glass")] }];
    expect(states(run(boxes, { bodies: [rows("A1 | Which losses did you have? | Tick all that apply: Fire, Theft, Flood | No | "), rows("B1 | Which covers do you want? | Tick all that apply: Fire, Theft, Glass | No | ")] }))).toEqual([]);
    expect(states(run(boxes, { bodies: ["Tick each loss: fire, theft.\n", "Tick each cover: fire, theft.\n"] }))).toEqual([]);
  });
});

describe("the question that stays", () => {
  const geese = (name: string, fields: object = {}) => q(name, "Any geese?", "YesNo", fields);
  const pair: Reply[] = [{ operations: [geese("G1", { required: false })] }, { operations: [YARD, onYard("G2", "Any geese?", "YesNo")] }];
  const bodies = ["Dogs.\n", "Yard.\n", "Pond.\n"];
  const choose = (replies: Reply[], keep: string, change = (build: ReturnType<typeof kennel>) => build) => {
    const sections = sectionsOf(...bodies);
    const input = { build: change(kennel(...replies)), checklist: specChecklist(sections), sections };
    const { groups } = askedTwice({ ...input, choices: new Map() });
    return { groups, made: askedTwice({ ...input, choices: new Map(groups.map(({ id }) => [id, { keep }])) }) };
  };
  const pageTrigger = (name: string) => (build: ReturnType<typeof kennel>) => {
    const { rules } = kennel(first).set.questionPages.flatMap(({ questionTriggers }) => questionTriggers)[0]!;
    return { ...build, set: { ...build.set, pageTriggers: [{ action: "Show" as const, pageName: "PageYard", rules: rules.map((rule) => ({ ...rule, testQuestionName: name })) }] } };
  };

  it("is required when one of the two was required", () => {
    const { made } = choose(pair, "section-1");
    expect(made.set.questionPages.flatMap(({ questions }) => questions).find(({ formName }) => formName === "G1")!.required).toBe(true);
  });

  it("cannot be the one whose condition, or whose page, then waits for itself", () => {
    const own = [pair[0]!, { ...pair[1]!, conditions: [when("G1", ["Yes"], "G2")] }];
    for (const { groups, made } of [choose(own, "section-2"), choose(pair, "section-2", pageTrigger("G1"))]) {
      expect(groups[0]!.sides.map(({ canKeep }) => canKeep)).toEqual([true, false]);
      expect([made.groups[0]!.state, made.names.size]).toEqual(["open", 0]);
    }
  });

  it("says which earlier question or page then waits for it", () => {
    const early = [{ operations: [...pair[0]!.operations!, q("Fence", "Is the fence high?", "YesNo")], conditions: [when("G1", ["Yes"], "Fence")] }, pair[1]!];
    expect(choose(early, "both").groups[0]!.sides.map(({ waits }) => waits)).toEqual([[], ["Is the fence high?"]]);
    const pond = addPage("PagePond", "Pond");
    const third = [pair[0]!, { operations: [YARD, onYard("Grass", "Is there grass?", "YesNo")] }, { operations: [pond, addQuestion("PagePond", "G3", { text: "Any geese?", controlType: "YesNo" })] }];
    expect(choose(third, "both", pageTrigger("G1")).groups[0]!.sides.map(({ waits }) => waits)).toEqual([[], ["Yard"]]);
  });

  it("takes a page with only a title away", () => {
    const { made } = choose([pair[0]!, { operations: [YARD, onYard("Head", "The geese", "Title", { required: false }), ...pair[1]!.operations!.slice(1)] }], "section-1");
    expect(made.set.questionPages.map(({ questionPageId }) => questionPageId)).not.toContain("PageYard");
  });

  // A type, an answer, or a column can have the word of a form name.
  it("changes only the fields that name a question", () => {
    const table = addTable("PageYard", "Dogs", ["Trading"], { text: "Dogs" });
    const { made } = choose([{ operations: [q("Postcode", "Postcode of the kennel", "Postcode"), q("VetPc", "Postcode of the vet", "Postcode"), q("Trading", "Trading name"), q("Show", "Kind", "Radio", list("Postcode", "Show"))] }, { operations: [YARD, onYard("Postcode2", "Postcode of the kennel", "Postcode"), onYard("Trading2", "Trading name", "Text"), onYard("Show2", "Kind", "Radio", list("Postcode", "Show")), onYard("Fence", "Is the fence high?", "YesNo"), table], conditions: [when("Show2", ["Show"], "Fence")] }], "section-2");
    const questions = made.set.questionPages.flatMap((page) => page.questions);
    const typeOf = (name: string) => questions.find(({ formName }) => formName === name)?.controlType;
    expect([made.names.size, typeOf("Postcode2"), typeOf("VetPc"), typeOf("Postcode")]).toEqual([3, "Postcode", "Postcode", undefined]);
    expect(questions.find(({ formName }) => formName === "Dogs")!.columns.map(({ formName }) => formName)).toContain("Trading");
    expect(questions.find(({ formName }) => formName === "Show2")!.options!.map(({ value }) => value)).toEqual(["Postcode", "Show"]);
    expect(made.set.questionPages.flatMap(({ questionTriggers }) => questionTriggers).map(({ action, rules }) => [action, rules[0]!.testQuestionName, rules[0]!.testValue])).toEqual([["Show", "Show2", "Show"]]);
  });
});
