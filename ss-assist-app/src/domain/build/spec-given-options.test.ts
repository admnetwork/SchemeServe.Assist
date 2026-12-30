import { describe, expect, it } from "vitest";
import { addTable, item } from "../../../test/spec-build";
import { checklistOf, correction, fieldOf, kennel, list, q, rows, version, when } from "../../../test/spec-kennel";
import { parseSectionReply, recordSection } from "./spec-build";
import { emptyListsOf } from "./spec-compare";
import { parseCorrectionReply } from "./spec-correct";
import { addOptions, canCorrect, openFaults, recordCorrection, startCorrections, type CorrectionState } from "./spec-correct-loop";
import { readOptions } from "./spec-given-options";

// The options that the person gives to a list with no options (slice 11). All values are synthetic.

const TERM = rows("K1 | Boarding term | Dropdown | Yes | 12 months as standard");
const TERM_ID = "no-options:Term";
const term = () => q("Term", "Boarding term", "DropDown");
const options = (...values: string[]) => values.map((value) => ({ key: value, value }));

function answer(state: CorrectionState, fields: object): CorrectionState {
  const parsed = parseCorrectionReply(correction(fields));
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
  return recordCorrection(state, { reply: parsed.reply }, 1);
}
function add(state: CorrectionState, name: string, ...values: string[]): CorrectionState {
  const added = addOptions(state, name, values);
  if ("notKept" in added) throw new Error(JSON.stringify(added.notKept));
  return added.state;
}
const withReason = (state: CorrectionState) => answer(state, { reasons: [{ fault: TERM_ID, reason: "The section gives no answers." }] });

describe("readOptions", () => {
  it("gives one option for each line, with no empty line and no space at the ends", () => {
    expect(readOptions("  6 months \r\n\n12 months\n   \n")).toEqual({ ok: true, options: ["6 months", "12 months"] });
  });

  it.each([
    ["", { kind: "empty" }],
    [" \n \n", { kind: "empty" }],
    ["6 months\n12 months\n6  MONTHS", { kind: "repeated", option: "6  MONTHS" }],
    ["- Select -\n6 months", { kind: "prompt", option: "- Select -" }],
    [`6 months\n${"a".repeat(201)}`, { kind: "long", option: "a".repeat(201) }],
  ])("refuses %j", (text, problem) => {
    expect(readOptions(text)).toEqual({ ok: false, problem });
  });
});

describe("addOptions", () => {
  it("adds the options to the question, and the fault goes away with no call", () => {
    const old = withReason(startCorrections(kennel({ operations: [term()] }), checklistOf(TERM)));
    const state = add(old, "Term", "6 months", "12 months");
    expect(fieldOf(state.build, "Term")).toMatchObject({ controlType: "DropDown", text: "Boarding term", required: true, options: options("6 months", "12 months") });
    expect(openFaults(state)).toEqual([]);
    expect(emptyListsOf(state.build)).toEqual([]);
    expect(state.calls).toEqual(old.calls);
    expect(state.next).toBeNull();
    expect(state.given).toEqual([{ sectionId: "section-1", name: "Term", options: ["6 months", "12 months"] }]);
    // The list of the changes of Assist does not have it.
    expect(state.changes).toEqual([]);
    expect(fieldOf(old.build, "Term")!.options).toEqual([]);
  });

  it("adds the options to a column", () => {
    const dogs = addTable("PageKennel", "Dogs", [], { text: "Dogs", columns: [item("Name", { text: "Dog name" }), item("Term", { text: "Boarding term", controlType: "DropDown", ...list("Please choose") })] });
    const state = add(startCorrections(kennel({ operations: [dogs] }), checklistOf(rows("K1 | Dog name | Text | Yes | ", "K2 | Boarding term | Dropdown | Yes | 12 months as standard"))), "Dogs_Term", "12 months");
    expect(fieldOf(state.build, "Dogs_Term")!.options).toEqual(options("12 months"));
    expect(openFaults(state)).toEqual([]);
  });

  it("adds the options to a question that is on no row", () => {
    const state = add(startCorrections(kennel({ operations: [term()] }), checklistOf("Ask for the boarding term.\n")), "Term", "12 months");
    expect(fieldOf(state.build, "Term")!.options).toEqual(options("12 months"));
  });

  it("goes on with the next section when the correction stopped before its end", () => {
    const start = startCorrections(kennel({ operations: [term()] }, { operations: [q("Fax", "Fax line")] }), checklistOf(TERM, rows("K2 | Vet | Text | Yes | ")));
    expect(start.next?.sectionId).toBe("section-1");
    expect(add(start, "Term", "12 months").next).toEqual({ round: 1, sectionId: "section-2" });
  });

  it("builds a condition that waits for one of the options", () => {
    const body = rows("K1 | Boarding term | Dropdown | Yes | 12 months as standard", "K2 | Vet | Text | Conditional | Required where boarding term is long");
    const start = startCorrections(kennel({ operations: [term(), q("Vet", "Vet")], conditions: [when("Term", ["Long"], "Vet")] }), checklistOf(body));
    expect(openFaults(start).map(({ id }) => id)).toContain("condition:section-1/item:2");
    expect(openFaults(add(start, "Term", "Short", "Long"))).toEqual([]);
  });

  it("changes nothing for a list that has options", () => {
    const start = startCorrections(kennel({ operations: [q("Term", "Boarding term", "DropDown", list("12 months"))] }), checklistOf(TERM));
    expect(add(start, "Term", "6 months")).toBe(start);
  });
});

