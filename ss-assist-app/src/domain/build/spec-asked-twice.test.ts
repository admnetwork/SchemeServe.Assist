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
const has = (names: readonly string[], ...wanted: string[]) => wanted.map((name) => names.includes(name));

describe("a question that two calls built", () => {
  it("keeps the first one and its follow-up question, and has one group for both", () => {
    const { names, groups, json } = run([first, second]);
    expect(has(names, "GeeseYN", "GeeseCount", "HasGeeseYN", "NumberOfGeese")).toEqual([true, true, false, false]);
    expect(groups).toMatchObject([{ state: "kept", kept: "section-1", sides: [{ sectionId: "section-1", page: "Kennel" }, { sectionId: "section-2", page: "Yard" }], questions: [{ text: HAS }, { text: COUNT }] }]);
    expect(json).not.toMatch(/HasGeeseYN|NumberOfGeese/);
    // The page had only these questions.
    expect(json).not.toContain("PageYard");
  });

  it("keeps the one of the section that holds the sentence", () => {
    const changes = (at: (words: string) => number): Change[] => [{ text: "Ask if the kennel keeps any geese, and how many.", start: at("forgot"), end: at("forgot") + 5 } as Change];
    const empty: Reply = { operations: [q("DogName", "Name of the dog")] };
    expect(run([first, empty, second], { changes }).groups).toMatchObject([{ kept: "section-3" }]);
    // That section built none.
    expect(run([first, second, empty], { changes }).groups).toMatchObject([{ kept: "section-1" }]);
  });

  it("does as the person chose", () => {
    const { groups: [group] } = run([first, second]);
    const other = run([first, second], { choices: { [group!.id]: { keep: "section-2" } } });
    expect(has(other.names, "GeeseYN", "GeeseCount", "HasGeeseYN", "NumberOfGeese")).toEqual([false, false, true, true]);
    expect(other.json).not.toMatch(/"GeeseYN|"GeeseCount/);
    const both = run([first, second], { choices: { [group!.id]: { keep: "both" } } });
    expect(both.set).toBe(both.build.set);
    expect(both.groups).toMatchObject([{ state: "both", kept: null }]);
  });

  it("points each condition of another question and of a page to the one that stays", () => {
    const more: Reply = { ...second, operations: [...second.operations!, onYard("GooseFence", "Is the goose fence high?", "YesNo"), addPage("PagePond", "Pond"), addQuestion("PagePond", "PondDepth", { text: "Depth of the pond", controlType: "Number" })], conditions: [...second.conditions!, when("HasGeeseYN", ["Yes"], "GooseFence")] };
    const build = kennel(first, more);
    const rules = build.set.questionPages.flatMap(({ questionTriggers }) => questionTriggers).find(({ targetQuestion }) => targetQuestion === "GooseFence")!.rules;
    const set = { ...build.set, pageTriggers: [{ action: "Show" as const, pageName: "PagePond", rules }] };
    const sections = sectionsOf(...BODIES);
    const made = askedTwice({ build: { ...build, set }, checklist: specChecklist(sections), sections, choices: new Map() });
    expect(made.groups).toMatchObject([{ state: "kept", kept: "section-1" }]);
    expect(JSON.stringify(made.set)).not.toMatch(/HasGeeseYN|NumberOfGeese/);
    const tested = [...made.set.questionPages.flatMap(({ questionTriggers }) => questionTriggers), ...made.set.pageTriggers].map((one) => ["targetQuestion" in one ? one.targetQuestion : one.pageName, one.rules[0]!.testQuestionName]);
    expect(tested).toEqual([["GeeseCount", "GeeseYN"], ["GooseFence", "GeeseYN"], ["PagePond", "GeeseYN"]]);
  });
});

it("gives a note about a question that goes to the one that stays", () => {
  const { gone } = run([first, second]);
  const note = (name: string, words: string) => ({ name, text: HAS, note: words });
  expect(notesOfKept([note("GeeseYN", "Say what a goose is."), note("HasGeeseYN", "Say what a goose is."), note("HasGeeseYN", "Ask it on the first page.")], gone)).toEqual([note("GeeseYN", "Say what a goose is."), note("GeeseYN", "Ask it on the first page.")]);
});

describe("two questions that code cannot join", () => {
  const isOpen = (made: ReturnType<typeof run>) => (expect(made.set).toBe(made.build.set), made.groups.map(({ state, why }) => [state, why]));

  it("asks when the conditions differ, and shows both", () => {
    const always: Reply = { operations: [YARD, onYard("HasGeeseYN", HAS, "YesNo"), onYard("NumberOfGeese", COUNT, "Number")] };
    const made = run([first, always]);
    expect(isOpen(made)).toEqual([["open", "conditions"]]);
    expect(made.groups[0]!.questions[1]!.copies.map(({ shows }) => shows)).toEqual([`"${HAS}" is Yes`, null]);
    const chosen = run([first, always], { choices: { [made.groups[0]!.id]: { keep: "section-2" } } });
    expect(has(chosen.names, "GeeseYN", "NumberOfGeese")).toEqual([false, true]);
    expect(chosen.json).not.toMatch(/"GeeseYN|"GeeseCount/);
  });

  // Each section of the specification asks for its own question, such as the name of two people.
  it("asks when the specification itself asks for it in both sections", () => {
    const bodies = [rows("A1 | Full name | Text | Yes | "), rows("B1 | Full name | Text | Yes | ")];
    expect(isOpen(run([{ operations: [q("OwnerName", "Full name")] }, { operations: [YARD, onYard("VetName", "Full name", "Text")] }], { bodies }))).toEqual([["open", "asked"]]);
  });

  it("asks when a question on an earlier page would then wait for a later one", () => {
    const early: Reply = { ...first, operations: [...first.operations!, q("GooseFence", "Is the goose fence high?", "YesNo")], conditions: [...first.conditions!, when("GeeseYN", ["Yes"], "GooseFence")] };
    const changes = (at: (words: string) => number): Change[] => [{ text: "Ask if the kennel keeps any geese, and how many.", start: at("yard"), end: at("yard") + 5 } as Change];
    expect(isOpen(run([early, second], { changes }))).toEqual([["open", "order"]]);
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
    const made = run([{ operations: [table] }, { operations: [more] }]);
    expect(made.groups).toMatchObject([{ state: "kept", kept: "section-1" }]);
    expect(has(made.names, "Dogs_Coat", "Dogs_CoatColour")).toEqual([true, false]);
  });
});
