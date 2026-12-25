import { describe, expect, it } from "vitest";
import { addTable, item } from "../../../test/spec-build";
import { checklistOf, correction, fieldOf, kennel, list, q, rows, sectionsOf, version } from "../../../test/spec-kennel";
import type { Question } from "../question-set/types";
import { handOver } from "./hand-over";
import type { SpecBuild } from "./spec-build";
import type { Checklist } from "./spec-checklist";
import { compareBuild, unlistedAnswers, type SectionComparison } from "./spec-compare";
import { parseCorrectionReply } from "./spec-correct";
import { addOptions, correctionInputOf, openFaults, recordCorrection, startCorrections, type CorrectionState } from "./spec-correct-loop";
import { SPEC_REASON, specResult } from "./spec-result";
import { withAccepted, type Suggestion } from "./spec-suggest";

// A list with no options (slice 11). SchemeServe refuses each answer to it, so a person cannot complete a case. It is always
// a fault, and it blocks the import while it stays. All values are synthetic.

const TERM = rows("K1 | Boarding term | Dropdown | Yes | 12 months as standard");
const TERM_ID = "no-options:Term";
const termBuild = (controlType = "DropDown", fields: object = {}) => kennel({ operations: [q("Term", "Boarding term", controlType, fields)] });
const first = (checklist: Checklist, build: SpecBuild): SectionComparison => compareBuild(checklist, build)[0]!;
const emptyLists = (body: string, build: SpecBuild) => first(checklistOf(body), build).faults.filter(({ kind }) => kind === "no-options");

function answer(state: CorrectionState, fields: object): CorrectionState {
  const parsed = parseCorrectionReply(correction(fields));
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
  return recordCorrection(state, { reply: parsed.reply }, 1);
}

describe("the compare", () => {
  it.each(["DropDown", "Radio"])("gives a fault and no doubt for a %s with no options, when the specification has no list", (controlType) => {
    const { faults, notChecked } = first(checklistOf(TERM), termBuild(controlType));
    expect(faults).toEqual([{ kind: "no-options", itemId: "section-1/item:1", name: "Term", text: "Boarding term", given: null }]);
    expect(notChecked).toEqual([]);
  });

  it("gives one fault when the specification has a list", () => {
    expect(first(checklistOf(rows("K1 | Boarding term | Dropdown | Yes | Short, long, open")), termBuild())).toMatchObject({ faults: [{ kind: "no-options" }], notChecked: [] });
  });

  it("counts a list with only a prompt as empty, also in a column", () => {
    expect(emptyLists(TERM, termBuild("DropDown", list("- Select -")))).toHaveLength(1);
    const dogs = addTable("PageKennel", "Dogs", [], { text: "Dogs", columns: [item("Name", { text: "Dog name" }), item("Term", { text: "Boarding term", controlType: "DropDown", ...list("Please choose") })] });
    expect(emptyLists(rows("K1 | Dog name | Text | Yes | ", "K2 | Boarding term | Dropdown | Yes | 12 months as standard"), kennel({ operations: [dogs] }))).toMatchObject([{ name: "Dogs_Term", itemId: "section-1/item:2" }]);
  });

  it("gives no such fault for a list with an option, a lookup, or another type", () => {
    const build = termBuild();
    fieldOf(build, "Term")!.fileLookup = "Terms";
    expect(emptyLists(TERM, build)).toEqual([]);
    expect(emptyLists(TERM, termBuild("DropDown", list("12 months")))).toEqual([]);
    expect(emptyLists(TERM, termBuild("Text"))).toEqual([]);
  });

  it("gives the fault for a question that is on no row of the checklist", () => {
    const build = kennel({ operations: [q("Name", "Kennel name"), q("Term", "Boarding term", "DropDown")] });
    expect(emptyLists(rows("K1 | Kennel name | Text | Yes | "), build)).toEqual([{ kind: "no-options", itemId: null, name: "Term", text: "Boarding term", given: null }]);
  });

  it("gives the fault in a section that code did not read", () => {
    const { state, faults } = first(checklistOf("Ask for the boarding term. It is 12 months as standard.\n"), termBuild());
    expect(state).toBe("not-read");
    expect(faults).toMatchObject([{ kind: "no-options", itemId: null, name: "Term" }]);
  });

  it("gives the fault for a question with a doubt about its text, with the row of the specification", () => {
    const build = kennel({ operations: [q("Term", "Term of the boarding", "DropDown")] });
    expect(emptyLists(TERM, build)).toMatchObject([{ itemId: "section-1/item:1", name: "Term" }]);
  });
});

