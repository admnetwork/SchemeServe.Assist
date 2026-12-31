import { describe, expect, it } from "vitest";
import { addPage, addQuestion, addTable, item, type SectionReplyJson } from "../../../test/spec-build";
import { newSchemeSet } from "./new-scheme-set";
import { parseSectionReply, recordSection, startBuild, type SpecBuild } from "./spec-build";
import { specChecklist, type Checklist } from "./spec-checklist";
import { compareBuild, leftOutConditions, settingsOf, type SectionComparison } from "./spec-compare";
import { specSections } from "./spec-sections";

// The compare of a build with the checklist of its specification (slice 11 Task 33). All values are synthetic.

type Condition = { show: string[]; question: string; test: string; answers: string[] };
type Reply = Partial<SectionReplyJson> & { conditions?: Condition[] };

const HEADINGS = "| Ref | Question | Answer type | Required | Notes |\n| --- | --- | --- | --- | --- |\n";
const rows = (...list: string[]) => `${HEADINGS}${list.map((row) => `| ${row} |`).join("\n")}\n`;
const q = (formName: string, text: string, controlType = "Text", fields: object = {}) => addQuestion("PageKennel", formName, { text, controlType, required: true, ...fields });
const list = (...values: string[]) => ({ options: values.map((value) => ({ key: value, value })) });
const when = (question: string, answers: string[], ...show: string[]): Condition => ({ show, question, test: "is", answers });

function buildOf(sections: number, ...replies: (Reply | null)[]): SpecBuild {
  const ids = Array.from({ length: sections }, (_, index) => `section-${index + 1}`);
  const start = startBuild(newSchemeSet(), [{ title: "Kennel", sectionIds: ids }]);
  return replies.reduce<SpecBuild>((build, reply, index) => {
    if (reply === null) return build;
    const operations = reply.operations ?? [];
    const parsed = parseSectionReply({ conditions: [], notBuilt: null, ...reply, operations: index === 0 ? [addPage("PageKennel", "Kennel"), ...operations] : operations });
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
    const next = recordSection(build, ids[index]!, { reply: parsed.reply });
    const state = next.pages[0]!.sections[index]!;
    if (state.state === "failed") throw new Error(JSON.stringify(state));
    return next;
  }, start);
}
const checklistOf = (...bodies: string[]): Checklist => specChecklist(specSections(bodies.map((body, index) => `${index + 1}. Part\n${body}`).join("")));
const compare = (body: string, reply: Reply): SectionComparison => compareBuild(checklistOf(body), buildOf(1, reply))[0]!;
const clean = { faults: [], unsure: [], leftOut: [], notChecked: [] };

describe("a build that follows its specification", () => {
  it("gives no fault, for a question and for a column", () => {
    const body = rows("K1 | Kennel name | Text | Yes | ", "K2 | Kennel type | Dropdown | Yes | Indoor, outdoor", "K3 | Licence number | Text | Conditional | Required where kennel type is outdoor", "K4 | Is it heated? | Yes/No | No | ");
    const columns = [
      item("Name", { text: "Kennel name", required: true }),
      item("Type", { text: "Kennel type", controlType: "DropDown", required: true, ...list("Indoor", "Outdoor") }),
      item("Licence", { text: "Licence number (outdoor only)", required: true }),
      item("HeatedYN", { text: "Is it heated", controlType: "YesNo" }),
    ];
    const reply = { operations: [addTable("PageKennel", "Kennels", [], { columns, text: "Kennels" })], conditions: [when("Kennels_Type", ["Outdoor"], "Kennels_Licence")] };
    const found = compare(body, reply);
    expect(found).toMatchObject({ sectionId: "section-1", state: "compared", ...clean });
    expect(found.matches.map(({ itemId, name }) => [itemId, name])).toEqual([["section-1/item:1", "Kennels_Name"], ["section-1/item:2", "Kennels_Type"], ["section-1/item:3", "Kennels_Licence"], ["section-1/item:4", "Kennels_HeatedYN"]]);
  });
});

