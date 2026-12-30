import { describe, expect, it } from "vitest";
import { column, question, setWithPages } from "../../../test/question-set-builder";
import { buildNameIndex } from "../question-set/names";
import type { QuestionSet } from "../question-set/types";
import { applyChange } from "./apply";
import { checkOneChange, parseChanges, parseOneChange, type ChangeSystemId, type OneChange } from "./one-change";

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
    expect(problems(change("Missing", "Charlie"))).toEqual([{ kind: "system-id-not-found", systemId: "Missing" }]);
  });

  it("blocks a change of a column that the question does not have", () => {
    expect(problems(change("Premises", "Location", "Missing"))).toEqual([{ kind: "system-id-not-found", systemId: "Premises_Missing" }]);
  });

  it("blocks a change to the same system id", () => {
    expect(problems(change("Alpha", "Alpha"))).toEqual([{ kind: "system-id-unchanged", systemId: "Alpha" }]);
  });

  it("blocks a change of a column to the same system id", () => {
    expect(problems(change("Premises", "Address", "Address"))).toEqual([{ kind: "system-id-unchanged", systemId: "Premises_Address" }]);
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
    expect(problems(change("Alpha", "Bravo"))).toContainEqual({ kind: "system-id-exists", systemId: "Alpha", newName: "Bravo" });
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
    expect(problems(change(name, `${name}Renamed`))).toContainEqual({ kind: "system-id-calculation-change", systemId: name });
  });

  it.each(["IPT", "PolicyFee"])("blocks a change that gives the name %s to another question", (name) => {
    expect(problems(change("Alpha", name))).toContainEqual({ kind: "system-id-calculation-target", systemId: "Alpha", newName: name });
  });

  it.each(["ipt", "POLICYFEE"])("blocks a change to %s, because the match ignores case", (name) => {
    expect(problems(change("Alpha", name))).toContainEqual({ kind: "system-id-calculation-target", systemId: "Alpha", newName: name });
  });

  it("blocks a change of a question whose name differs only in case from PolicyFee", () => {
    const set = setWithPages([question("policyfee", "Text")]);
    expect(problems(change("policyfee", "Charge"), set)).toContainEqual({ kind: "system-id-calculation-change", systemId: "policyfee" });
  });

  it("blocks a change that gives the name IPT to a question when the set has no IPT question", () => {
    const set = setWithPages([question("Alpha", "Text")]);
    expect(problems(change("Alpha", "IPT"), set).map((problem) => problem.kind)).toContain("system-id-calculation-target");
  });
});

