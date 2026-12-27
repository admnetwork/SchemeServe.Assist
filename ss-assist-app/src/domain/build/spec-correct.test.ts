import { describe, expect, it } from "vitest";
import { addColumns, addPage, addTable, item } from "../../../test/spec-build";
import { checklistOf, correction, fieldOf, kennel, list, pageNames, q, rows, triggersOf, version, when, type Reply } from "../../../test/spec-kennel";
import { compareBuild } from "./spec-compare";
import { applyCorrection, correctionReplySchema, faultId, parseCorrectionReply, sendableFaults } from "./spec-correct";
import { conditionRecords, type SpecBuild } from "./spec-build";
import type { Checklist } from "./spec-checklist";
import { setRequired } from "./spec-required";

// The correction of the faults of one section (slice 11 Task 33). All values are synthetic.

const S1 = "section-1";

function correct(checklist: Checklist, from: SpecBuild, reply: object, sectionId = S1) {
  const build = setRequired(from, checklist).build;
  const faults = sendableFaults(compareBuild(checklist, build), sectionId);
  const parsed = parseCorrectionReply(correction(reply));
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
  const before = structuredClone(build);
  const result = applyCorrection({ build, checklist, sectionId, faults, reply: parsed.reply });
  expect(build).toEqual(before);
  return { ...result, start: build, faults };
}
const faultsOf = (checklist: Checklist, build: SpecBuild) => compareBuild(checklist, build).flatMap(({ faults }) => faults);

const ALARM = checklistOf(rows("K1 | Alarm type | Dropdown | Yes | None, bell, monitored", "K2 | Monitoring firm | Text | Conditional | Required where alarm type is monitored", "K3 | Kennel name | Text | Yes | "));
const alarmBuild = (...options: string[]) =>
  kennel({ operations: [q("AlarmType", "Alarm type", "DropDown", list(...options)), q("Firm", "Monitoring firm"), q("KennelName", "Kennel name")], conditions: [when("AlarmType", [options.at(-1)!], "Firm")] });

describe("a question that shows too early", () => {
  const checklist = checklistOf(rows("K1 | Kennel type | Dropdown | Yes | Farm, home", "K2 | Has a run? | Yes/No | Conditional | Required if kennel type is farm", "K3 | Length of the run | Number | Yes | "));
  const build = () => kennel({ operations: [q("KennelType", "Kennel type", "DropDown", list("Farm", "home")), q("RunYN", "Has a run?", "YesNo"), q("RunLength", "Length of the run", "Number")], conditions: [when("KennelType", ["Farm"], "RunYN", "RunLength"), when("RunYN", ["Yes"], "RunLength")] });

  it("gets the one condition of the reply in the place of both", () => {
    const result = correct(checklist, build(), { conditions: [when("RunYN", ["Yes"], "RunLength")] });
    expect(result.notKept).toBeNull();
    expect(conditionRecords(result.build).filter(({ target }) => target === "RunLength").map(({ question }) => question)).toEqual(["RunYN"]);
    expect(result.corrected.map(faultId)).toEqual(["condition:section-1/item:3"]);
  });
});

describe("a new version of a question", () => {
  it("corrects the type in place, and keeps the required setting of the record", () => {
    const checklist = checklistOf(rows("K1 | Kennel name | Text | Yes | ", "K2 | Number of dogs | Number | Yes | ", "K3 | Alias | Text | No | "));
    const result = correct(checklist, kennel({ operations: [q("KennelName", "Kennel name"), q("Dogs", "Number of dogs"), q("Alias", "Alias")] }), { questions: [version("Dogs", "Number of dogs", "Number")] });
    expect(result.notKept).toBeNull();
    expect(pageNames(result.build)).toEqual(["KennelName", "Dogs", "Alias"]);
    expect(fieldOf(result.build, "Dogs")).toMatchObject({ controlType: "Number", required: true });
    expect(result.changes).toEqual([{ kind: "changed", name: "Dogs", before: { text: "Number of dogs", type: "Text", options: [] }, after: { text: "Number of dogs", type: "Number", options: [] } }]);
    expect(result.corrected.map(faultId)).toEqual(["type:section-1/item:2"]);
    expect(faultsOf(checklist, result.build)).toEqual([]);
  });

  it("corrects a column in place, and keeps the key of its table", () => {
    const checklist = checklistOf(rows("K1 | Dog name | Text | Yes | ", "K2 | Breed size | Dropdown | Yes | Small, large"));
    const columns = [item("Name", { text: "Dog name", controlType: "Number" }), item("Size", { text: "Breed size", controlType: "DropDown", ...list("Small", "Giant") })];
    const result = correct(checklist, kennel({ operations: [addTable("PageKennel", "Dogs", [], { columns, text: "Dogs", keyColumn: "Name" })] }), { questions: [version("Dogs_Name", "Dog name"), version("Dogs_Size", "Breed size", "DropDown", "Small", "Large")] });
    expect(result.notKept).toBeNull();
    expect(fieldOf(result.build, "Dogs")).toMatchObject({ columns: [{ formName: "Name", controlType: "Text", key: true }, { formName: "Size", options: [{ value: "Small" }, { value: "Large" }] }] });
  });

  it("refuses and records a change to a question with no fault, and keeps the other changes", () => {
    const checklist = checklistOf(rows("K1 | Kennel name | Text | Yes | ", "K2 | Number of dogs | Number | Yes | "));
    const result = correct(checklist, kennel({ operations: [q("KennelName", "Kennel name"), q("Dogs", "Number of dogs")] }), { questions: [version("KennelName", "Name"), version("Dogs", "Number of dogs", "Number")] });
    expect(result.refused).toEqual([{ what: "question", name: "KennelName", why: "no-fault" }]);
    expect(fieldOf(result.build, "KennelName")).toEqual(fieldOf(result.start, "KennelName"));
    expect(fieldOf(result.build, "Dogs")?.controlType).toBe("Number");
  });

  it("adds a yes/no question whose options say only Yes and No", () => {
    const checklist = checklistOf(rows("K1 | Kennel name | Text | Yes | ", "K2 | Has a run? | Yes/No | Yes | "));
    const result = correct(checklist, kennel({ operations: [q("KennelName", "Kennel name")] }), { operations: [q("RunYN", "Has a run?", "YesNo", list("No", "Yes"))] });
    expect(result.refused).toEqual([]);
    expect(fieldOf(result.build, "RunYN")).toMatchObject({ controlType: "YesNo" });
  });

  it("does not change a question into a table", () => {
    const checklist = checklistOf(rows("K1 | List of dogs | Table | Yes | "));
    const result = correct(checklist, kennel({ operations: [q("Dogs", "List of dogs", "Number")] }), { questions: [version("Dogs", "List of dogs", "MultiPage")] });
    expect(result.refused).toEqual([{ what: "question", name: "Dogs", why: "table-type" }]);
    expect(result.build).toBe(result.start);
  });

  it("keeps the set when the new version breaks a rule of SchemeServe", () => {
    const result = correct(ALARM, alarmBuild("None", "Bell", "Radio"), { questions: [version("AlarmType", "Alarm type", "DropDown")] });
    expect(result.notKept).toMatchObject({ kind: "not-applied" });
    expect(result.build).toBe(result.start);
    expect(result.changes).toEqual([]);
  });
});

