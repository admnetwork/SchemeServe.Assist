// The actions of the rule test. Set Answer, Include Endorsement, and Remove Endorsement change the working state.
// Every action of a rule that fired adds a line to the combined result. An action type with no group of its own is an
// "other" line, which the UI shows as "would run" with its type name. Each value comes from the rule record.
// See "domain/rule-test" in docs/specs/doing/slice-3-rules-view.md, and the readings SET_ANSWER_VALUE,
// NOT_EVALUATED_ACTIONS, COMBINED_RESULT, and REFERRED_EMAIL in src/domain/rules/readings.ts.
import { DOCUMENT_ACTION_TYPES } from "../rules/document-actions";
import type { Rule, RuleAction } from "../rules/types";
import type { WorkingFacts } from "./facts";

// The groups of the combined result. Query B gives the action type names (docs/core-contract-questions.md).
export type ActionKind =
  | "answer"
  | "refer"
  | "decline"
  | "endorsement-add"
  | "endorsement-remove"
  | "cover"
  | "fee"
  | "rate"
  | "excess"
  | "commission"
  | "document"
  | "email"
  | "other";

const KINDS: ReadonlyMap<string, ActionKind> = new Map([
  ["Set Answer", "answer"],
  ["Refer", "refer"],
  ["Decline", "decline"],
  ["Include Endorsement", "endorsement-add"],
  ["Remove Endorsement", "endorsement-remove"],
  ["Set Cover", "cover"],
  ["Set Fee", "fee"],
  ["Set Rate", "rate"],
  ["Set Excess", "excess"],
  ["Set Risk Group Commission", "commission"],
  ["Set Risk Group Insurer Commission", "commission"],
]);

// The suffix of the email action types that send on a referred case. Query B: Send Email (Even if Referred) and
// Send Email Template (Even if Referred).
export const EVEN_IF_REFERRED = "(Even if Referred)";

// Reading REFERRED_EMAIL: an action type whose name holds "Email" is an email action.
export function isEmailAction(action: RuleAction): boolean {
  return action.actionTypeName !== null && /email/i.test(action.actionTypeName);
}

export function sendsEvenIfReferred(action: RuleAction): boolean {
  return action.actionTypeName !== null && action.actionTypeName.trim().endsWith(EVEN_IF_REFERRED);
}

export function actionKind(action: RuleAction): ActionKind {
  const type = action.actionTypeName;
  if (type === null) return "other";
  const kind = KINDS.get(type);
  if (kind) return kind;
  if (DOCUMENT_ACTION_TYPES.has(type)) return "document";
  return isEmailAction(action) ? "email" : "other";
}

export type ActionParameter = { name: string; value: string };

// The parameters with a name and a value, in the order of the record. A type stores empty rows for the parameters
// that it does not use (query D1), so an empty value is left out.
export function actionParameters(action: RuleAction): ActionParameter[] {
  return action.parameters.flatMap(({ name, value }) =>
    name !== null && value !== null && value.trim() !== "" ? [{ name, value }] : [],
  );
}

function parameter(action: RuleAction, name: string): string | undefined {
  return actionParameters(action).find((item) => item.name === name)?.value;
}

// One line of the combined result. The values come from the rule record, never from model text.
export type ResultLine = {
  ruleId: number;
  actionId: number;
  // The action type name from the record, or "(no type name)".
  actionType: string;
  kind: ActionKind;
  parameters: ActionParameter[];
  // Why Assist did not apply the action to the working state. Undefined when Assist applied it, or when the action
  // does not change the working state.
  note?: string;
  // The rule of a later action that replaces this one: a Set Answer of the same question, or an add or remove of the
  // same endorsement identifier. Reading COMBINED_RESULT.
  replacedBy?: number;
  // Email lines only. Reading REFERRED_EMAIL.
  send?: "would send" | "may not send";
  sendReason?: string;
};

const SET_ANSWER_FROM_LOOKUP = "Set Answer from Lookup Next and Delete";

const ORDER_REASON = "Core stores no order of the actions of a rule, so Assist does not know which one runs last.";

// Reading SET_ANSWER_VALUE: the reason that Assist does not know the value of a Set Answer, or null.
function setAnswerProblem(value: string | undefined): string | null {
  if (value === undefined) return "The action has no AnswerValue. Assist does not know whether it clears the answer.";
  if (/\[[^\]]*\]/.test(value)) return "The AnswerValue holds a reference in [ ]. Assist does not work out its value.";
  return null;
}

// The Set Answer actions of one rule by question name. Each name has the values in the order of the record.
function setAnswersByName(rule: Rule): Map<string, (string | undefined)[]> {
  const byName = new Map<string, (string | undefined)[]>();
  for (const action of rule.actions) {
    if (action.actionTypeName !== "Set Answer") continue;
    const name = parameter(action, "QuestionName");
    if (name === undefined) continue;
    const list = byName.get(name);
    const value = parameter(action, "AnswerValue");
    if (list) list.push(value);
    else byName.set(name, [value]);
  }
  return byName;
}

