// The replies of a request in words on the rules view, and the lists of a comparison or an insurer change.
// Spec: docs/specs/done/slice-3-rules-view.md, "Requests in words". Each reply comes from a fixed template for its
// kind. Code fills it with counts and names from code, never with model text. The one exception is not-understood:
// its template marks the reason of the model as the model's own text.
import { RULE_CHECKS } from "../../domain/checks/rules/run-rule-checks";
import { pairRules, switchedOffCount, switchedOnRulesOf, type RuleDifference, type RulePairing } from "../../domain/rules/compare";
import { insurerChange, type InsurerChange } from "../../domain/rules/insurer-change";
import type { Rule, RuleCondition, RuleOperator, RuleParameter } from "../../domain/rules/types";
import { actionRaw, conditionRaw, conditionSubject, conditionWords, ruleSummary, wordsText, type QuestionTexts, type WordPart, type Words } from "../../domain/rules/words";
import type { FilterRequest, RuleCheckId, TestRequest } from "../../domain/rules/view-request";
import { plural } from "../text";
import { insurerLabel, type InsurerNames } from "../../domain/rules/insurer-label";
import { rulesNotReadText } from "./useRules";

// Fixed texts of the request loop. A text holds no value from model text.
export const REQUEST_TEXT = {
  unreachable: "Assist could not reach the Assist server.",
  unreadableReply: "The Assist server sent a reply that Assist cannot read.",
  noRequest: "The model gave a reply that Assist cannot read. Nothing changed. Send the request again, or say it in other words.",
  badReply: "The model gave a reply that Assist cannot read. Send the request again, or say it in other words.",
  modelDown: "The model service did not answer. Send the request again later.",
  busy: "The model service is busy. Wait a minute, then send the request again.",
  tooLargeForModel: "The context of this scheme is too large for one model call. Assist did not call the model.",
  tooLarge: "The request is too large for the Assist server. Assist did not call the model.",
  failed: "The Assist server did not return a view action.",
  unexpected: "Assist stopped because of an unexpected error.",
  otherOpen: "You opened another scheme or left the rules view. Send the request again.",
  readOnly: "Assist only reads rules now. A change to a rule comes in a later slice.",
  nothingChanges: "Reading only. Nothing changes on the scheme.",
} as const;

// A rule of a comparison. canOpen is false for a rule of another scheme.
export type RuleRef = { ruleId: number; canOpen: boolean };

// One rule of a list: what the rule does in words, its record type, and a reason when the reason is not one fixed
// text for each line. raw is the raw form of each condition and action, for Debug only.
export type ComparisonLine = RuleRef & { words: Words; raw: string[]; recordType: string | null; reason: string | null; similarRuleId?: number };

// The lines of one status, in run order. A rule with no status is under "No status".
export type StatusLines = { status: string; lines: ComparisonLine[] };

// The rules of one side with no match on the other side, or the rules of an insurer change. note gives the reason
// once for the whole list.
export type ComparisonList = { heading: string; note: string | null; count: number; statuses: StatusLines[] };

// One side of a value that differs: one or more lines in words, and the raw form for Debug only.
// literal is true when the words of both sides read the same: the lines then give the values themselves, in quotes,
// and the box keeps their white space.
export type DifferenceSide = { lines: Words[]; raw: string; literal: boolean };
export type ValueDifference = { label: string; left: DifferenceSide; right: DifferenceSide };

// Two rules that differ in a value. words names the rule with no value that differs.
export type ComparisonPair = {
  words: Words;
  status: string | null;
  recordType: string | null;
  left: RuleRef;
  right: RuleRef;
  differences: ValueDifference[];
};

// A comparison or an insurer change, as the group on the Rules tab shows it. reply is the line of the conversation.
// summary has one line of counts for each side. sideNames are the column names of the pairs. A comparison has
// both. An insurer change has no summary, no pairs, and no same list.
// kind and equalCounts are for the chat, and the page does not show them. equalCounts has the rules of each side with an equal rule on the
// other side.
export type RulesComparison = {
  kind: "compare" | "run-off" | "add";
  equalCounts: [number, number] | null;
  title: string;
  notes: string[];
  reply: string;
  summary: string[];
  sideNames: [string, string] | null;
  pairs: ComparisonPair[];
  lists: ComparisonList[];
  same: { heading: string; lines: ComparisonLine[] } | null;
};

