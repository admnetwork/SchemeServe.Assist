import { describe, expect, it } from "vitest";
import { addPage, addTable, item } from "../../../test/spec-build";
import { checklistOf, kennel, list, q, rows, sectionsOf, when, type Reply } from "../../../test/spec-kennel";
import type { SpecBuild } from "./spec-build";
import { specChecklist, type Checklist } from "./spec-checklist";
import { withTextReads, type ListedQuestion } from "./spec-checklist-text";
import { compareBuild } from "./spec-compare";
import { moveCovers } from "./spec-place";

// When code is not certain, the person gets a line (slice 11 Task 35). "Not certain" never ends in silence. All texts are synthetic.

const linesOf = (checklist: Checklist, build: SpecBuild) => compareBuild(checklist, build).flatMap(({ notChecked }) => notChecked.map(({ name, what, text }) => [name, what, text] as const));
const about = (lines: ReturnType<typeof linesOf>, name: string, what: string) => lines.filter((one) => one[0] === name && one[1] === what).map(([, , text]) => text).join(" ");

const DOG = ["K1 | Dog name | Text | Yes | ", "K2 | Dog size | Dropdown | Yes | Small, large", "K3 | Dog value | Money | Yes | ", "K4 | Date of birth | Date | Yes | ", "K5 | Is it chipped? | Yes/No | Yes | "];
const VISITS = "K6 | Kennel visits | Table | Yes | ";
const optional = { required: false };
const dogs = (...more: object[]) =>
  addTable("PageKennel", "Dogs", [], {
    text: "Dogs",
    columns: [item("Name", { text: "Dog name", ...optional }), item("Size", { text: "Dog size", ...optional }), item("Value", { text: "Dog value", ...optional }), item("Born", { text: "Date of birth", controlType: "Number", ...optional }), item("ChipYN", { text: "Is it chipped?", controlType: "YesNo", ...optional }), ...more],
  });

describe("a pair with the same text", () => {
  it("is certain, also when the table has one more column and the section asks for a table that the build does not have", () => {
    const [found] = compareBuild(checklistOf(rows(...DOG, VISITS)), kennel({ operations: [dogs(item("Remarks", { text: "Remarks" }))] }));
    expect(found!.matches.map(({ name }) => name)).toEqual(["Dogs_Name", "Dogs_Size", "Dogs_Value", "Dogs_Born", "Dogs_ChipYN"]);
    const kinds = found!.faults.map((fault) => `${fault.kind} ${"name" in fault ? fault.name : fault.text}`);
    expect(kinds).toEqual(expect.arrayContaining(["type Dogs_Size", "type Dogs_Value", "type Dogs_Born", "required Dogs_Name", "missing Kennel visits", "invented Dogs_Remarks"]));
  });

  it("is a doubt after the row of a table that the build does not have, and each difference has a line", () => {
    const checklist = checklistOf(rows(VISITS, ...DOG));
    const build = kennel({ operations: [dogs(item("Remarks", { text: "Remarks" }))] });
    expect(compareBuild(checklist, build)[0]!.matches).toEqual([]);
    const lines = linesOf(checklist, build);
    expect(about(lines, "Dogs_Value", "type")).toMatch(/^If .*"Dog value".*Money/);
    expect(about(lines, "Dogs_Born", "type")).toContain("Date");
    expect(about(lines, "Dogs_Name", "required")).toContain("must be required");
  });
});

describe("a question that can be one of the specification", () => {
  it("has a line for each difference, when it has other words", () => {
    const checklist = checklistOf(rows("K1 | Number of dogs kept | Number | Yes | "));
    const lines = linesOf(checklist, kennel({ operations: [q("Dogs", "Count of dogs kept", "DatePicker", optional)] }));
    expect(about(lines, "Dogs", "type")).toContain('If "Count of dogs kept" is the question "Number of dogs kept"');
    expect(about(lines, "Dogs", "required")).toContain("must be required");
  });

  it("has a line for each difference, when two questions have the text or another section built it", () => {
    const body = rows("K1 | Dog value | Money | Yes | ");
    const two = linesOf(checklistOf(body), kennel({ operations: [q("A", "Dog value", "Money"), q("B", "Dog value", "DatePicker")] }));
    expect([about(two, "A", "type"), about(two, "B", "type")]).toEqual(["", expect.stringContaining("Money")]);
    const other = linesOf(checklistOf(rows("K0 | Kennel name | Text | Yes | "), body), kennel({ operations: [q("KennelName", "Kennel name"), q("V", "Dog value", "DatePicker")] }, { operations: [q("Vet", "Vet name")] }));
    expect(about(other, "V", "type")).toContain("Money");
  });
});

