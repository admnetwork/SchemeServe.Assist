import { describe, expect, it } from "vitest";
import { addPage, addQuestion, addTable, item } from "../../../test/spec-build";
import { newSchemeSet } from "./new-scheme-set";
import { parseSectionReply, recordSection, startBuild, type SpecBuild } from "./spec-build";
import { specChecklist, type Checklist } from "./spec-checklist";
import { compareBuild, type Fault, type SectionComparison } from "./spec-compare";
import { setRequired } from "./spec-required";
import { specSections } from "./spec-sections";

// A fault goes to a model, which then changes the question. So a fault must be certain, and each doubt must reach the person
// (slice 11 Task 33, the review of the checklist). All values are synthetic.

type Condition = { show: string[]; question: string; test: string; answers: string[] };
type Reply = { operations?: object[]; conditions?: Condition[]; notBuilt?: string | null };

const tableOf = (heads: string, ...rows: string[]) => `| ${heads} |\n|${heads.split("|").map(() => " --- |").join("")}\n${rows.map((row) => `| ${row} |`).join("\n")}\n`;
const list = (...rows: string[]) => tableOf("Ref | Question | Answer type | Required | Notes", ...rows);
const q = (name: string, text: string, controlType = "Text", fields: object = {}) => addQuestion("P", name, { text, controlType, required: true, ...fields });
const options = (...values: string[]) => ({ options: values.map((value) => ({ key: value, value })) });
const col = (name: string, text: string, controlType = "Text", fields: object = {}) => item(name, { text, controlType, required: false, ...fields });
const rowsOf = (name: string, type: string, text: string, ...columns: object[]) => addTable("P", name, [], { controlType: type, text, columns });
const when = (question: string, answers: string[], ...show: string[]): Condition => ({ show, question, test: "is", answers });

type Section = { title?: string; body: string; reply?: Reply };
function make(sections: Section[]): { checklist: Checklist; build: SpecBuild } {
  const checklist = specChecklist(specSections(sections.map(({ title = "Part", body }, index) => `## ${index + 1}. ${title}\n\n${body}\n`).join("\n")));
  const ids = sections.map((_, index) => `section-${index + 1}`);
  const build = sections.reduce<SpecBuild>((so, { reply = {} }, index) => {
    const parsed = parseSectionReply({ conditions: [], notBuilt: null, ...reply, operations: [...(index === 0 ? [addPage("P", "Part")] : []), ...(reply.operations ?? [])] });
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
    const next = recordSection(so, ids[index]!, { reply: parsed.reply });
    const state = next.pages[0]!.sections[index]!;
    if (state.state === "failed") throw new Error(JSON.stringify(state));
    return next;
  }, startBuild(newSchemeSet(), [{ title: "Part", sectionIds: ids }]));
  return { checklist, build };
}
const compare = (...sections: Section[]): SectionComparison[] => {
  const { checklist, build } = make(sections);
  const all = compareBuild(checklist, build);
  // No note reaches the person without its words.
  for (const { notChecked } of all) for (const { text } of notChecked) expect(text.trim()).not.toBe("");
  return all;
};
const one = (body: string, reply: Reply, title?: string) => compare({ body, reply, title })[0]!;
const after = (body: string, reply: Reply, title?: string) => {
  const { checklist, build } = make([{ body, reply, title }]);
  const result = setRequired(build, checklist);
  const questions = result.build.set.questionPages.flatMap((page) => page.questions);
  const flags = Object.fromEntries(questions.flatMap((question) => [[question.formName, question.required], ...question.columns.map((column) => [`${question.formName}_${column.formName}`, column.required])]));
  return { ...result, flags: flags as Record<string, boolean> };
};
const kinds = (faults: readonly Fault[]) => faults.map(({ kind }) => kind);
const notes = ({ notChecked }: SectionComparison) => notChecked.map(({ what, text }) => [what, text]);
const YES = "YesNo";

