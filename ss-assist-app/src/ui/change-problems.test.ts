import { describe, expect, it } from "vitest";
import { problemText } from "./change-problems";

// The reasons of the update-column problems. Plan: docs/specs/doing/slice-2a-feedback-from-user-plan.md, Task 3.
// All names are synthetic.
describe("problemText: update-column", () => {
  it("names the question and the column of a column that does not exist", () => {
    expect(problemText({ kind: "column-not-found", formName: "Premises", column: "Sprinklers" })).toBe(
      "The question Premises has no column with the form name Sprinklers.",
    );
  });

  it("names the column and says why a change to or from a table, load, or discount type is refused", () => {
    expect(problemText({ kind: "column-control-type-change-not-allowed", formName: "Premises", column: "Sprinklers", controlType: "TableLoad" })).toBe(
      "Assist cannot change the column Premises_Sprinklers to or from a table, load, or discount type. A table, load, or discount question needs more than one change.",
    );
  });

  it("says that a column with no options cannot change to a select type", () => {
    expect(problemText({ kind: "column-no-options-for-type", formName: "Stock", column: "Item", controlType: "Radio" })).toBe(
      "The column Stock_Item has no options, so it cannot change to Radio.",
    );
  });

  it("says that Assist cannot change a column to a lookup type", () => {
    expect(problemText({ kind: "column-lookup-type-not-allowed", formName: "Stock", column: "Item", controlType: "FileLookup" })).toBe(
      "Assist cannot change the column Stock_Item to the lookup type FileLookup, because it cannot set the lookup of a column.",
    );
  });

  it("says why a text change of a column with no form name is refused", () => {
    expect(problemText({ kind: "column-text-no-form-name", formName: "Premises", column: " " })).toBe(
      "A column of the question Premises has no form name. SchemeServe takes the column text as its name, so a change of the text would rename the column.",
    );
  });

  it("names the column, the type, and the parent type of a type that the parent does not permit", () => {
    expect(problemText({ kind: "column-type-not-permitted", formName: "Stock", column: "Item", controlType: "CheckBox", parentType: "TableControl" })).toBe(
      "SchemeServe does not permit a CheckBox column in a TableControl question, so the column Stock_Item cannot change to it.",
    );
  });

  it("says why a change to a composite type or a type that needs a setting is refused", () => {
    expect(problemText({ kind: "column-type-needs-setup", formName: "Premises", column: "Where", controlType: "Address" })).toBe(
      "Assist cannot change the column Premises_Where to Address. That type needs more than a type change: SchemeServe adds a name for each of its parts, or it needs a setting that Assist cannot make.",
    );
  });

  it("says why a change from a composite type is refused, and names a part name", () => {
    expect(problemText({ kind: "column-composite-type-change", formName: "Premises", column: "Where", controlType: "Address" })).toBe(
      "Assist cannot change the column Premises_Where from Address to another type. SchemeServe reserves a name for each part of the column, such as Premises_Where_AddressLine1, and triggers or rules may still use those names.",
    );
  });

  it("cuts a long identifier", () => {
    const long = "A".repeat(100);
    expect(problemText({ kind: "column-not-found", formName: long, column: "B" })).toBe(`The question ${"A".repeat(80)}… has no column with the form name B.`);
  });
});

