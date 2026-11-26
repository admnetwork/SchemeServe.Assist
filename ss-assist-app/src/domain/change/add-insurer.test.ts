import { describe, expect, it } from "vitest";
import { validSet } from "../../../test/question-set-builder";
import { buildNameIndex } from "../question-set/names";
import { applyChange } from "./apply";
import { curatedContext, readCuratedContext } from "./context";
import { addedInsurer, withAddedInsurer, type InsurerList } from "./insurers";
import { checkOneChange, parseOneChange, type OneChange } from "./one-change";
import { ONE_CHANGE_SCHEMA } from "./one-change-schema";

// The operation scheme.add-insurer, and the block of a request that names no insurer. Plan:
// docs/specs/doing/slice-2-scheme-edit-plan.md, Task 25. Also the operation risk-group.clear-insurer, which keeps the
// block of a request to clear an insurer apart from the block of a request that names no insurer.
// The valid fixture has two risk groups: Main with defaultInsurer 0, and Contents with defaultInsurer 5.
// All names and ids are synthetic.

// The insurers of the scheme.
const SCHEME: InsurerList = {
  status: "loaded",
  list: [
    { insurerId: 5, name: "Harbour Mutual" },
    { insurerId: 7, name: "Northgate Insurance" },
  ],
};

// Every insurer of the account. It holds the scheme's insurers and more.
const ACCOUNT: InsurerList = {
  status: "loaded",
  list: [
    { insurerId: 5, name: "Harbour Mutual" },
    { insurerId: 7, name: "Northgate Insurance" },
    { insurerId: 9, name: "Westmere Underwriting" },
    { insurerId: 12, name: "Fernhill Casualty" },
  ],
};

const addInsurer = { op: "scheme.add-insurer", insurerName: "Fernhill Casualty" } as const;
const clearInsurer = { op: "risk-group.clear-insurer", riskGroup: "Contents" } as const;

function parsed(json: unknown): OneChange {
  const result = parseOneChange(json);
  if (!result.ok) throw new Error("The change does not parse.");
  return result.change;
}

// Each list may be undefined on purpose, so the default lists apply only to a call that leaves them out.
function check(json: unknown, ...lists: [] | [InsurerList | undefined, InsurerList | undefined]) {
  const [scheme, account] = lists.length === 0 ? [SCHEME, ACCOUNT] : lists;
  const set = validSet();
  return checkOneChange(parsed(json), set, buildNameIndex(set), undefined, scheme, account);
}

function variantsOf(op: string) {
  return ONE_CHANGE_SCHEMA.anyOf.filter((variant) => (variant.properties as Record<string, { enum?: string[] }>).op?.enum?.[0] === op);
}

describe("parseOneChange for scheme.add-insurer", () => {
  it("parses the change and keeps the insurer name", () => {
    expect(parseOneChange(addInsurer)).toEqual({ ok: true, change: addInsurer });
  });

  it("reads an empty insurer name, so that code can block it with a plain reason", () => {
    expect(parseOneChange({ ...addInsurer, insurerName: "" })).toEqual({ ok: true, change: { ...addInsurer, insurerName: "" } });
  });

  it.each<[string, unknown, string]>([
    ["no insurer name", { op: addInsurer.op }, "$.insurerName"],
    ["an insurer name that is a number", { ...addInsurer, insurerName: 12 }, "$.insurerName"],
    ["an insurer id in place of a name", { ...addInsurer, insurerId: 12 }, "$"],
    ["a risk group", { ...addInsurer, riskGroup: "Main" }, "$"],
  ])("refuses %s", (_name, json, path) => {
    const result = parseOneChange(json);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issues.map((issue) => issue.path)).toContain(path);
  });
});

describe("parseOneChange for risk-group.clear-insurer", () => {
  it("parses the change and keeps the risk group name", () => {
    expect(parseOneChange(clearInsurer)).toEqual({ ok: true, change: clearInsurer });
  });

  it.each<[string, unknown, string]>([
    ["an empty risk group name", { ...clearInsurer, riskGroup: "" }, "$.riskGroup"],
    ["an insurer name", { ...clearInsurer, insurerName: "" }, "$"],
  ])("refuses %s", (_name, json, path) => {
    const result = parseOneChange(json);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issues.map((issue) => issue.path)).toContain(path);
  });
});