describe("a part of the reply that SchemeServe does not accept", () => {
  const checklist = checklistOf(rows("K1 | Kennel name | Text | Yes | ", "K2 | Kennel total | Number | Yes | ", "K3 | Correspondence address | Address | Yes | ", "K4 | Vet name | Text | Conditional | Only when there is a total"));
  const start = () => kennel({ operations: [q("KennelName", "Kennel name", "Number")] });

  it("gives a reserved name a free one, and loses no question of the reply", () => {
    const operations = [q("Total", "Kennel total", "Number"), q("CorrespondenceAddress", "Correspondence address", "Address")];
    const result = correct(checklist, start(), { operations });
    expect(result.notKept).toBeNull();
    expect(pageNames(result.build)).toEqual(["KennelName", "Total2", "CorrespondenceAddress2"]);
    expect(result.renamed).toMatchObject([{ from: "Total", to: "Total2", why: "reserved" }, { from: "CorrespondenceAddress", to: "CorrespondenceAddress2", why: "reserved" }]);
  });

  it("lets the conditions of the reply follow the new name", () => {
    const list3 = checklistOf(rows("K1 | Notes kept | Yes/No | Yes | ", "K2 | Vet name | Text | Conditional | Only when notes kept is Yes"));
    const result = correct(list3, kennel({ operations: [q("Vet", "Vet name")] }), { operations: [q("Notes", "Notes kept", "YesNo")], conditions: [when("Notes", ["Yes"], "Vet")] });
    expect(result.notKept).toBeNull();
    expect(triggersOf(result.build, "Vet")).toEqual([[["Notes2", "Yes"]]]);
  });

  it("keeps the other changes when one new question or one new version does not apply", () => {
    const result = correct(checklist, start(), { questions: [version("KennelName", "Kennel name", "Slider")], operations: [q("KennelTotal", "Kennel total", "Slider"), q("Post", "Correspondence address", "Address")] });
    expect(result.notKept).toBeNull();
    expect(pageNames(result.build)).toEqual(["KennelName", "Post"]);
    expect(result.refused).toMatchObject([{ what: "question", name: "KennelName", why: "not-applied", problems: [{}] }, { what: "add", text: "Kennel total", why: "not-applied", problems: [{}] }]);
  });

  it("keeps the good columns of a table, and leaves out only the wrong one", () => {
    const dogs = checklistOf(rows("K1 | Dog name | Text | Yes | ", "K2 | Dog weight | Number | Yes | "));
    const columns = [item("Name", { text: "Dog name" }), item("Weight", { text: "Dog weight", controlType: "Slider" })];
    const result = correct(dogs, kennel({ operations: [q("Other", "Unrelated fact")] }), { operations: [addTable("PageKennel", "Dogs", [], { columns, text: "Dogs" })] });
    expect(result.notKept).toBeNull();
    expect(fieldOf(result.build, "Dogs_Name")).toBeDefined();
    expect(result.refused).toMatchObject([{ what: "add", text: "Dog weight", why: "not-applied" }]);
  });

  it("uses nothing when no part applies", () => {
    const result = correct(checklist, start(), { operations: [q("KennelTotal", "Kennel total", "Slider")] });
    expect(result.notKept).toMatchObject({ kind: "not-applied" });
    expect(result.build).toBe(result.start);
  });
});