// The identifiers that one rule both includes and removes. Reading COMBINED_RESULT.
function includedAndRemoved(rule: Rule): Set<string> {
  const changes = new Map<string, Set<ActionKind>>();
  for (const action of rule.actions) {
    const kind = actionKind(action);
    if (kind !== "endorsement-add" && kind !== "endorsement-remove") continue;
    const identifier = parameter(action, "EndorsementValue");
    if (identifier === undefined) continue;
    const kinds = changes.get(identifier) ?? new Set<ActionKind>();
    kinds.add(kind);
    changes.set(identifier, kinds);
  }
  return new Set([...changes].filter(([, kinds]) => kinds.size === 2).map(([identifier]) => identifier));
}

// The note of one Set Answer of a rule that fired, or undefined when Assist can apply the value.
function setAnswerNote(rule: Rule, name: string | undefined, values: Map<string, (string | undefined)[]>): string | undefined {
  if (name === undefined) return "The action has no QuestionName. Assist did not apply it.";
  const list = values.get(name) ?? [];
  if (new Set(list).size > 1) return `The rule sets ${name} to two values. ${ORDER_REASON}`;
  return setAnswerProblem(list[0]) ?? undefined;
}

// Apply the actions of a rule that fired to the working state, and give its lines of the combined result.
export function applyFiredActions(rule: Rule, facts: WorkingFacts): ResultLine[] {
  const values = setAnswersByName(rule);
  const bothWays = includedAndRemoved(rule);
  const applied = new Set<string>();
  return rule.actions.map((action) => {
    const kind = actionKind(action);
    const line: ResultLine = {
      ruleId: rule.ruleId,
      actionId: action.actionId,
      actionType: action.actionTypeName ?? "(no type name)",
      kind,
      parameters: actionParameters(action),
    };
    const name = parameter(action, "QuestionName");
    if (kind === "answer") {
      line.note = setAnswerNote(rule, name, values);
      if (name !== undefined && !applied.has(name)) {
        applied.add(name);
        if (line.note === undefined) facts.setAnswer(name, values.get(name)?.[0] ?? null, rule.ruleId);
        else facts.setAnswerUnknown(name, `Rule ${rule.ruleId} changes the answer ${name}, and Assist does not know the new value.`);
      }
    } else if (action.actionTypeName === SET_ANSWER_FROM_LOOKUP && name !== undefined) {
      line.note = "The value comes from a lookup. Assist does not read the lookup.";
      facts.setAnswerUnknown(name, `Rule ${rule.ruleId} sets the answer ${name} from a lookup, and Assist does not read the lookup.`);
    } else if (kind === "endorsement-add" || kind === "endorsement-remove") {
      const identifier = parameter(action, "EndorsementValue");
      if (identifier === undefined) {
        line.note = "The action has no EndorsementValue. Assist did not apply it.";
      } else if (bothWays.has(identifier)) {
        line.note = `The rule includes and removes ${identifier}. ${ORDER_REASON}`;
        facts.setEndorsementUnknown(identifier, `Rule ${rule.ruleId} includes and removes ${identifier}. ${ORDER_REASON}`);
      } else if (kind === "endorsement-add") {
        facts.includeEndorsement(identifier, rule.ruleId);
      } else {
        facts.removeEndorsement(identifier, rule.ruleId);
      }
    }
    return line;
  });
}

export type MadeUnknown = { answers: string[]; endorsements: string[] };

// Reading NOT_EVALUATED_ACTIONS: a rule that is not evaluated applies no action. Each answer or endorsement that it
// may change becomes unknown for the later rules, unless the change gives the value that the fact already has.
export function applyNotEvaluatedActions(rule: Rule, facts: WorkingFacts): MadeUnknown & { mayRefer: boolean } {
  const values = setAnswersByName(rule);
  const answers = new Set<string>();
  const endorsements = new Set<string>();
  let mayRefer = false;
  const notDecided = `and Assist did not decide rule ${rule.ruleId}.`;
  for (const action of rule.actions) {
    const kind = actionKind(action);
    const name = parameter(action, "QuestionName");
    if (kind === "refer") mayRefer = true;
    if (kind === "answer" && name !== undefined) {
      const list = values.get(name) ?? [];
      const current = facts.answer(name);
      const same =
        new Set(list).size === 1 && setAnswerProblem(list[0]) === null && current.kind === "known" && current.value === list[0];
      if (!same) answers.add(name);
    } else if (action.actionTypeName === SET_ANSWER_FROM_LOOKUP && name !== undefined) {
      answers.add(name);
    } else if (kind === "endorsement-add" || kind === "endorsement-remove") {
      const identifier = parameter(action, "EndorsementValue");
      if (identifier === undefined) continue;
      const current = facts.hasEndorsement(identifier);
      const target = kind === "endorsement-add";
      const verb = target ? "include" : "remove";
      if (current.kind === "known" && current.value === target && !includedAndRemoved(rule).has(identifier)) continue;
      endorsements.add(identifier);
      facts.setEndorsementUnknown(identifier, `Rule ${rule.ruleId} may ${verb} ${identifier}, ${notDecided}`);
    }
  }
  for (const name of answers) facts.setAnswerUnknown(name, `Rule ${rule.ruleId} may change the answer ${name}, ${notDecided}`);
  return { answers: [...answers], endorsements: [...endorsements], mayRefer };
}
