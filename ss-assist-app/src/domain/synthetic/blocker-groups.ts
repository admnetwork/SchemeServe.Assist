import { conditionQuestions } from "../checks/rules/missing-reference";
import { upper } from "../ingest/rule-match";
import type { Rule } from "../rules/types";
import { ruleSummary, wordsText, type QuestionTexts } from "../rules/words";
import type { Blocker, OutcomeResult } from "./outcome";
import { blockerText, openRules, unreadName } from "./outcome-words";

// What stands between the answers and the outcome, for the page: the rules by reason, and one line that says what the
// person can do. The chat tool gives the texts of outcome-words.ts one by one.

// One rule of a group. words says what the rule does and when. reason is the text that the scheme gives for a referral or a decline.
// details are the parts of the rule that did not hold, when the title of the group does not say them.
export type GroupedRule = { key: string; words: string; reason: string | null; details: string[] };
export type RuleGroup = { title: string; rules: GroupedRule[] };

const TITLES = {
  fired: "The rule fires, and Assist found no answer that stops it",
  opposes: "Two rules need different answers",
  false: "A condition of the rule is false",
  conflict: "The conditions of the rule do not hold together",
  "not read": "Assist could not read the rule",
  "not in test": "The rule is not in this test",
  "no rule": "No rule of this test gives the outcome",
} as const;

// The reasons of the rule test that differ only in a name or an operator, with one title for each kind.
const REASONS: readonly [RegExp, (match: RegExpExecArray) => string][] = [
  [/cannot order a text/, () => "The rule compares an answer that is not a number with a number"],
  [/reads a file that Assist cannot read/, () => "The rule looks in a data lookup that Assist cannot search"],
  [/does not evaluate the condition type (.+?)\.?$/, ([, type]) => `Assist cannot evaluate the condition type ${type}`],
];

export function reasonTitle(reason: string): string {
  for (const [pattern, title] of REASONS) {
    const match = pattern.exec(reason);
    if (match !== null) return title(match);
  }
  return reason.replace(/\.$/, "");
}

const titleOf = (blocker: Blocker): string =>
  blocker.kind === "not evaluated" || (blocker.kind === "condition" && blocker.state === "not evaluated") ? reasonTitle(blocker.reason) : blocker.kind === "condition" ? TITLES[blocker.state] : TITLES[blocker.kind];

function reasonOf(rule: Rule): string | null {
  const texts = rule.actions.flatMap(({ actionTypeName, parameters }) => (actionTypeName === "Refer" || actionTypeName === "Decline" ? parameters.flatMap(({ name, value }) => (name === "Reason" && value?.trim() ? [value.trim()] : [])) : []));
  return texts.length === 0 ? null : [...new Set(texts)].join(" ");
}

function named(rule: Rule | undefined, ruleId: number, texts: QuestionTexts): Pick<GroupedRule, "words" | "reason"> {
  const summary = rule === undefined ? null : ruleSummary(rule, texts);
  return { words: summary === null ? `Rule ${ruleId}` : `${wordsText(summary)} (rule ${ruleId})`, reason: rule === undefined ? null : reasonOf(rule) };
}

class Groups {
  private readonly byTitle = new Map<string, Map<string, GroupedRule>>();
  // The group of each rule. A rule with two reasons is in the group of its first one, so the counts add up.
  private readonly titles = new Map<string, string>();

  add(title: string, key: string, rule: Pick<GroupedRule, "words" | "reason">, detail: string | null): void {
    const own = this.titles.get(key) ?? title;
    this.titles.set(key, own);
    const group = this.byTitle.get(own) ?? new Map<string, GroupedRule>();
    this.byTitle.set(own, group);
    const item = group.get(key) ?? { key, ...rule, details: [] };
    group.set(key, item);
    if (detail !== null && !item.details.includes(detail)) item.details.push(detail);
  }

  // The largest group is first.
  list(): RuleGroup[] {
    return [...this.byTitle].map(([title, rules]) => ({ title, rules: [...rules.values()] })).sort((a, b) => b.rules.length - a.rules.length);
  }
}