function matches(count: number): string {
  if (count === 0) return "No rule matches.";
  return count === 1 ? "1 rule matches." : `${count} rules match.`;
}

export function searchReply(text: string, count: number): string {
  return `I searched the rules for \`${text}\`. ${matches(count)}`;
}

const SHOW_WORDS = { on: "show on only", off: "show off only", both: "show on and off" } as const;
const GROUP_WORDS = { status: "group by status", insurer: "group by insurer", recordType: "group by record type" } as const;

// Each control that the request set, in the order of the request fields. count is the number of rules that the view
// shows after the change.
export function filterReply(request: FilterRequest, count: number, names: InsurerNames): string {
  const parts: string[] = [];
  if (request.text !== undefined) parts.push(request.text === null || request.text === "" ? "no search" : `search \`${request.text}\``);
  if (request.insurer !== undefined) parts.push(request.insurer === null ? "all insurers" : `insurer ${insurerLabel(request.insurer, names)}`);
  if (request.recordType !== undefined) parts.push(request.recordType === null ? "all record types" : `record type ${request.recordType}`);
  if (request.status !== undefined) parts.push(request.status === null ? "all statuses" : `status ${request.status}`);
  if (request.show !== undefined) parts.push(SHOW_WORDS[request.show]);
  if (request.groupBy !== undefined) parts.push(GROUP_WORDS[request.groupBy]);
  return `I set the rules view: ${parts.join(", ")}. The view shows ${plural(count, "rule", "rules")}.`;
}

export function openRuleReply(ruleId: number): string {
  return `I opened rule ${ruleId} on the Rules tab.`;
}

export function testReplyStart(request: TestRequest): string {
  // The read of the case has not finished yet. A failed read shows its own text on the Test tab.
  return `I set the test inputs on the Test on a case tab and started the read of case ${request.caseId}.`;
}

export function warningsReply(checkId?: RuleCheckId): string {
  const title = checkId === undefined ? undefined : RULE_CHECKS.find((check) => check.id === checkId)?.title;
  return title === undefined ? "I opened the Warnings tab." : `I opened the Warnings tab at the check “${title}”.`;
}

// from "model": the reason is model text, so the template marks it, and says that a change comes later.
// from "check": the reason is a fixed text of the check in the browser.
export function notUnderstoodReply(reason: string, from: "model" | "check"): string {
  if (from === "check") return `I did not run the request. ${reason} Nothing changed.`;
  return `I did not run the request. The model gave this reason, in its own words: “${reason}” ${REQUEST_TEXT.readOnly}`;
}

const text = (value: string): WordPart => ({ kind: "text", text: value });
const value = (value: string): WordPart => ({ kind: "value", text: value });

// What the rule does, in words. With no summary from code, the words name the action kinds, and Debug shows the raw form.
function ruleWords(rule: Rule, names: QuestionTexts): Words {
  const summary = ruleSummary(rule, names);
  if (summary !== null) return summary;
  const kinds = [...new Set(rule.actions.map((a) => a.actionTypeName ?? `Type ${a.actionTypeId}`))];
  return [text("No wording from code for each part of this rule. Action kinds: "), value(kinds.length === 0 ? "none" : kinds.join(", "))];
}

function rawForms(rule: Rule): string[] {
  return [...rule.conditions.map(conditionRaw), ...rule.actions.map(actionRaw)];
}

function lineOf(rule: Rule, names: QuestionTexts, canOpen: boolean, reason: string | null = null): ComparisonLine {
  return { ruleId: rule.ruleId, canOpen, words: ruleWords(rule, names), raw: rawForms(rule), recordType: rule.caseRecordType, reason };
}

// The lines by status, in the order of the input. The input is in run order (byRunOrder).
function byStatus(lines: readonly { status: string | null; line: ComparisonLine }[]): StatusLines[] {
  const groups = new Map<string, ComparisonLine[]>();
  for (const { status, line } of lines) {
    const key = status ?? "No status";
    const group = groups.get(key);
    if (group) group.push(line);
    else groups.set(key, [line]);
  }
  return [...groups].map(([status, items]) => ({ status, lines: items }));
}