describe("the correction", () => {
  const sections = sectionsOf(TERM);
  const start = () => startCorrections(termBuild(), checklistOf(TERM));

  it("sends the fault with the words of the specification", () => {
    const { faults, questions } = correctionInputOf(start(), sections)!;
    expect(faults).toEqual([{ id: TERM_ID, question: "Term", text: expect.stringMatching(/no options.*12 months as standard/) }]);
    expect(faults[0]!.text).toContain(' Use only answers that the section gives. An answer in a note counts, also when it is the only one: the note "London by default" gives the answer "London". When the section gives no answer, give a reason and do not make one up.');
    expect(questions).toMatchObject([{ name: "Term", type: "DropDown", options: [] }]);
  });

  it("uses the options of the reply, and keeps the type", () => {
    const state = answer(start(), { questions: [version("Term", "Boarding term", "Radio", "12 months")] });
    expect(fieldOf(state.build, "Term")).toMatchObject({ controlType: "DropDown", options: [{ key: "12 months", value: "12 months" }] });
    expect(state.corrected.map(({ id }) => id)).toEqual([TERM_ID]);
    expect(openFaults(state)).toEqual([]);
    expect(state.next).toBeNull();
  });

  it("keeps the fault with the reason of the model, and never adds an option itself", () => {
    const state = answer(start(), { reasons: [{ fault: TERM_ID, reason: "The section gives no answers." }] });
    expect(state.next).toBeNull();
    expect(fieldOf(state.build, "Term")!.options).toEqual([]);
    expect(openFaults(state)).toMatchObject([{ id: TERM_ID, text: expect.stringContaining("has no options. Add them."), reason: "The section gives no answers.", cause: null }]);
  });

  it("does not take a list with only a prompt as a correction", () => {
    const state = answer(start(), { questions: [version("Term", "Boarding term", "DropDown", "- Select -")] });
    expect(state.problems).toMatchObject([{ notKept: { kind: "corrects-nothing" } }]);
    expect(openFaults(state)).toHaveLength(1);
  });

  it("corrects a question that is on no row", () => {
    const body = "Ask for the boarding term. It is 12 months as standard.\n";
    const state = answer(startCorrections(termBuild(), checklistOf(body)), { questions: [version("Term", "Boarding term", "DropDown", "12 months")] });
    expect(state.corrected.map(({ id }) => id)).toEqual([TERM_ID]);
  });
});

// SchemeServe takes the answers of a TermChoice from its terms, and no operation of a build can set them.
describe("a TermChoice", () => {
  const sections = sectionsOf(TERM);
  const start = () => startCorrections(termBuild("TermChoice"), checklistOf(TERM));

  it("is a list with no options when it has no terms", () => {
    expect(emptyLists(TERM, termBuild("TermChoice"))).toEqual([{ kind: "no-options", itemId: "section-1/item:1", name: "Term", text: "Boarding term", given: null }]);
    const build = termBuild("TermChoice");
    (fieldOf(build, "Term") as Question).terms = ["1-Year"];
    expect(emptyLists(TERM, build)).toEqual([]);
  });

  it("gives the model the type that can hold the answers", () => {
    expect(correctionInputOf(start(), sections)!.faults).toEqual([{ id: TERM_ID, question: "Term", text: expect.stringMatching(/12 months as standard.*Give the type DropDown/) }]);
    expect(correctionInputOf(startCorrections(termBuild(), checklistOf(TERM)), sections)!.faults[0]!.text).not.toContain("Give the type DropDown");
  });

  it.each([["DropDown", "DropDown"], ["Radio", "Radio"], ["TermChoice", "DropDown"], ["Text", "DropDown"]])("becomes a list with the options of the reply, when the reply has the type %s", (given, controlType) => {
    const state = answer(start(), { questions: [version("Term", "Boarding term", given, "12 months")] });
    expect(fieldOf(state.build, "Term")).toMatchObject({ controlType, required: true, options: [{ key: "12 months", value: "12 months" }] });
    expect(state.corrected.map(({ id }) => id)).toEqual([TERM_ID]);
    expect(openFaults(state)).toEqual([]);
  });

  it("becomes a DropDown with the options of the person", () => {
    const added = addOptions(start(), "Term", ["12 months"]);
    if ("notKept" in added) throw new Error(JSON.stringify(added.notKept));
    expect(fieldOf(added.state.build, "Term")).toMatchObject({ controlType: "DropDown", options: [{ value: "12 months" }] });
    expect(openFaults(added.state)).toEqual([]);
  });

  it("blocks the import while it has no answers", () => {
    const { importState } = specResult({ sections, plan: { pages: [{ title: "Kennel", sectionIds: ["section-1"] }], notUsed: [] }, build: termBuild("TermChoice"), leftOut: {} });
    expect(importState.canImport).toBe(false);
  });
});