describe("the conditions of the other questions", () => {
  it("does not keep new options that break the condition of another question", () => {
    const checklist = checklistOf(rows("K1 | Alarm type | Dropdown | Yes | None, bell, monitored", "K2 | Monitoring firm | Text | Yes | Ask when it applies"));
    const result = correct(checklist, alarmBuild("None", "Bell", "Linked"), { questions: [version("AlarmType", "Alarm type", "DropDown", "None", "Bell", "Monitored")] });
    expect(result.notKept).toEqual({ kind: "condition-lost", names: ["Firm"] });
    expect(result.build).toBe(result.start);
  });

  it("lets the reply give the condition of a question that depends on a changed question", () => {
    const result = correct(ALARM, alarmBuild("None", "Bell", "Linked"), {
      questions: [version("AlarmType", "Alarm type", "DropDown", "None", "Bell", "Monitored")],
      conditions: [when("AlarmType", ["Monitored"], "Firm"), when("AlarmType", ["None"], "KennelName")],
    });
    expect(result.notKept).toBeNull();
    expect(triggersOf(result.build, "Firm")).toEqual([[["AlarmType", "Monitored"]]]);
    expect(result.refused).toEqual([{ what: "condition", name: "KennelName", why: "no-fault" }]);
    expect(fieldOf(result.build, "Firm")?.required).toBe(true);
    expect(faultsOf(ALARM, result.build)).toEqual([]);
  });
});

describe("a condition", () => {
  const start = (...conditions: Reply["conditions"] & object[]) => kennel({ operations: [q("AlarmType", "Alarm type", "DropDown", list("None", "Bell", "Monitored")), q("Firm", "Monitoring firm"), q("KennelName", "Kennel name")], conditions });

  it("adds the missing one, and code then sets required", () => {
    const result = correct(ALARM, start(), { conditions: [when("AlarmType", ["Monitored"], "Firm")] });
    expect(fieldOf(result.start, "Firm")?.required).toBe(false);
    expect(fieldOf(result.build, "Firm")).toMatchObject({ required: true, resetIfHidden: true });
    expect(result.changes).toEqual([{ kind: "condition", name: "Firm", text: "Monitoring firm", before: null, after: '"Alarm type" is Monitored' }]);
    expect(result.required).toEqual([expect.objectContaining({ name: "Firm", required: true })]);
  });

  it("replaces a wrong one", () => {
    const result = correct(ALARM, start(when("AlarmType", ["Bell"], "Firm")), { conditions: [when("AlarmType", ["Monitored"], "Firm")] });
    expect(triggersOf(result.build, "Firm")).toEqual([[["AlarmType", "Monitored"]]]);
    expect(result.changes).toMatchObject([{ before: '"Alarm type" is Bell', after: '"Alarm type" is Monitored' }]);
  });
});

describe("a question with more than one answer", () => {
  const checklist = checklistOf(rows("K1 | Kennel name | Text | Yes | ", "K2 | Services | Checkboxes: Boarding, grooming, training | Yes | ", "K3 | Vet name | Text | Yes | "));
  const box = (name: string, text: string) => q(name, text, "CheckBox", { required: false });

  it("gets the tick box that is missing, before the next question of the specification", () => {
    const result = correct(checklist, kennel({ operations: [q("KennelName", "Kennel name"), box("Boarding", "Boarding"), box("Grooming", "Grooming"), q("Vet", "Vet name")] }), { operations: [box("Training", "Training")] });
    expect(result.faults).toMatchObject([{ kind: "options", missing: ["training"] }]);
    expect(result.notKept).toBeNull();
    expect(result.refused).toEqual([]);
    expect(pageNames(result.build)).toEqual(["KennelName", "Boarding", "Grooming", "Training", "Vet"]);
    expect(faultsOf(checklist, result.build)).toEqual([]);
  });

  it("can become tick boxes when the build has a list", () => {
    const result = correct(checklist, kennel({ operations: [q("KennelName", "Kennel name"), q("Services", "Services", "DropDown", list("Boarding", "Grooming", "Training")), q("Vet", "Vet name")] }), {
      questions: [version("Services", "Services: boarding", "CheckBox")],
      operations: [box("Grooming", "Services: grooming"), box("Training", "Services: training")],
    });
    expect(result.faults.map(({ kind }) => kind)).toContain("type");
    expect(result.notKept).toBeNull();
    expect(pageNames(result.build)).toEqual(["KennelName", "Services", "Grooming", "Training", "Vet"]);
    expect(faultsOf(checklist, result.build)).toEqual([]);
  });
});

describe("two wordings of one question", () => {
  const checklist = checklistOf(rows("K1 | Kennel name | Text | Yes | ", "K2 | Annual turnover | Money | Yes | "));
  const start = () => kennel({ operations: [q("KennelName", "Kennel name"), q("Revenue", "What is your yearly revenue?", "Money")] });
  const REASON = '"Annual turnover" and "What is your yearly revenue?" are the same question.';
  const BOTH = [{ fault: "missing:section-1/item:2", reason: REASON }, { fault: "invented:Revenue", reason: REASON }];

  it("go in one call, and a reason for both keeps the build", () => {
    const result = correct(checklist, start(), { reasons: BOTH });
    expect(result.faults.map(faultId)).toEqual(BOTH.map(({ fault }) => fault));
    expect(result.build).toBe(result.start);
    expect(result.reasons).toEqual(BOTH);
    expect(result.notKept).toBeNull();
  });

  it("are not added or removed when the reply also gives a reason", () => {
    const result = correct(checklist, start(), { reasons: BOTH, remove: ["Revenue"], operations: [q("Turnover", "Annual turnover", "Money")] });
    expect(result.build).toBe(result.start);
    expect(result.refused).toEqual([{ what: "remove", name: "Revenue", why: "has-reason" }, { what: "add", name: "Turnover", text: "Annual turnover", why: "has-reason" }]);
  });
});