function list(heading: string, note: string | null, rules: readonly Rule[], names: QuestionTexts, canOpen: boolean): ComparisonList {
  return { heading, note, count: rules.length, statuses: byStatus(rules.map((rule) => ({ status: rule.caseRecordStatus, line: lineOf(rule, names, canOpen) }))) };
}

// The operator in words, for a condition with no words from code. The phrases match the words of words.ts.
const OPERATOR_WORDS: Readonly<Record<RuleOperator, string>> = {
  Equal_To: "is",
  Not_Equal_To: "is not",
  Greater_Than: "is over",
  Greater_Than_Or_EqualTo: "is the test value or over",
  Less_Than: "is under",
  Less_Than_Or_Equal_To: "is the test value or under",
  Contains: "contains",
  Not_Contains: "does not contain",
  Regular_Expression: "matches the pattern",
  Contained_In_List: "is in the list",
  In_File: "is in the file",
  Not_In_File: "is not in the file",
  In_Sanctions_Data: "is in the sanctions data",
};

const NO_NAME = "Parameter with no name";

// The parameters by name. With literal, the filter is the filter of ruleKey: a value of spaces and a parameter with
// no name stay. Otherwise the filter is the filter of the words: each value of spaces and each nameless parameter goes.
function parameterFields(parameters: readonly RuleParameter[], literal: boolean): Map<string, string> {
  const map = new Map<string, string>();
  for (const parameter of parameters) {
    if (parameter.value === null || parameter.value === "") continue;
    if (!literal && (parameter.name === null || parameter.value.trim() === "")) continue;
    const name = parameter.name ?? NO_NAME;
    const before = map.get(name);
    map.set(name, before === undefined ? parameter.value : `${before}, ${parameter.value}`);
  }
  return map;
}

// "Name: value" for each field that differs between the two sides. A field with no value says so. With literal,
// the value is in quotes, so that white space shows.
function fieldLines(left: ReadonlyMap<string, string>, right: ReadonlyMap<string, string>, literal: boolean): [Words[], Words[]] {
  const fields = [...new Set([...left.keys(), ...right.keys()])].filter((name) => left.get(name) !== right.get(name));
  const side = (values: ReadonlyMap<string, string>) =>
    fields.map((name): Words => {
      const found = values.get(name);
      if (found === undefined) return [text(`${name}: no value`)];
      return [text(`${name}: `), value(literal ? JSON.stringify(found) : found)];
    });
  return [side(left), side(right)];
}

// The operator, the test value, and the parameters of a condition, by name.
function conditionFields(condition: RuleCondition, literal: boolean): Map<string, string> {
  const fields = new Map<string, string>();
  fields.set("Operator", condition.operator.known ? OPERATOR_WORDS[condition.operator.name] : `unknown operator ${condition.operator.text}`);
  if (condition.testValue !== null && condition.testValue !== "") fields.set("Test value", condition.testValue);
  for (const [name, found] of parameterFields(condition.parameters, literal)) fields.set(name, found);
  return fields;
}

// The lines as one text, with each run of white space as one space. Two sides with one text read the same.
function readsAs(lines: readonly Words[]): string {
  return lines.map((line) => wordsText(line)).join("\n").replace(/\s+/g, " ").trim();
}

// The two sides of a difference. When the words read the same on both sides, each side shows the values that
// differ, in quotes, as record text that keeps its white space.
function sides(words: [Words[], Words[]], literal: () => [Words[], Words[]], raw: [string, string]): Pick<ValueDifference, "left" | "right"> {
  const same = readsAs(words[0]) === readsAs(words[1]);
  const [left, right] = same ? literal() : words;
  return { left: { lines: left, raw: raw[0], literal: same }, right: { lines: right, raw: raw[1], literal: same } };
}

// A difference in words. A condition shows the words of conditionWords. An action, or a condition with no words,
// shows each field that differs by its name and its value.
function differenceWords(difference: RuleDifference, leftNames: QuestionTexts, rightNames: QuestionTexts): ValueDifference {
  if (difference.kind === "condition") {
    const { left, right } = difference;
    const leftWords = conditionWords(left, leftNames);
    const rightWords = conditionWords(right, rightNames);
    const words: [Words[], Words[]] =
      leftWords === null || rightWords === null ? fieldLines(conditionFields(left, false), conditionFields(right, false), false) : [[leftWords], [rightWords]];
    return {
      label: "Condition",
      ...sides(words, () => fieldLines(conditionFields(left, true), conditionFields(right, true), true), [conditionRaw(left), conditionRaw(right)]),
    };
  }
  const { left, right } = difference;
  const words = fieldLines(parameterFields(left.parameters, false), parameterFields(right.parameters, false), false);
  return {
    label: `Action ${left.actionTypeName ?? `Type ${left.actionTypeId}`}`,
    ...sides(words, () => fieldLines(parameterFields(left.parameters, true), parameterFields(right.parameters, true), true), [actionRaw(left), actionRaw(right)]),
  };
}

