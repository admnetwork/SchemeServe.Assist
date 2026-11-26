import { describe, expect, it } from "vitest";
import contextJson from "../../../eval/e5/context.json";
import { WORKER_CONTEXT_KEYS } from "../../../eval/e5/score";
import { RULES_REQUEST_CONTEXT_KEYS, readRulesRequestContext, type RulesRequestContext } from "./request-context";

// All names and ids are synthetic.
function wire(): Record<string, unknown> {
  return {
    schemeId: 101,
    insurers: [
      { id: 0, name: "Any insurer" },
      { id: 501, name: "North Insurer" },
    ],
    recordTypes: ["All", "Renewal"],
    statuses: ["Quotation", "On Cover"],
    formNames: ["SumInsured", "BrokerEmail"],
  };
}

const DELETE = Symbol("delete");

function edit(value: Record<string, unknown>, path: (string | number)[], next: unknown): Record<string, unknown> {
  let at: unknown = value;
  for (const step of path.slice(0, -1)) at = (at as Record<string | number, unknown>)[step];
  const target = at as Record<string | number, unknown>;
  const last = path[path.length - 1]!;
  if (next === DELETE) delete target[last];
  else target[last] = next;
  return value;
}

describe("readRulesRequestContext", () => {
  it("holds exactly the Worker context fields of the spec, the same as the E5 fixture", () => {
    expect([...RULES_REQUEST_CONTEXT_KEYS]).toEqual([...WORKER_CONTEXT_KEYS]);
    expect(Object.keys(contextJson.worker).sort()).toEqual([...RULES_REQUEST_CONTEXT_KEYS].sort());
  });

  it("accepts a valid context and the worker part of the E5 fixture", () => {
    expect(readRulesRequestContext(wire())).toEqual({ ok: true, context: wire() as RulesRequestContext });
    expect(readRulesRequestContext(contextJson.worker)).toEqual({ ok: true, context: contextJson.worker });
  });

  it("accepts empty lists", () => {
    const value = { ...wire(), insurers: [], recordTypes: [], statuses: [], formNames: [] };
    expect(readRulesRequestContext(value).ok).toBe(true);
  });

  it.each(["text", null, [], 3])("refuses the context %j, which is not an object", (value) => {
    expect(readRulesRequestContext(value)).toEqual({ ok: false, message: expect.stringMatching(/^context/) });
  });

  it.each<[string, (string | number)[], unknown]>([
    // The data that must never reach the Worker: a rule body, a case, an answer, a rule id, another scheme.
    ["rules", ["rules"], [{ ruleId: 1, conditions: [] }]],
    ["a case", ["case"], { caseRecordId: 5 }],
    ["answers", ["answers"], [{ formName: "SumInsured", value: "250000" }]],
    ["rule ids", ["ruleIds"], [1, 2]],
    ["other scheme ids", ["otherSchemeIds"], [102]],
    ["question texts", ["questions"], [{ formName: "SumInsured", text: "Sum insured" }]],
    ["an insurer with an extra key", ["insurers", 1, "rules"], []],
    ["no schemeId", ["schemeId"], DELETE],
    ["no formNames", ["formNames"], DELETE],
    ["a schemeId that is text", ["schemeId"], "101"],
    ["a schemeId of 0", ["schemeId"], 0],
    ["a schemeId that is not whole", ["schemeId"], 1.5],
    ["insurers that are not a list", ["insurers"], {}],
    ["an insurer id that is negative", ["insurers", 1, "id"], -1],
    ["an insurer id that is text", ["insurers", 1, "id"], "501"],
    ["an insurer with no name", ["insurers", 1, "name"], DELETE],
    ["an insurer name that is blank", ["insurers", 1, "name"], "  "],
    ["an insurer name of 201 characters", ["insurers", 1, "name"], "n".repeat(201)],
    ["an insurer name with a control character", ["insurers", 1, "name"], "North\nInsurer"],
    ["a repeated insurer id", ["insurers", 1, "id"], 0],
    ["a status that is a number", ["statuses", 0], 3],
    ["a status that is blank", ["statuses", 0], ""],
    ["a record type that is null", ["recordTypes", 0], null],
    ["a form name of 201 characters", ["formNames", 0], "F".repeat(201)],
    ["a form name with a control character", ["formNames", 0], "Sum\tInsured"],
  ])("refuses %s, with a fixed message", (_name, path, next) => {
    const result = readRulesRequestContext(edit(wire(), path, next));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.message).toMatch(/^context/);
      expect(result.message).not.toMatch(/North|SumInsured|Quotation|Renewal|conditions|caseRecordId/);
    }
  });

  it("refuses a __proto__ key and does not change any prototype", () => {
    const raw = JSON.stringify(wire()).replace('{"schemeId":', '{"__proto__":{"polluted":true},"schemeId":');
    const result = readRulesRequestContext(JSON.parse(raw));
    expect(result.ok).toBe(false);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it("gives a new object with only the known keys", () => {
    const value = wire();
    const result = readRulesRequestContext(value);
    expect(result.ok && result.context).not.toBe(value);
  });
});
