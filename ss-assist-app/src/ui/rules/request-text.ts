// The replies of a request in words on the rules view, and the lists of a comparison or an insurer change.
// Spec: docs/specs/doing/slice-3-rules-view.md, "Requests in words". Each reply comes from a fixed template for its
// kind. Code fills it with counts and names from code, never with model text. The one exception is not-understood:
// its template marks the reason of the model as the model's own text.
import { RULE_CHECKS } from "../../domain/checks/rules/run-rule-checks";
import { compareInsurers, compareRuleSets } from "../../domain/rules/compare";
import { insurerChange, type InsurerChange } from "../../domain/rules/insurer-change";
import type { Rule } from "../../domain/rules/types";
import type { FilterRequest, RuleCheckId, TestRequest } from "../../domain/rules/view-request";
import { plural } from "../text";
import { insurerLabel, type InsurerNames } from "./insurer-label";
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

// One line of a comparison: the rule and the reason, from code. canOpen is false for a rule of another scheme.
export type ComparisonLine = { ruleId: number; reason: string; canOpen: boolean };
export type ComparisonSide = { heading: string; lines: ComparisonLine[] };

// A comparison or an insurer change, as the group on the Rules tab shows it. reply is the line of the conversation.
export type RulesComparison = { title: string; sides: ComparisonSide[]; notes: string[]; reply: string };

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

function placeWords(rule: Rule): string {
  const status = rule.caseRecordStatus === null ? "no status" : `status ${rule.caseRecordStatus}`;
  const recordType = rule.caseRecordType === null ? "no record type" : `record type ${rule.caseRecordType}`;
  return `Rule ${rule.ruleId} at ${status}, ${recordType}.`;
}

const SAME = "has the same status, record type, conditions, and actions.";

function line(rule: Rule, noMatch: string, canOpen: boolean): ComparisonLine {
  return { ruleId: rule.ruleId, reason: `${placeWords(rule)} ${noMatch} ${SAME}`, canOpen };
}

// The switched-on rules of one insurer with no match under the other (compareInsurers).
export function insurerComparison(rules: readonly Rule[], left: number, right: number, names: InsurerNames): RulesComparison {
  const result = compareInsurers(rules, left, right);
  const a = insurerLabel(left, names);
  const b = insurerLabel(right, names);
  const notes: string[] = [];
  if (result.leftSwitchedOff + result.rightSwitchedOff > 0) {
    notes.push(
      `The comparison reads the switched-on rules only. It leaves out ${plural(result.leftSwitchedOff, "switched-off rule", "switched-off rules")} under ${a} and ${result.rightSwitchedOff} under ${b}.`,
    );
  }
  notes.push(REQUEST_TEXT.nothingChanges);
  return {
    title: `Compare ${a} and ${b}`,
    sides: [
      { heading: `Under ${a}, with no match under ${b}`, lines: result.leftOnly.map((rule) => line(rule, `No switched-on rule under ${b}`, true)) },
      { heading: `Under ${b}, with no match under ${a}`, lines: result.rightOnly.map((rule) => line(rule, `No switched-on rule under ${a}`, true)) },
    ],
    notes,
    reply: `I compared the switched-on rules of ${a} and ${b}. ${countUnder(result.leftOnly.length, a)} no match under ${b}. ${countUnder(result.rightOnly.length, b)} no match under ${a}.`,
  };
}

// "1 rule under X has", "2 rules under X have".
function countUnder(count: number, insurer: string): string {
  return `${plural(count, "rule", "rules")} under ${insurer} ${count === 1 ? "has" : "have"}`;
}

// "1 rule of X has", "2 rules of X have".
function countOf(count: number, scheme: string): string {
  return `${plural(count, "rule", "rules")} of ${scheme} ${count === 1 ? "has" : "have"}`;
}

// The rules of each scheme with no match in the other (compareRuleSets). notRead is the number of rules of the other
// scheme that parseRules left out.
export function schemeComparison(openName: string, rules: readonly Rule[], otherSchemeId: number, otherRules: readonly Rule[], notRead: number): RulesComparison {
  const result = compareRuleSets(rules, otherRules);
  const other = `scheme ${otherSchemeId}`;
  const notes: string[] = [];
  // With no rule of the other scheme, each rule of the open scheme is on the list. The note says why.
  const noneRead = otherRules.length === 0 ? `Assist read 0 rules of ${other}, so each rule of ${openName} shows as no match.` : null;
  if (noneRead !== null) notes.push(noneRead);
  if (notRead > 0) notes.push(rulesNotReadText(notRead).replace(/^(\d+ rules?) not read/, `$1 of ${other} not read`));
  notes.push("The match leaves out the insurer, the switch, the priority, and every id.");
  notes.push(REQUEST_TEXT.nothingChanges);
  return {
    title: `Compare ${openName} and ${other}`,
    sides: [
      { heading: `In ${openName}, with no match in ${other}`, lines: result.leftOnly.map((rule) => line(rule, `No rule of ${other}`, true)) },
      { heading: `In ${other}, with no match in ${openName}`, lines: result.rightOnly.map((rule) => line(rule, `No rule of ${openName}`, false)) },
    ],
    notes,
    reply:
      `I compared the rules of ${openName} with the rules of ${other}. ${countOf(result.leftOnly.length, openName)} no match in ${other}. ${countOf(result.rightOnly.length, other)} no match in ${openName}.` +
      (noneRead === null ? "" : ` ${noneRead}`),
  };
}

// The read-only list of an insurer change (insurerChange). Each line has the reason from insurerChange.
export function insurerChangeComparison(rules: readonly Rule[], change: InsurerChange, names: InsurerNames): RulesComparison {
  const list = insurerChange(rules, change, names);
  const from = insurerLabel(change.from, names);
  const lines = list.lines.map((item) => ({ ruleId: item.ruleId, reason: item.reason, canOpen: true }));
  const count = plural(lines.length, "switched-on rule", "switched-on rules");
  const notes: string[] = [];
  if (list.switchedOffLeftOut > 0) notes.push(`The list leaves out ${plural(list.switchedOffLeftOut, "switched-off rule", "switched-off rules")} under ${from}.`);
  notes.push(REQUEST_TEXT.nothingChanges);
  if (change.mode === "run-off") {
    return {
      title: `Run-off of ${from}`,
      sides: [{ heading: "Rules that the run-off touches", lines }],
      notes,
      reply: `I listed the rules that a run-off of ${from} touches: ${count}. Nothing changes on the scheme.`,
    };
  }
  const to = insurerLabel(change.to, names);
  return {
    title: `${to} takes the rules of ${from}`,
    sides: [{ heading: `Under ${from}, with no match under ${to} or under any insurer`, lines }],
    notes,
    reply: `I listed the rules under ${from} that ${to} does not have: ${count}. Nothing changes on the scheme.`,
  };
}
