import type { QuestionSet } from "../question-set/types";
import type { Rule, RuleCondition } from "../rules/types";
import { conditionRaw, conditionWords, ruleSummary, wordsText, type QuestionTexts } from "../rules/words";
import type { FixedNote, GeneratedAnswers, Verdict } from "./answers";
import type { Blocker, OutcomeResult, OutcomeState, OutcomeStop, Unread } from "./outcome";
import { passwordNames } from "./passwords";
import { UNFILLED_TEXT } from "./values";

// The words for a made answer set. The generator panel and the chat tool use the same words.

export const MADE_UP = "Made up";

export const HIDDEN_PASSWORD = "Made up, hidden";

// The answers of a set as the page shows them. A password never shows.
export function shownAnswers({ answers }: Pick<GeneratedAnswers, "answers">, set: QuestionSet): { name: string; text: string }[] {
  const isPassword = passwordNames(set);
  return answers.map(({ questionName, value }) => ({ name: questionName, text: value === "" ? "(empty)" : isPassword(questionName) ? HIDDEN_PASSWORD : value }));
}

export const VERDICT_TEXT: Readonly<Record<Verdict, { label: string; text: string }>> = {
  valid: { label: "Valid", text: "The answers pass each check of the question set that Assist knows." },
  invalid: { label: "Not valid", text: "SchemeServe refuses these answers, or a part of them did not go in." },
  unknown: { label: "Unknown", text: "Assist cannot tell if the answers are valid. Do not use them as valid answers." },
};

export const STATE_TEXT: Readonly<Record<OutcomeState, string>> = {
  reached: "Outcome reached",
  "not sure": "Outcome not sure",
  "not reached": "Outcome not reached",
  question: "The rules need a value",
  refused: "The rule test did not run",
};

export const STOP_TEXT: Readonly<Record<OutcomeStop, string>> = {
  reached: "Assist stopped because the answers give the outcome.",
  "try limit": "Assist stopped at its limit of tries.",
  "time limit": "Assist stopped at its time limit.",
  stopped: "Assist stopped because you stopped the work.",
  "no value": "Assist stopped because it knows no value that gives the outcome.",
  "no rule": "Assist stopped because no rule of the test can give the outcome.",
  question: "Assist stopped because a rule reads a value of the agent that the answers do not hold.",
  refused: "Assist stopped before the first rule.",
};

export const NOT_SURE_TEXT = "The answers give the outcome, but a rule that Assist could not read or evaluate can change it.";

export const READING_TEXT = "The outcome is Assist's reading of the rules, not a platform run. No rating ran, so a rule that reads the matrix is not evaluated.";

export const FIXED_NOTE_TEXT: Readonly<Record<FixedNote["note"], string>> = { "real-phone": "The number can belong to a real person. Use a number that Ofcom keeps for drama, such as 01632 960123." };

const FIXED_TEXT = { "unknown-question": "The question set has no such question for this quote type.", "not-in-play": "The other answers hide the question, so its value did not go in.", "not-valid": "The value is not valid." } as const;

const withDetail = (text: string, detail: string | null): string => (detail === null || detail === "" ? text : `${text} ${detail}`);

// Each reason why the answers are not known to be valid, one time. name is null for a reason about the whole set.
export function reasonsOf({ unfilled, fixedIssues, failures, changing, stable, stop }: Pick<GeneratedAnswers, "unfilled" | "fixedIssues" | "failures" | "changing" | "stable" | "stop">): { name: string | null; text: string }[] {
  const reasons = [
    ...unfilled.map(({ name, reason, required, detail }) => ({ name, text: withDetail(`${UNFILLED_TEXT[reason]}${required ? "" : " The question is optional."}`, detail) })),
    ...fixedIssues.map(({ name, problem, detail }) => ({ name, text: withDetail(FIXED_TEXT[problem], detail) })),
    ...failures.map(({ name, problem, rule, detail }) => ({ name, text: withDetail(problem === "fails" ? `The answer fails the check "${rule}".` : `Assist cannot tell if the answer passes the check "${rule}".`, detail) })),
    ...changing.map((name) => ({ name, text: "The answers bring the question into play and take it out again, without end." })),
  ];
  const whole = stable || changing.length > 0 ? [] : [{ name: null, text: stop === "pass-limit" ? "The questions in play did not settle before the limit of passes." : "The questions in play did not settle: they come in and out of play without end." }];
  const seen = new Set<string>();
  return [...whole, ...reasons].filter((reason) => {
    const key = JSON.stringify(reason);
    return !seen.has(key) && seen.add(key);
  });
}