describe("ONE_CHANGE_SCHEMA for the insurer ops", () => {
  it("has one strict variant for scheme.add-insurer with an insurer name as text and no id", () => {
    const variants = variantsOf("scheme.add-insurer");
    expect(variants).toHaveLength(1);
    expect(variants[0]).toMatchObject({ required: ["op", "insurerName"], additionalProperties: false });
    expect((variants[0]?.properties as Record<string, unknown>).insurerName).toEqual({ type: "string" });
  });

  it("has one strict variant for risk-group.clear-insurer with a risk group name that is not empty", () => {
    const variants = variantsOf("risk-group.clear-insurer");
    expect(variants).toHaveLength(1);
    expect(variants[0]).toMatchObject({ required: ["op", "riskGroup"], additionalProperties: false });
    expect((variants[0]?.properties as Record<string, unknown>).riskGroup).toEqual({ type: "string", minLength: 1 });
  });
});

describe("checkOneChange for scheme.add-insurer", () => {
  it("gives no problem for an account insurer that is not on the scheme, with the name match of resolveInsurer", () => {
    expect(check(addInsurer)).toEqual([]);
    expect(check({ ...addInsurer, insurerName: "  westmere UNDERWRITING " })).toEqual([]);
  });

  it.each(["", "  "])("refuses the empty name %j with the problem of a request that names no insurer", (insurerName) => {
    expect(check({ ...addInsurer, insurerName })).toEqual([{ kind: "insurer-name-empty" }]);
  });

  it("refuses a name that no account insurer has, and does not match a part of a name", () => {
    expect(check({ ...addInsurer, insurerName: "Alder Mutual" })).toEqual([{ kind: "insurer-not-in-account", insurerName: "Alder Mutual" }]);
    expect(check({ ...addInsurer, insurerName: "Fernhill" })).toEqual([{ kind: "insurer-not-in-account", insurerName: "Fernhill" }]);
  });

  it("refuses a name that more than one account insurer has", () => {
    const account: InsurerList = { status: "loaded", list: [{ insurerId: 12, name: "Fernhill Casualty" }, { insurerId: 13, name: "fernhill casualty" }] };
    expect(check(addInsurer, SCHEME, account)).toEqual([{ kind: "account-insurer-name-repeated", insurerName: "Fernhill Casualty" }]);
  });

  it("refuses an insurer that is already on the scheme", () => {
    expect(check({ ...addInsurer, insurerName: "northgate insurance" })).toEqual([{ kind: "insurer-already-on-scheme", insurerName: "northgate insurance" }]);
  });

  it("refuses an account insurer whose name a scheme insurer with another id has, because a later set would find two", () => {
    const account: InsurerList = { status: "loaded", list: [...(ACCOUNT.status === "loaded" ? ACCOUNT.list : []).filter((item) => item.insurerId !== 7), { insurerId: 30, name: "NORTHGATE insurance" }] };
    expect(check({ ...addInsurer, insurerName: "Northgate Insurance" }, SCHEME, account)).toEqual([
      { kind: "insurer-name-on-scheme", insurerName: "Northgate Insurance" },
    ]);
  });

  it.each<[string, InsurerList | undefined]>([
    ["incomplete", { status: "incomplete" }],
    ["failed", { status: "failed" }],
    ["not given", undefined],
  ])("refuses the change when the account list is %s", (_name, account) => {
    expect(check(addInsurer, SCHEME, account)).toEqual([{ kind: "account-insurers-not-read" }]);
  });

  it.each<[string, InsurerList | undefined]>([
    ["incomplete", { status: "incomplete" }],
    ["failed", { status: "failed" }],
    ["not given", undefined],
  ])("refuses the change when the scheme list is %s, because Assist cannot show the insurers before", (_name, scheme) => {
    expect(check(addInsurer, scheme, ACCOUNT)).toEqual([{ kind: "scheme-insurers-not-read" }]);
  });
});

describe("the empty insurer name of risk-group.set-insurer", () => {
  it("gives the same problem as the add: the request names no insurer", () => {
    expect(check({ op: "risk-group.set-insurer", riskGroup: "Main", insurerName: "" })).toEqual([{ kind: "insurer-name-empty" }]);
  });
});

