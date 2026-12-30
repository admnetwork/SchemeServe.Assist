import { describe, expect, it } from "vitest";
import { kennel, list, q, rows, sectionsOf, when } from "../../../test/spec-kennel";
import { specChecklist, type Checklist } from "./spec-checklist";
import { listInput, sectionsToRead, withTextReads, type ListedQuestion } from "./spec-checklist-text";
import { changesOf, isChangeOf, type Change } from "./spec-changes";
import { compareBuild } from "./spec-compare";
import { divideParts, parseSubjects } from "./spec-divide";
import { faultWords } from "./spec-fault-words";
import { partsNotChecked } from "./spec-not-checked";

// A later sentence of a specification that changes an earlier statement (slice 11 Task 35). All texts are synthetic: a made-up cover for beekeepers.

const listed = (quote: string, text: string, fields: Partial<ListedQuestion> = {}): ListedQuestion => ({ quote, text, type: "text", options: [], optionsQuote: "", required: "not said", requiredQuote: "", conditionQuote: "", conditionQuestion: "", conditionAnswers: [], placeQuote: "", ...fields });
const plan = (...sectionIds: string[]) => ({ pages: [{ sectionIds }] });

const HIVES = "We ask what the hive stands on: grass or gravel. We also ask for the name of the bee inspector.\n";
const LATER = (sentence: string) => `The team keeps these notes. ${sentence}\n`;

// The checklist of a section and a later one with the change. questions is the list of the first section.
function read(sentence: string, questions: ListedQuestion[], body = HIVES): { checklist: Checklist; changes: Change[] } {
  const sections = sectionsOf(body, LATER(sentence));
  const all = sections.map(({ text }) => text).join("");
  const start = all.indexOf(sentence);
  const changes = [{ text: sentence, start, end: start + sentence.length }];
  return { checklist: withTextReads(specChecklist(sections), sections, ["section-1"], { "section-1": { questions } }, changes), changes };
}
const STANDS = "We ask what the hive stands on";
const itemsOf = (checklist: Checklist) => checklist.sections[0]!.items;
const faultsOf = (checklist: Checklist, ...operations: object[]) => compareBuild(checklist, kennel({ operations })).flatMap(({ faults }) => faults);
const ground = (...answers: string[]) => q("Ground", "What does the hive stand on?", "DropDown", list(...answers));
const dropdown = (options: string[], optionsQuote: string) => listed(STANDS, "What does the hive stand on?", { type: "dropdown", options, optionsQuote });

describe("the quotes of the sections call", () => {
  it("become the later sentences of the division, and an unclear quote is counted", () => {
    const text = `Hives. ${HIVES}\nNotes. Add slate to the ground that a hive can stand on. The end.\n`;
    const part = [{ from: 0, to: text.length, start: 0, end: text.length }];
    const division = divideParts(text, part, [{ starts: [{ quote: "Hives. We ask", title: "Hives" }], general: [], changes: ["Add slate to the ground", "This is not there"] }]);
    expect(division.changes.map((one) => one.text)).toEqual(["Add slate to the ground that a hive can stand on."]);
    expect(division.changesNotUsed).toBe(1);
  });

  it("can be absent in a saved reply", () => {
    expect(parseSubjects({ subjects: [], general: [] })).toEqual({ ok: true, starts: [], general: [], changes: [] });
    expect(parseSubjects({ subjects: [], general: [], changes: ["A."] })).toMatchObject({ ok: true, changes: ["A."] });
    expect(parseSubjects({ subjects: [], general: [], changes: [1] })).toEqual({ ok: false });
  });
});

