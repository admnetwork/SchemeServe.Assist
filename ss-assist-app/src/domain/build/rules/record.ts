import { ruleRecord } from "../../bundle/rules";
import { DEV_TYPE_TABLE, type TypeKind } from "../../bundle/type-table";
import type { BundleRecord, SourceId } from "../../bundle/types";
import { parseControlType } from "../../question-set/control-types";
import type { QuestionSet } from "../../question-set/types";
import type { Rule, RuleOperator } from "../../rules/types";
import { DOCUMENT_NAME } from "../../rules/document-actions";
import { dateLimitFormula, type DateLimit } from "../../rules/date-limit";
import { isDateMeasure, isOnRow, type CheckedResult, type RuleTest } from "./result";
import type { SpecUnit } from "./units";

// The rule records of a specification build (slice 18 Task 5). The rule has the shape that GET /rules/{id} gives, so parseRules and the
// record of an export (bundle/rules.ts) read it. The type ids are those of dev, and the import finds the ids of the target by name.

// reference is the code of the unit in the specification, such as "R8" (referenceOf). insurerId is absent for any insurer.
// recordType: the type of quote, such as "Renewal". Absent for all of them.
export type RuleSource = { result: CheckedResult; reference: string | null; insurerId?: number; recordType?: string };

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

// The net premium of a risk group (QuestionSetsApi/DAL/QuestionSetsData.cs makes the name at Publish).
export const netFormula = (riskGroupIds: readonly number[]) => riskGroupIds.map((id) => `[Net_${id}_Result]`).join("+");
const NET_NAMES = /\[Net_([0-9]+)_Result\]/g;

type Parameters = readonly (readonly [name: string, value: string])[];

// The date test of an age or a period: a longer period is an earlier date. An age counts full years, so "over 70" is a birthday of 71 years.
// Each test is "before a day" or "on a day or later", so a time in the stored date never changes the result (date-limit.ts).
// A date that the text does not say is the start of the policy, until the person chooses (review.ts).
function dateTest({ measure, operator, testValue, measuredAt }: RuleTest): { operator: RuleOperator; testValue: string } {
  if (!isDateMeasure(measure) || testValue === "") return { operator, testValue };
  const [count, isAge] = [Number(testValue), measure === "age"];
  const limit = (more: number, isNextDay: boolean): DateLimit => ({ unit: isAge ? "Years" : measure === "days-since" ? "Days" : "Months", count: count + more, at: measuredAt === "today" ? "today" : "start", isNextDay });
  const made = (own: RuleOperator, isNextDay = true, more = 0) => ({ operator: own, testValue: dateLimitFormula(limit(more, isNextDay)) });
  if (operator === "Less_Than") return made("Greater_Than_Or_EqualTo");
  if (operator === "Greater_Than_Or_EqualTo") return made("Less_Than");
  if (operator === "Greater_Than") return isAge ? made("Less_Than", true, 1) : made("Less_Than", false);
  if (operator === "Less_Than_Or_Equal_To") return isAge ? made("Greater_Than_Or_EqualTo", true, 1) : made("Greater_Than_Or_EqualTo", false);
  throw new Error(`Assist has no date test for the operator ${operator}.`);
}

