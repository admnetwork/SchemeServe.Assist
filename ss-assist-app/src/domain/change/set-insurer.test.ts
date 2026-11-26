import { describe, expect, it } from "vitest";
import { deepFreeze } from "../../../test/deep-freeze";
import { validSet } from "../../../test/question-set-builder";
import { buildNameIndex } from "../question-set/names";
import type { QuestionSet } from "../question-set/types";
import { applyChange } from "./apply";
import { curatedContext, readCuratedContext } from "./context";
import { diffSets } from "./diff";
import { resolveInsurer, type InsurerList } from "./insurers";
import { checkOneChange, checkRiskGroupEdit, parseOneChange, type OneChange } from "./one-change";
import { ONE_CHANGE_SCHEMA } from "./one-change-schema";
import { compareReadBack } from "./read-back";

// The operation risk-group.set-insurer. Plan: docs/specs/doing/slice-2-scheme-edit-plan.md, Task 15. Spec:
// docs/specs/doing/slice-2-scheme-edit.md, "Additions from the Mono editor review".
// The valid fixture has two risk groups: Main with defaultInsurer 0, and Contents with defaultInsurer 5.
// All names and ids are synthetic.

const INSURERS: InsurerList = {
  status: "loaded",
  list: [
    { insurerId: 5, name: "Harbour Mutual" },
    { insurerId: 7, name: "Northgate Insurance" },
    { insurerId: 9, name: "Westmere Underwriting" },
  ],
};

const setInsurer = { op: "risk-group.set-insurer", riskGroup: "Main", insurerName: "Northgate Insurance" } as const;

function parsed(json: unknown): OneChange {
  const result = parseOneChange(json);
  if (!result.ok) throw new Error("The change does not parse.");
  return result.change;
}

// With two arguments, insurers may be undefined on purpose, so the default list applies only to a call with one.
function check(json: unknown, ...rest: [] | [InsurerList | undefined] | [InsurerList | undefined, QuestionSet]) {
  const insurers = rest.length === 0 ? INSURERS : rest[0];
  const set = rest[1] ?? validSet();
  return checkOneChange(parsed(json), set, buildNameIndex(set), undefined, insurers);
}

function asJson(set: QuestionSet): unknown {
  return JSON.parse(JSON.stringify(set));
}

describe("parseOneChange for risk-group.set-insurer", () => {
  it("parses the change and keeps each field", () => {
    expect(parseOneChange(setInsurer)).toEqual({ ok: true, change: setInsurer });
  });

  it("reads an empty insurer name, so that code can block it with a plain reason", () => {
    expect(parseOneChange({ ...setInsurer, insurerName: "" })).toEqual({ ok: true, change: { ...setInsurer, insurerName: "" } });
  });

  it.each<[string, unknown, string]>([
    ["an empty risk group name", { ...setInsurer, riskGroup: "" }, "$.riskGroup"],
    ["no risk group", { op: setInsurer.op, insurerName: "A" }, "$.riskGroup"],
    ["an insurer name that is a number", { ...setInsurer, insurerName: 7 }, "$.insurerName"],
    ["an insurer id in place of a name", { ...setInsurer, insurerId: 7 }, "$"],
  ])("refuses %s", (_name, json, path) => {
    const result = parseOneChange(json);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issues.map((issue) => issue.path)).toContain(path);
  });
});

describe("ONE_CHANGE_SCHEMA for risk-group.set-insurer", () => {
  it("has one variant with a risk group name that is not empty and an insurer name as text, and no insurer id", () => {
    const variants = ONE_CHANGE_SCHEMA.anyOf.filter((variant) => {
      const op = (variant.properties as Record<string, { enum?: string[] }>).op;
      return op?.enum?.[0] === "risk-group.set-insurer";
    });
    expect(variants).toHaveLength(1);
    const properties = variants[0]?.properties as Record<string, unknown>;
    expect(Object.keys(properties).sort()).toEqual(["insurerName", "op", "riskGroup"]);
    expect(properties.riskGroup).toEqual({ type: "string", minLength: 1 });
    expect(properties.insurerName).toEqual({ type: "string" });
  });
});