describe("a missing question", () => {
  const checklist = checklistOf(rows("K1 | Kennel name | Text | Yes | ", "K2 | Number of dogs | Number | Yes | ", "K3 | Alias | Text | No | "), rows("K4 | Vet name | Text | Yes | "));
  const start = () => kennel({ operations: [q("KennelName", "Kennel name"), q("Alias", "Alias")] }, { operations: [q("Vet", "Vet name")] });

  it("goes to its place in the order of the specification, and belongs to the section", () => {
    const result = correct(checklist, start(), { operations: [q("Dogs", "Number of dogs", "Number", { required: false })] });
    expect(pageNames(result.build)).toEqual(["KennelName", "Dogs", "Alias", "Vet"]);
    expect(result.build.pages[0]!.sections[0]).toMatchObject({ state: "built", items: expect.arrayContaining([expect.objectContaining({ sectionId: S1, formName: "Dogs" })]) });
    expect(result.changes).toEqual([{ kind: "added", name: "Dogs", after: { text: "Number of dogs", type: "Number", options: [] } }]);
    expect(fieldOf(result.build, "Dogs")?.required).toBe(true);
    // Code sets it, and the person sees the question as a new one.
    expect(result.required).toEqual([]);
  });

  it("builds a section that built nothing, with its page", () => {
    const one = checklistOf(rows("K1 | Kennel name | Text | Yes | "));
    const empty = kennel({ notBuilt: "Nothing to ask." });
    const result = correct(one, empty, { operations: [addPage("PageKennel", "Kennel"), q("KennelName", "Kennel name")] });
    expect(pageNames(result.build)).toEqual(["KennelName"]);
    expect(result.build.pages[0]!.sections[0]).toMatchObject({ state: "built", notBuilt: "Nothing to ask." });
  });

  it("refuses a question that the specification does not ask for", () => {
    const result = correct(checklist, start(), { operations: [q("Fax", "Fax line"), q("Dogs", "Number of dogs", "Number"), q("Dogs2", "Number of dogs", "Number")] });
    expect(result.refused).toEqual([{ what: "add", name: "Fax", text: "Fax line", why: "no-missing" }, { what: "add", name: "Dogs2", text: "Number of dogs", why: "no-missing" }]);
    expect(result.notKept).toBeNull();
    expect(pageNames(result.build)).toEqual(["KennelName", "Dogs", "Alias", "Vet"]);
  });

  it("adds a table with only the columns that the specification asks for", () => {
    const table = addTable("PageKennel", "Pack", [], { text: "Pack", columns: [item("Dogs", { text: "Number of dogs", controlType: "Number" }), item("Fax", { text: "Fax line" })], keyColumn: "Fax" });
    const result = correct(checklist, start(), { operations: [table] });
    expect(result.refused).toEqual([{ what: "add", name: "Pack_Fax", text: "Fax line", why: "no-missing" }]);
    expect(result.notKept).toBeNull();
    expect((fieldOf(result.build, "Pack") as { columns: unknown[] }).columns).toHaveLength(1);
  });

  it("refuses each added question when the section has no missing question", () => {
    const result = correct(ALARM, alarmBuild("None", "Bell", "Linked"), { operations: [q("Fax", "Fax line"), addColumns("Dogs", "Fax")] });
    expect(result.refused).toMatchObject([{ what: "add", name: "Fax", why: "no-missing" }, { what: "add", name: "Dogs_Fax", why: "no-missing" }]);
    expect(result.notKept).toBeNull();
  });
});