function lowerFirst(words: Words): Words {
  const [first, ...rest] = words;
  if (!first || first.kind !== "text" || first.text === "") return words;
  return [{ ...first, text: first.text[0].toLowerCase() + first.text.slice(1) }, ...rest];
}

// A pair in words with no value that differs: the action kinds, then what the conditions read.
// For example "Refer, on the answer to “Shop type”".
function pairWords(rule: Rule, names: QuestionTexts): Words {
  const kinds = [...new Set(rule.actions.map((a) => a.actionTypeName ?? `Type ${a.actionTypeId}`))];
  const head = text(kinds.length === 0 ? "No action" : kinds.join(", "));
  const subjects: Words[] = [];
  for (const condition of rule.conditions) {
    if (condition.conditionTypeName === "Always Run") continue;
    const subject = conditionSubject(condition, names);
    if (subject !== null) subjects.push(lowerFirst(subject));
    else if (condition.conditionTypeName === "Formula") subjects.push([text("a formula")]);
    else subjects.push([text(`a condition of type ${condition.conditionTypeName ?? condition.conditionTypeId}`)]);
  }
  if (subjects.length === 0) return [head, text(rule.conditions.length === 0 ? ", with no condition" : ", always")];
  const out: WordPart[] = [head, text(", on ")];
  subjects.forEach((subject, index) => {
    if (index > 0) out.push(text(index === subjects.length - 1 ? " and " : ", "));
    out.push(...subject);
  });
  return out;
}

// The parts of a comparison that both kinds share. place is "under" an insurer or "in" a scheme.
type SideSpec = { name: string; names: QuestionTexts; canOpen: boolean };

function pairedComparison(result: RulePairing, left: SideSpec, right: SideSpec, place: "under" | "in") {
  const counts = (side: SideSpec, same: number, only: number) =>
    `${side.name}: ${same} the same, ${result.pairs.length} ${result.pairs.length === 1 ? "that differs" : "that differ"} in a value, ${only} only ${place} ${side.name}.`;
  return {
    kind: "compare" as const,
    equalCounts: [result.sameLeft.length, result.sameRight.length] as [number, number],
    summary: [counts(left, result.sameLeft.length, result.leftOnly.length), counts(right, result.sameRight.length, result.rightOnly.length)],
    sideNames: [left.name, right.name] as [string, string],
    pairs: result.pairs.map(
      (pair): ComparisonPair => ({
        words: pairWords(pair.left, left.names),
        status: pair.left.caseRecordStatus,
        recordType: pair.left.caseRecordType,
        left: { ruleId: pair.left.ruleId, canOpen: left.canOpen },
        right: { ruleId: pair.right.ruleId, canOpen: right.canOpen },
        differences: pair.differences.map((difference) => differenceWords(difference, left.names, right.names)),
      }),
    ),
    lists: [
      list(`Only ${place} ${left.name}`, null, result.leftOnly, left.names, left.canOpen),
      list(`Only ${place} ${right.name}`, null, result.rightOnly, right.names, right.canOpen),
    ],
    same: { heading: place === "under" ? "The same under both" : "The same in both", lines: result.sameLeft.map((rule) => lineOf(rule, left.names, left.canOpen)) },
    counts: `${result.sameLeft.length} the same, ${plural(result.pairs.length, "pair that differs", "pairs that differ")} in a value, ${plural(result.leftOnly.length, "rule", "rules")} only ${place} ${left.name}, and ${plural(result.rightOnly.length, "rule", "rules")} only ${place} ${right.name}`,
  };
}