describe("a condition outside the required column", () => {
  const operations = [q("Pets", "Any pets kept?", YES), q("PetNames", "Names", "Text", { required: false })];

  it("is a condition when code can read it", () => {
    for (const note of ["Only asked where H1 is Yes", "Shown if Any pets kept? = Yes"]) {
      const body = list("H1 | Any pets kept? | Yes/No | Yes | ", `H2 | Names | Text | Yes | ${note}`);
      expect(one(body, { operations }).faults).toMatchObject([{ kind: "condition", why: "none", asked: note }]);
      expect(after(body, { operations })).toMatchObject({ flags: { PetNames: false }, changes: [], kept: [{ name: "PetNames", reason: "no-condition" }] });
    }
  });

  it.each([["If so, which species?", ""], ["Species", "Ask when the owner has a licence"], ["Species", "Follow-up to H1"], ["Species", "If applicable"]])("is a doubt in other words, and the question does not become required: %s / %s", (text, note) => {
    const body = list("H1 | Any pets kept? | Yes/No | Yes | ", `H2 | ${text} | Text | Yes | ${note}`);
    const reply = { operations: [operations[0]!, q("PetNames", text, "Text", { required: false })] };
    const found = one(body, reply);
    expect(found.faults).toEqual([]);
    expect(notes(found).filter(([what]) => what === "condition")).toHaveLength(1);
    expect(after(body, reply)).toMatchObject({ flags: { PetNames: false }, changes: [] });
  });

  // The own text of a question is not a condition of its row. The condition cell and the required cell decide.
  describe("a question whose own text starts with a condition", () => {
    const text = "If the kennel is let, who is the tenant?";
    const table = (condition: boolean, required: string, own = text) => `| Question | Answer type | Required |${condition ? " Condition |" : ""}\n| --- | --- | --- |${condition ? " --- |" : ""}\n| Is the kennel let? | Yes/No | Yes |${condition ? " |" : ""}\n| ${own} | Text | ${required} |${condition ? " |" : ""}\n`;
    const reply = (required: boolean, own = text) => ({ operations: [q("LetYN", "Is the kennel let?", YES), q("Tenant", own, "Text", { required })] });

    it.each([[true, true], [true, false], [false, true], [false, false]])("keeps the setting of the required cell, with a condition column (%s) and with required in the reply (%s)", (hasColumn, required) => {
      expect(after(table(hasColumn, "Yes"), reply(required)).flags).toMatchObject({ Tenant: true });
      expect(after(table(hasColumn, "No"), reply(required)).flags).toMatchObject({ Tenant: false });
      expect(one(table(hasColumn, "Yes"), reply(true)).faults).toEqual([]);
    });

    it("has no line when the condition cell is there, and one line when there is no such cell", () => {
      const lines = (hasColumn: boolean) => notes(one(table(hasColumn, "Yes"), reply(true))).filter(([what]) => what === "condition");
      expect(lines(true)).toEqual([]);
      expect(lines(false)).toEqual([["condition", "If the kennel is let"]]);
    });

    it("still reads a condition in its own cell, and the start of a question that is marked as conditional", () => {
      const own = table(true, "Yes").replace(`${text} | Text | Yes | |`, `${text} | Text | Yes | Is the kennel let? is Yes |`);
      expect(own).toContain("is Yes |");
      expect(one(own, reply(false)).faults).toMatchObject([{ kind: "condition", why: "none" }]);
      expect(specChecklist(specSections(`## 1. Part\n\n${table(true, "Conditional")}`)).sections[0]!.items[1]).toMatchObject({ required: "conditional", condition: "If the kennel is let" });
    });
  });

  it("does not hold a question back for a note about something else", () => {
    const body = list("H1 | Any pets kept? | Yes/No | Yes | If yes, ask for the chip", "H2 | Cover level | Text | Yes | Only offered where the owner is resident", "H3 | Colour | Text | Yes | Required for rating");
    const reply = { operations: [q("Pets", "Any pets kept?", YES, { required: false }), q("Level", "Cover level", "Text", { required: false }), q("Colour", "Colour", "Text", { required: false })] };
    expect(after(body, reply).flags).toMatchObject({ Pets: true, Level: true, Colour: true });
    expect(notes(one(body, reply))).toContainEqual(["condition", "Only offered where the owner is resident"]);
  });
});

describe("a condition that the build has and the row does not give", () => {
  const operations = [q("Pets", "Any pets kept?", YES), q("PetNames", "Names")];
  const conditions = [when("Pets", ["Yes"], "PetNames")];
  const first = (note: string) => list(`H1 | Any pets kept? | Yes/No | Yes | ${note}`, "H2 | Names | Text | Yes | ");

  it.each([["Yes leads to H2", undefined], ["", "Pets (only where kept)"], ["", undefined]])("is a doubt, never a fault: note %j, title %j", (note, title) => {
    const found = one(first(note), { operations, conditions }, title);
    expect(found.faults).toEqual([]);
    expect(found.notChecked).toContainEqual(expect.objectContaining({ name: "PetNames", what: "condition", text: expect.stringContaining(note) }));
  });

  it("is a doubt when an earlier section gives it", () => {
    const [, found] = compare({ body: "Part 2 is for owners with pets only.", reply: { operations: [operations[0]!] } }, { body: list("H2 | Names | Text | Yes | "), reply: { operations: [operations[1]!], conditions } });
    expect(found).toMatchObject({ faults: [], notChecked: [{ what: "condition" }] });
  });
});