describe("an invented question", () => {
  const checklist = checklistOf(rows("K1 | Kennel name | Text | Yes | ", "K2 | Alias | Text | No | "));

  it("goes away only when the reply removes it, with its triggers and its conditions", () => {
    const start = kennel({ operations: [q("KennelName", "Kennel name"), q("OpenYN", "Open to visitors", "YesNo"), q("Fax", "Fax line"), q("Alias", "Alias")], conditions: [when("OpenYN", ["Yes"], "Fax")] });
    const result = correct(checklist, start, { remove: ["Fax", "KennelName"] });
    expect(pageNames(result.build)).toEqual(["KennelName", "OpenYN", "Alias"]);
    expect(triggersOf(result.build, "Fax")).toEqual([]);
    expect(result.refused).toEqual([{ what: "remove", name: "KennelName", why: "not-invented" }]);
    expect(result.changes).toEqual([{ kind: "removed", name: "Fax", before: { text: "Fax line", type: "Text", options: [] } }]);
    expect(JSON.stringify(result.build)).not.toContain("Fax");
    // Code calls OpenYN invented too, but the reply does not remove it.
    expect(faultsOf(checklist, result.build)).toEqual([{ kind: "invented", name: "OpenYN", text: "Open to visitors" }]);
  });

  it("takes the conditions that test it away, and the questions that it hid always show with the required setting of the specification", () => {
    const needed = checklistOf(rows("K1 | Kennel name | Text | Yes | ", "K2 | Alias | Text | Yes | ", "K3 | Note | Text | No | "));
    const start = kennel({ operations: [q("KennelName", "Kennel name"), q("OpenYN", "Open to visitors", "YesNo"), q("Alias", "Alias"), q("Note", "Note")], conditions: [when("OpenYN", ["Yes"], "Alias", "Note")] });
    const result = correct(needed, start, { remove: ["OpenYN"] });
    expect(result.notKept).toBeNull();
    expect(pageNames(result.build)).toEqual(["KennelName", "Alias", "Note"]);
    expect(result.build.set.questionPages.flatMap(({ questionTriggers }) => questionTriggers)).toEqual([]);
    expect(["Alias", "Note"].map((name) => fieldOf(result.build, name))).toMatchObject([{ required: true, resetIfHidden: false }, { required: false, resetIfHidden: false }]);
    expect(JSON.stringify(result.build)).not.toContain("OpenYN");
    expect(faultsOf(needed, result.build)).toEqual([]);
    expect(result.changes).toMatchObject([{ kind: "removed", name: "OpenYN" }, { kind: "condition", name: "Alias", after: null }, { kind: "condition", name: "Note", after: null }]);
  });

  it("leaves each other condition of a question that it hid", () => {
    const start = kennel({ operations: [q("KennelName", "Kennel name"), q("OpenYN", "Open to visitors", "YesNo"), q("CafeYN", "Is there a cafe?", "YesNo"), q("Alias", "Alias")], conditions: [when("OpenYN", ["Yes"], "Alias"), when("CafeYN", ["Yes"], "Alias")] });
    const result = correct(checklist, start, { remove: ["OpenYN"] });
    expect(result.notKept).toBeNull();
    expect(triggersOf(result.build, "Alias")).toHaveLength(1);
    expect(JSON.stringify(result.build)).not.toContain("OpenYN");
  });

  it("builds no condition on it when the reply also takes it out", () => {
    const start = kennel({ operations: [q("KennelName", "Kennel name"), q("OpenYN", "Open to visitors", "YesNo")] });
    const result = correct(checklist, start, { remove: ["OpenYN"], operations: [q("Alias", "Alias")], conditions: [when("OpenYN", ["Yes"], "Alias")] });
    expect(result.build.set.questionPages.flatMap(({ questionTriggers }) => questionTriggers)).toEqual([]);
  });

  it("can get the words of the missing question in place of a removal", () => {
    const start = kennel({ operations: [q("KennelName", "Kennel name"), q("Alias", "Trading style")] });
    const result = correct(checklist, start, { questions: [version("Alias", "Alias")] });
    expect(result.corrected.map(faultId)).toEqual(["missing:section-1/item:2", "invented:Alias"]);
    expect(result.changes).toMatchObject([{ kind: "changed", before: { text: "Trading style" }, after: { text: "Alias" } }]);
  });

  it("takes the page with it when no question is left, and gives the section a reason", () => {
    const result = correct(checklistOf(`${rows("K1 | Kennel name | Text | Yes | ")}`), kennel({ operations: [q("Fax", "Fax line")], notBuilt: "The kennel name is on the case." }), { remove: ["Fax"] });
    expect(result.build.set.questionPages.map(({ questionPageId }) => questionPageId)).not.toContain("PageKennel");
    expect(result.build.pages[0]!.sections[0]).toEqual({ sectionId: S1, state: "not-built", reason: "The kennel name is on the case." });
  });

  it("keeps the key column of a table", () => {
    const start = kennel({ operations: [addTable("PageKennel", "Dogs", [], { columns: [item("Tag", { text: "Chip tag" }), item("Name", { text: "Kennel name" }), item("Alias", { text: "Alias" })], text: "Dogs", keyColumn: "Tag" })] });
    const result = correct(checklist, start, { remove: ["Dogs_Tag"] });
    expect(result.refused).toEqual([{ what: "remove", name: "Dogs_Tag", why: "key-column" }]);
  });
});

describe("a reason", () => {
  const checklist = checklistOf(rows("K1 | Kennel name | Text | Yes | ", "K2 | Number of dogs | Number | Yes | "));

  it("stays with its fault, and a reason for an unknown fault has no effect", () => {
    const result = correct(checklist, kennel({ operations: [q("Dogs", "Number of dogs")] }), {
      questions: [version("Dogs", "Number of dogs", "Number")],
      reasons: [{ fault: "missing:section-1/item:1", reason: " The case has the name. " }, { fault: "type:other", reason: "What?" }],
    });
    expect(result.reasons).toEqual([{ fault: "missing:section-1/item:1", reason: "The case has the name." }]);
  });

  it("stays when the changes are not kept", () => {
    const result = correct(checklist, kennel({ operations: [q("Dogs", "Number of dogs")] }), { questions: [version("Dogs", "Number of dogs", "TextArea")], reasons: [{ fault: "missing:section-1/item:1", reason: "The case has the name." }] });
    expect(result.notKept).toEqual({ kind: "corrects-nothing" });
    expect(result.reasons).toHaveLength(1);
  });
});

describe("sendableFaults", () => {
  it("gives no required fault, because code sets it, and no fault of another section", () => {
    const checklist = checklistOf(rows("K1 | Kennel name | Text | Yes | "), rows("K2 | Alias | Text | No | "));
    const build = kennel({ operations: [q("KennelName", "Kennel name", "Text", { required: false })] }, { notBuilt: "None." });
    const all = compareBuild(checklist, build);
    expect(sendableFaults(all, S1)).toEqual([]);
    expect(sendableFaults(all, "section-2").map(faultId)).toEqual(["missing:section-2/item:1"]);
  });
});

describe("the schema and the parser of the reply", () => {
  it("offers a page only when the set does not have it, and no add-option", () => {
    const ops = (pageId: string | null) => JSON.stringify(correctionReplySchema(pageId)).match(/"enum":\["(add-[a-z]+)"\]/g);
    expect(ops("PageKennel")!.join()).not.toMatch(/add-page|add-option/);
    expect(ops(null)!.join()).toMatch(/add-page/);
  });

  it("refuses another key, a missing key, an option without a value, and add-option", () => {
    const ok = (value: unknown) => parseCorrectionReply(value).ok;
    expect(ok(correction({}))).toBe(true);
    expect(ok({ ...correction({}), extra: 1 })).toBe(false);
    expect(ok({ questions: [] })).toBe(false);
    expect(ok(null)).toBe(false);
    expect(ok(correction({ questions: [{ ...version("A", "A"), options: [{ key: "a" }] }] }))).toBe(false);
    expect(ok(correction({ questions: [{ ...version("A", "A"), required: true }] }))).toBe(false);
    expect(ok(correction({ remove: [1] }))).toBe(false);
    expect(ok(correction({ reasons: [{ fault: "x", reason: " " }] }))).toBe(false);
    expect(ok(correction({ operations: [{ op: "add-option", formName: "A", option: { key: "a", value: "a" } }] }))).toBe(false);
  });
});