describe("a part of a question that the specification does not say", () => {
  it("is in one list for each part", () => {
    const body = "| Question | Notes |\n| --- | --- |\n| Kennel name | |\n| Vet name | |\n";
    const [found] = compareBuild(checklistOf(body), kennel({ operations: [q("KennelName", "Kennel name"), q("Vet", "Vet name")] }));
    expect(found!.notSaid).toEqual([{ what: "type", names: ["KennelName", "Vet"] }, { what: "required", names: ["KennelName", "Vet"] }]);
    expect(compareBuild(checklistOf(rows("K1 | Kennel name | Text | Yes | ")), kennel({ operations: [q("KennelName", "Kennel name")] }))[0]!.notSaid).toEqual([]);
  });

  it("is in a line for the columns of a table that the specification does not list", () => {
    const table = addTable("PageKennel", "Visits", [], { text: "Kennel visits", columns: [item("Day", { text: "Day of the visit" }), item("Who", { text: "Who came" })] });
    expect(about(linesOf(checklistOf(rows(VISITS)), kennel({ operations: [table] })), "Visits", "columns")).toMatch(/"Day of the visit", "Who came"/);
  });

  it("has a line for the condition of the tick boxes of one question", () => {
    const body = rows("K1 | Is there a vet? | Yes/No | Yes | ", "K2 | Services | Checkboxes: Boarding, grooming | Conditional | Only where there is a cat");
    const box = (name: string) => q(name, name, "CheckBox", optional);
    const lines = linesOf(checklistOf(body), kennel({ operations: [q("VetYN", "Is there a vet?", "YesNo"), box("Boarding"), box("Grooming")], conditions: [when("VetYN", ["Yes"], "Boarding", "Grooming")] }));
    expect(about(lines, "Boarding", "condition")).toContain("Only where there is a cat");
  });
});

const listed = (quote: string, text: string, fields: Partial<ListedQuestion> = {}): ListedQuestion => ({ quote, text, type: "text", options: [], optionsQuote: "", required: "not said", requiredQuote: "", conditionQuote: "", conditionQuestion: "", conditionAnswers: [], placeQuote: "", ...fields });
function read(bodies: string[], ...lists: ListedQuestion[][]): Checklist {
  const sections = sectionsOf(...bodies);
  const reads = Object.fromEntries(lists.map((questions, index) => [`section-${index + 1}`, { questions }]));
  return withTextReads(specChecklist(sections), sections, Object.keys(reads), reads);
}

describe("a question that a model read in the text", () => {
  const BODY = "We ask if there is a dog.\n";
  const DOG_ITEM = listed("We ask if there is a dog", "Is there a dog?", { type: "yes/no" });
  const modelOf = (checklist: Checklist) => {
    const { model } = checklist.sections[0]!;
    if (model?.state !== "read") throw new Error("not read");
    return model;
  };

  it("gives a line when the model lists it two times with other parts, and none for the same parts", () => {
    expect(modelOf(read([BODY], [DOG_ITEM, { ...DOG_ITEM, type: "number" }])).refused).toEqual([{ text: "Is there a dog?", why: "two-times" }]);
    expect(modelOf(read([BODY], [DOG_ITEM, DOG_ITEM])).refused).toEqual([]);
  });

  it("gives a line for the answers of a yes or no question that are not yes and no", () => {
    expect(modelOf(read([BODY], [{ ...DOG_ITEM, options: ["Yes", "No", "Not known"], optionsQuote: "We ask" }])).dropped).toEqual([{ itemId: "section-1/item:1", part: "options", text: "Yes, No, Not known" }]);
    expect(modelOf(read([BODY], [{ ...DOG_ITEM, options: ["Yes", "No"] }])).dropped).toEqual([]);
  });
});