describe("changesOf", () => {
  it("gives a section only the sentences that come after its start", () => {
    const changes = [{ text: "A.", start: 5, end: 7 }, { text: "B.", start: 50, end: 52 }];
    expect(changesOf(changes, { start: 0 })).toEqual({ changes: ["A.", "B."] });
    expect(changesOf(changes, { start: 20 })).toEqual({ changes: ["B."] });
    expect(changesOf(changes, { start: 60 })).toEqual({});
    expect(changesOf(undefined, { start: 0 })).toEqual({});
  });

  it("knows which question a sentence is about", () => {
    expect(isChangeOf("Add slate to the ground that a hive can stand on.", "What does the hive stand on?")).toBe(true);
    expect(isChangeOf("Forget the name of the bee inspector.", "What does the hive stand on?")).toBe(false);
  });
});

describe("a changed question of a text", () => {
  it("has the answer that a later sentence adds, and the old list gives a fault", () => {
    const { checklist } = read("Add slate to the ground that a hive can stand on.", [dropdown(["grass", "gravel", "slate"], "grass or gravel")]);
    expect(itemsOf(checklist)[0]).toMatchObject({ options: ["grass", "gravel", "slate"], changed: { text: "Add slate to the ground that a hive can stand on." } });
    expect(faultsOf(checklist, ground("Grass", "Gravel"))).toEqual([expect.objectContaining({ kind: "options", missing: ["slate"], added: [] })]);
    expect(faultsOf(checklist, ground("Grass", "Gravel", "Slate"))).toEqual([]);
  });

  it("has the new list, and an answer that the sentence takes away gives a fault", () => {
    const { checklist } = read("I wrote that the hive can stand on grass or gravel, it is grass or slate now, and no longer gravel.", [dropdown(["grass", "slate"], "it is grass or slate now")]);
    expect(itemsOf(checklist)[0]).toMatchObject({ options: ["grass", "slate"] });
    expect(faultsOf(checklist, ground("Grass", "Gravel"))).toEqual([expect.objectContaining({ kind: "options", missing: ["slate"], added: ["Gravel"] })]);
  });

  it("gives no fault for an old answer that the later sentence does not take away", () => {
    const { checklist } = read("Add slate to the ground that a hive can stand on.", [dropdown(["grass", "slate"], "Add slate")]);
    const found = compareBuild(checklist, kennel({ operations: [ground("Grass", "Gravel", "Slate")] }));
    expect(found.flatMap(({ faults }) => faults)).toEqual([]);
    expect(found.flatMap(({ notChecked }) => notChecked).map(({ text }) => text).join()).toContain("Gravel");
  });

  it.each([
    ["Remove gravel from what the hive can stand on.", true],
    ["The hive can stand on grass or slate now, remove gravel.", true],
    ["The hive can stand on grass or slate now.", false],
    ["The hive can stand on slate and grass, and gravel stays.", false],
    ["The hive can stand on slate or grass when it is dry, else gravel.", false],
    ["For what the hive can stand on, put slate and grass first.", false],
    ["Most hives stand on grass and slate.", false],
    ["Slate, and grass comes after it, is what the hive can stand on.", false],
    ["Remove clay and leave gravel, slate and grass for what the hive can stand on.", false],
    ["Not many keepers let the hive stand on gravel, but slate is common.", false],
    ["The hive can stand on slate, which comes after grass in the list.", false],
    ["Do not remove gravel from what the hive can stand on.", false],
    ["The hive can also stand on grass or slate.", false],
  ])("knows when a sentence takes an old answer away: %s", (sentence, isTaken) => {
    const { checklist } = read(sentence, [dropdown(sentence.toLowerCase().includes("slate") ? ["grass", "slate"] : ["grass", "clay"], sentence.toLowerCase().includes("slate") ? "grass or slate" : "grass, gravel or clay")], "We ask what the hive stands on: grass, gravel or clay.\n");
    const faults = faultsOf(checklist, sentence.toLowerCase().includes("slate") ? ground("Grass", "Gravel", "Slate") : ground("Grass", "Gravel", "Clay"));
    expect(faults.some((fault) => fault.kind === "options" && fault.added.includes("Gravel"))).toBe(isTaken);
  });

  it.each([["also has the old answer", ["Grass", "Gravel", "Slate"]], ["has the same answers", ["Grass", "Slate"]], ["has another type", null]] as const)("always shows the sentence and the answers of the build when it %s", (_name, answers) => {
    const sentence = "The hive can stand on grass or slate now.";
    const { checklist } = read(sentence, [dropdown(["grass", "slate"], "grass or slate now")]);
    const build = kennel({ operations: [answers === null ? q("Ground", "What does the hive stand on?") : ground(...answers)] });
    const lines = compareBuild(checklist, build).flatMap(({ notChecked }) => notChecked).filter(({ text }) => text.includes(sentence));
    expect(lines).toHaveLength(1);
    for (const answer of answers ?? []) expect(lines[0]!.text).toContain(answer);
    expect(partsNotChecked(checklist, build).decide.flatMap((row) => row.lines).filter((line) => line.includes(sentence))).toHaveLength(1);
  });

  it("does not take an answer that neither text has", () => {
    const { checklist } = read("Add slate to the ground that a hive can stand on.", [dropdown(["grass", "gravel", "marble"], "grass or gravel")]);
    expect(itemsOf(checklist)[0]!.options).toBeNull();
  });

  it("has the new required setting", () => {
    const inspector = listed("the name of the bee inspector", "Name of the bee inspector", { required: "optional", requiredQuote: "The name of the bee inspector is optional now" });
    const { checklist } = read("The name of the bee inspector is optional now.", [inspector]);
    expect(itemsOf(checklist)[0]).toMatchObject({ required: "optional" });
    expect(faultsOf(checklist, q("Inspector", "Name of the bee inspector"))).toEqual([expect.objectContaining({ kind: "required", expected: false })]);
  });

  it("has the new type only when the sentence names it, and the old type gives a fault", () => {
    const asked = (sentence: string) => read(sentence, [listed("the name of the bee inspector", "Name of the bee inspector", { type: "number" })]).checklist;
    const [named, silent] = [asked("The name of the bee inspector is a number now."), asked("The name of the bee inspector is different now.")];
    expect(faultsOf(named, q("Inspector", "Name of the bee inspector"))).toEqual([expect.objectContaining({ kind: "type", asked: "number" })]);
    expect(faultsOf(silent, q("Inspector", "Name of the bee inspector"))).toEqual([]);
  });

  it("has the new condition, and a build with another one gives a fault", () => {
    const sentence = "We ask for the name of the bee inspector only when the hive stands on gravel.";
    const inspector = listed("the name of the bee inspector", "Name of the bee inspector", { conditionQuote: "only when the hive stands on gravel", conditionQuestion: "What does the hive stand on?", conditionAnswers: ["gravel"] });
    const { checklist } = read(sentence, [dropdown(["grass", "gravel"], "grass or gravel"), inspector]);
    const build = (answer: string) => kennel({ operations: [ground("Grass", "Gravel"), q("Inspector", "Name of the bee inspector", "Text", { required: true })], conditions: [when("Ground", [answer], "Inspector")] });
    const conditions = (answer: string) => compareBuild(checklist, build(answer)).flatMap(({ faults }) => faults.filter(({ kind }) => kind === "condition"));
    expect(conditions("Gravel")).toEqual([]);
    expect(conditions("Grass")).toEqual([expect.objectContaining({ why: "different" })]);
  });

  it("is gone when a later sentence takes it back, and the build that asks it has a fault", () => {
    const sentence = "Forget what I said about the name of the bee inspector.";
    const { checklist } = read(sentence, [listed("the name of the bee inspector", "Name of the bee inspector", { required: "not asked", requiredQuote: "Forget what I said about the name of the bee inspector" })]);
    expect(itemsOf(checklist)).toEqual([]);
    expect(checklist.sections[0]!.model).toMatchObject({ state: "read", refused: [{ text: "Name of the bee inspector", why: "taken-back", sentence }] });
    expect(faultsOf(checklist, q("Inspector", "Name of the bee inspector"))).toEqual([{ kind: "invented", name: "Inspector", text: "Name of the bee inspector" }]);
    expect(faultsOf(checklist, ground("Grass", "Gravel"))).toEqual([]);
  });

  it("stays, with a line for the person, when the sentence is about another question", () => {
    const body = "We ask for the owner name. We ask for the vet name.\n";
    const taken = (text: string) => listed(`the ${text.toLowerCase()}`, text, { required: "not asked", requiredQuote: "Forget the vet name" });
    const { checklist } = read("Forget the vet name.", [taken("Owner name"), listed("the vet name", "Vet name")], body);
    expect(itemsOf(checklist).map(({ text }) => text)).toEqual(["Owner name", "Vet name"]);
    expect(checklist.sections[0]!.model).toMatchObject({ refused: [{ text: "Owner name", why: "change-unclear", sentence: "Forget the vet name." }] });
    const right = read("Forget the vet name.", [listed("the owner name", "Owner name"), taken("Vet name")], body);
    expect(itemsOf(right.checklist).map(({ text }) => text)).toEqual(["Owner name"]);
  });

  it("keeps a new question of a later sentence, also when its words are near an old one", () => {
    const sections = sectionsOf(HIVES, LATER("Also ask for the phone of the bee inspector."));
    const sentence = "Also ask for the phone of the bee inspector.";
    const start = sections.map(({ text }) => text).join("").indexOf(sentence);
    const reads = { "section-1": { questions: [listed("the name of the bee inspector", "Name of the bee inspector")] }, "section-2": { questions: [listed("the phone of the bee inspector", "Phone of the bee inspector")] } };
    const checklist = withTextReads(specChecklist(sections), sections, ["section-1", "section-2"], reads, [{ text: sentence, start, end: start + sentence.length }]);
    expect(checklist.sections[1]!.items.map(({ text }) => text)).toEqual(["Phone of the bee inspector"]);
  });

  it("stays when the words that take it back are not in a later sentence", () => {
    const { checklist } = read("The hives are pretty.", [listed("the name of the bee inspector", "Name of the bee inspector", { required: "not asked", requiredQuote: "We do not want it" })]);
    expect(itemsOf(checklist)).toHaveLength(1);
  });

  it("does not take a sentence that comes before the section", () => {
    const sections = sectionsOf(LATER("Add slate to the ground that a hive can stand on."), HIVES);
    const changes = [{ text: "Add slate to the ground that a hive can stand on.", start: 30, end: 79 }];
    const checklist = withTextReads(specChecklist(sections), sections, ["section-2"], { "section-2": { questions: [dropdown(["grass", "gravel", "slate"], "grass or gravel")] } }, changes);
    expect(checklist.sections[1]!.items[0]!.options).toBeNull();
  });
});

