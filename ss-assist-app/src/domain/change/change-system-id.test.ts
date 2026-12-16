import { describe, expect, it } from "vitest";
import { column, question, setWithPages } from "../../../test/question-set-builder";
import { buildNameIndex } from "../question-set/names";
import type { QuestionSet } from "../question-set/types";
import { applyChange } from "./apply";
import { checkOneChange, checkSystemIdChanges, type ChangeSystemId, type OneChange } from "./one-change";

// The op change-system-id and its checks. Spec: docs/specs/doing/slice-15-system-id-change.md, "Checks before the
// proposal is ready". Plan: docs/specs/doing/slice-15-system-id-change-plan.md, Task 1.

// Page 1: a Text question Alpha, a MultiPage Premises with the columns Address and Floor, and a Text question Bravo.
// Page 2: the Text questions IPT and PolicyFee, and a DvlaLookup Vehicle with its part names.
function systemIdSet(): QuestionSet {
  return setWithPages(
    [question("Alpha", "Text"), question("Premises", "MultiPage", [column("Address", "Text"), column("Floor", "Text")]), question("Bravo", "Text")],
    [question("IPT", "Text"), question("PolicyFee", "Text"), question("Vehicle", "DvlaLookup")],
  );
}

function change(formName: string, newName: string, columnName?: string): ChangeSystemId {
  return { op: "change-system-id", formName, ...(columnName === undefined ? {} : { column: columnName }), newName };
}

function problems(item: OneChange, target = systemIdSet()) {
  return checkOneChange(item, target, buildNameIndex(target));
}

function kinds(item: OneChange): string[] {
  return problems(item).map((problem) => problem.kind);
}

describe("change-system-id, the system id to change", () => {
  it("gives no problem for a new system id that is free", () => {
    expect(problems(change("Alpha", "Charlie"))).toEqual([]);
  });

  it("gives no problem for a change of the case of the question's own system id", () => {
    expect(problems(change("Alpha", "ALPHA"))).toEqual([]);
  });

  it("gives no problem for a new system id of a column that is free", () => {
    expect(problems(change("Premises", "Location", "Address"))).toEqual([]);
  });

  it("blocks a change of a question that the set does not have", () => {
    expect(problems(change("Missing", "Charlie"))).toEqual([{ kind: "question-not-found", formName: "Missing" }]);
  });

  it("blocks a change of a column that the question does not have", () => {
    expect(problems(change("Premises", "Location", "Missing"))).toEqual([{ kind: "column-not-found", formName: "Premises", column: "Missing" }]);
  });

  it("blocks an empty new system id", () => {
    expect(kinds(change("Alpha", ""))).toContain("system-id-empty");
  });
});

describe("change-system-id, the new system id", () => {
  it("blocks a reserved name", () => {
    expect(problems(change("Alpha", "Notes"))).toContainEqual({ kind: "system-id-reserved", systemId: "Alpha", newName: "Notes" });
  });

  it("blocks a column name that makes a reserved name", () => {
    const set = setWithPages([question("Excess_1", "MultiPage", [column("Roof", "Text")])]);
    expect(problems(change("Excess_1", "Fire", "Roof"), set)).toContainEqual({ kind: "system-id-reserved", systemId: "Excess_1_Roof", newName: "Excess_1_Fire" });
  });

  it.each(["Al pha", "Alpha\t", "Al pha"])("blocks a name with white space: %j", (newName) => {
    expect(problems(change("Alpha", newName))).toContainEqual({ kind: "system-id-has-whitespace", systemId: "Alpha", newName });
  });

  it("blocks a name that another question has", () => {
    expect(problems(change("Alpha", "Bravo"))).toContainEqual({ kind: "system-id-exists", systemId: "Alpha", newName: "Bravo", existing: "Bravo" });
  });

  it("blocks a name that a column of the set has", () => {
    expect(kinds(change("Alpha", "Premises_Address"))).toContain("system-id-exists");
  });

  it("blocks a name that SchemeServe makes for the part of a question", () => {
    expect(kinds(change("Alpha", "Vehicle_Make"))).toContain("system-id-exists");
  });

  it("blocks a column name that another column of the question has", () => {
    expect(problems(change("Premises", "Floor", "Address"))).toContainEqual({
      kind: "system-id-exists",
      systemId: "Premises_Address",
      newName: "Premises_Floor",
      existing: "Premises_Floor",
    });
  });

  it("blocks a question name that makes a column name of the question equal to another name", () => {
    const set = setWithPages([question("Premises", "MultiPage", [column("Address", "Text")]), question("Site_Address", "Text")]);
    expect(problems(change("Premises", "Site"), set).map((problem) => problem.kind)).toContain("system-id-exists");
  });

  it("blocks a name that differs only in case from another system id of the set", () => {
    expect(problems(change("Alpha", "BRAVO"))).toContainEqual({ kind: "system-id-case-only", systemId: "Alpha", newName: "BRAVO", existing: "Bravo" });
  });

  it("blocks a column name that differs only in case from another column", () => {
    expect(kinds(change("Premises", "floor", "Address"))).toContain("system-id-case-only");
  });
});

describe("change-system-id, IPT and PolicyFee", () => {
  it.each(["IPT", "PolicyFee"])("blocks a change of %s", (name) => {
    expect(problems(change(name, `${name}Renamed`))).toContainEqual({ kind: "system-id-calculation-name", systemId: name });
  });

  it.each(["IPT", "PolicyFee"])("blocks a change that gives the name %s to another question", (name) => {
    expect(problems(change("Alpha", name))).toContainEqual({ kind: "system-id-calculation-name", systemId: name });
  });

  it("blocks a change that gives the name IPT to a question when the set has no IPT question", () => {
    const set = setWithPages([question("Alpha", "Text")]);
    expect(problems(change("Alpha", "IPT"), set).map((problem) => problem.kind)).toContain("system-id-calculation-name");
  });
});

describe("checkSystemIdChanges, the changes of one request", () => {
  it("gives no problem for changes to different names", () => {
    expect(checkSystemIdChanges([change("Alpha", "Charlie"), change("Bravo", "Delta"), change("Premises", "Location", "Address")])).toEqual([]);
  });

  it("blocks two changes to the same new name", () => {
    expect(checkSystemIdChanges([change("Alpha", "Charlie"), change("Bravo", "Charlie")])).toEqual([{ kind: "system-id-new-name-repeated", newName: "Charlie" }]);
  });

  it("blocks two changes to new names that differ only in case", () => {
    expect(checkSystemIdChanges([change("Alpha", "Charlie"), change("Bravo", "CHARLIE")])).toEqual([{ kind: "system-id-new-name-repeated", newName: "CHARLIE" }]);
  });

  it("compares the full system id of a column change", () => {
    expect(checkSystemIdChanges([change("Alpha", "Premises_Location"), change("Premises", "Location", "Address")])).toEqual([
      { kind: "system-id-new-name-repeated", newName: "Premises_Location" },
    ]);
  });

  it("ignores the changes of other ops", () => {
    expect(checkSystemIdChanges([{ op: "remove-question", formName: "Alpha" }, change("Bravo", "Alpha")])).toEqual([]);
  });
});

describe("change-system-id, the apply", () => {
  // Task 2 adds the apply. Until then a change that passes the checks gets a blocking issue, and the set stays the same.
  it("does not apply the change yet", () => {
    const set = systemIdSet();
    expect(applyChange(set, change("Alpha", "Charlie"))).toEqual({ ok: false, problems: [{ kind: "system-id-apply-not-ready", systemId: "Alpha" }] });
  });
});