describe("the tick boxes of one question", () => {
  it("are optional after a list becomes tick boxes, and the change has a record", () => {
    const checklist = checklistOf(rows("K1 | Services | Checkboxes: Boarding, grooming | Yes | "));
    const result = correct(checklist, kennel({ operations: [q("Services", "Services", "DropDown", list("Boarding", "Grooming"))] }), {
      questions: [version("Services", "Services: boarding", "CheckBox")],
      operations: [q("Grooming", "Services: grooming", "CheckBox")],
    });
    expect(result.notKept).toBeNull();
    expect([fieldOf(result.build, "Services")?.required, fieldOf(result.build, "Grooming")?.required]).toEqual([false, false]);
    expect(result.required).toMatchObject([{ name: "Services", required: false }]);
  });
});

describe("a question with two conditions and no fault", () => {
  const checklist = checklistOf(rows("K1 | Alarm type | Dropdown | Yes | None, bell, monitored", "K2 | Kennel size | Dropdown | Yes | Small, large", "K3 | Monitoring firm | Text | Yes | Ask when it applies"));
  const start = () =>
    kennel({
      operations: [q("AlarmType", "Alarm type", "DropDown", list("None", "Bell", "Linked")), q("Size", "Kennel size", "DropDown", list("Small", "Large")), q("Firm", "Monitoring firm")],
      conditions: [when("AlarmType", ["Linked"], "Firm"), when("Size", ["Large"], "Firm")],
    });
  const questions = [version("AlarmType", "Alarm type", "DropDown", "None", "Bell", "Monitored")];

  it("keeps the condition on the question that did not change", () => {
    const result = correct(checklist, start(), { questions, conditions: [when("AlarmType", ["Monitored"], "Firm")] });
    expect(result.notKept).toBeNull();
    expect(triggersOf(result.build, "Firm").flat(1)).toEqual(expect.arrayContaining([["AlarmType", "Monitored"], ["Size", "Large"]]));
    expect(result.changes.at(-1)).toMatchObject({ kind: "condition", before: expect.stringContaining('"Kennel size" is Large'), after: expect.stringContaining('"Kennel size" is Large') });
  });

  it("refuses a new condition on that question, and says nothing when the reply only repeats it", () => {
    const again = correct(checklist, start(), { questions, conditions: [when("AlarmType", ["Monitored"], "Firm"), when("Size", ["Large"], "Firm")] });
    expect(again.refused).toEqual([]);
    expect(triggersOf(again.build, "Firm")).toHaveLength(2);
    const other = correct(checklist, start(), { questions, conditions: [when("AlarmType", ["Monitored"], "Firm"), when("Size", ["Small"], "Firm")] });
    expect(other.refused).toEqual([{ what: "condition", name: "Firm", why: "no-fault" }]);
    expect(triggersOf(other.build, "Firm").flat(1)).toContainEqual(["Size", "Large"]);
  });
});

describe("the parts of a question that a fault permits", () => {
  it("are not the type or the options for a condition fault", () => {
    const start = kennel({ operations: [q("AlarmType", "Alarm type", "DropDown", list("None", "Bell", "Monitored")), q("Firm", "Monitoring firm"), q("KennelName", "Kennel name")] });
    const result = correct(ALARM, start, { questions: [version("Firm", "Monitoring firm", "TextArea")], conditions: [when("AlarmType", ["Monitored"], "Firm")] });
    expect(result.refused).toEqual([{ what: "question", name: "Firm", why: "no-fault" }]);
    expect(result.notKept).toBeNull();
    expect(fieldOf(result.build, "Firm")?.controlType).toBe("Text");
    expect(triggersOf(result.build, "Firm")).toHaveLength(1);
  });

  it("are only the options for an options fault", () => {
    const result = correct(ALARM, alarmBuild("None", "Bell", "Linked"), { questions: [version("AlarmType", "Kind of alarm", "Radio", "None", "Bell", "Monitored")], conditions: [when("AlarmType", ["Monitored"], "Firm")] });
    expect(result.refused).toEqual([{ what: "question", name: "AlarmType", why: "no-fault", parts: ["text", "type"] }]);
    expect(result.notKept).toBeNull();
    expect(fieldOf(result.build, "AlarmType")).toMatchObject({ text: "Alarm type", controlType: "DropDown", options: [{ value: "None" }, { value: "Bell" }, { value: "Monitored" }] });
  });

  it("are the type and the options that it needs for a type fault", () => {
    const checklist = checklistOf(rows("K1 | Breed size | Dropdown | Yes | Small, large"));
    const result = correct(checklist, kennel({ operations: [q("Size", "Breed size")] }), { questions: [version("Size", "Size", "DropDown", "Small", "Large")] });
    expect(result.refused).toEqual([{ what: "question", name: "Size", why: "no-fault", parts: ["text"] }]);
    expect(fieldOf(result.build, "Size")).toMatchObject({ text: "Breed size", controlType: "DropDown", options: [{ value: "Small" }, { value: "Large" }] });
  });

  it("are none for an invented question that does not become a missing one", () => {
    const checklist = checklistOf(rows("K1 | Kennel name | Text | Yes | "));
    const result = correct(checklist, kennel({ operations: [q("KennelName", "Kennel name"), q("Fax", "Fax line")] }), { questions: [version("Fax", "Telex line", "Number")] });
    expect(result.refused).toEqual([{ what: "question", name: "Fax", why: "no-fault" }]);
    expect(result.build).toBe(result.start);
  });
});