// The reasons of the change-system-id problems. Plan: docs/specs/doing/slice-15-system-id-change-plan.md, Task 1.
// All names are synthetic.
describe("problemText: change-system-id", () => {
  it.each([
    { kind: "system-id-not-found", systemId: "Alpha" },
    { kind: "system-id-unchanged", systemId: "Alpha" },
    { kind: "system-id-empty", systemId: "Alpha" },
    { kind: "system-id-has-whitespace", systemId: "Alpha", newName: "Al pha" },
    { kind: "system-id-reserved", systemId: "Alpha", newName: "Notes" },
    { kind: "system-id-exists", systemId: "Alpha", newName: "Bravo" },
    { kind: "system-id-case-only", systemId: "Alpha", newName: "BRAVO", existing: "Bravo" },
    { kind: "system-id-calculation-change", systemId: "IPT" },
    { kind: "system-id-calculation-target", systemId: "Alpha", newName: "IPT" },
    { kind: "system-id-reference-ambiguous", systemId: "Premises_Address", reference: "Address" },
    { kind: "system-id-rate-name-change", systemId: "Basic_12", rateName: "Basic_12" },
    { kind: "system-id-rate-name-target", systemId: "Alpha", newName: "Basic_12" },
  ] as const)("says system id, not form name, for $kind", (problem) => {
    const text = problemText(problem);
    expect(text).toContain("system id");
    expect(text).not.toContain("form name");
  });

  it("names the reference that can mean more than one column", () => {
    expect(problemText({ kind: "system-id-reference-ambiguous", systemId: "Premises_Address", reference: "Address" })).toBe(
      "A trigger or a validator names Address, and that name can mean more than one column. Assist cannot tell if it means the system id Premises_Address. Nothing changes.",
    );
  });

  it("names the system id that the set does not have", () => {
    expect(problemText({ kind: "system-id-not-found", systemId: "Premises_Missing" })).toBe("The question set has no system id Premises_Missing.");
  });

  it("says that a change to the same system id changes nothing", () => {
    expect(problemText({ kind: "system-id-unchanged", systemId: "Alpha" })).toBe("The system id Alpha is already Alpha. Nothing changes.");
  });

  it("says has a space for a name with white space", () => {
    expect(problemText({ kind: "system-id-has-whitespace", systemId: "Alpha", newName: "Al pha" })).toBe("The system id Al pha has a space. SchemeServe refuses it at save.");
  });

  it("names the item that changes for a change of IPT or PolicyFee", () => {
    expect(problemText({ kind: "system-id-calculation-change", systemId: "IPT" })).toBe(
      "Assist does not change the system id IPT. Publish finds IPT and PolicyFee by their names.",
    );
  });

  it("names the item that changes for a change to IPT or PolicyFee", () => {
    expect(problemText({ kind: "system-id-calculation-target", systemId: "Alpha", newName: "IPT" })).toBe(
      "Assist does not change the system id Alpha to IPT. Publish finds IPT and PolicyFee by their names.",
    );
  });

  it("names the rate name and says why for a change of a rate name", () => {
    expect(problemText({ kind: "system-id-rate-name-change", systemId: "Basic_12", rateName: "Basic_12" })).toBe(
      "Publish makes a rate for the name Basic_12. Assist does not change a system id to or from a rate name, so it does not change Basic_12.",
    );
  });

  it("says how the rate name follows from the system id for a change of a rate name", () => {
    expect(problemText({ kind: "system-id-rate-name-change", systemId: "Premises", rateName: "Premises_12" })).toBe(
      "Publish makes a rate for the name Premises_12. The name Premises_12 follows from the system id Premises. Assist does not change a system id to or from a rate name.",
    );
  });

  it("says how the rate name follows from the new system id for a change to a rate name", () => {
    expect(problemText({ kind: "system-id-rate-name-target", systemId: "Premises", newName: "Basic_12", newSystemId: "Basic" })).toBe(
      "Publish makes a rate for the name Basic_12. The change of Premises to Basic gives the name Basic_12. Assist does not change a system id to or from a rate name.",
    );
  });

  it("names the rate name and says why for a change to a rate name", () => {
    expect(problemText({ kind: "system-id-rate-name-target", systemId: "Alpha", newName: "Basic_12" })).toBe(
      "Publish makes a rate for the name Basic_12. Assist does not change a system id to or from a rate name, so it does not change Alpha to Basic_12.",
    );
  });

  it("wraps a rate name problem with its item number", () => {
    const problem = { kind: "system-id-rate-name-target", systemId: "Alpha", newName: "Basic_12" } as const;
    expect(problemText({ kind: "system-id-item", item: 3, problem })).toBe(problemText(problem));
  });

  it("names both names of a name that differs only in case", () => {
    expect(problemText({ kind: "system-id-case-only", systemId: "Alpha", newName: "BRAVO", existing: "Bravo" })).toBe(
      "The system id BRAVO differs only in case from Bravo. SchemeServe ignores case when it matches answers.",
    );
  });
});

// The problems of a new table with its columns (slice 11 Task 26).
describe("problemText: a question on Core's own page", () => {
  it("names the page and the question", () => {
    expect(problemText({ kind: "core-page-question", page: "PageCalculation", formName: "YearBuilt" })).toBe(
      "Assist cannot build the question YearBuilt on the page PageCalculation, because SchemeServe keeps that page for its own use.",
    );
  });
});

describe("problemText: add-table", () => {
  it("names the table and the column, and gives the reason", () => {
    expect(problemText({ kind: "new-column-type-not-allowed", formName: "Sites", column: "Claims", controlType: "TableControl", parentType: "MultiPage" })).toBe(
      "Assist cannot add the column Sites_Claims with the type TableControl to a MultiPage question. SchemeServe does not permit that type there, or the type needs a lookup or a setting that Assist cannot make.",
    );
    expect(problemText({ kind: "new-column-no-options", formName: "Sites", column: "Wall", controlType: "Radio" })).toBe("The new column Sites_Wall has the type Radio, and it has no options.");
    expect(problemText({ kind: "table-no-columns", formName: "Sites" })).toBe("The new table Sites has no column that takes an answer.");
    expect(problemText({ kind: "not-a-table", formName: "Sites" })).toBe("The question Sites is not a table, so Assist cannot add a column to it.");
    expect(problemText({ kind: "no-new-columns", formName: "Sites" })).toBe("The change adds no column to the table Sites.");
    expect(problemText({ kind: "name-not-in-index", formName: "Sites", max: 200 })).toBe("The form name Sites has more than 200 characters or a control character. Assist does not build it.");
    expect(problemText({ kind: "page-not-in-index", page: "PageSites", part: "title", max: 200 })).toBe(
      "The title of the page PageSites has more than 200 characters or a control character, such as a line end. Assist does not build it.",
    );
    expect(problemText({ kind: "key-column-not-found", formName: "Sites", column: "Name" })).toBe("The new table Sites has no question Name that can be its key question.");
    expect(problemText({ kind: "row-limit-not-allowed", formName: "Sites", max: 200 })).toBe("The row limit of the new table Sites is not a whole number from 1 to 200.");
    expect(problemText({ kind: "name-case-only", formName: "Sites_VALUE", existing: "Sites_Value" })).toBe(
      "The form name Sites_VALUE differs only in case from Sites_Value. SchemeServe ignores case when it matches answers.",
    );
  });
});
