import type { ParseIssue } from "../../question-set/parse";
import type { SetPage } from "../spec-suggest";
import { RESULT_KINDS, readRuleResult, ruleResultSchema, type RuleResult } from "./result";
import type { ShownWhen } from "./shown-when";

// The input and the reply of the match call (slice 18 Task 6). The browser, the act route, and the evaluation use them.
//
// The reply has one entry for each unit, with a list of results. A unit can hold more than one rule: a note can have two limits, and a
// table of a PDF is one unit, because its text has no columns. An empty list says that the unit has no rule.

// quote has the exact words of the unit that give the result.
export type GivenResult = { quote: string } & Omit<RuleResult, "unitId">;
// results is null for an entry with a wrong form, and a result with a wrong form is null in the list. The call then runs again for that
// unit only.
export type UnitReply = { unitId: string; results: (GivenResult | null)[] | null };
export type RulesReply = { units: UnitReply[] };

// One unit in the input of a call.
// - above: the titles above its section, with their text. before: the text of its section that introduces it.
// - header: the header of its table, or an empty list.
// - earlier: what the model gave for the unit before. done has the good results, and wrong has the others with their faults.
export type RuleUnitInput = {
  id: string;
  sectionTitle: string;
  above: string[];
  before: string;
  header: string[];
  text: string;
  earlier?: { done: GivenResult[]; wrong: { result: GivenResult; faults: string[] }[] };
};
export type RulesInput = { units: RuleUnitInput[]; pages: SetPage[]; shownWhen: ShownWhen[] };

// The schema of the reply of one call. unitIds are the units of the call.
export function rulesReplySchema(unitIds: readonly string[]): Record<string, unknown> {
  const object = (properties: Record<string, unknown>) => ({ type: "object", properties, required: Object.keys(properties), additionalProperties: false });
  const { unitId: _unitId, kind: _kind, ...fields } = ruleResultSchema().properties as Record<string, unknown>;
  const result = object({
    quote: { type: "string", minLength: 1, description: "The exact words of the text of the unit that give this result." },
    kind: { type: "string", enum: RESULT_KINDS.filter((kind) => kind !== "none") },
    ...fields,
  });
  const entry = object({
    unitId: { type: "string", enum: [...unitIds] },
    results: { type: "array", items: result, description: "One result for each rule of the unit. An empty list when the unit has no rule." },
  });
  return object({ units: { type: "array", items: entry, description: "Exactly one entry for each unit, in the order of the units." } });
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

// Read one result strictly, or give null.
export function readGiven(value: unknown): GivenResult | null {
  if (!isObject(value) || typeof value.quote !== "string" || Object.hasOwn(value, "unitId")) return null;
  const { quote, ...fields } = value;
  const read = readRuleResult({ ...fields, unitId: "" }, "$");
  if (!read.ok) return null;
  const { unitId: _unitId, ...result } = read.result;
  return { quote, ...result };
}

function readUnit(value: unknown): UnitReply {
  const unitId = isObject(value) && typeof value.unitId === "string" ? value.unitId.trim() : "";
  if (!isObject(value) || unitId === "" || Object.keys(value).length !== 2 || !Array.isArray(value.results)) return { unitId, results: null };
  return { unitId, results: value.results.map(readGiven).filter((result) => result?.kind !== "none") };
}

// Read the form of a reply. An entry or a result with a wrong form does not lose the others. match.ts checks the contents. The function reads its
// own output to the same value, because the Worker and the browser both read the reply.
export function parseRulesReply(value: unknown): { ok: true; reply: RulesReply } | { ok: false; issues: ParseIssue[] } {
  if (!isObject(value) || Object.keys(value).length !== 1 || !Array.isArray(value.units)) return { ok: false, issues: [{ path: "$", message: "expected an object with only the list units" }] };
  return { ok: true, reply: { units: value.units.map(readUnit) } };
}
