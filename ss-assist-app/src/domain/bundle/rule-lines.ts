import { parseQuestionSet } from "../question-set/parse";
import { ruleTexts } from "../rules/question-text";
import { parseRules } from "../rules/parse";
import type { Rule } from "../rules/types";
import { actionRaw, actionWords, conditionRaw, ruleSummary, wordsText, type QuestionTexts } from "../rules/words";
import { planUnitKey, type ImportPlan } from "./import-plan";
import { mappingKey } from "./mapping";
import { rewriteQuestionNames } from "./question-map";
import type { BundleRecord } from "./types";

// The rules of one step of the import in words, for the person before Confirm (slice 18 Task 9). The values come from the records of the
// bundle, with the changes that the rules step makes: the priority of the rule match and the mapped question names (import-steps.ts).
// The list is for each bundle, also for an export. It names each rule of the step, also one that has no words.

export type RuleLine = { key: string; text: string };

export const RULE_LINE_TEXT = {
  raw: "Assist has no words for this rule. Its values are:",
  unreadable: "Assist cannot read this rule, so it cannot show it in words.",
} as const;

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);

// The record as a rule. The export takes the ids and the type names out of the body and keeps them in the slots (rules.ts).
function ruleOf({ unit, body, sourceIds }: BundleRecord): Rule | undefined {
  if (!isObject(body)) return undefined;
  const names = new Map(sourceIds.map(({ path, name }) => [path, name]));
  const parametersOf = (list: unknown) => (Array.isArray(list) ? list.map((item) => ({ ...(item as Json), parameterValueId: 0 })) : list);
  const parts = (kind: "condition" | "action") => {
    const list = body[`${kind}s`];
    return Array.isArray(list)
      ? list.map((item, index) => (isObject(item) ? { ...item, [`${kind}Id`]: 0, [`${kind}TypeName`]: names.get(`${kind}s.${index}.${kind}TypeId`) ?? null, parameters: parametersOf(item.parameters) } : item))
      : list;
  };
  const { rules } = parseRules([{ ...body, ruleId: typeof unit.sourceId === "number" ? unit.sourceId : 0, schemeId: 0, masterAccountId: 0, conditions: parts("condition"), actions: parts("action") }]);
  return rules[0];
}

// The texts of the questions that the bundle holds. A bundle with no question set gives none, and the words then have the form names.
function textsOf(records: readonly BundleRecord[], toPlain: (html: string) => string): QuestionTexts {
  const settings = records.find(({ unit }) => unit.kind === "question-set");
  const pages = records.filter(({ unit }) => unit.kind === "page").map(({ body }) => body);
  const parsed = parseQuestionSet({ schemeId: 0, masterAccountId: 0, ...(isObject(settings?.body) ? settings.body : {}), questionPages: pages });
  return parsed.ok ? ruleTexts(parsed.set, toPlain) : new Map();
}

function wordsOf(rule: Rule, texts: QuestionTexts): string {
  const summary = ruleSummary(rule, texts);
  if (summary === null) return `${RULE_LINE_TEXT.raw} ${[...rule.conditions.map(conditionRaw), ...rule.actions.map(actionRaw)].join("; ")}.`;
  const line = wordsText(summary);
  // The summary leaves out some values of an action, such as the authority level and the reason.
  const more = rule.actions.flatMap((action) => {
    const full = actionWords(action, texts);
    const text = full === null ? "" : wordsText(full);
    const reason = action.parameters.find(({ name }) => name === "Reason")?.value ?? "";
    return [...(text === "" || line.toLowerCase().includes(text.toLowerCase()) ? [] : [`${text}.`]), ...(reason === "" ? [] : [`Reason: "${reason}".`])];
  });
  return [`${line}.`, ...more].join(" ");
}

export function ruleLines({ plan, step, records, toPlain }: { plan: ImportPlan; step: number; records: readonly BundleRecord[]; toPlain: (html: string) => string }): RuleLine[] {
  const texts = textsOf(records, toPlain);
  const leftOut = new Set(plan.leftOut.map(({ key }) => key));
  const insurerName = (id: number) => plan.insurers.find(({ key }) => key === mappingKey("insurer", id))?.name || String(id);
  return records.flatMap((record): RuleLine[] => {
    const key = planUnitKey(record.unit);
    if (record.unit.kind !== "rule" || leftOut.has(key) || !(plan.unitSteps[key] ?? []).includes(step)) return [];
    const label = `Rule ${String(record.unit.sourceId)}`;
    const rule = ruleOf({ ...record, body: rewriteQuestionNames(record.body, plan.questions?.map ?? {}) });
    if (rule === undefined) return [{ key, text: `${label}: ${RULE_LINE_TEXT.unreadable}` }];
    const insurer = rule.insurerId === 0 ? "Any insurer" : `Insurer ${insurerName(rule.insurerId)}`;
    const scope = `${insurer}, record type ${rule.caseRecordType ?? "none"}, status ${rule.caseRecordStatus ?? "none"}, ${rule.enabled ? "on" : "off"}, priority ${plan.ruleMatch?.priorities[key] ?? rule.priority}.`;
    return [{ key, text: `${label}: ${wordsOf(rule, texts)} ${scope}` }];
  });
}