describe("a missing or an invented question", () => {
  it("finds both", () => {
    const { faults, unsure } = compare(rows("K1 | Kennel name | Text | Yes | ", "K2 | Number of dogs | Number | Yes | "), { operations: [q("KennelName", "Kennel name"), q("Fax", "Fax line")] });
    expect(faults).toEqual([{ kind: "missing", itemId: "section-1/item:2", text: "Number of dogs" }, { kind: "invented", name: "Fax", text: "Fax line" }]);
    expect(unsure).toEqual([]);
  });

  it("keeps a question that the reply names with a reason apart, by its text or its reference", () => {
    const body = rows("K1 | Kennel name | Text | Yes | ", "K2 | Number of dogs | Number | Yes | ", "K3 | Vet on call | Text | Yes | ", "K4 | Fence height | Number | Yes | ");
    const { faults, leftOut } = compare(body, { operations: [q("KennelName", "Kennel name")], notBuilt: "The number of dogs is calculated. K3: SchemeServe knows the vet." });
    expect(leftOut).toEqual([
      { itemId: "section-1/item:2", text: "Number of dogs", reason: "The number of dogs is calculated." },
      { itemId: "section-1/item:3", text: "Vet on call", reason: "K3: SchemeServe knows the vet." },
    ]);
    expect(faults).toEqual([{ kind: "missing", itemId: "section-1/item:4", text: "Fence height" }]);
  });

  it("finds the missing questions of a section that built nothing", () => {
    const { faults, state } = compare(rows("K1 | Kennel name | Text | Yes | "), { notBuilt: "These are rules." });
    expect([state, faults.map(({ kind }) => kind)]).toEqual(["compared", ["missing"]]);
  });

  it("does not call a question invented when its words are in the text that code did not read", () => {
    const { faults, unsure } = compare(`Also ask the colour of the collar.\n\n${rows("K1 | Kennel name | Text | Yes | ")}`, { operations: [q("KennelName", "Kennel name"), q("Colour", "Collar colour"), q("Fax", "Fax line")] });
    expect(faults).toEqual([]);
    expect(unsure).toEqual([
      { why: "unread-text", item: null, built: [{ name: "Colour", text: "Collar colour" }] },
      { why: "unread-text", item: null, built: [{ name: "Fax", text: "Fax line" }] },
    ]);
  });

  it("does not call the columns of a table that the specification asks for invented", () => {
    const columns = [item("When", { text: "Date", controlType: "DatePicker" }), item("What", { text: "What happened" })];
    const { faults, notChecked } = compare(rows("K1 | Bite incidents | Table | No | Date, description"), { operations: [addTable("PageKennel", "Bites", [], { controlType: "TableControl", text: "Bite incidents", columns })] });
    expect(faults).toEqual([]);
    expect(notChecked).toEqual([{ itemId: "section-1/item:1", name: "Bites", what: "columns", text: "Date, description", isWords: true }]);
  });
});

describe("a match that is not certain", () => {
  it("gives both texts, and no fault", () => {
    const { faults, unsure, matches } = compare(rows("K1 | Number of dogs boarded | Text | Yes | "), { operations: [q("DogCount", "How many dogs are boarded?", "Number", { required: false })] });
    expect([faults, matches]).toEqual([[], []]);
    expect(unsure).toEqual([{ why: "reworded", item: { id: "section-1/item:1", text: "Number of dogs boarded" }, built: [{ name: "DogCount", text: "How many dogs are boarded?" }] }]);
  });

  it("does not choose between two questions with the same text", () => {
    const { faults, unsure } = compare(rows("K1 | Kennel name | Text | Yes | "), { operations: [q("KennelName", "Kennel name"), q("KennelName2", "Kennel name?")] });
    expect(faults).toEqual([]);
    expect(unsure).toMatchObject([{ why: "repeated", built: [{ name: "KennelName" }, { name: "KennelName2" }] }]);
  });

  it("uses the bracket when it separates two questions", () => {
    const { matches, faults } = compare(rows("K1 | Fee (dogs) | Text | Yes | ", "K2 | Fee (cats) | Text | Yes | "), { operations: [q("FeeCats", "Fee (cats)"), q("FeeDogs", "Fee (dogs)")] });
    expect(faults).toEqual([]);
    expect(matches.map(({ name }) => name)).toEqual(["FeeDogs", "FeeCats"]);
  });

  it("names the question that another section built", () => {
    const checklist = checklistOf(rows("K1 | Kennel name | Text | Yes | "), "Ask for the number of dogs.\n");
    const found = compareBuild(checklistOf(rows("K1 | Kennel name | Text | Yes | ", "K2 | Number of dogs | Text | Yes | "), "Ask it.\n"), buildOf(2, { operations: [q("KennelName", "Kennel name")] }, { operations: [q("Dogs", "Number of dogs")] }));
    expect(checklist.sections).toHaveLength(2);
    expect(found[0]).toMatchObject({ faults: [], unsure: [{ why: "other-section", built: [{ name: "Dogs" }] }] });
    expect(found[1]).toMatchObject({ state: "not-read", faults: [] });
  });
});