describe("resolveInsurer", () => {
  it("finds the insurer by its exact name, with the case and the white space at each end ignored", () => {
    expect(resolveInsurer("Northgate Insurance", INSURERS)).toEqual({ ok: true, insurer: { insurerId: 7, name: "Northgate Insurance" } });
    expect(resolveInsurer("  northgate INSURANCE ", INSURERS)).toEqual({ ok: true, insurer: { insurerId: 7, name: "Northgate Insurance" } });
  });

  it("does not match a part of a name", () => {
    expect(resolveInsurer("Northgate", INSURERS)).toEqual({ ok: false, reason: "not-found" });
  });

  it("refuses a name that more than one insurer has, because Core does not make insurer names unique", () => {
    const list: InsurerList = { status: "loaded", list: [...(INSURERS.status === "loaded" ? INSURERS.list : []), { insurerId: 11, name: "northgate insurance" }] };
    expect(resolveInsurer("Northgate Insurance", list)).toEqual({ ok: false, reason: "repeated" });
  });

  it.each(["", "   "])("refuses the empty name %j", (name) => {
    expect(resolveInsurer(name, INSURERS)).toEqual({ ok: false, reason: "empty" });
  });

  it.each<[string, InsurerList | undefined]>([
    ["an incomplete list", { status: "incomplete" }],
    ["a failed read", { status: "failed" }],
    ["no list", undefined],
  ])("refuses each name for %s", (_name, insurers) => {
    expect(resolveInsurer("Northgate Insurance", insurers)).toEqual({ ok: false, reason: "not-read" });
  });
});

describe("checkOneChange for risk-group.set-insurer", () => {
  it("gives no problem for a risk group in the set and an insurer name on the loaded list", () => {
    expect(check(setInsurer)).toEqual([]);
    expect(check({ ...setInsurer, riskGroup: "Contents", insurerName: "westmere underwriting" })).toEqual([]);
  });

  it("refuses a risk group name that the set does not hold, with an exact match", () => {
    expect(check({ ...setInsurer, riskGroup: "main" })).toEqual([{ kind: "risk-group-not-found", riskGroup: "main" }]);
  });

  it("refuses a risk group name that two risk groups of the set have", () => {
    const set = validSet();
    set.riskGroups[1]!.name = "Main";
    expect(check(setInsurer, INSURERS, set)).toEqual([{ kind: "risk-group-repeated", riskGroup: "Main" }]);
  });

  it("refuses an empty insurer name, because Assist does not clear an insurer", () => {
    expect(check({ ...setInsurer, insurerName: " " })).toEqual([{ kind: "insurer-name-empty", riskGroup: "Main" }]);
  });

  it("refuses a name that is not on the list, and a name that two insurers have", () => {
    expect(check({ ...setInsurer, insurerName: "Alder Mutual" })).toEqual([{ kind: "insurer-not-found", insurerName: "Alder Mutual" }]);
    const list: InsurerList = { status: "loaded", list: [{ insurerId: 7, name: "Northgate Insurance" }, { insurerId: 8, name: "Northgate Insurance" }] };
    expect(check(setInsurer, list)).toEqual([{ kind: "insurer-name-repeated", insurerName: "Northgate Insurance" }]);
  });

  it.each<[string, InsurerList | undefined]>([
    ["incomplete", { status: "incomplete" }],
    ["failed", { status: "failed" }],
    ["not given", undefined],
  ])("refuses the change when the insurer list is %s", (_name, insurers) => {
    expect(check(setInsurer, insurers)).toEqual([{ kind: "insurers-not-read", riskGroup: "Main" }]);
  });

  it("gives each problem when both the risk group and the insurer are wrong", () => {
    expect(check({ ...setInsurer, riskGroup: "Buildings", insurerName: "Alder Mutual" })).toEqual([
      { kind: "risk-group-not-found", riskGroup: "Buildings" },
      { kind: "insurer-not-found", insurerName: "Alder Mutual" },
    ]);
  });
});

