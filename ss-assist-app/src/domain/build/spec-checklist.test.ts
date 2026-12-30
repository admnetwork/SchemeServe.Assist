import { describe, expect, it } from "vitest";
import { specChecklist, type ChecklistItem } from "./spec-checklist";
import { specSections } from "./spec-sections";

// The checklist of a specification (slice 11 Task 33): the questions of its clear tables, and the text that code cannot
// read. All values are synthetic.

const checklist = (text: string) => specChecklist(specSections(text));
const section = (text: string) => checklist(text).sections[0]!;
const table = (...rows: string[][]) => [rows[0]!, rows[0]!.map(() => "---"), ...rows.slice(1)].map((row) => `| ${row.join(" | ")} |`).join("\n");
const items = (...rows: string[][]) => section(`1. Kennels\n\n${table(...rows)}\n`).items;
const one = (...rows: string[][]): ChecklistItem => {
  const found = items(...rows);
  expect(found).toHaveLength(1);
  return found[0]!;
};

describe("the questions of a table", () => {
  it("gives the section, the reference, the text, the type, the options, the required setting, and the condition", () => {
    const text = `1. Start\n\nHello.\n\n2. Kennels\n\n${table(
      ["Ref", "Question", "Answer type", "Required", "Notes"],
      ["K1", "Kennel type", "Dropdown", "Yes", "Indoor, outdoor, day care, other"],
      ["K2", "Licence number", "Text", "Conditional", "Required where kennel type is day care"],
      ["K3", "Number of runs", "Number", "No", "Used for rating"],
    )}\n`;
    expect(checklist(text).sections[1]).toEqual({
      sectionId: "section-2",
      title: "2. Kennels",
      items: [
        { id: "section-2/item:1", sectionId: "section-2", ref: "K1", text: "Kennel type", type: "Dropdown", options: ["Indoor", "outdoor", "day care", "other"], required: "required", condition: null, notes: "Indoor, outdoor, day care, other", other: [], optionsAre: { isFromNote: true } },
        { id: "section-2/item:2", sectionId: "section-2", ref: "K2", text: "Licence number", type: "Text", options: null, required: "conditional", condition: "Required where kennel type is day care", notes: "Required where kennel type is day care", other: [] },
        { id: "section-2/item:3", sectionId: "section-2", ref: "K3", text: "Number of runs", type: "Number", options: null, required: "optional", condition: null, notes: "Used for rating", other: [] },
      ],
      notRead: [],
    });
  });

  it.each([
    [["No.", "Question text", "Field type", "Mandatory (Y/N)", "Choices", "Show when", "Comments"], ["4", "Coat", "List", "Y", "Short; Long", "K1 = Indoor", "Ask it"]],
    [["ID", "**Question wording**", "Format", "Mandatory?", "Allowed values", "Condition", "Guidance"], ["4", "Coat", "List", "M", "Short<br>Long", "K1 = Indoor", "Ask it"]],
    [["#", "Field name", "Control", "Required/optional", "Answer options", "Depends on", "Remarks"], ["4", "Coat", "List", "Mandatory", "Short, Long", "K1 = Indoor", "Ask it"]],
  ])("reads other headings: %j", (headings, row) => {
    expect(one(headings, row)).toMatchObject({ ref: "4", text: "Coat", type: "List", required: "required", options: ["Short", "Long"], condition: "K1 = Indoor", notes: "Ask it", other: [] });
  });

  it("does not depend on the order of the columns or on the outer pipes", () => {
    const { items: found } = section("1. Dogs\n\nRequired | Type | Question\n--- | :---: | ---\nNo | Date | Last visit\n");
    expect(found).toMatchObject([{ text: "Last visit", type: "Date", required: "optional" }]);
  });

  it("uses the first row as the headings when the converted table has empty headings", () => {
    expect(one(["", ""], ["Question", "Type"], ["Breed", "Text"])).toMatchObject({ text: "Breed", type: "Text" });
  });

  it("keeps an escaped pipe and a star in a cell", () => {
    expect(one(["Question", "Type", "Options"], ["Rating A\\|B", "Radio", "Tier 1, Tier 1*"])).toMatchObject({ text: "Rating A|B", options: ["Tier 1", "Tier 1*"] });
  });

  it.each([
    ["Y", "required", null],
    ["Compulsory", "required", null],
    ["Not required", "optional", null],
    ["O", "optional", null],
    ["Conditional - if K1 is Indoor", "conditional", "if K1 is Indoor"],
    ["If K1 is Indoor", "conditional", "If K1 is Indoor"],
    ["Yes, if K1 is Indoor", "conditional", "if K1 is Indoor"],
    ["", null, null],
  ])("reads the required cell %j", (cell, required, condition) => {
    expect(one(["Question", "Type", "Required"], ["Breed", "Text", cell])).toMatchObject({ required, condition, other: [] });
  });

  it("keeps the words of a cell that it does not understand, and does not guess", () => {
    expect(one(["Question", "Type", "Required", "Data owner"], ["Total visits", "Number", "Entered by staff", "Vet"])).toMatchObject({
      required: null,
      other: [{ heading: "Required", text: "Entered by staff" }, { heading: "Data owner", text: "Vet" }],
    });
  });

  it("does not read the answer that a declaration needs as a required setting", () => {
    expect(one(["Ref", "Declaration", "Required answer"], ["S1", "All dogs are vaccinated.", "Yes"])).toMatchObject({ text: "All dogs are vaccinated.", type: null, required: null, other: [{ heading: "Required answer", text: "Yes" }] });
  });
});