// The switched-on rules of two insurers: the same, the pairs that differ in a value, and the rules under one only.
export function insurerComparison(rules: readonly Rule[], left: number, right: number, names: InsurerNames, questions: QuestionTexts): RulesComparison {
  const result = pairRules(switchedOnRulesOf(rules, left), switchedOnRulesOf(rules, right));
  const leftOff = switchedOffCount(rules, left);
  const rightOff = switchedOffCount(rules, right);
  const a = insurerLabel(left, names);
  const b = insurerLabel(right, names);
  const notes: string[] = [];
  if (leftOff + rightOff > 0) {
    notes.push(`The comparison reads the switched-on rules only. It leaves out ${plural(leftOff, "switched-off rule", "switched-off rules")} under ${a} and ${rightOff} under ${b}.`);
  }
  notes.push(REQUEST_TEXT.nothingChanges);
  const { counts, ...parts } = pairedComparison(result, { name: a, names: questions, canOpen: true }, { name: b, names: questions, canOpen: true }, "under");
  return {
    title: `Compare ${a} and ${b}`,
    notes,
    reply: `I compared the switched-on rules of ${a} and ${b}: ${counts}.`,
    ...parts,
  };
}

// The rules of the open scheme and of another scheme, in the same layout. notRead is the number of rules of the other
// scheme that parseRules left out. The question texts are of the open scheme, so the rules of the other scheme name
// each question by its form name.
export function schemeComparison(
  openName: string,
  rules: readonly Rule[],
  otherSchemeId: number,
  otherRules: readonly Rule[],
  notRead: number,
  questions: QuestionTexts,
): RulesComparison {
  const result = pairRules(rules, otherRules);
  const other = `scheme ${otherSchemeId}`;
  const notes: string[] = [];
  // With no rule of the other scheme, each rule of the open scheme is on the list. The note says why.
  const noneRead = otherRules.length === 0 ? `Assist read 0 rules of ${other}, so each rule of ${openName} shows as no match.` : null;
  if (noneRead !== null) notes.push(noneRead);
  if (notRead > 0) notes.push(rulesNotReadText(notRead).replace(/^(\d+ rules?) not read/, `$1 of ${other} not read`));
  notes.push("The match leaves out the insurer, the switch, the priority, and every id.");
  notes.push(REQUEST_TEXT.nothingChanges);
  const { counts, ...parts } = pairedComparison(result, { name: openName, names: questions, canOpen: true }, { name: other, names: new Map(), canOpen: false }, "in");
  return {
    title: `Compare ${openName} and ${other}`,
    notes,
    reply: `I compared the rules of ${openName} with the rules of ${other}: ${counts}.` + (noneRead === null ? "" : ` ${noneRead}`),
    ...parts,
  };
}

// The read-only list of an insurer change (insurerChange). A line has a reason only when insurerChange gives one.
export function insurerChangeComparison(rules: readonly Rule[], change: InsurerChange, names: InsurerNames, questions: QuestionTexts): RulesComparison {
  const changed = insurerChange(rules, change, names);
  const from = insurerLabel(change.from, names);
  const lines = changed.lines.map((item) => ({ status: item.status, line: { ...lineOf(item.rule, questions, true, item.reason), ...(item.similarRuleId === undefined ? {} : { similarRuleId: item.similarRuleId }) } }));
  const count = plural(lines.length, "switched-on rule", "switched-on rules");
  const notes: string[] = [];
  if (changed.switchedOffLeftOut > 0) notes.push(`The list leaves out ${plural(changed.switchedOffLeftOut, "switched-off rule", "switched-off rules")} under ${from}.`);
  notes.push(REQUEST_TEXT.nothingChanges);
  const base = { kind: change.mode, equalCounts: null, notes, summary: [], sideNames: null, pairs: [], same: null };
  if (change.mode === "run-off") {
    return {
      ...base,
      title: `Run-off of ${from}`,
      lists: [{ heading: "Rules that the run-off touches", note: `A run-off of ${from} touches each switched-on rule under it.`, count: lines.length, statuses: byStatus(lines) }],
      reply: `I listed the rules that a run-off of ${from} touches: ${count}. Nothing changes on the scheme.`,
    };
  }
  const to = insurerLabel(change.to, names);
  return {
    ...base,
    title: `${to} takes the rules of ${from}`,
    lists: [{ heading: `Under ${from}, with no match under ${to} or under any insurer`, note: null, count: lines.length, statuses: byStatus(lines) }],
    reply: `I listed the rules under ${from} that ${to} does not have: ${count}. Nothing changes on the scheme.`,
  };
}