describe("the import", () => {
  const resultOf = (build: SpecBuild) => specResult({ sections: sectionsOf(TERM), plan: { pages: [{ title: "Kennel", sectionIds: ["section-1"] }], notUsed: [] }, build, leftOut: {} });

  it("is blocked, with the text of each question, and so is the download", () => {
    const result = resultOf(termBuild());
    expect(result.importState).toEqual({ canImport: false, reasons: [{ from: "check", text: SPEC_REASON.emptyLists(["Boarding term"], false) }] });
    expect(SPEC_REASON.emptyLists(["Boarding term"], false)).toContain('"Boarding term"');
    expect(handOver({ result, stopped: false, schemeName: "Kennels", fileKind: "specification" })).toMatchObject({ canGo: false, reasons: [SPEC_REASON.emptyLists(["Boarding term"], false)] });
  });

  it("names the list of the faults only when the view shows it", () => {
    expect(SPEC_REASON.emptyLists(["Boarding term"], true)).toContain('Add the options under "Faults that stay".');
    expect(SPEC_REASON.emptyLists(["Boarding term"], false)).toContain("Go on with the build first.");
    expect(SPEC_REASON.emptyLists(["Boarding term"], false)).not.toContain("Faults that stay");
  });

  it("is not blocked when the list has an option", () => {
    expect(resultOf(termBuild("DropDown", list("12 months"))).importState.canImport).toBe(true);
  });
});

describe("unlistedAnswers", () => {
  const item = (row: string) => checklistOf(rows(row)).sections[0]!.items[0];
  it.each<[string, string[], string[]]>([
    ["K1 | Boarding term | Dropdown | Yes | 12 months as standard", ["6 months", "12 months", "months"], ["6 months", "months"]],
    ["K1 | Boarding term | Dropdown | Yes | Do not offer monthly", ["Monthly"], ["Monthly"]],
    ["K1 | Boarding term | Dropdown | Yes | Weekly is not standard", ["Weekly"], ["Weekly"]],
    ["K1 | City | Dropdown | Yes | London by default", ["London"], []],
    ["K1 | Boarding term | Dropdown | Yes | Short, long, open", ["Short", "Open", "Weekly"], ["Weekly"]],
    ["K1 | Food | Dropdown | Yes | Meat, fish and eggs, other", ["Meat, fish and eggs", "Other", "No meat, no fish and eggs"], ["No meat, no fish and eggs"]],
    ["K1 | Is there a vet | Yes/No | Yes | ", ["Yes", "No"], []],
    ["K1 | Boarding term | Dropdown | Yes | ", ["Weekly"], ["Weekly"]],
  ])("gives what the row %j does not give of %j", (row, answers, unlisted) => {
    expect(unlistedAnswers(answers, item(row))).toEqual(unlisted);
  });

  it("gives each answer when no row matches", () => {
    expect(unlistedAnswers(["Weekly"], undefined)).toEqual(["Weekly"]);
  });
});

it.each([[[]], [["- Select -"]]])("does not add an accepted suggestion that is a list with the options %j", (options) => {
  const { set } = kennel({ operations: [q("Name", "Kennel name")] });
  const suggestion: Suggestion = { id: ":term", sectionId: "section-1", quote: "Refer long terms", mark: { start: 0, end: 16 }, whole: { text: "Refer long terms", mark: { start: 0, end: 16 } }, text: "Boarding term", table: null, type: "DropDown", options, page: "PageKennel", reason: "The rule needs it.", at: 0, near: [] };
  const result = withAccepted(set, [suggestion]);
  expect(result.set).toBe(set);
  expect(result.notAdded).toEqual([{ id: ":term", why: "options" }]);
});