describe("a changed question of a table", () => {
  const TABLE = rows("H1 | Ground under the hive | Dropdown | Yes | Grass, gravel", "H2 | Bee inspector | Text | Yes | ");
  const known = (fields: Partial<ListedQuestion>, sentence: string, text = "Ground under the hive") => read(sentence, [listed(sentence, text, fields)], TABLE).checklist;

  it("gives its section a call with the whole text", () => {
    const sections = sectionsOf(TABLE, LATER("Add slate to the ground under the hive."));
    const checklist = specChecklist(sections);
    const start = sections[1]!.start + 28;
    const changes = [{ text: "Add slate to the ground under the hive.", start, end: start + 39 }];
    expect(sectionsToRead(checklist, plan("section-1"))).toEqual([]);
    expect(sectionsToRead(checklist, plan("section-1"), sections, changes)).toEqual(["section-1"]);
    expect(listInput(checklist, sections, "section-1", changes)).toEqual({ section: { title: "1. Part", text: sections[0]!.text }, known: ["Ground under the hive", "Bee inspector"], changes: ["Add slate to the ground under the hive."] });
  });

  it("has the new parts, and keeps the others", () => {
    const checklist = known({ type: "dropdown", options: ["Grass", "gravel", "slate"], optionsQuote: "Add slate" }, "Add slate to the ground under the hive.");
    expect(itemsOf(checklist)).toHaveLength(2);
    expect(itemsOf(checklist)[0]).toMatchObject({ ref: "H1", required: "required", options: ["Grass", "gravel", "slate"], changed: { text: "Add slate to the ground under the hive." } });
    const built = (...answers: string[]) => faultsOf(checklist, q("Ground", "Ground under the hive", "DropDown", list(...answers)), q("Inspector", "Bee inspector"));
    expect(built("Grass", "Gravel")).toEqual([expect.objectContaining({ kind: "options", missing: ["slate"] })]);
    expect(built("Grass", "Gravel", "Slate")).toEqual([]);
  });

  it("gives the correction a fault with the words, when a later sentence limits a required row and the build has it as optional", () => {
    const sentence = "We need the bee inspector where many hives stand together.";
    const checklist = known({ required: "required", requiredQuote: "We need the bee inspector", conditionQuote: "where many hives stand together" }, sentence, "Bee inspector");
    const item = itemsOf(checklist)[1]!;
    expect(item).toMatchObject({ required: null, requiredWords: sentence });
    const build = kennel({ operations: [q("Ground", "Ground under the hive", "DropDown", list("Grass", "Gravel")), q("Inspector", "Bee inspector", "Text", { required: false })], conditions: [when("Ground", ["Grass"], "Inspector")] });
    const [fault] = compareBuild(checklist, build).flatMap(({ faults }) => faults);
    expect(fault).toMatchObject({ kind: "required", name: "Inspector", expected: true, by: "model" });
    expect(faultWords(fault!, item, { text: "Bee inspector", type: "Text" })).toContain(sentence);
  });

  it("gives a line when a later sentence changes the setting in words that code cannot read", () => {
    const sentence = "Add slate to the ground under the hive, and a blank there is fine by us.";
    const fields = { type: "dropdown", options: ["Grass", "gravel", "slate"], optionsQuote: "Add slate", required: "optional", requiredQuote: "a blank there is fine by us" };
    const checklist = known(fields, sentence);
    expect(itemsOf(checklist)[0]).toMatchObject({ required: "required", options: ["Grass", "gravel", "slate"] });
    const build = kennel({ operations: [q("Ground", "Ground under the hive", "DropDown", list("Grass", "Gravel", "Slate")), q("Inspector", "Bee inspector")] });
    expect(partsNotChecked(checklist, build).notUsed).toEqual([{ part: "required", text: "a blank there is fine by us", questions: ["Ground under the hive"], sectionIds: ["section-1"], built: "required" }]);
    // The model repeats the setting of the row.
    expect(partsNotChecked(known({ ...fields, required: "required", requiredQuote: "Yes" }, sentence), build).notUsed).toEqual([]);
  });

  it("is gone when a later sentence takes it back", () => {
    const sentence = "We no longer ask for the bee inspector.";
    const checklist = known({ required: "not asked", requiredQuote: sentence }, sentence, "Bee inspector");
    expect(itemsOf(checklist).map(({ text }) => text)).toEqual(["Ground under the hive"]);
    expect(faultsOf(checklist, q("Ground", "Ground under the hive", "DropDown", list("Grass", "Gravel")), q("Inspector", "Bee inspector"))).toEqual([{ kind: "invented", name: "Inspector", text: "Bee inspector" }]);
  });

  it("keeps the old answers that the sentence does not take away, when the model leaves them out", () => {
    const checklist = known({ type: "dropdown", options: ["Grass", "slate"], optionsQuote: "Add slate" }, "Add slate to the ground under the hive.");
    expect([...itemsOf(checklist)[0]!.options!].sort()).toEqual(["Grass", "gravel", "slate"]);
  });

  it("keeps the old answers when the sentence gives only a new list", () => {
    const checklist = known({ type: "dropdown", options: ["Grass", "slate"], optionsQuote: "grass or slate" }, "The ground under the hive is grass or slate now.");
    expect([...itemsOf(checklist)[0]!.options!].sort()).toEqual(["Grass", "gravel", "slate"]);
    const taken = known({ type: "dropdown", options: ["Grass", "slate"], optionsQuote: "grass or slate" }, "The ground under the hive is grass or slate now, remove gravel.");
    expect([...itemsOf(taken)[0]!.options!].sort()).toEqual(["Grass", "slate"]);
  });

  it("stays when the sentence takes back another row", () => {
    const table = rows("H1 | Owner name | Text | Yes | ", "H2 | Vet name | Text | Yes | ");
    const { checklist } = read("Forget the vet name.", [listed("Forget the vet name.", "Owner name", { required: "not asked", requiredQuote: "Forget the vet name." })], table);
    expect(itemsOf(checklist).map(({ text }) => text)).toEqual(["Owner name", "Vet name"]);
    expect(checklist.sections[0]!.model).toMatchObject({ refused: [{ text: "Owner name", why: "change-unclear" }] });
  });

  it("does not change with no exact quote of a later sentence", () => {
    const sentence = "Add slate to the ground under the hive.";
    const checklist = read(sentence, [listed("Grass, gravel", "Ground under the hive", { options: ["slate"], optionsQuote: "Grass, gravel" })], TABLE).checklist;
    expect(itemsOf(checklist)[0]).toMatchObject({ options: ["Grass", "gravel"] });
    expect(itemsOf(checklist)[0]).not.toHaveProperty("changed");
  });
});