describe("a column in a table with a condition", () => {
  const body = list("H1 | Any pets kept? | Yes/No | Yes | ", "H2 | Pet name | Text | Yes | ", "H3 | Chip number | Text | Conditional | Required for dogs");
  const reply = { operations: [q("Pets", "Any pets kept?", YES), rowsOf("Animals", "MultiPage", "Animals", col("Name", "Pet name"), col("Chip", "Chip number"))], conditions: [when("Pets", ["Yes"], "Animals")] };

  it("does not have the condition of the table as its own", () => {
    expect(after(body, reply)).toMatchObject({ flags: { Animals_Chip: false }, kept: [{ name: "Animals_Chip", reason: "no-condition" }] });
    expect(one(body, reply).notChecked).toContainEqual(expect.objectContaining({ name: "Animals_Chip", what: "condition", text: "Required for dogs" }));
  });
});

describe("the types that the rules of SchemeServe ask for", () => {
  const typed = (text: string, type: string, controlType: string) => one(list(`H1 | ${text} | ${type} | Yes | `), { operations: [q("X", text, controlType)] });

  it.each([["Work email", "Text", "Client.Email"], ["Mobile", "Text", "Client.MobilePhone"], ["Postal address", "Text", "Client.Address"], ["Yearly wages", "Number", "Money"], ["Value of stock", "Number", "Money"]])("accepts %s as %s, built as %s", (text, type, controlType) => {
    expect(typed(text, type, controlType)).toMatchObject({ faults: [], notChecked: [] });
  });

  it.each([["Plot code", "Text", "TextArea"], ["Fleet", "Number", "Percentage"]])("does not judge %s as %s, built as %s", (text, type, controlType) => {
    expect(typed(text, type, controlType)).toMatchObject({ faults: [], notChecked: [{ what: "type" }] });
  });

  it("still finds a type that cannot hold the answer", () => {
    for (const [type, controlType] of [["Text", "YesNo"], ["Number", "Text"], ["Date", "Number"], ["Tick box", "Text"]] as const) expect(kinds(typed("Plot code", type, controlType).faults)).toEqual(["type"]);
  });

  it.each([["Checkbox", "Options"], ["Multi-select", "Options"], ["Select all that apply", "Options"]])("reads one CheckBox for each answer of %s", (type, heading) => {
    const body = tableOf(`Question | Type | ${heading} | Required`, `What do you sell? | ${type} | Cakes, Bread, Hot drinks | Yes`);
    const box = (name: string, text: string) => q(name, text, "CheckBox", { required: false });
    const all = one(body, { operations: [box("A", "Cakes"), box("B", "Do you sell bread?"), box("C", "Hot drinks")] });
    expect(all).toMatchObject({ faults: [], unsure: [] });
    expect(all.matches.map(({ name }) => name)).toEqual(["A", "B", "C"]);
    expect(one(body, { operations: [box("A", "Cakes"), box("B", "Do you sell bread?")] }).faults).toMatchObject([{ kind: "options", missing: ["Hot drinks"], added: [] }]);
    expect(kinds(one(body, { operations: [q("D", "What do you sell?", "DropDown", options("Cakes", "Bread", "Hot drinks"))] }).faults)).toEqual(["type"]);
  });

  it("accepts a yes or no list for a tick box in a TableControl only", () => {
    const body = list("H1 | Paid | Tick box | No | ");
    expect(one(body, { operations: [rowsOf("Bills", "TableControl", "Bills", col("Paid", "Paid", "YesNoDropDown"))] }).faults).toEqual([]);
    expect(kinds(one(body, { operations: [q("Paid", "Paid", "YesNoDropDown", { required: false })] }).faults)).toEqual(["type"]);
  });

  it("does not want a prompt as an option", () => {
    const body = tableOf("Question | Type | Options", "Size | Dropdown | Choose one, Small, Large");
    expect(one(body, { operations: [q("Size", "Size", "DropDown", options("Small", "Large"))] })).toMatchObject({ faults: [], notChecked: [] });
  });

  it("accepts a choice of yes or no as a yes or no question", () => {
    const body = tableOf("Question | Type | Options", "Open late? | Dropdown | Yes / No", "Seated? | Radio (Yes/No) | ", "Lit? | List: No, Yes | ");
    expect(one(body, { operations: [q("A", "Open late?", YES), q("B", "Seated?", "YesNoDropDown"), q("C", "Lit?", YES)] })).toMatchObject({ faults: [], notChecked: [] });
  });
});