describe("the options", () => {
  const optionsOf = (type: string, notes: string) => one(["Question", "Type", "Notes"], ["Coat", type, notes]).options;

  it.each([
    ["Short, long, or curly", ["Short", "long", "curly"]],
    ["Options: Short, Long. Used for rating.", ["Short", "Long"]],
    ["Up to 1,000, Over 1,000", ["Up to 1,000", "Over 1,000"]],
    ["Mixed use, Display only, other", ["Mixed use", "Display only", "other"]],
    ["Short (smooth, sleek), Long", ["Short (smooth, sleek)", "Long"]],
  ])("reads a list in the notes: %s", (notes, options) => {
    expect(optionsOf("Dropdown", notes)).toEqual(options);
  });

  it.each(["Short is usual", "Used for rating, documents, and reports", "Short, long and curly", "Referral if curly, long", ""])("gives no options when the notes are not a certain list: %j", (notes) => {
    expect(optionsOf("Dropdown", notes)).toBeNull();
  });

  it("does not read the notes of a question with no choice as options", () => {
    expect(optionsOf("Date", "Visit, check")).toBeNull();
  });

  it("reads the options in the cell of the type", () => {
    const row = (type: string) => one(["Question", "Type"], ["Coat", type]);
    expect(row("Dropdown: Short, Long")).toMatchObject({ type: "Dropdown: Short, Long", options: ["Short", "Long"] });
    expect(row("Radio (Short, Long)").options).toEqual(["Short", "Long"]);
  });

  it.each(["Standard", "Rough coat", "£1,000,000", "Walks and grooming"])("reads one option in the cell of the type: %s", (option) => {
    expect(one(["Question", "Type"], ["Coat", `Dropdown: ${option}`])).toMatchObject({ options: [option] });
  });

  it.each(["Dropdown: see the list below", "Dropdown: list to follow", "Dropdown: one answer only", "Dropdown: searchable", "Dropdown: Short or long", "Dropdown: Wire/curly", "Dropdown: to be confirmed", "Dropdown: Please select", "Dropdown (single choice)", "Dropdown (Standard)", "Text: Standard", "Dropdown:"])("takes no option from a note: %s", (type) => {
    expect(one(["Question", "Type"], ["Coat", type]).options).toBeNull();
  });
});

describe("the text of a condition", () => {
  const conditionOf = (notes: string, required = "Conditional", question = "Collar size") => one(["Question", "Type", "Required", "Notes"], [question, "Text", required, notes]).condition;

  it("takes the sentence of the notes that gives the condition", () => {
    expect(conditionOf("Ask in cm. Only when a collar is supplied.")).toBe("Only when a collar is supplied");
    expect(conditionOf("Required for puppies and rescues")).toBe("Required for puppies and rescues");
  });

  it("does not read a rule of the underwriter as a condition", () => {
    expect(conditionOf("Refer if over 60 cm; decline over 90 cm unless agreed")).toBeNull();
  });

  it("does not read a list of answers as a condition", () => {
    expect(conditionOf("Indoor only, outdoor only, both")).toBeNull();
  });

  it("takes the condition from the start of the question", () => {
    expect(conditionOf("", "Conditional", "If boarded, how many nights?")).toBe("If boarded");
  });

  it("gives no condition for a question that is not conditional", () => {
    expect(conditionOf("Ask when the dog arrives", "Yes")).toBeNull();
  });
});