// The reasons for the model: the name of the question and a text of Assist only. The detail and the check of a reason can
// hold a value of the scheme, such as the pattern of a password, so they stay with the person.
export function reasonsForChat(answers: Parameters<typeof reasonsOf>[0]): { name: string | null; text: string }[] {
  const bare = <T extends { detail: string | null }>(items: readonly T[]) => items.map((item) => ({ ...item, detail: null }));
  const known = reasonsOf({ ...answers, unfilled: bare(answers.unfilled), fixedIssues: bare(answers.fixedIssues), failures: [] });
  const failures = answers.failures.map(({ name, problem }) => ({ name, text: problem === "fails" ? "The answer fails a check of the question set." : "Assist cannot tell if the answer passes a check of the question set." }));
  return [...known, ...failures.filter((item, index) => failures.findIndex(({ name, text }) => name === item.name && text === item.text) === index)];
}

// The words of a rule, or its number alone when code has no words.
export function ruleText(rule: Rule, texts: QuestionTexts): string {
  const summary = ruleSummary(rule, texts);
  return summary === null ? `Rule ${rule.ruleId}` : `Rule ${rule.ruleId}: ${wordsText(summary)}`;
}

// A rule that Assist could not read, by its id, or else by its place in the list.
export const unreadName = ({ ruleId, index }: Unread): string => (ruleId !== null ? `rule ${ruleId}` : index === null ? "the list of rules" : `the rule at place ${index + 1} of the list`);

// isHeld is true for a condition that the chat must not show. Its reason can quote the condition, so the reason goes too.
export function blockerText(blocker: Blocker, rules: readonly Rule[], texts: QuestionTexts, isHeld: (condition: RuleCondition) => boolean = () => false): string {
  if (blocker.kind === "no rule") return "No rule of this test has an action that gives the outcome.";
  if (blocker.kind === "not read") return `Assist could not read ${unreadName(blocker)}, so it can still change the outcome.`;
  if (blocker.kind === "opposes") return `Rule ${blocker.ruleId} and rule ${blocker.otherId} oppose each other. Assist found no change that suits both.`;
  const of = `Rule ${blocker.ruleId}`;
  if (blocker.kind === "fired") return `${of} fires, and Assist knows no value that stops it.`;
  if (blocker.kind === "not in test") return `${of} is not in this test. ${blocker.reason}`;
  if (blocker.kind === "not evaluated") return `${of} is not evaluated. ${blocker.reason}`;
  const condition = rules.find(({ ruleId }) => ruleId === blocker.ruleId)?.conditions.find(({ conditionId }) => conditionId === blocker.conditionId);
  const words = condition === undefined || isHeld(condition) ? null : conditionWords(condition, texts);
  const name = condition === undefined || isHeld(condition) ? "a condition" : words === null ? conditionRaw(condition) : wordsText(words);
  if (blocker.state === "not evaluated") return `${of}: "${name}" is not evaluated.${condition !== undefined && isHeld(condition) ? "" : ` ${blocker.reason}`}`;
  return blocker.state === "false" ? `${of}: "${name}" is false.` : `${of}: "${name}" does not hold together with the other conditions of the rule.`;
}

export const firedRules = ({ test }: Pick<OutcomeResult, "test">): Rule[] => test.trace.filter(({ outcome }) => outcome.kind === "fired").map(({ rule }) => rule);

export const openRules = ({ test }: Pick<OutcomeResult, "test">): { rule: Rule; reason: string }[] => test.trace.flatMap(({ rule, outcome }) => (outcome.kind === "not evaluated" ? [{ rule, reason: outcome.reason }] : []));

export function countText(sets: readonly OutcomeResult[]): string {
  const of = (state: OutcomeState) => sets.filter((item) => item.state === state).length;
  const parts = [`${of("reached")} reached the outcome`, ...(["not sure", "not reached", "question", "refused"] as const).flatMap((state) => (of(state) > 0 ? [`${of(state)} ${COUNT_WORDS[state]}`] : []))];
  return parts.join(", ");
}

export function verdictCounts(sets: readonly Pick<OutcomeResult, "answers">[]): string {
  const of = (verdict: Verdict) => sets.filter(({ answers }) => answers.verdict === verdict).length;
  return `${of("valid")} valid, ${of("invalid")} not valid, ${of("unknown")} unknown`;
}

const COUNT_WORDS = { "not sure": "not sure", "not reached": "did not reach it", question: "need a value of the agent", refused: "had no rule test" } as const;
