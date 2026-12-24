import { describe, expect, it } from "vitest";
import { rawRule, rulesOf } from "../../../test/chat-reads";
import { DEV_TYPE_TABLE } from "../bundle/type-table";
import { ACTION_NAMES, CONDITION_NAMES } from "../change/rating-names";
import { safeRatingItem, safeRule, withheldType, type ItemKind } from "./withheld";

// All values are made up.

describe("withheldType", () => {
  it.each<[ItemKind, string | null]>([
    ["action", "API Request"],
    ["action", "send http post"],
    ["action", "SEND HTTP POST"],
    ["action", "Web Service Call"],
    ["action", "Send Welcome Email (username and password)"],
    ["rating action", "GetApiResponse"],
    ["rating action", "getapiresponse"],
    ["rating action", " GETAPIRESPONSE "],
    ["rating action", "apirequest"],
    ["rating action", "PostcodePerilsInsurerLookup"],
    ["rating action", "POSTCODEPERILSINSURERLOOKUP"],
    // Enum.TryParse takes digits, a sign, and a list of names.
    ["rating action", "37"],
    ["rating action", "+37"],
    ["rating action", "SetRate, GetApiResponse"],
    ["rating condition", "3"],
    ["condition", "61"],
    ["action", "Made-up action"],
    ["condition", "Made-up condition"],
    ["rating action", "MadeUpAction"],
    ["condition", ""],
    ["condition", null],
    ["action", null],
    // A name of the other kind is not known.
    ["condition", "Set Rate"],
    ["rating condition", "SetRate"],
  ])("holds back the %s %s", (kind, name) => {
    expect(withheldType(kind, name)).toBe(true);
  });

  it.each([61, 71])("holds back an action with the type id %s, whatever its name", (id) => {
    expect(withheldType("action", "Refer", id)).toBe(true);
    expect(withheldType("action", "Refer", 6)).toBe(false);
  });

  it("holds back no other type that Assist knows", () => {
    const held = (kind: ItemKind, names: Iterable<string>) => [...names].filter((name) => withheldType(kind, name));
    const typesOf = (kind: string) => DEV_TYPE_TABLE.filter((type) => type.kind === kind).map(({ name }) => name);
    expect(held("condition", typesOf("condition-type"))).toEqual([]);
    expect(held("action", typesOf("action-type"))).toEqual(["Send Welcome Email (username and password)", "Send Http Post", "API Request"]);
    expect(held("rating condition", [...CONDITION_NAMES, "GetCover", "answer"])).toEqual([]);
    expect(held("rating action", [...ACTION_NAMES, "setratefromlookup"])).toEqual(["PostcodePerilsInsurerLookup", "GetApiResponse", "ApiRequest"]);
  });
});

const REFER = { type: "Refer", values: { Reason: "Made-up" } };
const ruleOf = (...parts: Parameters<typeof rawRule>) => rulesOf([rawRule(...parts)]).rules[0];

describe("safeRule", () => {
  it("does not change a rule with nothing to hold back, and never changes its input", () => {
    const plain = ruleOf(1, [{ type: "Always Run" }], [REFER]);
    const call = ruleOf(2, [{ type: "Always Run" }], [{ type: "API Request", values: { "Api Key": "synthetic" } }]);
    expect(safeRule(plain)).toEqual({ rule: plain, withheld: new Set() });
    const safe = safeRule(call);
    expect(safe.rule.actions[0].parameters).toEqual([]);
    expect([...safe.withheld]).toEqual([safe.rule.actions[0]]);
    expect(call.actions[0].parameters).toHaveLength(1);
  });

  it("holds back an action by its type id", () => {
    const raw = rawRule(1, [{ type: "Always Run" }], [{ type: "Refer", values: { Reason: "synthetic-secret" } }]);
    raw.actions[0].actionTypeId = 71;
    expect(JSON.stringify(safeRule(rulesOf([raw]).rules[0]).rule)).not.toContain("synthetic-secret");
  });

  it.each([
    ["Set Answer", { QuestionName: "ApiPassword", AnswerValue: "synthetic-secret" }],
    ["Set Answer", { QuestionName: "serviceToken", AnswerValue: "synthetic-secret" }],
    ["Set Cover", { QuestionName: "Contents", QuestionName1: "Api_Key", Cover: "synthetic-secret" }],
    [null, { QuestionName: "Roof", AnswerValue: "synthetic-secret" }],
  ])("holds back the parameters of %s %j", (type, values) => {
    const { rule, withheld } = safeRule(ruleOf(1, [{ type: "Always Run" }], [{ type, values }]));
    expect(rule.actions[0].parameters).toEqual([]);
    expect(withheld.size).toBe(1);
  });

  it.each([
    ["Get Answer", { QuestionName: "ApiPassword" }],
    ["Made-up type", {}],
  ])("holds back the test value of the condition %s %j", (type, values) => {
    const { rule, withheld } = safeRule(ruleOf(1, [{ type, values, testValue: "synthetic-secret" }], [REFER]));
    expect(rule.conditions[0].testValue).toBeNull();
    expect(withheld.size).toBe(1);
  });

  it("keeps a question about a company secretary, and a type with nothing in it", () => {
    const rule = ruleOf(1, [{ type: "Get Answer", values: { QuestionName: "CompanySecretary" } }], [{ type: "Made-up action", values: { Empty: "" } }]);
    expect(safeRule(rule).withheld.size).toBe(0);
  });
});

describe("safeRatingItem", () => {
  const item = (name: string, parameter: string | null = null) => ({ name, parameter, value: "synthetic-secret", columnIndex: 0 });

  it.each([
    [item("SetValue", "ApiToken"), "SetValue"],
    [item("SetValue:ApiToken"), "SetValue"],
    [item("getapiresponse : a|b"), "getapiresponse"],
    [item("37", "x"), "37"],
  ])("holds back %j", (given, name) => {
    expect(safeRatingItem("rating action", given)).toEqual({ name, withheld: true });
  });

  it("holds back a condition on a secret, and keeps each other item", () => {
    expect(safeRatingItem("rating condition", item("Answer", "ApiPassword"))).toEqual({ name: "Answer", withheld: true });
    expect(safeRatingItem("rating condition", { ...item("answer", "Roof"), value: "Slate", rangeMin: 2 })).toEqual({ name: "answer", parameter: "Roof", value: "Slate", rangeMin: 2 });
  });
});