function conditionOf(test: RuleTest, set: QuestionSet) {
  const { measure, question, column } = test;
  const { operator, testValue } = dateTest(test);
  const table = set.questionPages.flatMap(({ questions }) => questions).find(({ formName }) => formName === question);
  // Almost each formula of a real scheme gives true or false (docs/core-contract-questions.md), so this one has the limit in it.
  if (measure === "premium") {
    const sign = { Greater_Than: ">", Less_Than: "<" }[operator as string];
    if (sign === undefined) throw new Error(`Assist has no formula for the operator ${operator}.`);
    return { conditionTypeId: typeOf("condition-type", "Formula"), conditionTypeName: "Formula", operator: "Equal_To" as RuleOperator, testValue: "True", parameters: [["FormulaOne", `(${question})${sign}${testValue}`]] as Parameters };
  }
  const [name, parameters] = ((): [string, Parameters] => {
    if (measure === "row-count") return ["Table Row Count", [["QuestionName", question]]];
    if (column === null) return ["Get Answer", [["QuestionName", question]]];
    if (isOnRow(test)) return [parseControlType(table?.controlType ?? null) === "MultiPage" ? "Get Multipage Child (by name)" : "Get Table Column (by name)", [["QuestionName", question], ["ColumnName", column]]];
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

const REMOVE = "Remove Endorsement";
const ALWAYS = { conditionTypeId: typeOf("condition-type", "Always Run"), conditionTypeName: "Always Run", operator: "Equal_To" as const, testValue: "true", parameters: [] };

const isRuleKind = ({ kind }: CheckedResult) => kind === "refer" || kind === "decline" || kind === "endorsement-trigger";

type RuleParts = { insurerId: number; recordType?: string; status?: string; conditions: readonly ReturnType<typeof conditionOf>[]; actions: readonly ReturnType<typeof actionOf>[] };

// Makes the rules of one list. The id and the priority of a rule are its place in the list, from 1. earlier has the rules before this list.
function ruleMaker(earlier: readonly BundleRecord[] = []) {
  const last = (...kinds: string[]) => earlier.flatMap(({ sourceIds }) => sourceIds).reduce((most, { idKind, sourceId }) => (kinds.includes(idKind) ? Math.max(most, Number(sourceId)) : most), 0);
  let [ruleId, childId, parameterId] = [last("rule"), last("condition", "action"), last("parameter")];
  const withIds = (parameters: Parameters) => parameters.map(([name, value]) => ({ parameterValueId: ++parameterId, name, value }));
  return ({ insurerId, recordType = "All", status = "Quotation", conditions, actions }: RuleParts): BuiltRule => {
    ruleId += 1;
    // A test of the premium of a cover names its risk group by id, and the import maps the id.
    const groupIds = new Set(conditions.flatMap(({ parameters }) => parameters.flatMap(([, value]) => [...value.matchAll(NET_NAMES)].map(([, id]) => Number(id)))));
    const read = ruleRecord({
      ruleId,
      // withSchemeId gives the scheme. The import finds no scheme with the id 0, so it cannot write a rule without one.
      schemeId: 0,
      masterAccountId: 0,
      insurerId,
      enabled: true,
      priority: ruleId,
      caseRecordType: recordType,
      caseRecordStatus: status,
      conditions: conditions.map((condition) => ({ ...condition, conditionId: ++childId, parameters: withIds(condition.parameters) })),
      actions: actions.map((action) => ({ ...action, actionId: ++childId, parameters: withIds(action.parameters) })),
    }, groupIds);
    if (!read.ok) throw new Error(`Assist made a rule that it cannot read: ${read.reason}.`);
    return { rule: read.rule, record: read.record };
  };
}

// The parts of the rules that remove each endorsement that a trigger adds (Task 11). They run before the triggers, so a changed answer
// takes the endorsement off. They never name an endorsement with no trigger, because only a person adds that one.
//
// SchemeServe removes an endorsement from the case or from the matched rows of a multi-page question, and one rule does only one of them
// (docs/rule-engine.md). So the first rules always run, and each multi-page question with a key column that a trigger reads gets its own
// rules. Their condition is true for each row: the key column has an answer on each row, and each text is at least the empty text.
//
// Each rule names one endorsement. So a choice at the import about one endorsement never stops the removal of another one.
function removeParts(sources: readonly RuleSource[], set: QuestionSet): RuleParts[] {
  const triggers = sources.flatMap(({ result }) => (result.kind === "endorsement-trigger" && result.rules.length > 0 ? [result] : []));
  const removing = (results: readonly CheckedResult[], condition: RuleParts["conditions"][number]): RuleParts[] =>
    [...new Set(results.map(({ endorsement }) => endorsement ?? ""))].map((identifier) => ({ insurerId: 0, conditions: [condition], actions: [{ actionTypeId: typeOf("action-type", REMOVE), actionTypeName: REMOVE, parameters: [["EndorsementValue", identifier]] }] }));
  const ofRows = set.questionPages
    .flatMap(({ questions }) => questions)
    .flatMap(({ formName, controlType, columns }): RuleParts[] => {
      const key = columns.find((column) => column.key === true)?.formName;
      const adding = triggers.filter(({ rules }) => rules.flat().some(({ question, column }) => column !== null && question === formName));
      if (formName === null || !key || parseControlType(controlType) !== "MultiPage" || adding.length === 0) return [];
      const name = "Get Multipage Child (by name)";
      const eachRow = { conditionTypeId: typeOf("condition-type", name), conditionTypeName: name, operator: "Greater_Than_Or_EqualTo" as const, testValue: "", parameters: [["QuestionName", formName], ["ColumnName", key]] as Parameters };
      return removing(adding, eachRow);
    });
  return [...removing(triggers, ALWAYS), ...ofRows];
}

// The rules of a bundle: the rules that remove the endorsements, then the rules of the items.
export function bundleRules(sources: readonly RuleSource[], options: RuleOptions): BuiltRule[] {
  // SchemeServe reads a comma or a slash as the end of an identifier (docs/rule-engine.md), so the rules would name other endorsements. The
  // review asks about such a trigger, so it never comes here.
  const split = sources.find(({ result: { kind, endorsement } }) => kind === "endorsement-trigger" && /[,/]/.test(endorsement ?? ""));
  if (split !== undefined) throw new Error(`The identifier "${split.result.endorsement}" has a comma or a slash.`);
  const make = ruleMaker();
  const removing = removeParts(sources, options.set).map(make);
  return [...removing, ...ruleItems(sources, options, make).flatMap(({ rules }) => rules)];
}

// The rules that make the documents, after the other rules of the bundle. SchemeServe sends an email when a rule has no SendEmail value, so
// each one says "False" (docs/specs/idea/build-documents-from-specification.md, "When SchemeServe makes a document").
export function documentRules(documents: readonly { name: string; status: string; recordType: string }[], earlier: readonly BundleRecord[]): BuiltRule[] {
  const type = "Generate Document";
  const make = ruleMaker(earlier);
  return documents.map(({ name, status, recordType }) =>
    make({ insurerId: 0, status, recordType, conditions: [ALWAYS], actions: [{ actionTypeId: typeOf("action-type", type), actionTypeName: type, parameters: [[DOCUMENT_NAME, name], ["SendEmail", "False"], ["Visible", "True"]] }] }),
  );
}

// A list with no test is a rule that always applies (no-price-rules.ts).
// The items in the order of the units. The priority of a rule is its place in the list, from 1. The order has no effect on a referral or
// a decline, because a decline does not stop the later rules.
export function ruleItems(sources: readonly RuleSource[], { set, authorityLevel }: RuleOptions, make = ruleMaker()): RuleItem[] {
  // SchemeServe can skip a referral when the case has a cleared one with the same reason. So each referral gets its own reason.
  const usedReasons = new Set<string>();
  const ownReason = (reason: string, reference: string | null, place: number, count: number): string => {
    const first = reference === null ? reason : `${reason} (${reference}${count === 1 ? "" : `.${place}`})`;
    let own = first;
    for (let next = 2; usedReasons.has(own.toLowerCase()); next += 1) own = `${first} (${next})`;
    usedReasons.add(own.toLowerCase());
    return own;
  };
  return sources.map(({ result, reference, insurerId = 0, recordType }) => {
    const rules = (isRuleKind(result) ? result.rules : []).map((tests, index, all): BuiltRule => {
      const reason = result.kind === "refer" ? ownReason(result.reason ?? "", reference, index + 1, all.length) : (result.reason ?? "");
      return make({ insurerId, recordType, conditions: tests.length === 0 ? [ALWAYS] : tests.map((test) => conditionOf(test, set)), actions: [actionOf(result, reason, result.authorityLevel ?? authorityLevel)] });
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