describe("a list of answers", () => {
  const listed = (note: string, ...built: string[]) => one(list(`H1 | Trade | Dropdown | Yes | ${note}`), { operations: [q("T", "Trade", "DropDown", options(...built))] });
  const inColumn = (cell: string, ...built: string[]) => one(tableOf("Question | Type | Options", `Trade | Dropdown | ${cell}`), { operations: [q("T", "Trade", "DropDown", options(...built))] });

  it.each(["Main driver, ask early", "Standard trade codes, reviewed each spring", "Drives the price, sorted A to Z"])("does not come from prose: %s", (note) => {
    expect(listed(note, "Baker", "Butcher")).toMatchObject({ faults: [], notChecked: [{ what: "options", text: note }] });
  });

  it.each(["See annex 2, trade codes", "Refer to sheet B, column 3", "As per the trade list, 2024 edition"])("does not come from a pointer in the column: %s", (cell) => {
    expect(inColumn(cell, "Baker", "Butcher")).toMatchObject({ faults: [], notChecked: [{ what: "options", text: cell }] });
  });

  it("finds a missing answer of a note when the build has most of the others", () => {
    expect(listed("Baker, butcher, grocer", "Baker", "Butcher").faults).toMatchObject([{ kind: "options", missing: ["grocer"], added: [] }]);
  });

  it("does not judge an added answer when the list is open", () => {
    for (const open of ["Baker, butcher, etc.", "Baker, butcher and so on"]) {
      expect(inColumn(open, "Baker", "Butcher", "Grocer")).toMatchObject({ faults: [], notChecked: [{ what: "options" }] });
      expect(inColumn(open, "Baker", "Grocer").faults).toMatchObject([{ kind: "options", missing: ["butcher"], added: [] }]);
    }
  });

  it("does not split an answer that has a comma", () => {
    expect(inColumn("Meat, fish and eggs, Bakery, Dairy", "Meat, fish and eggs", "Bakery", "Dairy")).toMatchObject({ faults: [], notChecked: [] });
    expect(kinds(inColumn("Meat, fish and eggs, Bakery, Dairy", "Bakery", "Dairy").faults)).toEqual([]);
  });

  it.each([
    ["GBP 500, GBP 2,500", ["£500", "£2,500"]],
    ["£250k, £2m, £1.5 million", ["£250,000", "GBP 2,000,000", "£1,500,000"]],
    ["Gold, silver, not applicable", ["Gold", "Silver", "N/A"]],
    ["Gold; Silver; n/a", ["Gold", "Silver", "Not applicable"]],
  ])("reads the same value in other signs: %s", (cell, built) => {
    expect(inColumn(cell, ...built)).toMatchObject({ faults: [], notChecked: [] });
  });

  it("still separates two amounts", () => {
    expect(inColumn("£1m, £2m", "£1,000,000", "£3,000,000").faults).toMatchObject([{ kind: "options", missing: ["£2m"], added: ["£3,000,000"] }]);
  });
});

describe("a question that the reply leaves out", () => {
  const leave = (notBuilt: string, ref = "H2", text = "Floor area") => one(list("H1 | Shop name | Text | Yes | ", `${ref} | ${text} | Number | Yes | `), { operations: [q("Shop", "Shop name")], notBuilt });

  it.each([
    ["The limit on floor area over 200 is an underwriting rule."],
    ["H2: the decline over 200 cannot be built."],
    ["All questions are there, floor area too."],
    ["The condition of floor area is not built."],
    ["I added floor area, so nothing is left out."],
  ])("does not count when the sentence is about something else: %s", (notBuilt) => {
    expect(leave(notBuilt)).toMatchObject({ leftOut: [], faults: [{ kind: "missing", text: "Floor area", statement: notBuilt }] });
  });

  it.each([
    ["Floor area is omitted, because the surveyor gives it.", "H2"],
    ["I did not add the floor area.", "H2"],
    ["7.3.1 is skipped.", "7.3.1"],
    ["H1 to H4 are not built here.", "H3"],
    ["H1–H4 ask about the shop. SchemeServe knows them.", "H3"],
  ])("counts when the sentence says it: %s", (notBuilt, ref) => {
    expect(leave(notBuilt, ref)).toMatchObject({ leftOut: [{ text: "Floor area" }], faults: [] });
  });

  it("gives no statement when no sentence names the question", () => {
    expect(leave("The last question is known.").faults).toEqual([{ kind: "missing", itemId: "section-1/item:2", text: "Floor area" }]);
  });
});