describe("the text that code does not read", () => {
  it("names each section with text, and each table that is not a list of questions", () => {
    const text = ["1. Purpose", "This is a scheme for groomers.", "2. Rates", "", table(["Size", "Rate"], ["Small", "GBP 5"]), "3. Empty", "4. Kennels", "Ask these for each kennel.", "", table(["Question", "Type"], ["Kennel name", "Text"]), "", "Also ask the colour.", ""].join("\n");
    const { sections } = checklist(text);
    expect(sections.map(({ title, items: found, notRead }) => [title, found.length, notRead.map(({ kind }) => kind)])).toEqual([
      ["1. Purpose", 0, ["text"]],
      ["2. Rates", 0, ["table"]],
      ["3. Empty", 0, []],
      ["4. Kennels", 1, ["text", "text"]],
    ]);
    expect(sections[0]!.notRead[0]!.text).toBe("This is a scheme for groomers.");
    expect(sections[1]!.notRead[0]!.text).toContain("| Small | GBP 5 |");
    expect(sections[3]!.notRead.map(({ text: left }) => left)).toEqual(["Ask these for each kennel.", "Also ask the colour."]);
  });

  it.each([
    [["Question", "Answer", "Outcome"], ["Any bite?", "Yes", "Refer"]],
    [["Field"], ["Kennel name"]],
    [["Item", "Requirement"], ["Policy fee", "GBP 10"]],
    [["Trigger", "Required", "Notes"], ["Bite", "Yes", "Refer"]],
  ])("gives no item for %j", (headings, row) => {
    const found = section(`1. Kennels\n${table(headings, row)}\n`);
    expect(found.items).toEqual([]);
    expect(found.notRead.map(({ kind }) => kind)).toEqual(["table"]);
  });

  it("reads a table with only questions", () => {
    expect(items(["Question"], ["Kennel name"], ["Kennel size"]).map(({ text }) => text)).toEqual(["Kennel name", "Kennel size"]);
  });

  it("returns a row with no question, a heading row, and a row with too many cells", () => {
    const text = `1. Kennels\n${table(["Ref", "Question", "Type"], ["Part A", "", ""], ["", "Outdoor runs", ""], ["K1", "Name | alias", "Text"], ["", "", ""], ["K2", "Colour", "Text"])}\n`;
    const { items: found, notRead } = section(text);
    expect(found.map(({ ref }) => ref)).toEqual(["K2"]);
    expect(notRead).toEqual([
      { kind: "row", text: "| Part A |  |  |" },
      { kind: "row", text: "|  | Outdoor runs |  |" },
      { kind: "row", text: "| K1 | Name | alias | Text |" },
    ]);
  });

  it("does not count the lines of the convert route, a page mark, or an image as text", () => {
    const text = "# submission.docx\n\n## Metadata\n- Author: Synthetic\n\n## 1. Kennels\nPage 2\n![]()\n\n" + table(["Question", "Type"], ["Name", "Text"]) + "\n";
    expect(checklist(text).sections.flatMap(({ notRead }) => notRead)).toEqual([]);
  });

  it("keeps each word of the text in an item or in the text that is not read", () => {
    const words = (text: string) => text.match(/[a-z0-9]+/gi) ?? [];
    const text = `1. Kennels\nIntro words.\n${table(["Ref", "Question", "Type", "Vet"], ["K1", "Name", "Text", "Lee"], ["Part B", "", "", ""])}\nLast words.\n`;
    const { items: found, notRead } = section(text);
    const held = new Set(words(JSON.stringify([found, notRead])));
    for (const word of words(text.slice(text.indexOf("Intro"))).filter((one) => !["Ref", "Question", "Type"].includes(one))) expect(held).toContain(word);
  });
});
