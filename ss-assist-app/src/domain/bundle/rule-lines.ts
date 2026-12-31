import { parseQuestionSet } from "../question-set/parse";
import { ruleTexts } from "../rules/question-text";
import { parseRules } from "../rules/parse";
import type { Rule } from "../rules/types";
import { actionRaw, actionWords, conditionRaw, ruleSummary, wordsText, type QuestionTexts } from "../rules/words";
import { planUnitKey, type ImportPlan } from "./import-plan";
import { mappingKey, type Mapping } from "./mapping";
import { rewriteQuestionNames } from "./question-map";
import { valueAt } from "./slots";
import type { BundleRecord, SourceIdSlot } from "./types";

// The rules of one step of the import in words, for the person before Confirm (slice 18 Task 9). The values come from the records of the
// bundle, with the changes that the rules step makes: the priority of the rule match and the mapped question names (import-steps.ts).
// A line has the name of a lookup or a risk group, because the write sends the id of the target and not the id of the bundle.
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

const NAMED = { lookup: "lookup", "risk-group": "risk group", template: "template" } as const;

type NameOf = (slot: SourceIdSlot) => string;
const idText = ({ idKind, sourceId }: SourceIdSlot) => `${NAMED[idKind as keyof typeof NAMED]} ${sourceId} of the source`;

// The id slots in the texts of the conditions and the actions. whole: the id is the full value, such as the file of a condition. A
// commission name, such as "Commission_12", is the name of a question, so it keeps its first part.
function idSlots({ sourceIds, body }: BundleRecord): { slot: SourceIdSlot; whole: boolean }[] {
  return sourceIds.flatMap((slot) => {
    const value = slot.idKind in NAMED && /^(conditions|actions)\./.test(slot.path) ? valueAt(body, slot.path) : undefined;
    return typeof value === "string" ? [{ slot, whole: slot.match === undefined || (slot.match === value && !value.startsWith("Commission")) }] : [];
  });
}

// The record with a name in place of each id that is a full value. An id with no name says that it is an id of the source.
function withNames(record: BundleRecord, nameOf: NameOf): BundleRecord {
  const body = structuredClone(record.body);
  for (const { slot, whole } of idSlots(record)) {
    if (!whole) continue;
    const steps = slot.path.split(".");
    (valueAt(body, steps.slice(0, -1).join(".")) as Json)[steps.at(-1)!] = nameOf(slot) || idText(slot);
  }
  return { ...record, body };
}

// An id inside a longer text, such as "Commission_12", stays there until the words are ready, because the words read a formula. An id with
// no slot, such as "RiskGroup_12" in a formula, stays as it is, because the import does not change it.
function nameTokens(text: string, record: BundleRecord, nameOf: NameOf): string {
  return idSlots(record).reduce((line, { slot, whole }) => {
    if (whole || slot.match === undefined) return line;
    const start = slot.match.replace(/\d+$/, "");
    return line.split(new RegExp(`${slot.match}(?!\\d)`)).join(`${start}"${nameOf(slot) || idText(slot)}"`);
  }, text);
}

// The texts of the questions that the bundle holds. A bundle with no question set gives none, and the words then have the form names.
function textsOf(records: readonly BundleRecord[], toPlain: (html: string) => string): QuestionTexts {
  const settings = records.find(({ unit }) => unit.kind === "question-set");
  const pages = records.filter(({ unit }) => unit.kind === "page").map(({ body }) => body);
  const parsed = parseQuestionSet({ schemeId: 0, masterAccountId: 0, ...(isObject(settings?.body) ? settings.body : {}), questionPages: pages });
  return parsed.ok ? ruleTexts(parsed.set, toPlain) : new Map();
}

function textsInTarget({ addedPages }: ImportPlan, records: readonly BundleRecord[], targetSet: unknown, toPlain: (html: string) => string): QuestionTexts {
  const parsed = parseQuestionSet(targetSet);
  const pages = new Set(addedPages?.pages.map(({ key }) => key));
  const added = records.filter(({ unit }) => unit.kind === "question-set" || (unit.kind === "page" && pages.has(planUnitKey(unit))));
  return new Map([...(pages.size === 0 ? [] : textsOf(added, toPlain)), ...(parsed.ok ? ruleTexts(parsed.set, toPlain) : [])]);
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

// mappings: the mapping review, for the names of the target. targetSet: the published question set of an existing target scheme. The rules
// then read its questions, and the questions of the pages that the import adds to it.
export type RuleLinesInput = { plan: ImportPlan; step: number; records: readonly BundleRecord[]; toPlain: (html: string) => string; mappings?: readonly Mapping[]; targetSet?: unknown };

export function ruleLines({ plan, step, records, toPlain, mappings = [], targetSet }: RuleLinesInput): RuleLine[] {
  const texts = targetSet === undefined ? textsOf(records, toPlain) : textsInTarget(plan, records, targetSet, toPlain);
  const mappingOf = new Map(mappings.map((mapping) => [mapping.key, mapping]));
  const targetName = (key: string) => mappingOf.get(key)?.target?.name || mappingOf.get(key)?.name || "";
  const leftOut = new Set(plan.leftOut.map(({ key }) => key));
  const insurerName = (id: number) => {
    const key = mappingKey("insurer", id);
    const planned = plan.insurers.find((insurer) => insurer.key === key);
    return targetName(key) || planned?.target?.name || planned?.name || `${id} of the source`;
  };
  return records.flatMap((record): RuleLine[] => {
    const key = planUnitKey(record.unit);
    if (record.unit.kind !== "rule" || leftOut.has(key) || !(plan.unitSteps[key] ?? []).includes(step)) return [];
    const label = `Rule ${String(record.unit.sourceId)}`;
    const nameOf: NameOf = ({ idKind, sourceId, name }) => targetName(mappingKey(idKind, sourceId)) || (name ?? "");
    const named = withNames(record, nameOf);
    const rule = ruleOf({ ...named, body: rewriteQuestionNames(named.body, plan.questions?.map ?? {}) });
    if (rule === undefined) return [{ key, text: `${label}: ${RULE_LINE_TEXT.unreadable}` }];
    const insurer = rule.insurerId === 0 ? "Any insurer" : `Insurer ${insurerName(rule.insurerId)}`;
    const scope = `${insurer}, record type ${rule.caseRecordType ?? "none"}, status ${rule.caseRecordStatus ?? "none"}, ${rule.enabled ? "on" : "off"}, priority ${plan.ruleMatch?.priorities[key] ?? rule.priority}.`;
    return [{ key, text: `${label}: ${nameTokens(wordsOf(rule, texts), record, nameOf)} ${scope}` }];
  });
}
