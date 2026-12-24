import { describe, expect, it } from "vitest";
import { addColumns, addPage, addQuestion, addTable, item, type SectionReplyJson } from "../../../test/spec-build";
import type { QuestionSet } from "../question-set/types";
import { newSchemeSet } from "./new-scheme-set";
import { failReasons } from "./acturis-result";
import { parseSectionReply, recordSection, startBuild, type SpecBuild } from "./spec-build";
import { isPromptOption, NOTE_RULE_IDS, specRuleNotes } from "./spec-rule-notes";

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

  it("gives one note for each place of the client, so it does not group a phone number with an email", () => {
    const given = build([
      addQuestion("Page1", "Phone", { controlType: "Client.Phone" }),
      addQuestion("Page1", "Email", { controlType: "Client.Email" }),
      addQuestion("Page1", "ShopPhone", { controlType: "Client.Phone" }),
      addQuestion("Page1", "Login", { controlType: "Client.EmailAndPassword" }),
    ]);
    expect(notes(given)).toEqual([
      ["client-types", ["Phone", "ShopPhone"]],
      ["client-types", ["Email", "Login"]],
    ]);
  });

  it("names a company name together with a contact name, also when the base set has one of them", () => {
    const company = addQuestion("Page1", "Firm", { controlType: "Client.CompanyName" });
    const contact = addQuestion("Page1", "Skipper", { controlType: "Client.ContactName" });
    const both = [["client-person-or-company", ["Firm", "Skipper"]]];
    expect(notes(build([company, contact]))).toEqual(both);
    expect(notes(build([contact], build([company]).set))).toEqual(both);
    expect(notes(build([addQuestion("Page1", "Hull")], build([company, contact]).set))).toEqual([]);
    expect(notes(build([company]))).toEqual([]);
  });

  it.each(["Radio", "DropDown"])("names a %s with only the options Yes and No", (controlType) => {
    const given = build([
      addQuestion("Page1", "Moored", { controlType, options: [option("No"), option("yes")] }),
      addQuestion("Page1", "TrackerYN", { controlType, options: [option("Yes"), option("No")] }),
      addQuestion("Page1", "Racing", { controlType, options: [option("Yes"), option("No"), option("Not known")] }),
      addQuestion("Page1", "Hired", { controlType, options: [option("Yes")] }),
    ]);
    expect(notes(given)).toEqual([["yes-no-suffix", ["Moored"]]]);
  });

  it("names a question with a prompt as an option", () => {
    const given = build([
      addQuestion("Page1", "Fuel", { controlType: "DropDown", options: [option("- Select -"), option("Diesel")] }),
      addQuestion("Page1", "Mast", { controlType: "DropDown", options: [option("-"), option("Wood")] }),
      addQuestion("Page1", "Rig", { controlType: "Radio", options: [option("Sloop")] }),
    ]);
    expect(notes(given)).toEqual([["no-prompt-option", ["Fuel", "Mast"]]]);
  });

  it("names a yes or no list that also has a prompt, in both notes", () => {
    const given = build([addQuestion("Page1", "Moored", { controlType: "DropDown", options: [option("- Select -"), option("Yes"), option("No")] })]);
    expect(notes(given)).toEqual([["yes-no-suffix", ["Moored"]], ["no-prompt-option", ["Moored"]]]);
  });

  it("names a question of the type Total, and a new page with the title of the calculation page", () => {
    expect(notes(build([addQuestion("Page1", "Net", { controlType: "Total" })]))).toEqual([["no-calculated-value", ["Net"]]]);
    expect(notes(build([addPage("PageCover", "Cover  details"), addQuestion("PageCover", "Hull")]))).toEqual([["no-cover-details-title", ["Cover  details"]]]);
  });

  it("gives each note a text for the person", () => {
    const [note] = specRuleNotes(build([addQuestion("Page1", "Tracker", { controlType: "YesNo" })]));
    expect(note?.text).toMatch(/YN/);
  });

  // build throws when a section is not built.
  it("never blocks a section or the import: a build with each note is built, and no fail check fails", () => {
    const given = build([
      addQuestion("Page1", "tracker", { controlType: "YesNo" }),
      addQuestion("Page1", "Phone", { controlType: "Client.Phone" }),
      addQuestion("Page1", "ShopPhone", { controlType: "Client.Phone" }),
      addQuestion("Page1", "Firm", { controlType: "Client.CompanyName" }),
      addQuestion("Page1", "Skipper", { controlType: "Client.ContactName" }),
      addQuestion("Page1", "Starts", { controlType: "InceptionDate" }),
      addQuestion("Page1", "Begins", { controlType: "InceptionDate" }),
      addQuestion("Page1", "Fuel", { controlType: "DropDown", options: [option("- Select -"), option("Diesel")] }),
      addQuestion("Page1", "Net", { controlType: "Total" }),
      addPage("PageCover", "Cover Details"),
      addQuestion("PageCover", "Hull"),
    ]);
    expect(new Set(specRuleNotes(given).map(({ ruleId }) => ruleId))).toEqual(new Set(NOTE_RULE_IDS));
    expect(failReasons(given.set)).toEqual({ failedChecks: [], reasons: [] });
  });
});

describe("isPromptOption", () => {
  it.each([
    "- Select -", "-Select-", "--- select ---", "- Select - ", "Please select", "Select...", "Please select...", "-- Please choose --", "Select an option", "Please select an answer",
    "- Select one -", "Choose", "\u2014Select\u2014", "", " ", "-", "Select from the list", "<Select>",
  ])("finds the prompt %j", (value) => {
    expect(isPromptOption(value, 0)).toBe(true);
  });

  it.each(["Select cover", "Selected", "Choose your own repairer", "Select Plus", "None", "Not known", "N/A", "0", "One", "Option 1", "Please refer"])("does not find the answer %j", (value) => {
    expect(isPromptOption(value, 0)).toBe(false);
  });

  it("takes the bare word Select as the name of a level of cover when it is not the first option", () => {
    expect(isPromptOption("Select", 0)).toBe(true);
    expect(isPromptOption("Select", 1)).toBe(false);
    expect(isPromptOption("- Select -", 1)).toBe(true);
  });
});
