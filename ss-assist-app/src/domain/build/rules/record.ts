import { ruleRecord } from "../../bundle/rules";
import { DEV_TYPE_TABLE, type TypeKind } from "../../bundle/type-table";
import type { BundleRecord, SourceId } from "../../bundle/types";
import { parseControlType } from "../../question-set/control-types";
import type { QuestionSet } from "../../question-set/types";
import type { Rule } from "../../rules/types";
import type { CheckedResult, RuleTest } from "./result";
import type { SpecUnit } from "./units";

// The rule records of a specification build (slice 18 Task 5). The rule has the shape that GET /rules/{id} gives, so parseRules and the
// record of an export (bundle/rules.ts) read it. The type ids are those of dev, and the import finds the ids of the target by name.

// reference is the code of the unit in the specification, such as "R8" (referenceOf). insurerId is absent for any insurer.
export type RuleSource = { result: CheckedResult; reference: string | null; insurerId?: number };

// set must be the set that the bundle holds, because the total of a column names the place of the column.
// authorityLevel is the choice of the person for a referral with no level in the specification.
export type RuleOptions = { set: QuestionSet; authorityLevel: number };

export type BuiltRule = { rule: Rule; record: BundleRecord };
// The rules of one unit. The review shows them as one item.
export type RuleItem = { unitId: string; rules: BuiltRule[] };

// The code at the start of a unit, such as "R8" or "DCL10".
export function referenceOf({ cells, text }: Pick<SpecUnit, "cells" | "text">): string | null {
  return /^\W*([A-Z]{1,6}[-.]?\d{1,4}[A-Za-z]?)(?=$|[\s.:)|])/.exec(cells[0] ?? text)?.[1] ?? null;
}

function typeOf(kind: TypeKind, name: string): number {
  const found = DEV_TYPE_TABLE.find((type) => type.kind === kind && type.name === name);
  if (found === undefined) throw new Error(`Assist has no ${kind} "${name}".`);
  return found.id;
}

type Parameters = readonly (readonly [name: string, value: string])[];

function conditionOf({ measure, question, column, operator, testValue }: RuleTest, set: QuestionSet) {
  const table = set.questionPages.flatMap(({ questions }) => questions).find(({ formName }) => formName === question);
  const [name, parameters] = ((): [string, Parameters] => {
    if (measure === "row-count") return ["Table Row Count", [["QuestionName", question]]];
    if (column === null) return ["Get Answer", [["QuestionName", question]]];
    if (measure === "answer") return [parseControlType(table?.controlType ?? null) === "MultiPage" ? "Get Multipage Child (by name)" : "Get Table Column (by name)", [["QuestionName", question], ["ColumnName", column]]];
    // The rule engine counts the columns from 0.
    const index = table?.columns.findIndex(({ formName }) => formName === column) ?? -1;
    if (index === -1) throw new Error(`The question set has no column "${question}_${column}".`);
    return ["Table Column Total", [["QuestionName", question], ["ColumnIndex", String(index)]]];
  })();
  return { conditionTypeId: typeOf("condition-type", name), conditionTypeName: name, operator, testValue, parameters };
}

function actionOf({ kind, endorsement }: CheckedResult, reason: string, level: number) {
  const [name, parameters] = ((): [string, Parameters] => {
    if (kind === "refer") return ["Refer", [["AuthLevel", String(level)], ["Reason", reason]]];
    if (kind === "decline") return ["Decline", [["Reason", reason]]];
    return ["Include Endorsement", [["EndorsementValue", endorsement ?? ""]]];
  })();
  return { actionTypeId: typeOf("action-type", name), actionTypeName: name, parameters };
}

const isRuleKind = ({ kind }: CheckedResult) => kind === "refer" || kind === "decline" || kind === "endorsement-trigger";

// The items in the order of the units. The priority of a rule is its place in the list, from 1. The order has no effect on a referral or
// a decline, because a decline does not stop the later rules.
export function ruleItems(sources: readonly RuleSource[], { set, authorityLevel }: RuleOptions): RuleItem[] {
  // SchemeServe can skip a referral when the case has a cleared one with the same reason. So each referral gets its own reason.
  const usedReasons = new Set<string>();
  const ownReason = (reason: string, reference: string | null, place: number, count: number): string => {
    const first = reference === null ? reason : `${reason} (${reference}${count === 1 ? "" : `.${place}`})`;
    let own = first;
    for (let next = 2; usedReasons.has(own.toLowerCase()); next += 1) own = `${first} (${next})`;
    usedReasons.add(own.toLowerCase());
    return own;
  };
  let [ruleId, childId, parameterId] = [0, 0, 0];
  const withIds = (parameters: Parameters) => parameters.map(([name, value]) => ({ parameterValueId: ++parameterId, name, value }));

  return sources.map(({ result, reference, insurerId = 0 }) => {
    const rules = (isRuleKind(result) ? result.rules : []).map((tests, index, all): BuiltRule => {
      const reason = result.kind === "refer" ? ownReason(result.reason ?? "", reference, index + 1, all.length) : (result.reason ?? "");
      const conditions = tests.map((test) => conditionOf(test, set));
      const action = actionOf(result, reason, result.authorityLevel ?? authorityLevel);
      ruleId += 1;
      const read = ruleRecord({
        ruleId,
        // withSchemeId gives the scheme. The import finds no scheme with the id 0, so it cannot write a rule without one.
        schemeId: 0,
        masterAccountId: 0,
        insurerId,
        enabled: true,
        priority: ruleId,
        caseRecordType: "All",
        caseRecordStatus: "Quotation",
        conditions: conditions.map((condition) => ({ ...condition, conditionId: ++childId, parameters: withIds(condition.parameters) })),
        actions: [{ ...action, actionId: ++childId, parameters: withIds(action.parameters) }],
      });
      if (!read.ok) throw new Error(`Assist made a rule that it cannot read: ${read.reason}.`);
      return { rule: read.rule, record: read.record };
    });
    return { unitId: result.unitId, rules };
  });
}

// The record with the id that the bundle gives its scheme. A built bundle uses its own id (sourceSchemeId in bundle/origin.ts).
export function withSchemeId(record: BundleRecord, schemeId: SourceId): BundleRecord {
  return {
    ...record,
    sourceIds: record.sourceIds.map((slot) => (slot.path === "schemeId" ? { ...slot, sourceId: schemeId } : slot)),
    body: { ...(record.body as Record<string, unknown>), schemeId },
  };
}
