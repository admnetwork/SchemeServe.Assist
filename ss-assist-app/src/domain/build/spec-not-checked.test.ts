import { describe, expect, it } from "vitest";
import { addTable, item } from "../../../test/spec-build";
import { checklistOf, kennel, list, q, rows, sectionsOf, when } from "../../../test/spec-kennel";
import { specChecklist } from "./spec-checklist";
import { withTextReads } from "./spec-checklist-text";
import { compareBuild } from "./spec-compare";
import { partsNotChecked } from "./spec-not-checked";

// The parts that code cannot check, for the person (slice 11 Task 35): what needs a decision, and what is only two texts to compare.
// Synthetic values only.

const SIZE = "K1 | Kennel size | Dropdown | Yes | Small, big";
const size = q("Size", "Kennel size", "DropDown", list("Small", "big"));
const LICENCE = "K2 | Licence number | Text | Conditional | Required where many dogs stay";
const licence = q("Licence", "Licence number");

describe("partsNotChecked", () => {
  it("gives the words and the built condition to compare, when only the words are not clear", () => {
    const found = partsNotChecked(checklistOf(rows(SIZE, LICENCE)), kennel({ operations: [size, licence], conditions: [when("Size", ["big"], "Licence")] }));
    expect(found.decide).toEqual([]);
    expect(found.compare).toEqual([{ sectionId: "section-1", name: "Licence", text: "Licence number", asked: ["Required where many dogs stay"], shows: '"Kennel size" is big', columns: [] }]);
  });

  it("does not give a condition that the list of the left out conditions has", () => {
    const body = rows(SIZE, "K2 | Number of runs | Number | Yes | Only available where the owner has staff");
    const found = partsNotChecked(checklistOf(body), kennel({ operations: [size, q("Runs", "Number of runs", "Number")] }));
    expect([found.decide, found.compare]).toEqual([[], []]);
  });

  describe("a column that the words ask as required in some cases only", () => {
    // Code cannot read the words of the condition, because they name the question of the other page in other words.
    const listed = (quote: string, text: string, fields: object = {}) => ({ quote, text, type: "text", options: [], optionsQuote: "", required: "not said", requiredQuote: "", conditionQuote: "", conditionQuestion: "", conditionAnswers: [], placeQuote: "", ...fields });
    const sections = sectionsOf(rows(SIZE), "We want a list of the dogs. For a place with many dogs, we need the vet of each dog.\n");
    const vet = listed("we need the vet of each dog", "Vet of the dog", { required: "required", requiredQuote: "we need the vet of each dog", conditionQuote: "For a place with many dogs", conditionQuestion: "Kennel size", conditionAnswers: ["big"] });
    const checklist = withTextReads(specChecklist(sections), sections, ["section-2"], { "section-2": { questions: [listed("We want a list of the dogs", "Dogs", { type: "table" }), vet] } });
    const withVet = (required: boolean, isShown: boolean, controlType = "MultiPage", text = "Vet of the dog") =>
      kennel({ operations: [size] }, { operations: [addTable("PageKennel", "Dogs", [], { text: "Dogs", controlType, columns: [item("Vet", { text, required })] })], conditions: isShown ? [when("Size", ["big"], "Dogs_Vet")] : [] });
    const faults = (build: ReturnType<typeof kennel>) => compareBuild(checklist, build).flatMap((one) => one.faults).filter(({ kind }) => kind === "required");
    const lines = (build: ReturnType<typeof kennel>) => partsNotChecked(checklist, build).decide.filter(({ name }) => name === "Dogs_Vet").flatMap((row) => row.lines).join(" ");

    it("gives a fault when the build has the condition, and the column is optional", () => {
      expect(faults(withVet(false, true))).toEqual([expect.objectContaining({ name: "Dogs_Vet", expected: true, built: false, by: "model" })]);
      expect(faults(withVet(true, true))).toEqual([]);
    });

    it.each(["If you know it", "If you have it", "If possible", "Where known", "If any", "If the owner can say it", "When available", "As far as the owner knows"])("gives a line and no fault when the words let the person give no answer: %s", (words) => {
      const own = sectionsOf(rows(SIZE), `${words}, we need the vet of the kennel.\n`);
      const maybe = listed("we need the vet of the kennel", "Vet of the kennel", { required: "required", requiredQuote: "we need the vet of the kennel", conditionQuote: words, conditionQuestion: "Kennel size", conditionAnswers: ["big"] });
      const items = withTextReads(specChecklist(own), own, ["section-2"], { "section-2": { questions: [maybe] } });
      expect(items.sections[1]!.items[0]).toMatchObject({ requiredWords: expect.any(String) });
      const build = kennel({ operations: [size] }, { operations: [q("Vet", "Vet of the kennel", "Text", { required: false })], conditions: [when("Size", ["big"], "Vet")] });
      expect(compareBuild(items, build).flatMap((one) => one.faults).filter(({ kind }) => kind === "required")).toEqual([]);
      expect(partsNotChecked(items, build).decide.filter(({ name }) => name === "Vet").flatMap((row) => row.lines).join(" ")).toContain("The build has the question as optional.");
    });

    it("gives a line when code does not know that it must be required", () => {
      expect(lines(withVet(false, false))).toContain("stays optional");
      expect(lines(withVet(false, true, "TableControl"))).toContain("stays optional");
      expect(lines(withVet(false, true, "MultiPage", "Which vet does the dog have?"))).toContain("is optional");
      expect([withVet(false, false), withVet(false, true, "TableControl")].flatMap(faults)).toEqual([]);
    });
  });

  it("gives a condition to decide when the specification has no words for it", () => {
    const found = partsNotChecked(checklistOf(rows(SIZE, "K2 | Vet name | Text | Yes | ")), kennel({ operations: [size, q("Vet", "Vet name")], conditions: [when("Size", ["big"], "Vet")] }));
    expect(found.decide.map(({ name }) => name)).toEqual(["Vet"]);
    expect(found.compare).toEqual([]);
  });

  it("puts all lines of a question in one row to decide when one of them can be wrong", () => {
    const body = rows(SIZE, "K2 | Count of dogs kept | Number | Conditional | Required where many dogs stay");
    const found = partsNotChecked(checklistOf(body), kennel({ operations: [size, q("Dogs", "Number of dogs kept", "DatePicker")], conditions: [when("Size", ["big"], "Dogs")] }));
    expect(found.compare).toEqual([]);
    expect(found.decide).toHaveLength(1);
    expect(found.decide[0]).toMatchObject({ name: "Dogs", text: "Number of dogs kept", shows: '"Kennel size" is big' });
    expect(found.decide[0]!.lines.join(" ")).toMatch(/Required where many dogs stay/);
    expect(found.decide[0]!.lines.join(" ")).toMatch(/If "Number of dogs kept" is the question/);
  });

  it("puts a doubt with more than one possible question in the rows to decide, when one of them always shows", () => {
    const found = partsNotChecked(checklistOf(rows(SIZE, LICENCE)), kennel({ operations: [size, licence, q("Second", "Licence number")], conditions: [when("Size", ["big"], "Licence")] }));
    expect(found.compare.map(({ name }) => name)).not.toContain("Licence");
    expect(found.decide.map(({ name }) => name)).toContain("Licence");
  });

  it("puts a doubt with more than one possible question in the rows to compare, when each of them has a condition", () => {
    const found = partsNotChecked(checklistOf(rows(SIZE, LICENCE)), kennel({ operations: [size, licence, q("Second", "Licence number")], conditions: [when("Size", ["big"], "Licence", "Second")] }));
    expect(found.decide).toEqual([]);
    expect(found.compare.map(({ name }) => name).sort()).toEqual(["Licence", "Second"]);
  });

  it("joins the columns that have the same words and the same condition as their table", () => {
    const words = "Conditional | Required where many dogs stay";
    const body = rows(SIZE, `K2 | Visits | Table | ${words}`, `K3 | Day of the visit | Date | ${words}`, `K4 | Who came | Text | ${words}`);
    const visits = addTable("PageKennel", "Visits", [], { text: "Visits", columns: [item("Day", { text: "Day of the visit", controlType: "DatePicker" }), item("Who", { text: "Who came" })] });
    const found = partsNotChecked(checklistOf(body), kennel({ operations: [size, visits], conditions: [when("Size", ["big"], "Visits")] }));
    const all = [...found.decide, ...found.compare];
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ name: "Visits", columns: ["Day of the visit", "Who came"] });
  });

  it("joins the columns with the same words also when their table has no line", () => {
    const words = "Conditional | Required where many dogs stay";
    const body = rows(SIZE, `K2 | Day of the visit | Date | ${words}`, `K3 | Who came | Text | ${words}`);
    const visits = addTable("PageKennel", "Visits", [], { text: "Visits", columns: [item("Day", { text: "Day of the visit", controlType: "DatePicker" }), item("Who", { text: "Who came" })] });
    const found = partsNotChecked(checklistOf(body), kennel({ operations: [size, visits], conditions: [when("Size", ["big"], "Visits")] }));
    const all = [...found.decide, ...found.compare].filter(({ name }) => name !== "Visits");
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ text: "Day of the visit", columns: ["Who came"] });
  });

  it("gives a line for a note in brackets only when the build does not have its fact", () => {
    const linesOf = (asked: string, type: string, built: ReturnType<typeof q>) => partsNotChecked(checklistOf(rows(SIZE, `K2 | ${asked} | ${type} | Yes | `)), kennel({ operations: [size, built] })).decide.flatMap(({ lines }) => lines);
    expect(linesOf("Heated kennel (yes or no)", "Yes/No", q("Heated", "Heated kennel", "YesNo"))).toEqual([]);
    expect(linesOf("Vet name (the full name of the vet)", "Text", q("Vet", "Vet name (Full name of vet)"))).toEqual([]);
    expect(linesOf("Vet name (the full name of the vet)", "Text", q("Vet", "Vet name"))).toHaveLength(1);
    expect(linesOf("Vet name (yes or no)", "Text", q("Vet", "Vet name"))).toHaveLength(1);
  });

  it("puts the words of another sentence in the rows to compare only when they name the question of the built condition", () => {
    const find = (note: string) => {
      // The row of the size has no note, because a note of the controlling question comes before the text.
      const checklist = checklistOf(`${rows("K1 | Kennel size | Dropdown | Yes | ", "K2 | Vet name | Text | Yes | ")}\n${note}\n`);
      return partsNotChecked(checklist, kennel({ operations: [size, q("Vet", "Vet name")], conditions: [when("Size", ["big"], "Vet")] }));
    };
    expect(find("Where the kennel size matters we ask for more.").compare.map(({ name }) => name)).toEqual(["Vet"]);
    expect(find("Tell us when the roof leaks.").decide.map(({ name }) => name)).toContain("Vet");
  });

  it("compares the words of a column with the condition of its table", () => {
    const checklist = checklistOf(rows(SIZE, "K2 | Who came | Text | Yes | "));
    const visits = addTable("PageKennel", "Visits", [], { text: "Visits", columns: [item("Who", { text: "Who came" })] });
    const withDoubt = { ...checklist, sections: checklist.sections.map((section) => ({ ...section, items: section.items.map((one) => (one.text === "Who came" ? { ...one, required: null, doubt: { text: "If so", canHide: true } } : one)) })) };
    const rowsOf = (conditions: ReturnType<typeof when>[]) => partsNotChecked(withDoubt, kennel({ operations: [size, visits], conditions }));
    expect(rowsOf([when("Size", ["big"], "Visits")]).compare).toMatchObject([{ name: "Visits_Who", asked: ["If so"], shows: '"Kennel size" is big' }]);
    expect(rowsOf([]).compare).toEqual([]);
  });

  it("counts the questions whose type or required setting the specification does not give", () => {
    const body = "| Question | Notes |\n| --- | --- |\n| Kennel name | |\n| Vet name | |\n";
    const found = partsNotChecked(checklistOf(body), kennel({ operations: [q("KennelName", "Kennel name"), q("Vet", "Vet name")] }));
    const questions = ["Kennel name", "Vet name"].map((text) => ({ text, unused: null }));
    expect(found.notSaid).toEqual([{ sectionId: "section-1", what: "type", questions }, { sectionId: "section-1", what: "required", questions }]);
  });

  it("gives a condition to decide when its row has no words that can limit a question", () => {
    const found = partsNotChecked(checklistOf(rows(SIZE, "K2 | Licence number | Text | Conditional | No triggers referral")), kennel({ operations: [size, licence], conditions: [when("Size", ["big"], "Licence")] }));
    expect(found.compare).toEqual([]);
    expect(found.decide.map(({ name }) => name)).toEqual(["Licence"]);
  });

  describe("for the parts that code did not use from a text", () => {
    const body = "| Question | Answer type |\n| --- | --- |\n| Kennel name | Text |\n| Vet name | Text |\n";
    const build = kennel({ operations: [q("KennelName", "Kennel name"), q("Vet", "Vet name")] });
    const withDropped = (dropped: (ids: string[]) => { itemId: string; part: "required" | "place" | "general" | "options"; text: string }[]) => {
      const checklist = checklistOf(body);
      return partsNotChecked({ ...checklist, sections: checklist.sections.map((section) => ({ ...section, model: { state: "read" as const, refused: [], dropped: dropped(section.items.map(({ id }) => id)) } })) }, build);
    };

    it("gives a required setting with the question that has none, and not a second time", () => {
      const found = withDropped(([first]) => [{ itemId: first!, part: "required", text: "We want the name" }]);
      expect([found.notUsed, found.notUsedClosed]).toEqual([[], []]);
      expect(found.counts).toEqual({ decide: 0, compare: 0 });
      expect(found.notSaid).toEqual([{ sectionId: "section-1", what: "required", questions: [{ text: "Kennel name", unused: "We want the name" }, { text: "Vet name", unused: null }] }]);
    });

    it("gives one row to decide for the same words of more than one question", () => {
      const found = withDropped((ids) => ids.map((itemId) => ({ itemId, part: "place" as const, text: "For each kennel" })));
      expect(found.notUsed).toEqual([{ part: "place", text: "For each kennel", questions: ["Kennel name", "Vet name"], sectionIds: ["section-1"] }]);
      expect(found.counts.decide).toBe(1);
    });

    it("keeps different words, and a sentence about all questions, in their own rows", () => {
      const found = withDropped(([first, second]) => [{ itemId: first!, part: "options", text: "Small" }, { itemId: second!, part: "place", text: "Small" }, { itemId: first!, part: "general", text: "Each answer is needed." }]);
      expect(found.notUsed.map(({ part }) => part)).toEqual(["options", "place", "general"]);
      expect(found.notUsedClosed).toEqual([]);
      expect(found.counts.decide).toBe(3);
    });

    it("keeps the words for a place that say nothing about each item in the closed row", () => {
      const found = withDropped(([first]) => [{ itemId: first!, part: "place", text: "We also ask for the name of the kennel" }]);
      expect(found.notUsedClosed).toEqual([{ part: "place", text: "We also ask for the name of the kennel", questions: ["Kennel name"], sectionIds: ["section-1"] }]);
      expect(found.counts.decide).toBe(0);
    });

    // What code does not know goes to the person.
    it.each(["Kennel by kennel", "Separately by kennel", "On the kennel itself", "In the yellow part"])("gives other words for a place to the person: %s", (text) => {
      const found = withDropped(([first]) => [{ itemId: first!, part: "place", text }]);
      expect(found.notUsedClosed).toEqual([]);
      expect(found.counts.decide).toBe(1);
    });

    it.each([
      ["required", false, 1],
      ["optional", true, 1],
      ["required", true, 0],
      ["optional", false, 0],
    ] as const)("gives unused words that say %s to the person when the build does not agree (required: %s)", (setting, required, count) => {
      const checklist = checklistOf(body);
      const itemId = checklist.sections[0]!.items[1]!.id;
      const words = "We cannot go on until we get the vet name.";
      const read = { ...checklist, sections: checklist.sections.map((section) => ({ ...section, model: { state: "read" as const, refused: [], dropped: [{ itemId, part: "required" as const, text: words, setting }] } })) };
      const found = partsNotChecked(read, kennel({ operations: [q("KennelName", "Kennel name"), q("Vet", "Vet name", "Text", { required })] }));
      expect(found.notUsed.map(({ text }) => text)).toEqual(count === 1 ? [words] : []);
      expect(found.counts.decide).toBe(count);
      expect(found.notUsedClosed).toEqual([]);
    });

    it("gives a place word to the person, also when the question has it", () => {
      const checklist = checklistOf(rows("K1 | Name of each kennel | Text | Yes | "));
      const read = { ...checklist, sections: checklist.sections.map((section) => ({ ...section, model: { state: "read" as const, refused: [], dropped: [{ itemId: section.items[0]!.id, part: "place" as const, text: "We ask for the name of each kennel" }] } })) };
      expect(partsNotChecked(read, kennel({ operations: [q("KennelName", "Name of each kennel")] })).notUsed).toHaveLength(1);
    });

    it.each([[true, 0], [false, 1]])("reads the setting of a question with other words in the build (required: %s)", (required, count) => {
      const checklist = checklistOf(body);
      const itemId = checklist.sections[0]!.items[1]!.id;
      const words = "We cannot go on until we get the vet name.";
      const read = { ...checklist, sections: checklist.sections.map((section) => ({ ...section, model: { state: "read" as const, refused: [], dropped: [{ itemId, part: "required" as const, text: words, setting: "required" as const }] } })) };
      const found = partsNotChecked(read, kennel({ operations: [q("KennelName", "Kennel name"), q("Vet", "Name of the vet", "Text", { required })] }));
      expect(found.notUsed).toHaveLength(count);
      expect(found.notUsedClosed).toHaveLength(1 - count);
    });

    it.each([
      ["Vaccinations", "Previous owners", 2],
      ["List of toys", "Schedule of walks", 2],
      ["Breed", "Colour", 0],
    ])("closes the type table of two columns only when neither names a list: %s, %s", (first, second, count) => {
      const checklist = checklistOf(`| Question | Answer type |\n| --- | --- |\n| ${first} | Table |\n| ${second} | Table |\n`);
      const dogs = addTable("PageKennel", "Dogs", [], { text: "Dogs", controlType: "MultiPage", columns: [item("A", { text: first, controlType: "Number" }), item("B", { text: second, controlType: "Number" })] });
      const typed = { ...checklist, sections: checklist.sections.map((section) => ({ ...section, items: section.items.map((one) => ({ ...one, from: { by: "model" as const, quote: one.text, start: 0, end: 5, sentence: one.text } })) })) };
      const { decide } = partsNotChecked(typed, kennel({ operations: [dogs] }));
      expect(decide.flatMap(({ text, columns }) => [text, ...columns])).toHaveLength(count);
      // The two columns have the same doubt, so they are one line.
      expect(decide.length).toBe(Math.min(count, 1));
    });

    it.each([
      ["Dogs", "For each dog", 0],
      ["For each dog, give us the details.", "For each dog", 0],
      ["Dog visits", "For each dog", 1],
      ["Dogs", "For each boat", 1],
      ["Dogs", "Not for each dog", 1],
    ])("compares the place of a column of the table %s with the words %s", (tableText, text, count) => {
      const checklist = checklistOf("| Question | Answer type |\n| --- | --- |\n| Breed | Text |\n");
      const dogs = addTable("PageKennel", "Dogs", [], { text: tableText, controlType: "MultiPage", columns: [item("Breed", { text: "Breed" })] });
      const itemId = checklist.sections[0]!.items[0]!.id;
      const withPlace = { ...checklist, sections: checklist.sections.map((section) => ({ ...section, model: { state: "read" as const, refused: [], dropped: [{ itemId, part: "place" as const, text }] } })) };
      const found = partsNotChecked(withPlace, kennel({ operations: [dogs] }));
      expect(found.notUsed).toHaveLength(count);
      expect(found.notUsedClosed).toEqual([]);
    });
  });

  describe("a table that shows for two questions, when another table shows for one of them", () => {
    const yes = (name: string, text: string) => q(name, text, "YesNo");
    const table = (name: string, text: string) => addTable("PageKennel", name, [], { text, columns: [item("Date", { text: `Date of ${text}` })] });
    const body = rows("K1 | Has the owner lost a dog? | Yes/No | Yes | ", "K2 | Has the kennel lost a dog? | Yes/No | Yes | ", "K3 | Lost dogs | Table | Conditional | Give a list where dogs are lost", "K4 | Dogs lost by the owner | Table | Conditional | Give a list where the owner says so");
    const operations = [yes("OwnerYN", "Has the owner lost a dog?"), yes("KennelYN", "Has the kennel lost a dog?"), table("Lost", "Lost dogs"), table("OwnerLost", "Dogs lost by the owner")];
    const linesOf = (...conditions: ReturnType<typeof when>[]) => {
      const { decide, compare } = partsNotChecked(checklistOf(body), kennel({ operations, conditions }));
      return { wide: decide.filter(({ lines }) => lines.some((line) => line.includes("too wide"))), compare };
    };

    it("gives one row to decide that names both tables and the question", () => {
      const { wide, compare } = linesOf(when("OwnerYN", ["Yes"], "Lost", "OwnerLost"), when("KennelYN", ["Yes"], "Lost"));
      expect(wide).toHaveLength(1);
      expect(wide[0]).toMatchObject({ name: "Lost", shows: '"Has the owner lost a dog?" is Yes, or "Has the kennel lost a dog?" is Yes' });
      expect(wide[0]!.lines).toContain('The build also has the table "Dogs lost by the owner", which shows only for "Has the owner lost a dog?". If that table has all of these items, the condition of "Lost dogs" is too wide.');
      expect(compare.map(({ name }) => name)).not.toContain("Lost");
    });

    it("gives no such line when each table has its own question, or when both tables show for both", () => {
      expect(linesOf(when("OwnerYN", ["Yes"], "OwnerLost"), when("KennelYN", ["Yes"], "Lost")).wide).toEqual([]);
      expect(linesOf(when("OwnerYN", ["Yes"], "Lost", "OwnerLost"), when("KennelYN", ["Yes"], "Lost", "OwnerLost")).wide).toEqual([]);
    });
  });
});

it("gives no line about the type of a question when another question that can be the item has the type", () => {
  const sections = sectionsOf("For each kennel we ask whether there have been any bites at that kennel, and if there have, we need the details.\n");
  const listed = { quote: "whether there have been any bites at that kennel", text: "Have there been any bites at that kennel in the year?", type: "yes/no", options: [], optionsQuote: "", required: "not said", requiredQuote: "", conditionQuote: "", conditionQuestion: "", conditionAnswers: [], placeQuote: "" };
  const checklist = withTextReads(specChecklist(sections), sections, ["section-1"], { "section-1": { questions: [listed] } } as Parameters<typeof withTextReads>[3]);
  const details = q("BiteDetails", "Details of any bites at this kennel in the year", "TextArea");
  const typesOf = (...operations: object[]) => compareBuild(checklist, kennel({ operations })).flatMap(({ notChecked }) => notChecked.filter(({ what }) => what === "type").map(({ name }) => name));
  expect(typesOf(details)).toEqual(["BiteDetails"]);
  expect(typesOf(q("BitesYN", "Any bites at this kennel in the year?", "YesNo"), details)).toEqual([]);
});