describe("a change with a reason for the same fault", () => {
  it("is refused, and the reason stays", () => {
    const start = kennel({ operations: [q("AlarmType", "Alarm type", "Number"), q("Firm", "Monitoring firm"), q("KennelName", "Kennel name")] });
    const reasons = ["type:section-1/item:1", "condition:section-1/item:2"].map((fault) => ({ fault, reason: "The build is right." }));
    const result = correct(ALARM, start, { questions: [version("AlarmType", "Alarm type", "DropDown", "None", "Bell", "Monitored")], conditions: [when("AlarmType", ["Monitored"], "Firm")], reasons });
    expect(result.refused).toEqual([{ what: "question", name: "AlarmType", why: "has-reason" }, { what: "condition", name: "Firm", why: "has-reason" }]);
    expect(result.reasons).toEqual(reasons);
    expect(result.build).toBe(result.start);
  });
});

describe("a bare name", () => {
  const checklist = checklistOf(rows("K1 | Kennel name | Text | Yes | ", "K2 | Alias | Text | No | "));
  const table = (name: string) => addTable("PageKennel", name, [], { text: name, columns: [item("Alias", { text: `${name} nickname` }), item("Tag", { text: `${name} tag` })] });

  it("is the question with that name, and not a column with a fault", () => {
    const result = correct(checklist, kennel({ operations: [q("KennelName", "Kennel name"), q("Alias", "Alias"), table("Dogs")] }), { remove: ["Alias"] });
    expect(result.refused).toEqual([{ what: "remove", name: "Alias", why: "not-invented" }]);
    expect(result.build).toBe(result.start);
  });

  it("is refused when it fits the columns of two tables", () => {
    const body = checklistOf(rows("K1 | Kennel name | Text | Yes | ", "K2 | Dogs tag | Text | Yes | ", "K3 | Dogs weight | Text | Yes | "));
    const dogs = addTable("PageKennel", "Dogs", [], { text: "Dogs", columns: [item("Alias", { text: "Nickname" }), item("Tag", { text: "Dogs tag" }), item("Weight", { text: "Dogs weight" })] });
    const result = correct(body, kennel({ operations: [q("KennelName", "Kennel name"), dogs, table("Cats")] }), { remove: ["Alias"] });
    expect(result.refused).toEqual([{ what: "remove", name: "Alias", why: "unclear-name" }]);
    expect(result.build).toBe(result.start);
  });
});

describe("a missing question with more than one answer", () => {
  const checklist = checklistOf(rows("K1 | Kennel name | Text | Yes | ", "K2 | Services | Checkboxes: Boarding, grooming, training | Yes | ", "K3 | Vet name | Text | Yes | "));
  const start = () => kennel({ operations: [q("KennelName", "Kennel name"), q("Vet", "Vet name")] });

  it.each([["Boarding", "Grooming", "Training"], ["Services: Boarding", "Services: Grooming", "Services: Training"]])("gets one tick box for each answer: %s, %s, %s", (...texts) => {
    const names = ["BoardingYN", "GroomingYN", "TrainingYN"];
    const result = correct(checklist, start(), { operations: [...texts.map((text, index) => q(names[index]!, text, "CheckBox")), q("Walking", "Walking", "CheckBox")] });
    expect(result.refused).toEqual([{ what: "add", name: "Walking", text: "Walking", why: "no-missing" }]);
    expect(result.notKept).toBeNull();
    expect(pageNames(result.build)).toEqual(["KennelName", ...names, "Vet"]);
    expect(names.map((name) => fieldOf(result.build, name)?.required)).toEqual([false, false, false]);
    expect(faultsOf(checklist, result.build)).toEqual([]);
  });

  it("gets no tick box when the reply gives a reason", () => {
    const result = correct(checklist, start(), { operations: [q("BoardingYN", "Boarding", "CheckBox")], reasons: [{ fault: "missing:section-1/item:2", reason: "The case has them." }] });
    expect(result.refused).toMatchObject([{ name: "BoardingYN", why: "has-reason" }]);
    expect(result.build).toBe(result.start);
  });
});

