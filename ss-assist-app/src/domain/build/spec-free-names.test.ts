import { describe, expect, it } from "vitest";
import { addColumns, addPage, addQuestion, addTable, item } from "../../../test/spec-build";
import { parseSectionReply, type SectionReply } from "./spec-build";
import { freeName, withFreeNames } from "./spec-free-names";
import { MAX_INDEX_NAME_CHARS } from "./spec-index";

// A system name that SchemeServe does not accept gets a free one (slice 11 Task 35). Synthetic values only.

const replyOf = (operations: object[], conditions: object[] = [], notBuilt: string | null = null): SectionReply => {
  const parsed = parseSectionReply({ operations, conditions, notBuilt });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
  return parsed.reply;
};
const when = (question: string, ...show: string[]) => ({ show, question, test: "is", answers: ["Yes"] });
const freed = (reply: SectionReply, ...taken: string[]) => withFreeNames(reply, new Set(taken.map((name) => name.toLowerCase())));
const namesOf = ({ operations }: SectionReply) => operations.flatMap((one) => (one.op === "add-question" ? [one.question.formName] : one.op === "add-table" ? [one.question.formName, ...one.question.columns.map(({ formName }) => formName)] : one.op === "add-columns" ? one.columns.map(({ formName }) => formName) : one.op === "add-option" ? [one.formName] : []));
const yes = { controlType: "YesNoDropDown" };

describe("freeName", () => {
  it("puts the number before the end YN, and never joins two numbers", () => {
    expect([freeName("DogYN", (one) => one === "DogYN"), freeName("Page4", (one) => one === "Page4"), freeName("Dog", () => false)]).toEqual(["Dog2YN", "Page4No2", "Dog"]);
  });
});

describe("withFreeNames", () => {
  it("gives the same reply when SchemeServe accepts each name", () => {
    const reply = replyOf([addPage("PageKennel", "Kennel"), addQuestion("PageKennel", "DogName")]);
    expect(freed(reply, "OwnerName")).toEqual({ reply, renamed: [], unclear: [], places: [0, 1] });
  });

  it("changes a reserved name, and the conditions and the reasons follow it", () => {
    const reply = replyOf([addPage("PageKennel", "Kennel"), addQuestion("PageKennel", "CorrespondenceAddress", yes), addQuestion("PageKennel", "Town")], [when("CorrespondenceAddress", "Town")], "The format of CorrespondenceAddress is not clear.");
    const result = freed(reply);
    expect(namesOf(result.reply)).toEqual(["CorrespondenceAddress2", "Town"]);
    expect(result.reply.conditions).toMatchObject([{ show: ["Town"], question: "CorrespondenceAddress2" }]);
    expect(result.reply.notBuilt).toBe("The format of CorrespondenceAddress2 is not clear.");
    expect(result.renamed).toEqual([{ kind: "renamed", text: "Text of CorrespondenceAddress", from: "CorrespondenceAddress", to: "CorrespondenceAddress2", why: "reserved" }]);
    expect(namesOf(reply)).toEqual(["CorrespondenceAddress", "Town"]);
  });

  it("changes a name in use for a question, and also a name with a space", () => {
    const { reply, renamed } = freed(replyOf([addQuestion("PageKennel", "DogYN", yes), addQuestion("PageKennel", "Dog breed")], [when("DogYN", "Dog breed")]), "dogyn");
    expect(namesOf(reply)).toEqual(["Dog2YN", "Dogbreed"]);
    expect(reply.conditions).toMatchObject([{ show: ["Dogbreed"], question: "Dog2YN" }]);
    expect(renamed.map((one) => one.kind === "renamed" && one.why)).toEqual(["not-accepted", "not-accepted"]);
  });

  it("changes the name of a table, and its columns, its later columns, and its conditions follow it", () => {
    const table = addTable("PageKennel", "Dogs", [], { columns: [item("Name"), item("BitesYN", yes)], keyColumn: "Name" });
    const { reply } = freed(replyOf([table, addColumns("Dogs", "Vet")], [when("Dogs_BitesYN", "Dogs_Vet")]), "Dogs");
    expect(reply.operations).toMatchObject([{ question: { formName: "Dogs2", keyColumn: "Name" } }, { formName: "Dogs2" }]);
    expect(reply.conditions).toMatchObject([{ show: ["Dogs2_Vet"], question: "Dogs2_BitesYN" }]);
  });

  it("changes a column that is in the table already, with its short name in a condition", () => {
    const { reply, renamed } = freed(replyOf([addColumns("Dogs", "Vet", "Fee")], [when("Fee", "Vet")]), "Dogs", "Dogs_Vet");
    expect(namesOf(reply)).toEqual(["Vet2", "Fee"]);
    expect(reply.conditions).toMatchObject([{ show: ["Vet2"] }]);
    expect(renamed).toMatchObject([{ from: "Dogs_Vet", to: "Dogs_Vet2" }]);
  });

  it("gives the second question of one name a free name, and leaves out each part of the reply that uses the name", () => {
    const two = (name: string) => [addQuestion("PageKennel", name, yes), addQuestion("PageKennel", name, { text: "Other notes" }), addQuestion("PageKennel", "Town")];
    expect(namesOf(freed(replyOf(two("Notes1"))).reply)).toEqual(["Notes1", "Notes1No2", "Town"]);
    // Notes is a reserved name, so the first question gets another name too. The condition is not clear in both cases.
    for (const [name, first, second] of [["Notes1", "Notes1", "Notes1No2"], ["Notes", "Notes2", "Notes3"]] as const) {
      const { reply, unclear } = freed(replyOf([...two(name), { op: "add-option", formName: name, option: { key: "1", value: "Blue" } }], [when(name, "Town"), when("Town", first === name ? "Other" : "Town")]));
      expect(namesOf(reply)).toEqual([first, second, "Town"]);
      expect(reply.conditions).toHaveLength(1);
      expect(unclear).toMatchObject([{ what: "answer", text: "Blue", problems: [] }, { what: "condition", text: expect.stringContaining("Text of Town"), problems: [] }]);
    }
  });

  it("gives a repeated column of a renamed table a free name too", () => {
    const table = (formName: string, ...columns: string[]) => replyOf([addTable("PageKennel", formName, columns)]);
    expect(namesOf(freed(table("Total", "Total", "Total")).reply)).toEqual(["Total2", "Total", "Total2"]);
    expect(namesOf(freed(table("Dogs", "DogName", "Dog Name"), "Dogs").reply)).toEqual(["Dogs2", "DogName", "DogName2"]);
    expect(namesOf(freed(table("Dogs", "Dog Name", "DogName"), "Dogs").reply)).toEqual(["Dogs2", "DogName2", "DogName"]);
  });

  it("does not take a name that another question of the reply has, and cuts a name that is too long", () => {
    expect(namesOf(freed(replyOf([addQuestion("PageKennel", "Dog"), addQuestion("PageKennel", "Dog2")]), "Dog").reply)).toEqual(["Dog3", "Dog2"]);
    const [name] = namesOf(freed(replyOf([addQuestion("PageKennel", "A".repeat(MAX_INDEX_NAME_CHARS + 5))])).reply);
    expect(name!.length).toBeLessThanOrEqual(MAX_INDEX_NAME_CHARS);
  });

  it("does not change a common word of the reasons that is also a reserved name", () => {
    const { reply } = freed(replyOf([addQuestion("PageKennel", "Notes")], [], "Notes for the team are not a question."));
    expect(namesOf(reply)).toEqual(["Notes2"]);
    expect(reply.notBuilt).toBe("Notes for the team are not a question.");
  });
});