describe("the type and the options", () => {
  const typeFaults = (type: string, controlType: string, fields: object = {}) => compare(rows(`K1 | Kennel fact | ${type} | Yes | `), { operations: [q("Fact", "Kennel fact", controlType, fields)] }).faults;

  it.each<[string, string, object?]>([["Money", "Money"], ["Currency (GBP)", "Money"], ["Yes / No", "YesNoDropDown"], ["Yes/No", "Radio", list("Yes", "No")], ["Date", "InceptionDate"], ["Email", "Client.Email"], ["Drop-down", "Radio", list("A", "B")], ["Text area", "TextArea"], ["Address", "Client.Address"]])("accepts %s as %s", (type, controlType, fields = {}) => {
    expect(typeFaults(type, controlType, fields)).toEqual([]);
  });

  it("finds a wrong type", () => {
    expect(typeFaults("Money", "Text")).toEqual([{ kind: "type", itemId: "section-1/item:1", name: "Fact", asked: "Money", accepted: ["Money"], built: "Text" }]);
    expect(typeFaults("Yes/No", "Text").map(({ kind }) => kind)).toEqual(["type"]);
  });

  it("gives no fault for words with no mapping, and names them", () => {
    const { faults, notChecked } = compare(rows("K1 | Kennel fact | Slider | Yes | "), { operations: [q("Fact", "Kennel fact")] });
    expect(faults).toEqual([]);
    expect(notChecked).toEqual([{ itemId: "section-1/item:1", name: "Fact", what: "type", text: "Slider", isWords: true }]);
  });

  const options = (notes: string, ...built: string[]) => compare(rows(`K1 | Coat | Dropdown | Yes | ${notes}`), { operations: [q("Coat", "Coat", "DropDown", list(...built))] });

  it("compares the options with no regard to case, spaces, or hyphens", () => {
    expect(options("Non-shedding, wire/curly, Tier 1*", "non shedding", "Wire / curly", "Tier 1*")).toMatchObject(clean);
  });

  it("finds a missing and an added option", () => {
    expect(options("Short, long, wire, Tier 1*", "Short", "Wire", "Hairless", "Tier 1").faults).toEqual([{ kind: "options", itemId: "section-1/item:1", name: "Coat", missing: ["long", "Tier 1*"], added: ["Hairless", "Tier 1"] }]);
  });

  it("does not judge an option with more words, or a list that code cannot read", () => {
    expect(options("Short, wire", "Short", "Wire coat")).toMatchObject({ faults: [], notChecked: [{ what: "options", text: 'These answers can be the same: "wire" of the specification and "Wire coat" of the build.' }] });
    expect(options("Short is usual", "Short")).toMatchObject({ faults: [], notChecked: [{ what: "options", text: "Short is usual" }] });
  });

  it("finds a yes or no question with other answers", () => {
    expect(typeFaults("Yes/No", "DropDown", list("Yes", "No", "Maybe"))).toMatchObject([{ kind: "options", missing: [], added: ["Maybe"] }]);
  });
});

describe("the required setting", () => {
  it("finds each difference, and names the words that code does not understand", () => {
    const { faults, notChecked } = compare(rows("K1 | Name | Text | Yes | ", "K2 | Alias | Text | No | ", "K3 | Visits | Number | Entered by staff | "), {
      operations: [q("Name1", "Name", "Text", { required: false }), q("Alias", "Alias"), q("Visits", "Visits", "Number")],
    });
    expect(faults).toEqual([
      { kind: "required", itemId: "section-1/item:1", name: "Name1", asked: "required", expected: true, built: false },
      { kind: "required", itemId: "section-1/item:2", name: "Alias", asked: "optional", expected: false, built: true },
    ]);
    expect(notChecked).toEqual([{ itemId: "section-1/item:3", name: "Visits", what: "required", text: "Entered by staff", isWords: true }]);
  });
});

