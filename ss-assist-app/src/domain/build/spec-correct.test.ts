import { describe, expect, it } from "vitest";
import { addColumns, addPage, addTable, item } from "../../../test/spec-build";
import { checklistOf, correction, fieldOf, kennel, list, pageNames, q, rows, triggersOf, version, when, type Reply } from "../../../test/spec-kennel";
import { compareBuild } from "./spec-compare";
import { applyCorrection, correctionReplySchema, faultId, parseCorrectionReply, sendableFaults } from "./spec-correct";
import type { SpecBuild } from "./spec-build";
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
    const result = correct(checklist, start(), { operations: [q("Fax", "Fax line")] });
    expect(result.notKept).toMatchObject({ kind: "worse", faults: [{ kind: "invented", name: "Fax" }] });
    expect(result.build).toBe(result.start);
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

  it("stays when another question depends on it", () => {
    const start = kennel({ operations: [q("KennelName", "Kennel name"), q("OpenYN", "Open to visitors", "YesNo"), q("Alias", "Alias")], conditions: [when("OpenYN", ["Yes"], "Alias")] });
    expect(correct(checklist, start, { remove: ["OpenYN"] }).notKept).toEqual({ kind: "condition-lost", names: ["Alias"] });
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

  it("stays with its fault, and a reason for a corrected or an unknown fault has no effect", () => {
    const result = correct(checklist, kennel({ operations: [q("Dogs", "Number of dogs")] }), {
      questions: [version("Dogs", "Number of dogs", "Number")],
      reasons: [{ fault: "missing:section-1/item:1", reason: " The case has the name. " }, { fault: "type:section-1/item:2", reason: "Done." }, { fault: "type:other", reason: "What?" }],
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