describe("the place of a question", () => {
  it("names the other section when two sections ask the question and one built it", () => {
    const found = compare({ body: list("H1 | Shop name | Text | Yes | "), reply: { operations: [q("Shop", "Shop name")] } }, { body: list("J1 | Shop name | Text | Yes | ", "J2 | Till count | Number | Yes | "), reply: { operations: [q("Tills", "Till count", "Number")] } });
    expect(found[1]).toMatchObject({ faults: [], unsure: [{ why: "other-section", built: [{ name: "Shop" }] }] });
  });

  it("does not match a question of the policy with a column of a table about something else", () => {
    const body = list("H1 | Start year | Number | Yes | ", "H2 | Family helpers | Table | No | Name, role");
    const reply = { operations: [rowsOf("Staff", "MultiPage", "Other staff", col("Year", "Start year", "Number"), col("Name", "Name"), col("Role", "Role"))] };
    const found = one(body, reply);
    expect(found.matches).toEqual([]);
    expect(found.unsure).toMatchObject([{ item: { text: "Start year" }, built: [{ name: "Staff_Year" }] }]);
    expect(after(body, reply).changes).toEqual([]);
  });

  it("does not match it with a column of the table that the specification names", () => {
    const body = list("H1 | Start year | Number | Yes | ", "H2 | Family helpers | Table | No | Name, role");
    expect(one(body, { operations: [rowsOf("Staff", "TableControl", "Family helpers", col("Year", "Start year", "Number"), col("Name", "Name"))] }).matches.map(({ name }) => name)).toEqual(["Staff"]);
  });
});

describe("a condition that is not on an answer", () => {
  it.each(["Always asked", "Every case", "All", "All quotes", "Any time"])("does not limit the question: %s", (cell) => {
    const body = tableOf("Question | Type | Required | Show when", `Shop name | Text | Yes | ${cell}`);
    expect(one(body, { operations: [q("Shop", "Shop name")] })).toMatchObject({ faults: [], notChecked: [] });
  });

  it.each(["Renewals only", "New business and MTA", "Where relevant", "If held", "When known"])("is a doubt, and the question does not become optional: %s", (cell) => {
    const body = tableOf("Question | Type | Required | Show when", `Shop name | Text | Yes | ${cell}`);
    expect(one(body, { operations: [q("Shop", "Shop name")] })).toMatchObject({ faults: [], notChecked: [{ what: "condition", text: cell }] });
    expect(after(body, { operations: [q("Shop", "Shop name")] }).changes).toEqual([]);
  });

  it.each(["Yes, where relevant", "If available", "Required if held"])("in the required cell gives a doubt: %s", (cell) => {
    const body = tableOf("Question | Type | Required", `Shop name | Text | ${cell}`);
    expect(one(body, { operations: [q("Shop", "Shop name")] })).toMatchObject({ faults: [], notChecked: [{ what: "required", text: cell }] });
  });
});

describe("a question that the checklist does not have", () => {
  it("is not invented when the section has text that code did not read", () => {
    const body = `Find out who runs the shop and for how long.\n\n${list("H1 | Shop name | Text | Yes | ")}`;
    expect(one(body, { operations: [q("Shop", "Shop name"), q("Owner", "Name of the proprietor")] })).toMatchObject({ faults: [], unsure: [{ why: "unread-text", item: null, built: [{ name: "Owner" }] }] });
  });

  it("is not invented when it asks nothing", () => {
    for (const type of ["Title", "SmallTitle"]) expect(one(list("H1 | Shop name | Text | Yes | "), { operations: [q("Head", "Your shop", type, { required: false }), q("Shop", "Shop name")] }).faults).toEqual([]);
  });

  it("names a row that code did not read", () => {
    const { unsure } = one(list("H1 | Shop name | Text | Yes | ", " | Shelf length | | | "), { operations: [q("Shop", "Shop name")] });
    expect(unsure).toMatchObject([{ why: "unread-text", item: { text: expect.stringContaining("Shelf length") }, built: [] }]);
  });
});