describe("the condition", () => {
  const body = (notes: string, required = "Conditional") => rows("K1 | Kennel type | Dropdown | Yes | Indoor, outdoor, other", "K2 | Is it heated? | Yes/No | Yes | ", `K3 | Licence number | Text | ${required} | ${notes}`);
  const operations = [q("KennelType", "Kennel type", "DropDown", list("Indoor", "Outdoor", "Other")), q("HeatedYN", "Is it heated?", "YesNo"), q("Licence", "Licence number")];
  const check = (notes: string, conditions: Condition[], required?: string) => compare(body(notes, required), { operations, conditions });

  it("finds a condition that the build does not have, also when code cannot read its words", () => {
    for (const notes of ["Required where kennel type is outdoor", "Required for big sites"]) {
      expect(check(notes, []).faults).toContainEqual({ kind: "condition", itemId: "section-1/item:3", name: "Licence", why: "none", asked: notes, reasons: [] });
    }
  });

  it("finds a condition with the wrong question or the wrong answer", () => {
    for (const wrong of [when("KennelType", ["Indoor"], "Licence"), when("KennelType", ["Outdoor", "Other"], "Licence"), when("HeatedYN", ["Yes"], "Licence")]) {
      expect(check("Required where kennel type is outdoor", [wrong]).faults).toMatchObject([{ kind: "condition", why: "different" }]);
    }
  });

  it.each([
    ["Required where kennel type is outdoor", when("KennelType", ["Outdoor"], "Licence")],
    ["Only if K1 = outdoor or other", when("KennelType", ["Outdoor", "Other"], "Licence")],
    ["If the answer to K2 is Yes", when("HeatedYN", ["Yes"], "Licence")],
    ["If yes to K2", when("HeatedYN", ["Yes"], "Licence")],
    ["When Is it heated? is No", when("HeatedYN", ["No"], "Licence")],
  ])("accepts the condition of %j", (notes, condition) => {
    expect(check(notes, [condition])).toMatchObject(clean);
  });

  it.each(["Required for outdoor kennels", "Required where kennel type is not outdoor", "If kennel type is outdoor and it is heated", ""])("does not guess the condition of %j", (notes) => {
    const found = check(notes, [when("KennelType", ["Outdoor"], "Licence")]);
    expect(found.faults).toEqual([]);
    expect(found.notChecked).toEqual([{ itemId: "section-1/item:3", name: "Licence", what: "condition", ...(notes === "" ? { text: expect.stringContaining("no words") } : { text: notes, isWords: true, isOnlyWords: true }) }]);
  });

  it("gives the reason of a condition that Assist could not build", () => {
    expect(check("Required where kennel type is outdoor", [when("KennelType", ["Garden"], "Licence")]).faults).toMatchObject([{ kind: "condition", why: "not-built", reasons: [expect.stringContaining("Garden")] }]);
  });

  it("names a condition that the row does not give, and it is not a fault", () => {
    expect(check("", [when("HeatedYN", ["Yes"], "Licence")], "Yes")).toMatchObject({ faults: [], notChecked: [{ what: "condition" }] });
    expect(check("Only used if open late", [when("HeatedYN", ["Yes"], "Licence")], "Yes")).toMatchObject({ faults: [], notChecked: [{ what: "condition" }] });
  });
});