describe("a question built two times from two places", () => {
  const TWO = "| Question | Answer type |\n| --- | --- |\n";
  const checklist = specChecklist(sectionsOf(`${TWO}| I confirm that each hive has a lid | Tick box |\n`, `${TWO}| Confirm that each hive has a lid | Tick box |\n`));
  const tick = (name: string, text: string) => q(name, text, "CheckBox");
  const unsureOf = (first: string, second: string, of = checklist) => compareBuild(of, kennel({ operations: [tick("LidA", first)] }, { operations: [tick("LidB", second)] })).flatMap(({ unsure }) => unsure);

  it("is a doubt that names both, and nothing is removed", () => {
    expect(unsureOf("I confirm that each hive has a lid", "Confirm that each hive has a lid")).toEqual([{ why: "two-times", item: null, built: [{ name: "LidA", text: "I confirm that each hive has a lid" }, { name: "LidB", text: "Confirm that each hive has a lid" }] }]);
  });

  it("has no doubt for two other questions", () => {
    const other = specChecklist(sectionsOf(`${TWO}| I confirm that each hive has a lid | Tick box |\n`, `${TWO}| I confirm that the bee inspector agrees | Tick box |\n`));
    expect(unsureOf("I confirm that each hive has a lid", "I confirm that the bee inspector agrees", other)).toEqual([]);
  });

  it("has no doubt for the opposite question", () => {
    const other = specChecklist(sectionsOf(`${TWO}| Each hive has a lid | Yes/No |\n`, `${TWO}| Each hive has no lid | Yes/No |\n`));
    expect(unsureOf("Each hive has a lid", "Each hive has no lid", other)).toEqual([]);
  });

  it("is not in the parts to decide a second time", () => {
    const build = kennel({ operations: [tick("LidA", "I confirm that each hive has a lid")] }, { operations: [tick("LidB", "Confirm that each hive has a lid")] });
    expect(partsNotChecked(checklist, build).counts.decide).toBe(0);
  });
});