describe("a table with rules", () => {
  const real = list("H1 | Stock value | Money | Yes | ", "H2 | Floor area | Number | Yes | ");
  it.each([
    tableOf("Question | Condition | Decision", "Stock value | More than 5m | Refer", "Floor area | More than 200 | Decline"),
    tableOf("Question | Options | Action", "Stock value | High, low | Refer"),
    tableOf("Question | Notes", "Stock value | More than 5m goes to the team", "Floor area | Measured inside"),
  ])("does not stop the checks of the real list", (rules) => {
    const found = one(`${real}\nThen:\n\n${rules}`, { operations: [q("Stock", "Stock value", "Text", { required: false }), q("Area", "Floor area", "Number")] });
    expect(kinds(found.faults)).toEqual(["type", "required"]);
    expect(found.unsure).toEqual([]);
  });
});

describe("a match that is not the exact text", () => {
  it.each([["Shifts (night only)", "Shifts"], ["Losses (past 3 years)", "Losses?"]])("names the qualifier that the build lost: %s", (asked, built) => {
    expect(one(list(`H1 | ${asked} | Number | Yes | `), { operations: [q("X", built, "Number")] })).toMatchObject({ faults: [], matches: [{ name: "X" }], notChecked: [{ what: "text", text: `The specification has "${asked}", and the build has "${built}".` }] });
  });

  it("separates two questions by a sign", () => {
    const found = one(list("H1 | Discount (£) | Money | Yes | ", "H2 | Discount (%) | Percentage | Yes | "), { operations: [q("B", "Discount (%)", "Percentage"), q("A", "Discount (£)", "Money")] });
    expect(found.matches.map(({ name }) => name)).toEqual(["A", "B"]);
    expect(found).toMatchObject({ faults: [], unsure: [], notChecked: [] });
  });

  it.each(["H1 - ", "H1: ", "H1. ", "H1) "])("ignores the reference before the text: %j", (lead) => {
    expect(one(list("H1 | Shop name | Text | Yes | "), { operations: [q("Shop", `${lead}Shop name`)] })).toMatchObject({ faults: [], unsure: [], matches: [{ name: "Shop" }] });
  });
});

describe("the required setting", () => {
  const drivers = (intro: string, title?: string) => after(`${intro}\n\n${list("H1 | Helper name | Text | Yes | ")}`, { operations: [rowsOf("Helpers", "MultiPage", "Extra helpers", col("Name", "Helper name"))] }, title);

  it.each([["Extra helpers, if any:", undefined], ["Repeat for zero or more helpers.", undefined], ["Extra helpers are optional.", undefined], ["Repeat this.", "Extra helpers (where employed)"]])("keeps a column optional when the repeated table can be empty: %s", (intro, title) => {
    expect(drivers(intro, title)).toMatchObject({ changes: [], kept: [{ name: "Helpers_Name", reason: "table-can-be-empty" }], flags: { Helpers_Name: false } });
  });

  it.each(["If any helper on the list has a conviction, we also need the date of it.", "If any helper is under 18, refer the case."])("says nothing about an empty list with words about one item: %s", (words) => {
    const helpers = rowsOf("Helpers", "MultiPage", "Extra helpers", col("Name", "Helper name", "Text", { required: true }));
    const body = `Repeat these questions for each helper. ${words}\n\n${list("H1 | Helper name | Text | Yes | ")}`;
    expect(after(body, { operations: [helpers] })).toMatchObject({ changes: [], kept: [], flags: { Helpers_Name: true } });
    expect(one(body, { operations: [helpers] })).toMatchObject({ faults: [], notChecked: [] });
  });

  it("changes nothing when it is not certain that the list can be empty, and gives one line for the table", () => {
    const words = "If the owner has helpers, we need these facts of each one.";
    const body = `${words}\n\n${list("H1 | Helper name | Text | Yes | ", "H2 | Helper age | Number | Yes | ")}`;
    const helpers = (required: boolean) => rowsOf("Helpers", "MultiPage", "Extra helpers", col("Name", "Helper name", "Text", { required }), col("Age", "Helper age", "Number", { required }));
    for (const required of [true, false]) expect(after(body, { operations: [helpers(required)] })).toMatchObject({ changes: [], kept: [], flags: { Helpers_Name: required, Helpers_Age: required } });
    const { faults, notChecked } = one(body, { operations: [helpers(true)] });
    expect(faults).toEqual([]);
    expect(notChecked).toEqual([{ itemId: "Helpers", name: "Helpers", what: "required", text: expect.stringContaining(`"${words}"`) }]);
    expect(notChecked[0]!.text).toContain("always checks its first row");
    // The rows say that the columns are required, and the build has them as optional.
    const optional = one(body, { operations: [helpers(false)] });
    expect(optional.faults).toEqual([]);
    expect(optional.notChecked).toEqual([{ itemId: "Helpers", name: "Helpers", what: "required", text: expect.stringMatching(/"Helper name", "Helper age"/) }]);
  });

  it("follows the specification when the table always has an item", () => {
    expect(drivers("Repeat these questions for each helper.")).toMatchObject({ changes: [{ name: "Helpers_Name", required: true }], kept: [] });
  });

  it("keeps the columns of an optional table optional", () => {
    const body = list("H1 | Extra helpers | Table | No | ", "H2 | Helper name | Text | Yes | ");
    expect(after(body, { operations: [rowsOf("Helpers", "MultiPage", "Extra helpers", col("Name", "Helper name"))] }).kept).toMatchObject([{ reason: "table-can-be-empty" }]);
  });

  it("follows the specification for a tick box, and says what SchemeServe does", () => {
    const body = list("H1 | I agree | Tick box | Yes | ");
    const reply = { operations: [q("Agree", "I agree", "CheckBox", { required: false })] };
    expect(after(body, reply).flags).toMatchObject({ Agree: true });
    expect(notes(one(body, reply))).toEqual([["required", expect.stringContaining("empty")]]);
  });

  it("records a change that comes true after a later section", () => {
    const { checklist, build } = make([{ body: list("H1 | Trainer | Text | Conditional | If trained"), reply: { operations: [q("Trainer", "Trainer", "Text", { required: false })], conditions: [when("Trained", ["Yes"], "Trainer")] } }, { body: "More.", reply: { notBuilt: "None." } }]);
    const early = setRequired(build, checklist);
    expect(early).toMatchObject({ changes: [], kept: [{ reason: "no-condition" }] });
    const parsed = parseSectionReply({ operations: [q("Trained", "Trained?", YES)], conditions: [], notBuilt: null });
    const later = recordSection(early.build, "section-2", { reply: parsed.ok ? parsed.reply : { operations: [], notBuilt: null } });
    const late = setRequired(later, checklist);
    expect(late).toMatchObject({ changes: [{ name: "Trainer", required: true }], kept: [] });
    expect(setRequired(late.build, checklist).changes).toEqual([]);
  });

  it("reads a heading that asks if the question is optional", () => {
    const body = tableOf("Question | Type | Optional?", "Alias | Text | Yes", "Name | Text | No");
    expect(after(body, { operations: [q("Alias", "Alias"), q("Name", "Name", "Text", { required: false })] }).flags).toMatchObject({ Alias: false, Name: true });
  });

  it("names a mark after the setting, and reads a heading with a legend", () => {
    const body = tableOf("Question | Type | Mandatory: Y/N", "Name | Text | Y*");
    expect(one(body, { operations: [q("Name", "Name")] })).toMatchObject({ faults: [], notChecked: [{ what: "required", text: "Y*" }] });
  });
});