// SchemeServe joins the conditions of one question with "or".
describe("two conditions of one question", () => {
  const BODY = rows("K1 | Kennel type | Dropdown | Yes | Farm, home", "K2 | Has a run? | Yes/No | Conditional | Required if kennel type is farm", "K3 | Length of the run | Number | Conditional | Required if has a run is yes");
  const type = q("KennelType", "Kennel type", "DropDown", list("Farm", "home"));
  const [run, length] = [q("RunYN", "Has a run?", "YesNo"), q("RunLength", "Length of the run", "Number")];
  const faultsOf = (body: string, conditions: Condition[], operations: object[] = [type, run, length]) => compare(body, { operations, conditions }).faults;
  const early = (faults: SectionComparison["faults"]) => faults.filter((fault) => fault.kind === "condition" && fault.why === "too-early");

  it("give a fault when one of them is always true while the other one is", () => {
    const found = faultsOf(BODY.replace("Required if has a run is yes", ""), [when("KennelType", ["Farm"], "RunYN", "RunLength"), when("RunYN", ["Yes"], "RunLength")]);
    expect(early(found)).toMatchObject([{ name: "RunLength" }]);
    expect(JSON.stringify(early(found))).toContain("KennelType");
  });

  it("give the fault also for a question with other words than the specification, and through more than one question", () => {
    const text = q("RunLength", "How long is the run of the dogs?", "Number");
    const chain = [when("KennelType", ["Farm"], "RunYN", "RunLength"), when("RunYN", ["Yes"], "GateYN"), when("GateYN", ["Yes"], "RunLength")];
    expect(early(faultsOf(BODY, chain, [type, run, q("GateYN", "Is there a gate?", "YesNo"), text]))).toMatchObject([{ name: "RunLength" }]);
  });

  it.each([
    "Required if kennel type is farm or has a run is yes",
    "Required when it is either a farm or a place with a run",
    "Required for a kennel type of farm that has a run",
  ])("give a line for the person and no fault when the words can ask for both: %s", (words) => {
    const { faults, notChecked } = compare(BODY.replace("Required if has a run is yes", words), { operations: [type, run, length], conditions: [when("KennelType", ["Farm"], "RunYN", "RunLength"), when("RunYN", ["Yes"], "RunLength")] });
    expect(early(faults)).toEqual([]);
    const lines = notChecked.filter(({ name, text }) => name === "RunLength" && text.includes("two conditions"));
    expect(lines).toHaveLength(1);
    expect(lines[0]!.text).toContain(words);
    expect(lines[0]!.text).toContain('"Kennel type"');
    expect(lines[0]!.text).not.toMatch(/KennelType|RunYN/);
  });

  it("give the fault when code cannot read the words, and they have no sign of two conditions", () => {
    expect(early(faultsOf(BODY.replace("Required if has a run is yes", "Required where the dogs can go outside"), [when("KennelType", ["Farm"], "RunYN", "RunLength"), when("RunYN", ["Yes"], "RunLength")]))).toHaveLength(1);
  });

  it("give one fault for a question that has another fault of its condition", () => {
    const found = faultsOf(BODY, [when("KennelType", ["Farm"], "RunYN", "RunLength"), when("RunYN", ["Yes"], "RunLength")]);
    expect(found.filter(({ kind }) => kind === "condition")).toHaveLength(1);
  });

  it.each([
    ["the other question always shows", [when("KennelType", ["Farm"], "RunLength"), when("RunYN", ["Yes"], "RunLength")]],
    ["the answers are others", [when("KennelType", ["Farm"], "RunYN"), when("KennelType", ["home"], "RunLength"), when("RunYN", ["Yes"], "RunLength")]],
    ["there is one condition only", [when("KennelType", ["Farm"], "RunYN"), when("RunYN", ["Yes"], "RunLength")]],
  ])("give no such fault when %s", (_name, conditions) => {
    expect(early(faultsOf(BODY, conditions))).toEqual([]);
  });
});

describe("a section with no result", () => {
  it("gives no fault for a section that did not run, or that the plan does not use", () => {
    const body = rows("K1 | Kennel name | Text | Yes | ");
    expect(compareBuild(checklistOf(body, body), buildOf(1, null)).map(({ sectionId, state, faults }) => [sectionId, state, faults])).toEqual([["section-1", "no-result", []], ["section-2", "not-in-plan", []]]);
  });
});

describe("a table that holds the questions of its section", () => {
  const dog = ["K1 | Dog name | Text | Yes | ", "K2 | Vet fee cover | Yes/No | Yes | ", "K3 | Vet fee limit | Money | Conditional | Required where vet fee cover selected"];
  const bites = "K4 | Bite details | Table | Conditional | Required if bites declared";
  const columns = (last: object) => [item("Name", { text: "Dog name", required: true }), item("VetYN", { text: "Vet fee cover", controlType: "YesNo", required: true }), item("VetLimit", { text: "Vet fee limit", controlType: "Money" }), last];
  const compared = (last: object, body = rows(...dog, bites)) => compare(body, { operations: [addTable("PageKennel", "Dogs", [], { columns: columns(last), text: "Dogs" })] });
  const conditionFaults = ({ faults }: SectionComparison) => faults.filter(({ kind }) => kind === "condition").map((fault) => "name" in fault && fault.name);

  it("is their place, also when the table inside a row is a text box in other words", () => {
    const found = compared(item("Bites", { text: "Bite details: each bite of this dog in the last 5 years", controlType: "TextArea" }));
    expect(found.matches.map(({ name }) => name)).toEqual(["Dogs_Name", "Dogs_VetYN", "Dogs_VetLimit"]);
    expect(conditionFaults(found)).toEqual(["Dogs_VetLimit"]);
  });

  it("gives a fault for a missing condition, also when code is not certain that the table is their place", () => {
    // The rows after the row of the missing table can be its columns.
    const found = compared(item("Other", { text: "Colour" }), rows(bites, ...dog));
    expect(found.matches).toEqual([]);
    expect(conditionFaults(found)).toEqual(["Dogs_VetLimit"]);
  });
});