describe("checkOneChange for risk-group.clear-insurer", () => {
  it("always refuses the change, because Assist does not clear an insurer", () => {
    expect(check(clearInsurer)).toEqual([{ kind: "insurer-clear-not-allowed", riskGroup: "Contents" }]);
  });
});

describe("applyChange for the insurer ops", () => {
  it("gives the set with no change for an add that passes, because the add changes the scheme and not the set", () => {
    const set = validSet();
    const result = applyChange(set, parsed(addInsurer), undefined, SCHEME, ACCOUNT);
    expect(result).toEqual({ ok: true, set });
    if (result.ok) expect(result.set).not.toBe(set);
  });

  it("gives the problems of an add that does not pass", () => {
    expect(applyChange(validSet(), parsed(addInsurer), undefined, SCHEME, undefined)).toEqual({ ok: false, problems: [{ kind: "account-insurers-not-read" }] });
  });

  it("never applies a clear", () => {
    expect(applyChange(validSet(), parsed(clearInsurer), undefined, SCHEME, ACCOUNT)).toEqual({
      ok: false,
      problems: [{ kind: "insurer-clear-not-allowed", riskGroup: "Contents" }],
    });
  });
});

describe("addedInsurer and withAddedInsurer", () => {
  it("gives the account insurer that the add names, with its id from the account list", () => {
    expect(addedInsurer("fernhill casualty", ACCOUNT)).toEqual({ insurerId: 12, name: "Fernhill Casualty" });
    expect(addedInsurer("Alder Mutual", ACCOUNT)).toBeUndefined();
    expect(addedInsurer("Fernhill Casualty", { status: "incomplete" })).toBeUndefined();
  });

  it("gives the scheme list with the added insurer at the end, and does not change the input", () => {
    const after = withAddedInsurer(SCHEME, { insurerId: 12, name: "Fernhill Casualty" });
    expect(after).toEqual({ status: "loaded", list: [...(SCHEME.status === "loaded" ? SCHEME.list : []), { insurerId: 12, name: "Fernhill Casualty" }] });
    expect(SCHEME.status === "loaded" && SCHEME.list).toHaveLength(2);
  });

  it("gives the list with no change when the insurer is on it, and keeps a list that is not loaded", () => {
    expect(withAddedInsurer(SCHEME, { insurerId: 7, name: "Northgate Insurance" })).toEqual(SCHEME);
    expect(withAddedInsurer({ status: "failed" }, { insurerId: 12, name: "Fernhill Casualty" })).toEqual({ status: "failed" });
  });
});

describe("curatedContext with the account insurers", () => {
  it("gives the names of the account's insurers after the scheme's insurers, and no id", () => {
    const context = curatedContext(validSet(), [], "Add Fernhill Casualty to the scheme.", SCHEME, ACCOUNT);
    expect(Object.keys(context)).toEqual(["pages", "riskGroups", "insurers", "accountInsurers", "lookups"]);
    expect(context.accountInsurers).toEqual({ read: true, names: ["Harbour Mutual", "Northgate Insurance", "Westmere Underwriting", "Fernhill Casualty"] });
    expect(JSON.stringify(context)).not.toMatch(/insurerId|"12"|:12\b/);
  });

  it.each<[string, InsurerList | undefined]>([
    ["incomplete", { status: "incomplete" }],
    ["failed", { status: "failed" }],
    ["not read yet", undefined],
  ])("says that the account list is not read when it is %s", (_name, account) => {
    expect(curatedContext(validSet(), [], "Any request.", SCHEME, account).accountInsurers).toEqual({ read: false, names: [] });
  });

  it("is read back by readCuratedContext, and refuses an account list with an id or names that are not read", () => {
    const value = JSON.parse(JSON.stringify(curatedContext(validSet(), [], "Any request.", SCHEME, ACCOUNT))) as Record<string, unknown>;
    expect(readCuratedContext(value)).toEqual({ ok: true, context: value });
    expect(readCuratedContext({ ...value, accountInsurers: { read: true, names: [], ids: [12] } }).ok).toBe(false);
    expect(readCuratedContext({ ...value, accountInsurers: { read: false, names: ["Fernhill Casualty"] } }).ok).toBe(false);
    expect(readCuratedContext({ ...value, accountInsurers: { read: true, names: [12] } }).ok).toBe(false);
    const { accountInsurers: _gone, ...rest } = value;
    expect(readCuratedContext(rest).ok).toBe(false);
  });
});