export function blockerGroups(blockers: readonly Blocker[], rules: readonly Rule[], texts: QuestionTexts): RuleGroup[] {
  const groups = new Groups();
  const byId = new Map(rules.map((rule) => [rule.ruleId, rule]));
  for (const blocker of blockers) {
    const title = titleOf(blocker);
    if (blocker.kind === "no rule") groups.add(title, "none", { words: "Choose another outcome, status, or insurer", reason: null }, null);
    else if (blocker.kind === "not read") groups.add(title, unreadName(blocker), { words: unreadName(blocker), reason: null }, null);
    else if (blocker.kind === "opposes") {
      const [one, other] = [blocker.ruleId, blocker.otherId].map((id) => named(byId.get(id), id, texts));
      groups.add(title, `${blocker.ruleId} ${blocker.otherId}`, { words: `${one!.words}. ${other!.words}`, reason: [one!.reason, other!.reason].filter((item) => item !== null).join(" ") || null }, null);
    } else {
      const detail = blocker.kind === "fired" ? null : blocker.kind === "condition" ? blockerText(blocker, rules, texts).replace(/^Rule \d+: /, "") : blocker.reason;
      groups.add(title, String(blocker.ruleId), named(byId.get(blocker.ruleId), blocker.ruleId, texts), detail);
    }
  }
  return groups.list();
}

// The rules of the test that are not evaluated and that no blocker names. They do not stand in the way of the outcome.
export function otherOpenGroups(made: Pick<OutcomeResult, "test" | "blockers">, texts: QuestionTexts): RuleGroup[] {
  const shown = new Set(made.blockers.flatMap((blocker) => ("ruleId" in blocker ? [blocker.ruleId] : [])));
  const groups = new Groups();
  for (const { rule, reason } of openRules(made)) if (!shown.has(rule.ruleId)) groups.add(reasonTitle(reason), String(rule.ruleId), named(rule, rule.ruleId, texts), reason);
  return groups.list();
}

const KEEP = "“Answers to keep”";

// One line that says what the person can do. The first cause that an answer can change comes first. Null when nothing stopped the search.
export function nextStep({ blockers, scenario, steered }: Pick<OutcomeResult, "blockers" | "scenario" | "steered">, rules: readonly Rule[], texts: QuestionTexts): string | null {
  const byId = new Map(rules.map((rule) => [rule.ruleId, rule]));
  const own = new Set(Object.keys(scenario.fixed ?? {}).filter((name) => !steered.includes(name)).map(upper));
  const quote = (name: string) => `“${texts.get(name) ?? name}”`;
  const fired = blockers.flatMap((blocker) => (blocker.kind === "fired" ? [blocker.ruleId] : []));
  for (const ruleId of fired) {
    const name = conditionQuestions(byId.get(ruleId)?.conditions ?? []).find((item) => own.has(upper(item)));
    if (name !== undefined) return `Change your answer to ${quote(name)} in ${KEEP}. It makes rule ${ruleId} fire.`;
  }
  for (const ruleId of fired) {
    const [name] = conditionQuestions(byId.get(ruleId)?.conditions ?? []);
    if (name !== undefined) return `Give ${quote(name)} an answer in ${KEEP} that does not match rule ${ruleId}. Then make the sets again.`;
  }
  const isKind = (kind: Blocker["kind"]) => blockers.some((blocker) => blocker.kind === kind);
  if (fired.length > 0) return "Assist cannot stop a rule that fires with these answers. Read the rule, or choose another outcome.";
  if (isKind("opposes")) return "Read the two rules that need different answers. Change one of them, or choose another outcome.";
  if (isKind("no rule") || isKind("not in test")) return "Choose another outcome, status, quote type, or insurer.";
  const unmet = blockers.find((blocker) => blocker.kind === "condition" && blocker.state !== "not evaluated");
  if (unmet?.kind === "condition") {
    const condition = byId.get(unmet.ruleId)?.conditions.find(({ conditionId }) => conditionId === unmet.conditionId);
    const [name] = condition === undefined ? [] : conditionQuestions([condition]);
    return name === undefined ? `Read rule ${unmet.ruleId}, and give the answers that it needs in ${KEEP}.` : `Give ${quote(name)} the answer that rule ${unmet.ruleId} needs in ${KEEP}. Then make the sets again.`;
  }
  const open = new Set(blockers.flatMap((blocker) => (blocker.kind === "no rule" ? [] : [blocker.kind === "not read" ? unreadName(blocker) : blocker.ruleId])));
  if (open.size === 0) return null;
  return open.size === 1 ? "Read this rule yourself. Assist cannot tell if it fires with these answers." : `Read these ${open.size} rules yourself. Assist cannot tell if they fire with these answers.`;
}
