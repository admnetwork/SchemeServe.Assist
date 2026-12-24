import { describe, expect, it } from "vitest";
import { addColumns, addPage, addQuestion, addTable, item, type SectionReplyJson } from "../../../test/spec-build";
import type { QuestionSet } from "../question-set/types";
import { newSchemeSet } from "./new-scheme-set";
import { parseSectionReply, recordSection, startBuild, type SpecBuild } from "./spec-build";
import { specRuleNotes } from "./spec-rule-notes";

// The notes of the SchemeServe rules on a specification build (slice 11 Task 29). Synthetic values only.

function build(operations: object[], base: QuestionSet = newSchemeSet(), sectionId = "section-1"): SpecBuild {
  return record(startBuild(base, [{ title: "Client Details", sectionIds: ["section-1", "section-2"] }]), sectionId, { operations, notBuilt: null });
}

function record(start: SpecBuild, sectionId: string, reply: SectionReplyJson): SpecBuild {
  const parsed = parseSectionReply(reply);
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
  const result = recordSection(start, sectionId, { reply: parsed.reply });
  const state = result.pages[0]!.sections.find((section) => section.sectionId === sectionId)!;
  if (state.state !== "built") throw new Error(JSON.stringify(state));
  return result;
}

const notes = (given: SpecBuild) => specRuleNotes(given).map(({ ruleId, names }) => [ruleId, names]);
const option = (value: string) => ({ key: value, value });

describe("specRuleNotes", () => {
  it("gives nothing for a build that follows the rules, and nothing for the base set", () => {
    expect(notes(startBuild(newSchemeSet(), []))).toEqual([]);
    expect(notes(build([addQuestion("Page1", "TrackerYN", { controlType: "YesNo" }), addQuestion("Page1", "Skipper", { controlType: "Client.ContactName" })]))).toEqual([]);
  });

  it("names each yes or no question and column with no YN at the end", () => {
    const table = addTable("Page1", "Boats", ["Hull"], { columns: [item("Hull"), item("Moored", { controlType: "YesNoDropDown" }), item("InsuredYN", { controlType: "YesNo" })] });
    expect(notes(build([addQuestion("Page1", "Tracker", { controlType: "YesNo" }), table]))).toEqual([["yes-no-suffix", ["Tracker", "Boats_Moored"]]]);
  });

  it("names a column that a later section adds", () => {
    const first = build([addTable("Page1", "Boats", ["Hull"])]);
    const second = record(first, "section-2", { operations: [{ ...addColumns("Boats"), columns: [item("Moored", { controlType: "YesNo" })] }], notBuilt: null });
    expect(notes(second)).toEqual([["yes-no-suffix", ["Boats_Moored"]]]);
  });

  it("names each form name that is not PascalCase", () => {
    expect(notes(build([addQuestion("Page1", "hullValue"), addQuestion("Page1", "Hull_Length"), addQuestion("Page1", "HullAge2")]))).toEqual([["form-name-style", ["hullValue", "Hull_Length"]]]);
  });

  it("names each question whose client type is not alone, also when the types only write the same client field", () => {
    const given = build([
      addQuestion("Page1", "HomeAddress", { controlType: "Client.Address" }),
      addQuestion("Page1", "YardAddress", { controlType: "Client.AddressNoPostCode" }),
      addQuestion("Page1", "Mobile", { controlType: "Client.MobilePhone" }),
    ]);
    expect(notes(given)).toEqual([["client-types", ["HomeAddress", "YardAddress"]]]);
  });

  it("counts a client question of the base set, but gives no note when no section built one of them", () => {
    const base = build([addQuestion("Page1", "Phone", { controlType: "Client.Phone" }), addQuestion("Page1", "YardPhone", { controlType: "Client.Phone" })]).set;
    expect(notes(build([addQuestion("Page1", "Hull")], base))).toEqual([]);
    expect(notes(build([addQuestion("Page1", "ShopPhone", { controlType: "Client.Phone" })], base))).toEqual([["client-types", ["Phone", "YardPhone", "ShopPhone"]]]);
  });

  it("names two questions for the start date of the policy", () => {
    const given = build([addQuestion("Page1", "Starts", { controlType: "InceptionDate" }), addQuestion("Page1", "Begins", { controlType: "InceptionDate" })]);
    expect(notes(given)).toEqual([["start-date-type", ["Starts", "Begins"]]]);
  });

  it.each(["- Select -", "-Select-", "--- select ---", "- Select - ", "Please select"])("names a question with the prompt %j as an answer", (prompt) => {
    const given = build([addQuestion("Page1", "Fuel", { controlType: "DropDown", options: [option(prompt), option("Diesel")] }), addQuestion("Page1", "Rig", { controlType: "Radio", options: [option("Sloop")] })]);
    expect(notes(given)).toEqual([["no-prompt-option", ["Fuel"]]]);
  });

  it("names a question of the type Total, and a new page with the title of the calculation page", () => {
    expect(notes(build([addQuestion("Page1", "Net", { controlType: "Total" })]))).toEqual([["no-calculated-value", ["Net"]]]);
    expect(notes(build([addPage("PageCover", "Cover  details"), addQuestion("PageCover", "Hull")]))).toEqual([["no-cover-details-title", ["Cover  details"]]]);
  });

  it("gives each note a text for the person, and never blocks the section", () => {
    const [note] = specRuleNotes(build([addQuestion("Page1", "Tracker", { controlType: "YesNo" })]));
    expect(note?.text).toMatch(/YN/);
  });
});