describe("two conditions on the question that changes", () => {
  const checklist = checklistOf(rows("K1 | Alarm type | Dropdown | Yes | None, bell, monitored", "K2 | Monitoring firm | Text | Yes | Ask when it applies"));
  const start = (...conditions: Reply["conditions"] & object[]) => kennel({ operations: [q("AlarmType", "Alarm type", "DropDown", list("None", "Bell", "Linked")), q("Firm", "Monitoring firm")], conditions });
  const two = () => start(when("AlarmType", ["Bell"], "Firm"), when("AlarmType", ["Linked"], "Firm"));
  const questions = [version("AlarmType", "Alarm type", "DropDown", "None", "Bell", "Monitored")];
  const testsOf = (build: SpecBuild) => triggersOf(build, "Firm").flat(1).sort();
  const BOTH = [["AlarmType", "Bell"], ["AlarmType", "Monitored"]];

  it("keep the answer that is still in the options", () => {
    const result = correct(checklist, two(), { questions, conditions: [when("AlarmType", ["Monitored"], "Firm")] });
    expect(result.notKept).toBeNull();
    expect(testsOf(result.build)).toEqual(BOTH);
    expect(result.changes.at(-1)).toMatchObject({ kind: "condition", name: "Firm" });
  });

  it("keep that answer also when one condition has both answers, and give no answer two times", () => {
    const one = correct(checklist, start(when("AlarmType", ["Bell", "Linked"], "Firm")), { questions, conditions: [when("AlarmType", ["Monitored"], "Firm")] });
    expect(testsOf(one.build)).toEqual(BOTH);
    const again = correct(checklist, two(), { questions, conditions: [when("AlarmType", ["bell", "Monitored"], "Firm")] });
    expect(testsOf(again.build)).toEqual(BOTH);
  });

  it("do not lose an answer in silence when the reply gives nothing for it", () => {
    for (const conditions of [[], [when("AlarmType", ["Bell"], "Firm")]]) {
      const result = correct(checklist, two(), { questions, conditions });
      expect(result.notKept).toEqual({ kind: "condition-lost", names: ["Firm"] });
      expect(result.build).toBe(result.start);
    }
  });

  it("go away with a question that the reply removes", () => {
    const one = checklistOf(rows("K1 | Alarm type | Dropdown | Yes | None, bell, monitored"));
    const result = correct(one, start(when("AlarmType", ["Linked"], "Firm")), { questions, remove: ["Firm"] });
    expect(result.notKept).toBeNull();
    expect(pageNames(result.build)).toEqual(["AlarmType"]);
  });
});

describe("an answer that the specification does not have", () => {
  const checklist = checklistOf(rows("K1 | Alarm type | Dropdown | Yes | None, Bell", "K2 | Monitoring firm | Text | Yes | "));
  const build = () => kennel({ operations: [q("AlarmType", "Alarm type", "DropDown", list("None", "Bell", "Linked")), q("Firm", "Monitoring firm")], conditions: [when("AlarmType", ["Bell", "Linked"], "Firm")] });
  const questions = [version("AlarmType", "Alarm type", "DropDown", "None", "Bell")];

  it("goes when the reply gives the condition again without it", () => {
    const result = correct(checklist, build(), { questions, conditions: [when("AlarmType", ["Bell"], "Firm")] });
    expect(result.notKept).toBeNull();
    expect(triggersOf(result.build, "Firm")).toEqual([[["AlarmType", "Bell"]]]);
  });

  it("stays when the reply does not give the condition again", () => {
    expect(correct(checklist, build(), { questions }).notKept).toEqual({ kind: "condition-lost", names: ["Firm"] });
  });
});

describe("an added question in other words", () => {
  const add = (item: string, ...operations: object[]) => {
    const checklist = checklistOf(rows("K1 | Kennel name | Text | Yes | ", item));
    return { checklist, ...correct(checklist, kennel({ operations: [q("KennelName", "Kennel name")] }), { operations }) };
  };
  const table = (text: string) => addTable("PageKennel", "Claims", [], { text, controlType: "TableControl", columns: [item("Date", { text: "Date of the event" })] });

  it.each([
    ["Number of dogs", "K2 | Number of dogs | Number | Yes | ", q("Dogs", "What is the number of dogs?", "Number"), "What is the number of dogs?"],
    ["Claims table", "K2 | Claims table | Table | Yes | ", table("Claims"), "Claims"],
    ["Claims details", "K2 | Claims details | Table | Yes | ", table("Claims details: date, type, amount"), "Claims details: date, type, amount"],
  ])("is kept as a doubt for %s", (asked, row, operation, text) => {
    const result = add(row, operation);
    expect(result.refused).toEqual([]);
    expect(result.notKept).toBeNull();
    const [section] = compareBuild(result.checklist, result.build);
    expect(section!.faults).toEqual([]);
    expect(section!.unsure).toMatchObject([{ why: "reworded", item: { text: asked }, built: expect.arrayContaining([expect.objectContaining({ text })]) }]);
  });

  it.each(["Fax number", "Do your dogs bite?", "Number of cats", "Number", "Number of cats at the kennel"])("is refused for another question: %s", (text) => {
    expect(add("K2 | Number of dogs | Number | Yes | ", q("Other", text, "Number")).refused).toMatchObject([{ name: "Other", why: "no-missing" }]);
    if (text.endsWith("kennel")) expect(add("K2 | Number of dogs at the kennel | Number | Yes | ", q("Other", text, "Number")).refused).toHaveLength(1);
  });

  it("does not take the place of the question with the exact text", () => {
    const result = add("K2 | Number of dogs | Number | Yes | ", q("Dogs", "What is the number of dogs?", "Number"), q("Exact", "Number of dogs", "Number"), q("Fax", "Fax line"));
    expect(result.refused.map(({ name, why }) => [name, why])).toEqual([["Dogs", "no-missing"], ["Fax", "no-missing"]]);
    expect(pageNames(result.build)).toEqual(["KennelName", "Exact"]);
  });

  it("is refused for a fault with a reason", () => {
    const checklist = checklistOf(rows("K1 | Kennel name | Text | Yes | ", "K2 | Number of dogs | Number | Yes | "));
    const result = correct(checklist, kennel({ operations: [q("KennelName", "Kennel name")] }), { operations: [q("Dogs", "What is the number of dogs?", "Number")], reasons: [{ fault: "missing:section-1/item:2", reason: "It is on the case." }] });
    expect(result.refused).toMatchObject([{ name: "Dogs", why: "has-reason" }]);
  });
});