describe("checkRiskGroupEdit", () => {
  it("passes a set where only defaultInsurer of the risk group changes, to an insurer on the list", () => {
    const before = validSet();
    const after = structuredClone(before);
    after.riskGroups[0]!.defaultInsurer = 7;
    expect(checkRiskGroupEdit(before, after, "Main", INSURERS)).toEqual([]);
  });

  it("refuses an insurer id that is not on the scheme's loaded list", () => {
    const before = validSet();
    const after = structuredClone(before);
    after.riskGroups[0]!.defaultInsurer = 77;
    expect(checkRiskGroupEdit(before, after, "Main", INSURERS)).toEqual([{ kind: "insurer-not-on-scheme", riskGroup: "Main" }]);
    expect(checkRiskGroupEdit(before, after, "Main", { status: "failed" })).toEqual([{ kind: "insurer-not-on-scheme", riskGroup: "Main" }]);
  });

  it.each<[string, (set: QuestionSet) => void]>([
    ["a rename of Main", (set) => (set.riskGroups[0]!.name = "Primary")],
    ["a change of the report name", (set) => (set.riskGroups[0]!.reportName = "Main cover")],
    ["a change of a modifier", (set) => (set.riskGroups[0]!.modifiers[0]!.text = "Other")],
    ["a change of another risk group", (set) => (set.riskGroups[1]!.defaultInsurer = 9)],
    ["a removed risk group", (set) => set.riskGroups.pop()],
  ])("refuses %s", (_name, change) => {
    const before = validSet();
    const after = structuredClone(before);
    after.riskGroups[0]!.defaultInsurer = 7;
    change(after);
    expect(checkRiskGroupEdit(before, after, "Main", INSURERS)).toEqual([{ kind: "risk-group-other-change", riskGroup: "Main" }]);
  });
});

describe("applyChange for risk-group.set-insurer", () => {
  it("writes the id of the named insurer on that risk group only, in a copy of the set", () => {
    const set = deepFreeze(validSet());
    const result = applyChange(set, parsed(setInsurer), undefined, INSURERS);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const expected = structuredClone(validSet());
    expected.riskGroups[0]!.defaultInsurer = 7;
    expect(result.set).toEqual(expected);
    expect(set.riskGroups[0]!.defaultInsurer).toBe(0);
  });

  it("matches the insurer name with another case", () => {
    const result = applyChange(validSet(), parsed({ ...setInsurer, riskGroup: "Contents", insurerName: "WESTMERE underwriting" }), undefined, INSURERS);
    expect(result.ok && result.set.riskGroups[1]?.defaultInsurer).toBe(9);
  });

  it("returns the problems and no set when the insurer list is not read", () => {
    expect(applyChange(validSet(), parsed(setInsurer))).toEqual({ ok: false, problems: [{ kind: "insurers-not-read", riskGroup: "Main" }] });
  });

  it("gives a set with no difference when the risk group has that insurer already", () => {
    const set = validSet();
    const result = applyChange(set, parsed({ ...setInsurer, riskGroup: "Contents", insurerName: "Harbour Mutual" }), undefined, INSURERS);
    expect(result.ok).toBe(true);
    if (result.ok) expect(diffSets(set, result.set)).toEqual([]);
  });
});

describe("diffSets for a risk group", () => {
  it("gives one changed entry for defaultInsurer of the risk group, with the values of the two sets", () => {
    const before = validSet();
    const after = structuredClone(before);
    after.riskGroups[0]!.defaultInsurer = 7;
    expect(diffSets(before, after)).toEqual([
      {
        kind: "changed",
        path: { level: "risk-group", page: null, formName: null, optionKey: null, riskGroup: "Main", riskGroupOccurrence: 0, field: "defaultInsurer", display: "riskGroups[Main] / defaultInsurer" },
        before: 0,
        after: 7,
      },
    ]);
  });

  it("gives an added and a removed risk group as whole items, and a move as an order entry", () => {
    const before = validSet();
    const after = structuredClone(before);
    after.riskGroups.reverse();
    expect(diffSets(before, after).map((entry) => [entry.kind, entry.path.display])).toEqual([["changed", "riskGroupOrder"]]);
    const removed = structuredClone(before);
    removed.riskGroups.pop();
    expect(diffSets(before, removed).map((entry) => [entry.kind, entry.path.display])).toEqual([["removed", "riskGroups[Contents]"]]);
  });
});