describe("the place of a cover", () => {
  const BOATS = rows("B1 | Boat name | Text | Yes | ");
  const EACH = "Cover is arranged boat by boat.";
  const onCovers = (name: string, text: string, controlType = "YesNo", fields: object = {}) => ({ ...q(name, text, controlType, fields), page: "PageCovers" });
  const boats = addTable("PageKennel", "Boats", [], { text: "Boats", columns: [item("BoatName", { text: "Boat name", required: true })] });
  const doubtsOf = (questions: object[], items: ListedQuestion[], conditions: Reply["conditions"] = [], text = EACH) =>
    moveCovers(kennel({ operations: [boats] }, { operations: [addPage("PageCovers", "Covers"), ...questions], conditions }), read([BOATS, `${text} ${items.map(({ quote }) => `${quote}.`).join(" ")}\n`], [], items));
  const LEVEL = listed("We ask the hull cover level", "Hull cover level", { type: "dropdown" });
  const SUM = listed("We ask the hull sum insured", "Hull sum insured", { type: "money" });
  const level = onCovers("HullLevel", "Hull cover level", "DropDown", list("Basic", "Full"));
  const sum = onCovers("HullSI", "Hull sum insured", "Money");

  it("gives one doubt for each item amount on a page that no cover takes with it", () => {
    for (const [questions, items, conditions] of [
      [[level, sum], [LEVEL, SUM], [when("HullLevel", ["Full"], "HullSI")]],
      [[sum], [SUM], []],
    ] as const) {
      const { moves, doubts } = doubtsOf([...questions], [...items], [...conditions]);
      expect(moves).toEqual([]);
      expect(doubts).toMatchObject([{ name: "HullSI", isGeneral: true, isAmount: true, tableText: "Boats", why: "not-clear" }]);
    }
  });

  it("gives none for an amount in the group of a cover, for a limit, or for one that the text gives to the policy", () => {
    const HULL = listed("We ask if hull cover is required", "Hull cover required?", { type: "yes/no" });
    expect(doubtsOf([onCovers("HullYN", "Hull cover required?"), sum], [HULL, SUM], [when("HullYN", ["Yes"], "HullSI")]).doubts).toEqual([]);
    expect(doubtsOf([onCovers("L", "Limit of indemnity", "Money")], [listed("We ask the limit of indemnity", "Limit of indemnity", { type: "money" })]).doubts).toEqual([]);
    expect(doubtsOf([sum], [SUM], [], `${EACH} The hull sum insured is for the whole policy.`).doubts).toEqual([]);
    expect(doubtsOf([sum], [SUM], [], "We cover boats.").doubts).toEqual([]);
  });

  it("gives a doubt for a question that can be no cover, when an item amount depends on it", () => {
    const text = "Has the client agreed that hull cover was declined before?";
    const { moves, doubts } = doubtsOf([onCovers("PastYN", text), sum], [listed("Has the client agreed that hull cover was declined before", text, { type: "yes/no" }), SUM], [when("PastYN", ["Yes"], "HullSI")]);
    expect([moves, doubts]).toMatchObject([[], [{ name: "PastYN", dependents: ["Hull sum insured"], hasAmount: true, why: "not-clear" }]]);
  });

  it("gives a doubt for a cover of a table of the specification, when only a general sentence is about it", () => {
    const checklist = checklistOf(BOATS, `${EACH}\n\n${rows("C1 | Hull cover required? | Yes/No | Yes | ")}`);
    const build = kennel({ operations: [boats] }, { operations: [addPage("PageCovers", "Covers"), onCovers("HullYN", "Hull cover required?")] });
    expect(moveCovers(build, checklist)).toMatchObject({ moves: [], doubts: [{ name: "HullYN", isGeneral: true, why: "not-clear" }] });
  });

  it("gives a doubt for each question that its row asks for each item, also when it is no cover, or when there is no table", () => {
    const place = (row: string, question: object, first: object = boats) => moveCovers(kennel({ operations: [first] }, { operations: [addPage("PageCovers", "Covers"), question] }), checklistOf(BOATS, rows(row)));
    expect(place("C1 | Mooring name | Text | Yes | Applies per boat", onCovers("Mooring", "Mooring name", "Text"))).toMatchObject({ moves: [], doubts: [{ name: "Mooring", tableText: "Boats", why: "not-clear" }] });
    expect(place("C1 | Is it afloat? | Yes/No | Yes | Applies per vessel", onCovers("AfloatYN", "Is it afloat?"))).toMatchObject({ doubts: [{ name: "AfloatYN", tableText: null, why: "which-table" }] });
    expect(place("C1 | Hull cover required? | Yes/No | Yes | Applies per boat", onCovers("HullYN", "Hull cover required?"), q("BoatName", "Boat name"))).toMatchObject({ doubts: [{ name: "HullYN", why: "which-table" }] });
  });
});
