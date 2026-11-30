import type { QuestionSet } from "../question-set/types";
import type { QuoteDraft } from "../quote/quote-answers";
import { firstAnswers, type MappedAnswer } from "./check-mapping";
import { foldedAnswers, questionsInPlay } from "./in-play";
import type { Decision } from "./resolve";
import { upper as fold } from "./rule-match";
import { setBehaviour, type QuoteType } from "./set-behaviour";

// Task 9s (Nic, 2026-11-30): a required or an invalid decision says which answer puts its question in play, and where
// that answer came from. questionsInPlay gives the conditions that are true (in-play.ts). This file adds the question
// text and the source of each answer. A reason shows only when code is certain. A rule that code cannot evaluate gives
// no reason.

// Where the answer of a condition came from. The order of precedence is the order of the body that checkMapping
// evaluates: the defaults (with the case answers for an adjustment), then the mapped facts, then the answers of the
// person, of Clef, and of code (useIngest, decided).
export type ShownSource =
  | { kind: "fact"; factId: string }
  | { kind: "default" }
  | { kind: "case" }
  | { kind: "person" }
  | { kind: "clef" }
  | { kind: "derived" }
  | { kind: "convention" };

// One true condition: the answer name with any row suffix, the question text from the set, the value that the rule
// read, and its source. source is null when code cannot name the source, for example for no answer.
export type ShownCondition = { name: string; text: string | null; value: string; source: ShownSource | null };

// The branches of the reason. Any one branch is enough. Each condition of a branch is true.
export type ShownBecause = ShownCondition[][];

export type ShownInput = {
  // The defaults of the body. For an adjustment, the case answers are over them.
  defaults: Readonly<Record<string, string>>;
  // The case answers of an adjustment, so that code can tell a case answer from a scheme default.
  caseAnswers?: QuoteDraft;
  // The answers of the mapped facts, in disposition order.
  answers: readonly MappedAnswer[];
  // The draft. Only the answers of the person, of Clef, and of code go over the facts, as in useIngest.
  draft: QuoteDraft;
  now?: Date;
};

const DECIDED = new Set(["person", "clef", "derived", "convention"]);

const ROW_SUFFIX = /_Row#?\d+$/i;

function lookup(entries: Iterable<readonly [string, string]>, name: string): string | undefined {
  let found: string | undefined;
  // A later name that differs only in case replaces the earlier one (foldedAnswers).
  for (const [key, value] of entries) if (fold(key) === fold(name)) found = value;
  return found;
}

// The source of the answer that the body holds for name, with the precedence of foldedAnswers. The value must be the
// value that the rule read, else code names no source.
function sourceOf(name: string, value: string, input: ShownInput): ShownSource | null {
  let decided: { value: string; source: string } | undefined;
  for (const [key, answer] of input.draft) if (fold(key) === fold(name) && DECIDED.has(answer.source)) decided = answer;
  if (decided !== undefined) return decided.value === value ? ({ kind: decided.source } as ShownSource) : null;
  // The first fact of a name gives the value of the body (review R1).
  const fact: MappedAnswer | undefined = input.answers.find((answer) => fold(answer.name) === fold(name));
  if (fact !== undefined) return fact.value === value ? { kind: "fact", factId: fact.factId } : null;
  const fromDefaults = lookup(Object.entries(input.defaults), name);
  if (fromDefaults === undefined || fromDefaults !== value) return null;
  const fromCase = input.caseAnswers === undefined ? undefined : lookup([...input.caseAnswers].map(([key, answer]) => [key, answer.value] as const), name);
  // A case answer that the body changed, such as a value with an HTML entity, gives no certain source.
  if (fromCase !== undefined) return fromCase === value ? { kind: "case" } : null;
  return { kind: "default" };
}

// The key of a condition: the answer name, the value, and the source. Two conditions with one key say the same thing.
function conditionKey(condition: ShownCondition): string {
  return JSON.stringify([fold(condition.name), condition.value, condition.source]);
}

// The items with each repeat of a key removed, in order (Task 9ad). A rule can test the same answer more than once, and
// the triggers of a page form one branch, so the same condition or branch can come more than once.
function unique<T>(items: readonly T[], key: (item: T) => string): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const value = key(item);
    if (seen.has(value)) return false;
    seen.add(value);
    return true;
  });
}

// The reason of each question in play that a Show trigger brings into play, by its answer name in upper case.
export function shownBecauseOf(set: QuestionSet, quoteType: QuoteType, input: ShownInput): Map<string, ShownBecause> {
  const decided = [...input.draft].flatMap(([name, answer]) => (DECIDED.has(answer.source) ? [[name, answer.value] as const] : []));
  const body = foldedAnswers(
    input.defaults,
    firstAnswers(input.answers).map((answer) => [answer.name, answer.value] as const),
    decided,
  );
  const result = questionsInPlay(set, body, quoteType, { now: input.now, reasons: true });
  const texts = new Map<string, string | null>();
  for (const page of setBehaviour(set, quoteType).pages) {
    for (const question of page.questions) if (!texts.has(fold(question.name))) texts.set(fold(question.name), question.text);
  }
  const reasons = new Map<string, ShownBecause>();
  for (const question of result.questions) {
    if (question.shownBy === undefined) continue;
    const because: ShownBecause = unique(
      question.shownBy.map((branch) =>
        unique(
          branch.conditions.map((condition) => ({
            name: condition.name,
            text: texts.get(fold(condition.name.replace(ROW_SUFFIX, ""))) ?? null,
            value: condition.value,
            source: condition.value === "" ? null : sourceOf(condition.name, condition.value, input),
          })),
          conditionKey,
        ),
      ),
      (branch) => branch.map(conditionKey).join("|"),
    );
    // A value with no certain source gives no line (review R2). An empty value is no answer, so it has no source.
    if (because.some((branch) => branch.some((condition) => condition.value !== "" && condition.source === null))) continue;
    reasons.set(fold(question.name), because);
  }
  return reasons;
}

export type WithShownOptions = {
  // True when the answers have not changed since the check that gave Core's messages. Only then does an invalid
  // decision get a line, because its message can come from other answers (review O2). The default is false.
  checkCurrent?: boolean;
};

// The decisions with the current reasons. Only a required or an invalid decision gets one. A decision that the review
// keeps from an earlier render loses an earlier reason, so no stale answer shows. While a conflict decision on a
// controlling question is open, the person has not picked its value, so no line shows (review R1).
export function withShownBecause(decisions: readonly Decision[], reasons: ReadonlyMap<string, ShownBecause>, options: WithShownOptions = {}): Decision[] {
  const openConflicts = new Set(decisions.filter((decision) => decision.kind === "conflict" && decision.closed === null).map((decision) => fold(decision.name)));
  const usable = (reason: ShownBecause | undefined) =>
    reason !== undefined && !reason.some((branch) => branch.some((condition) => openConflicts.has(fold(condition.name)))) ? reason : undefined;
  return decisions.map((decision) => {
    const wanted = decision.kind === "required" || (decision.kind === "invalid" && options.checkCurrent === true);
    const reason = wanted ? usable(reasons.get(fold(decision.name))) : undefined;
    if (reason === undefined) {
      if (decision.shownBecause === undefined) return decision;
      const copy = { ...decision };
      delete copy.shownBecause;
      return copy;
    }
    return { ...decision, shownBecause: reason };
  });
}