// Publish makes a rate only for a rate name. Spec: docs/specs/doing/slice-15-system-id-change.md, Core fact 10.
// Plan: docs/specs/doing/slice-15-system-id-change-plan.md, Task 10. The fixture has the risk groups Main and Contents,
// with the modifiers ClaimsFreeDiscount and SecurityLoad.
describe("change-system-id, rate names", () => {
  const RATE_NAMES = ["Basic_12", "Net_7", "Commission_3", "CommissionFromInsurer_45", "RISKGROUP_ID_12_Total"];

  it.each(RATE_NAMES)("blocks a change of the rate name %s", (name) => {
    const set = setWithPages([question(name, "Text")]);
    expect(problems(change(name, "Charlie"), set)).toContainEqual({ kind: "system-id-rate-name-change", systemId: name, rateName: name });
  });

  it.each(RATE_NAMES)("blocks a change to the rate name %s", (name) => {
    expect(problems(change("Alpha", name))).toContainEqual({ kind: "system-id-rate-name-target", systemId: "Alpha", newName: name });
  });

  it.each(["basic_12", "COMMISSIONFROMINSURER_3", "riskgroup_id_4_net"])("blocks a change to %s, because the match ignores case", (name) => {
    expect(problems(change("Alpha", name))).toContainEqual({ kind: "system-id-rate-name-target", systemId: "Alpha", newName: name });
  });

  it("blocks a change to the name of a risk group modifier", () => {
    expect(problems(change("Alpha", "claimsfreediscount_main"))).toContainEqual({
      kind: "system-id-rate-name-target",
      systemId: "Alpha",
      newName: "claimsfreediscount_main",
    });
  });

  it("blocks a change of a question that has the name of a risk group modifier", () => {
    const set = setWithPages([question("SecurityLoad_Contents", "Text")]);
    expect(problems(change("SecurityLoad_Contents", "Charlie"), set)).toContainEqual({
      kind: "system-id-rate-name-change",
      systemId: "SecurityLoad_Contents",
      rateName: "SecurityLoad_Contents",
    });
  });

  it("blocks a change to a modifier name that already ends with the risk group name", () => {
    const set = systemIdSet();
    set.riskGroups[0].modifiers[0].formName = "Excess_Main";
    expect(problems(change("Alpha", "Excess_Main"), set)).toContainEqual({ kind: "system-id-rate-name-target", systemId: "Alpha", newName: "Excess_Main" });
  });

  it("blocks a column change that makes the full rate name <question>_<column>", () => {
    const set = setWithPages([question("Basic", "MultiPage", [column("Floor", "Text")])]);
    expect(problems(change("Basic", "12", "Floor"), set)).toContainEqual({ kind: "system-id-rate-name-target", systemId: "Basic_Floor", newName: "Basic_12" });
  });

  it("blocks a change of a column whose full name is a rate name", () => {
    const set = setWithPages([question("Net", "MultiPage", [column("9", "Text")])]);
    expect(problems(change("Net", "Floor", "9"), set)).toContainEqual({ kind: "system-id-rate-name-change", systemId: "Net_9", rateName: "Net_9" });
  });

  it("blocks a question change that gives a rate name to a column of the question", () => {
    const set = setWithPages([question("Premises", "MultiPage", [column("12", "Text")])]);
    expect(problems(change("Premises", "Basic"), set)).toContainEqual({
      kind: "system-id-rate-name-target",
      systemId: "Premises",
      newName: "Basic_12",
      newSystemId: "Basic",
    });
  });

  it("blocks a question change when a column of the question has a rate name", () => {
    const set = setWithPages([question("Basic", "MultiPage", [column("12", "Text")])]);
    expect(applyChange(set, change("Basic", "Premises"))).toEqual({
      ok: false,
      problems: [{ kind: "system-id-rate-name-change", systemId: "Basic", rateName: "Basic_12" }],
    });
  });

  it("blocks a question change when a part name of the question is the name of a risk group modifier", () => {
    const set = systemIdSet();
    set.riskGroups[0].name = "Make";
    set.riskGroups[0].modifiers[0].formName = "Vehicle";
    expect(problems(change("Vehicle", "Car"), set)).toContainEqual({ kind: "system-id-rate-name-change", systemId: "Vehicle", rateName: "Vehicle_Make" });
  });

  it.each(["Basic", "Basic_Cover", "Net_12_Extra", "MyBasic_12", "RISKGROUP_ID_12", "ClaimsFreeDiscount"])(
    "gives no problem for the ordinary name %s",
    (name) => {
      expect(problems(change("Alpha", name))).toEqual([]);
    },
  );

  it("gives no problem for a change of an ordinary column", () => {
    expect(problems(change("Premises", "Location", "Address"))).toEqual([]);
  });
});

describe("change-system-id, the apply", () => {
  // system-id-apply.test.ts holds the tests of the apply and the references.
  it("applies a change that passes the checks", () => {
    const result = applyChange(systemIdSet(), change("Alpha", "Charlie"));
    expect(result.ok).toBe(true);
  });

  it("applies nothing for a change that fails the checks", () => {
    expect(applyChange(systemIdSet(), change("Alpha", "Bravo"))).toEqual({ ok: false, problems: [{ kind: "system-id-exists", systemId: "Alpha", newName: "Bravo" }] });
  });
});

// Slice 15 Task 5: the model can give change-system-id. parseOneChange reads it strictly, as it reads update-column.
describe("parseOneChange, change-system-id", () => {
  it("reads a change of the system id of a question", () => {
    expect(parseOneChange({ op: "change-system-id", formName: "Alpha", newName: "Charlie" })).toEqual({ ok: true, change: change("Alpha", "Charlie") });
  });

  it("reads a change of the system id of a column, with the new name of the column only", () => {
    expect(parseOneChange({ op: "change-system-id", formName: "Premises", column: "Floor", newName: "Storey" })).toEqual({
      ok: true,
      change: change("Premises", "Storey", "Floor"),
    });
  });

  it.each<[string, unknown]>([
    ["an empty new name", { op: "change-system-id", formName: "Alpha", newName: "" }],
    ["no new name", { op: "change-system-id", formName: "Alpha" }],
    ["an empty column", { op: "change-system-id", formName: "Premises", column: "", newName: "Storey" }],
    ["an extra field", { op: "change-system-id", formName: "Alpha", newName: "Charlie", reason: "x" }],
    ["a new name that is not text", { op: "change-system-id", formName: "Alpha", newName: 7 }],
  ])("refuses %s", (_name, json) => {
    expect(parseOneChange(json).ok).toBe(false);
  });

  it("never reads the group change-system-ids, which only code makes", () => {
    expect(parseOneChange({ op: "change-system-ids", items: [] }).ok).toBe(false);
  });

  it("reads a reply with a system id change and another change", () => {
    const result = parseChanges({ changes: [{ op: "change-system-id", formName: "Alpha", newName: "Charlie" }, { op: "remove-question", formName: "Bravo" }] });
    expect(result).toEqual({ ok: true, changes: [change("Alpha", "Charlie"), { op: "remove-question", formName: "Bravo" }] });
  });
});
