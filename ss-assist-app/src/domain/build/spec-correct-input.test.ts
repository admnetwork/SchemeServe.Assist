import { describe, expect, it } from "vitest";
import { checklistOf, kennel, list, q, rows, sectionsOf, when } from "../../../test/spec-kennel";
import { compareBuild } from "./spec-compare";
import { sendableFaults } from "./spec-correct";
import { correctionInput } from "./spec-correct-input";

// What the correction call of one section gets (slice 11 Task 33). All values are synthetic.

const BODY = rows("K1 | Alarm type | Dropdown | Yes | None, bell, monitored", "K2 | Monitoring firm | Text | Conditional | Required where alarm type is monitored", "K3 | Kennel name | Text | Yes | ", "K4 | Number of dogs | Number | Yes | ", "K5 | Licence number | Text | Conditional | Required where a licence applies");
const BODIES = [BODY, rows("K6 | Secret passphrase | Text | Yes | ")];

function input() {
  const checklist = checklistOf(...BODIES);
  const build = kennel(
    { operations: [q("AlarmType", "Alarm type", "DropDown", list("None", "Bell", "Linked")), q("Firm", "Monitoring firm"), q("KennelName", "Kennel name"), q("LicenceYN", "Do you hold a licence?", "YesNo"), q("Licence", "Licence number")], conditions: [when("AlarmType", ["Linked"], "Firm")] },
    { operations: [q("Pass", "Secret passphrase")] },
  );
  return correctionInput(build, checklist, sectionsOf(...BODIES)[0]!, sendableFaults(compareBuild(checklist, build), "section-1"));
}

describe("correctionInput", () => {
  it("says each fault in words, with what the specification asks", () => {
    const { faults } = input();
    const byId = Object.fromEntries(faults.map(({ id, question, text }) => [id, [question, text]]));
    expect(byId["missing:section-1/item:4"]).toEqual([null, expect.stringMatching(/asks "Number of dogs".*answer type "Number".*required/)]);
    expect(byId["options:section-1/item:1"]).toEqual(["AlarmType", expect.stringMatching(/monitored.*Linked/)]);
    expect(byId["condition:section-1/item:5"]).toEqual(["Licence", expect.stringMatching(/always shows.*Required where a licence applies/)]);
    expect(byId["invented:LicenceYN"]).toEqual(["LicenceYN", expect.stringMatching(/does not ask/)]);
  });

  it("gives the questions with a fault, with the conditions that they have and that depend on them", () => {
    const { questions } = input();
    expect(questions.find(({ name }) => name === "AlarmType")).toEqual({ name: "AlarmType", text: "Alarm type", type: "DropDown", options: ["None", "Bell", "Linked"], conditions: [], controls: [{ show: "Firm", test: "is", answers: ["Linked"], otherConditions: [] }] });
    expect(questions.find(({ name }) => name === "Firm")?.conditions).toEqual([{ question: "AlarmType", test: "is", answers: ["Linked"] }]);
  });

  it("gives the questions that a condition can need, and only the names of the other questions", () => {
    const { controls, questions, index } = input();
    expect(controls.map(({ name }) => name)).toEqual(expect.arrayContaining(["AlarmType", "LicenceYN"]));
    const all = JSON.stringify([questions, controls]);
    expect(all).not.toMatch(/Kennel name|passphrase/);
    expect(JSON.stringify(index)).toMatch(/KennelName.*Pass/);
    expect(JSON.stringify(index)).not.toMatch(/passphrase/);
  });

  it("gives the place and the text of the section", () => {
    expect(input()).toMatchObject({ pageTitle: "Kennel", pageId: "PageKennel", section: { title: expect.stringContaining("Part"), text: expect.stringContaining("Monitoring firm") } });
  });

  const inputOf = (body: string, ...operations: object[]) => {
    const checklist = checklistOf(body);
    const build = kennel({ operations, notBuilt: "K1 Kennel name comes from the case record." });
    return correctionInput(build, checklist, sectionsOf(body)[0]!, sendableFaults(compareBuild(checklist, build), "section-1"));
  };

  it("gives the note of the build about a missing question", () => {
    const { faults } = inputOf(rows("K1 | Kennel name | Text | Yes | ", "K2 | Vet | Text | Yes | "), q("Vet", "Vet"));
    expect(faults).toMatchObject([{ id: "missing:section-1/item:1", text: expect.stringContaining('The build has this note: "K1 Kennel name comes from the case record."') }]);
  });

  it("names the answers that have no tick box, and not the answers of the first tick box", () => {
    const { faults } = inputOf(rows("K2 | Services | Checkboxes: Boarding, grooming, training | Yes | "), q("Boarding", "Boarding", "CheckBox"), q("Grooming", "Grooming", "CheckBox"));
    expect(faults).toMatchObject([{ question: "Boarding", text: 'The specification asks "Services" with one tick box for each answer. These answers have no tick box: "training".' }]);
  });

  it("gives each other condition of a question that depends on a question with a fault", () => {
    const body = rows("K1 | Alarm type | Dropdown | Yes | None, monitored", "K2 | Kennel size | Dropdown | Yes | Small, large", "K3 | Monitoring firm | Text | Yes | Ask when it applies");
    const checklist = checklistOf(body);
    const build = kennel({
      operations: [q("AlarmType", "Alarm type", "DropDown", list("None", "Linked")), q("Size", "Kennel size", "DropDown", list("Small", "Large")), q("Firm", "Monitoring firm")],
      conditions: [when("AlarmType", ["Linked"], "Firm"), when("Size", ["Large"], "Firm")],
    });
    const { questions } = correctionInput(build, checklist, sectionsOf(body)[0]!, sendableFaults(compareBuild(checklist, build), "section-1"));
    expect(questions).toMatchObject([{ name: "AlarmType", controls: [{ show: "Firm", answers: ["Linked"], otherConditions: [{ question: "Size", test: "is", answers: ["Large"] }] }] }]);
  });

  it("gives each condition when two of them test the same question", () => {
    const body = rows("K1 | Alarm type | Dropdown | Yes | None, bell, monitored", "K2 | Monitoring firm | Text | Yes | Ask when it applies");
    const checklist = checklistOf(body);
    const build = kennel({ operations: [q("AlarmType", "Alarm type", "DropDown", list("None", "Bell", "Linked")), q("Firm", "Monitoring firm")], conditions: [when("AlarmType", ["Bell"], "Firm"), when("AlarmType", ["Linked"], "Firm")] });
    const { questions } = correctionInput(build, checklist, sectionsOf(body)[0]!, sendableFaults(compareBuild(checklist, build), "section-1"));
    expect(questions[0]!.controls.map(({ show, answers }) => [show, answers])).toEqual([["Firm", ["Bell"]], ["Firm", ["Linked"]]]);
  });
});

it("asks for one of the two forms when the reply left out a table because it is in a row", () => {
  const BODY_IN_ROW = rows("K1 | Kennel name | Text | Yes | ", "K2 | Visits of the vet | Table | Yes | ");
  const sections = sectionsOf(BODY_IN_ROW);
  const checklist = checklistOf(BODY_IN_ROW);
  const build = kennel({ operations: [q("KennelName", "Kennel name")], notBuilt: "Visits of the vet (K2) is not built: a table cannot hold a table inside a row." });
  const [fault] = correctionInput(build, checklist, sections[0]!, sendableFaults(compareBuild(checklist, build), "section-1")).faults;
  expect(fault!.text).toMatch(/one TextArea column in the row/);
  expect(fault!.text).toMatch(/one table of the policy, with a column that names the item/);
});