describe("a condition that another place gives, when the build does not have it", () => {
  const operations = [q("Pets", "Any pets kept?", YES), q("PetNames", "Names", "Text", { required: false })];

  it.each(["If yes, ask H2", "Yes leads to H2", "H2 opens on Yes"])("is a doubt from the note of the controlling question: %s", (note) => {
    const body = list(`H1 | Any pets kept? | Yes/No | Yes | ${note}`, "H2 | Names | Text | Yes | ");
    expect(one(body, { operations })).toMatchObject({ faults: [], notChecked: expect.arrayContaining([expect.objectContaining({ name: "PetNames", what: "condition", text: note })]) });
    expect(after(body, { operations })).toMatchObject({ flags: { Pets: true, PetNames: false }, changes: [] });
  });

  it.each([["Pets (only where kept)", ""], ["Pets", "Only ask these questions if the owner has pets."], ["Pets", "This section applies when pets are kept."]])("is a doubt from the section: %s / %s", (title, text) => {
    const body = `${text}\n\n${list("H2 | Names | Text | Yes | ")}`;
    const reply = { operations: [operations[1]!] };
    expect(notes(one(body, reply, title)).map(([what]) => what)).toContain("condition");
    expect(after(body, reply, title).flags).toMatchObject({ PetNames: false });
  });

  it("does not come from a sentence about a rule or about another question", () => {
    const body = `Refer if the owner has ten pets.\n\n${list("H1 | Any pets kept? | Yes/No | Yes | No triggers decline, see H2", "H2 | Names | Text | Yes | ")}`;
    expect(after(body, { operations }).flags).toMatchObject({ PetNames: true });
  });

  it("does not leave a column required when the table can have no row", () => {
    const body = list("H1 | Bills | Table | No | ", "H2 | Paid on | Date | Yes | Ask if paid");
    expect(after(body, { operations: [rowsOf("Bills", "TableControl", "Bills", col("PaidOn", "Paid on", "DatePicker", { required: true }))] }).flags).toMatchObject({ Bills_PaidOn: false });
  });
});