describe("another section that adds an option to a list of the person", () => {
  const option = (value: string, formName = "Term") => ({ op: "add-option", formName, option: { key: value, value } });
  function run(...operations: object[]) {
    const { build } = add(startCorrections(kennel({ operations: [term()] }, { operations: [], notBuilt: "Not now." }), checklistOf(TERM, rows("K2 | Vet | Text | Yes | "))), "Term", "6 months", "12 months");
    const parsed = parseSectionReply({ operations, conditions: [], notBuilt: null });
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
    const next = recordSection(build, "section-2", { reply: parsed.reply }, { given: new Set(["Term"]) });
    expect(fieldOf(next, "Term")!.options).toEqual(options("6 months", "12 months"));
    return next.pages[0]!.sections[1]!;
  }
  const refused = [{ question: "Boarding term", option: "Invented" }];

  it("does not get it, and its state has the option", () => {
    expect(run(q("Vet", "Vet"), option("Invented"))).toMatchObject({ state: "built", items: [{ kind: "question", formName: "Vet" }], refused });
  });

  it("is not built when it gives nothing else", () => {
    expect(run(option("Invented"))).toMatchObject({ state: "not-built", reason: expect.stringContaining("options you gave"), refused });
  });

  it("keeps the place of a change that fails", () => {
    expect(run(option("Invented"), option("Weekly", "None"))).toMatchObject({ state: "failed", failure: { kind: "not-applied", operations: [{ index: 1 }] } });
  });

  it("keeps the record when a correction changes the section", () => {
    const checklist = checklistOf(TERM, rows("K2 | Vet | Text | Yes | "));
    const start = add(startCorrections(kennel({ operations: [term()] }, { operations: [], notBuilt: "Not now." }), checklist), "Term", "Weekly");
    const parsed = parseSectionReply({ operations: [q("Vet", "Name of the vet"), option("Invented"), q("Fax", "Fax line")], conditions: [], notBuilt: null });
    if (!parsed.ok) throw new Error("The reply is wrong.");
    let state = startCorrections(recordSection(start.build, "section-2", { reply: parsed.reply }, { given: new Set(["Term"]) }), checklist, start);
    expect(state.next?.sectionId).toBe("section-2");
    state = answer(state, { remove: ["Fax"] });
    expect(fieldOf(state.build, "Fax")).toBeUndefined();
    expect(state.build.pages[0]!.sections[1]).toMatchObject({ refused });
  });
});

describe("the options of the person stay", () => {
  const LISTED = rows("K1 | Boarding term | Dropdown | Yes | Short, long, open", "K2 | Vet | Text | Yes | ");

  it("in another correction, also when the specification has other answers, and the fault says why", () => {
    const checklist = checklistOf(LISTED);
    let state = add(startCorrections(kennel({ operations: [term()] }), checklist), "Term", "Short", "Long", "Weekly");
    const id = "options:section-1/item:1";
    expect(openFaults(state).find((fault) => fault.id === id)).toMatchObject({ reason: null, cause: "given" });
    state = startCorrections(state.build, checklist, state);
    // The fault of the missing question still goes to the model.
    expect(state.next).not.toBeNull();
    state = answer(state, { questions: [version("Term", "Boarding term", "DropDown", "Short", "Long", "Open")], reasons: [{ fault: "missing:section-1/item:2", reason: "It is on the case." }] });
    expect(fieldOf(state.build, "Term")!.options).toEqual(options("Short", "Long", "Weekly"));
    expect(state.given).toHaveLength(1);
    expect(canCorrect(state)).toBe(false);
  });

  it.each([
    ["the type is wrong", rows("K1 | Boarding term | Number | Yes | "), { questions: [version("Term", "Boarding term", "Number")] }],
    ["the specification does not ask the question", rows("K1 | Vet | Text | Yes | "), { remove: ["Term"] }],
  ])("when %s", (_, body, reply) => {
    const checklist = checklistOf(body);
    const operations = [term(), q("Fax", "Fax line")];
    let state = add(startCorrections(kennel({ operations }), checklist), "Term", "Weekly");
    state = answer(startCorrections(state.build, checklist, state), reply);
    expect(fieldOf(state.build, "Term")).toMatchObject({ controlType: "DropDown", options: options("Weekly") });
  });

  it("when another section runs again", () => {
    const checklist = checklistOf(TERM, rows("K2 | Vet | Text | Yes | "));
    const build = kennel({ operations: [term()] }, { operations: [], notBuilt: "Not now." });
    const state = add(withReason(startCorrections(build, checklist)), "Term", "Weekly");
    const parsed = parseSectionReply({ operations: [q("Vet", "Vet")], conditions: [], notBuilt: null });
    if (!parsed.ok) throw new Error("The reply is wrong.");
    const next = startCorrections(recordSection(state.build, "section-2", { reply: parsed.reply }), checklist, state);
    expect(fieldOf(next.build, "Term")!.options).toEqual(options("Weekly"));
    expect(next.given).toEqual(state.given);
    // A built section keeps its result, so its own reply cannot take the options away.
    const other = parseSectionReply({ operations: [q("Term2", "Term")], conditions: [], notBuilt: null });
    if (!other.ok) throw new Error("The reply is wrong.");
    expect(recordSection(next.build, "section-1", { reply: other.reply })).toBe(next.build);
  });
});