describe("compareReadBack for a risk group", () => {
  it("compares defaultInsurer: a save that reads back another insurer is a mismatch row", () => {
    const sent = validSet();
    sent.riskGroups[0]!.defaultInsurer = 7;
    const returned = structuredClone(sent);
    returned.riskGroups[0]!.defaultInsurer = 0;
    expect(compareReadBack(sent, asJson(returned)).rows).toEqual([{ field: "riskGroups[Main] / defaultInsurer", intended: 7, readBack: 0, matches: false }]);
  });

  it("matches a save that reads back the new insurer, because the read keeps DefaultInsurer from the saved file", () => {
    const sent = validSet();
    sent.riskGroups[0]!.defaultInsurer = 7;
    expect(compareReadBack(sent, asJson(structuredClone(sent))).matches).toBe(true);
  });
});

describe("curatedContext with the insurers", () => {
  it("gives each risk group name with the name of its insurer, and the names of the scheme's insurers, and no id", () => {
    const set = validSet();
    set.riskGroups.push({ ...set.riskGroups[1]!, name: "Legal", defaultInsurer: 77 });
    const context = curatedContext(set, [], "Set the insurer.", INSURERS);
    expect(context.riskGroups).toEqual([
      { name: "Main", insurer: null },
      { name: "Contents", insurer: "Harbour Mutual" },
      { name: "Legal", insurer: null },
    ]);
    expect(context.insurers).toEqual({ read: true, names: ["Harbour Mutual", "Northgate Insurance", "Westmere Underwriting"] });
    const text = JSON.stringify(context);
    for (const key of ["insurerId", "defaultInsurer", "modifiers", "reportName", "colour"]) expect(text).not.toContain(`"${key}"`);
    expect(text).not.toMatch(/\b77\b/);
  });

  it.each<[string, InsurerList | undefined]>([
    ["incomplete", { status: "incomplete" }],
    ["failed", { status: "failed" }],
    ["not yet read", undefined],
  ])("says that the insurer list is not read when it is %s, and gives no insurer name", (_name, insurers) => {
    const context = curatedContext(validSet(), [], "Set the insurer.", insurers);
    expect(context.insurers).toEqual({ read: false, names: [] });
    expect(context.riskGroups).toEqual([
      { name: "Main", insurer: null },
      { name: "Contents", insurer: null },
    ]);
  });

  it("is refused by readCuratedContext when a risk group names an insurer that is not in the names, or the list is not read", () => {
    const wire = () => JSON.parse(JSON.stringify(curatedContext(validSet(), [], "Set the insurer.", INSURERS))) as { riskGroups: { insurer: string | null }[]; insurers: { read: boolean; names: string[] } };
    const unknown = wire();
    unknown.riskGroups[0]!.insurer = "Alder Mutual";
    expect(readCuratedContext(unknown).ok).toBe(false);
    const notRead = wire();
    notRead.insurers = { read: false, names: [] };
    expect(readCuratedContext(notRead).ok).toBe(false);
  });

  it("is read back by readCuratedContext after a JSON round trip, and refuses an insurer id in a risk group", () => {
    const value = JSON.parse(JSON.stringify(curatedContext(validSet(), [], "Set the insurer.", INSURERS))) as Record<string, unknown>;
    expect(readCuratedContext(value)).toEqual({ ok: true, context: value });
    const groups = value.riskGroups as Record<string, unknown>[];
    groups[0]!.defaultInsurer = 7;
    expect(readCuratedContext(value).ok).toBe(false);
  });
});