describe("other doubts", () => {
  it("does not call a question missing when an unknown question shares a word", () => {
    const found = one(list("H1 | Number of helpers | Number | Yes | ", "H2 | Colour | Text | Yes | "), { operations: [q("A", "How many helpers work there?", "Number"), q("Z", "Moon phase")] });
    expect(found.unsure).toMatchObject([{ why: "reworded", item: { text: "Number of helpers" }, built: [{ name: "A" }] }]);
    expect(kinds(found.faults)).toEqual(["missing", "invented"]);
  });

  it("reads digits with a comma as two answers, and a thousand as one", () => {
    const body = tableOf("Question | Type | Options", "Size | Dropdown | 1, 2,3, 4,500");
    expect(one(body, { operations: [q("S", "Size", "DropDown", options("1", "2", "3", "4,500"))] })).toMatchObject({ faults: [], notChecked: [] });
  });

  it("names an unread row that has only answers, and not a heading row", () => {
    const body = tableOf("Ref | Question | Type | Options", "Part A |  |  | ", "H1 | Size | Dropdown | Small, Large", " |  |  | Huge");
    expect(one(body, { operations: [q("S", "Size", "DropDown", options("Small", "Large"))] }).unsure).toMatchObject([{ why: "unread-text", item: { text: expect.stringContaining("Huge") }, built: [] }]);
  });

  it.each([["4.2 is omitted.", true], ["4.2: the referral is a rule.", false]])("reads a reference with one dot at the start of a sentence: %s", (notBuilt, isLeftOut) => {
    const found = one(list("4.2 | Floor area | Number | Yes | "), { notBuilt });
    expect(found).toMatchObject(isLeftOut ? { leftOut: [{ reason: notBuilt }], faults: [] } : { leftOut: [], faults: [{ kind: "missing", statement: notBuilt }] });
  });

  // SchemeServe cannot do this, but a question has two other forms, so it is no reason to leave the question out.
  it.each(["Repair history (H2) is not built: a table cannot hold a table inside a row, and this section does not describe its questions.", "Repair history is not built, because nested tables are not possible.", "Repair history is left out, because SchemeServe can't have a grid in a row of a table."])("gives a fault for a table that is left out because it is in a row: %s", (notBuilt) => {
    expect(one(list("H2 | Repair history | Table | Yes | "), { notBuilt })).toMatchObject({ leftOut: [], faults: [{ kind: "missing", isTableInRow: true }] });
  });

  it.each(["Repair history (H2) is not built, because the agent does not want it.", "Repair history is not built: the table of section 5 cannot change."])("keeps another reason as a reason: %s", (notBuilt) => {
    expect(one(list("H2 | Repair history | Table | Yes | "), { notBuilt })).toMatchObject({ leftOut: [{ text: "Repair history" }], faults: [] });
  });

  it.each(["Floor area needs no change.", "H2: SchemeServe has a rule for this.", "Floor area is not built with a limit.", "If floor area is left out, the rate is wrong."])("does not read a leave-out in: %s", (notBuilt) => {
    expect(one(list("H2 | Floor area | Number | Yes | "), { notBuilt })).toMatchObject({ leftOut: [], faults: [{ kind: "missing", statement: notBuilt }] });
  });
});

describe("words with no if or when", () => {
  it.each([["Skip this for shops with no owner", false], ["Dogs: mandatory. Cats: leave blank", false], ["Assumes H1 = Yes", false], ["Shop owners only", true]])("are a doubt in the notes: %s", (note, required) => {
    const body = list("H1 | Any pets kept? | Yes/No | Yes | ", `H2 | Names | Text | Yes | ${note}`);
    const reply = { operations: [q("Pets", "Any pets kept?", YES), q("PetNames", "Names", "Text", { required: false })] };
    expect(notes(one(body, reply)).filter(([what]) => what === "condition")).toHaveLength(1);
    expect(after(body, reply).flags).toMatchObject({ PetNames: required });
  });

  it.each(["Floor area is not built as a number.", "Floor area was left out by the old scheme.", "Floor area is calculated into the rate, and I built it."])("do not leave a question out: %s", (notBuilt) => {
    expect(one(list("H2 | Floor area | Number | Yes | "), { notBuilt })).toMatchObject({ leftOut: [], faults: [{ kind: "missing", statement: notBuilt }] });
  });
});