describe("leftOutConditions", () => {
  const body = rows("K1 | Kennel type | Dropdown | Yes | Indoor, outdoor", "K2 | Licence number | Text | Conditional | Required where kennel type is outdoor", "K3 | Number of runs | Number | Yes | Only available where the owner has staff");
  const operations = [q("Type", "Kennel type", "DropDown", list("Indoor", "Outdoor")), q("Licence", "Licence number"), q("Runs", "Number of runs", "Number")];
  const left = (reply: Reply) => leftOutConditions(checklistOf(body), buildOf(1, reply)).map(({ text, words }) => [text, words]);

  it("names each question that the specification can hide and that always shows, with its words", () => {
    expect(left({ operations })).toEqual([["Licence number", "Required where kennel type is outdoor"], ["Number of runs", "Only available where the owner has staff"]]);
  });

  it("does not name a question with a condition, one with a condition that Assist cannot build, or one that is missing", () => {
    expect(left({ operations, conditions: [when("Type", ["Outdoor"], "Licence"), when("Type", ["Unknown"], "Runs")] })).toEqual([]);
    expect(left({ operations: operations.slice(0, 1) })).toEqual([]);
  });
});

describe("settingsOf", () => {
  const settings = (body: string, reply: Reply, gone?: ReadonlyMap<string, string>) => {
    const { optional, limited } = settingsOf(checklistOf(body), buildOf(1, reply), gone);
    return { optional: [...optional], limited: [...limited] };
  };
  const body = rows("K1 | Kennel type | Dropdown | Yes | Indoor, outdoor", "K2 | Licence number | Text | Conditional | Required where kennel type is outdoor", "K3 | Is it heated? | Yes/No | No | ");
  const operations = [q("Type", "Kennel type", "DropDown", list("Indoor", "Outdoor")), q("Licence", "Licence number"), q("HeatedYN", "Is it heated?", "YesNo")];

  it("gives the questions that the specification makes optional, and the ones for some clients that always show", () => {
    expect(settings(body, { operations })).toEqual({ optional: ["HeatedYN"], limited: [["Licence", "Required where kennel type is outdoor"]] });
  });

  it("gives the section of each question, and not of one that the person took out", () => {
    const { sections } = settingsOf(checklistOf(body), buildOf(1, { operations }), new Map([["HeatedYN", "WarmYN"]]));
    expect([...sections]).toEqual([["Type", "section-1"], ["Licence", "section-1"]]);
  });

  it("does not give a question with its condition, and gives one with a condition that Assist cannot build", () => {
    expect(settings(body, { operations, conditions: [when("Type", ["Outdoor"], "Licence")] }).limited).toEqual([]);
    expect(settings(body, { operations, conditions: [when("Type", ["Unknown"], "Licence")] }).limited.map(([name]) => name)).toEqual(["Licence"]);
  });

  it("uses the name of the question that stays when the person took one out", () => {
    expect(settings(body, { operations }, new Map([["HeatedYN", "WarmYN"], ["Licence", "Permit"]]))).toMatchObject({ optional: ["WarmYN"], limited: [["Permit", expect.any(String)]] });
  });

  // "If more than half ... are puppies" only says the question again. It does not say which clients it is for.
  it("does not take words that repeat the question as a limit", () => {
    const [item] = checklistOf(rows("K1 | Are more than half of the dogs puppies? | Yes/No |  | ")).sections[0]!.items;
    const limited = (text: string) => {
      const checklist = checklistOf(rows("K1 | Are more than half of the dogs puppies? | Yes/No |  | "));
      checklist.sections[0]!.items = [{ ...item!, required: null, condition: null, doubt: { text, canHide: true } }];
      return [...settingsOf(checklist, buildOf(1, { operations: [q("PuppiesYN", "Are more than half of the dogs puppies?", "YesNo")] })).limited.keys()];
    };
    expect(limited("If more than half of the dogs are puppies, add 10% to the price")).toEqual([]);
    expect(limited("If the kennel breeds dogs")).toEqual(["PuppiesYN"]);
  });
});
