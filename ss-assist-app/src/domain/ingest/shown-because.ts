import type { QuestionSet } from "../question-set/types";
import type { QuoteDraft } from "../quote/quote-answers";
import type { MappedAnswer } from "./check-mapping";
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
  | { kind: "derived" };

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

const DECIDED = new Set(["person", "clef", "derived"]);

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
  let fact: MappedAnswer | undefined;
  for (const answer of input.answers) if (fold(answer.name) === fold(name)) fact = answer;
  if (fact !== undefined) return fact.value === value ? { kind: "fact", factId: fact.factId } : null;
  const fromDefaults = lookup(Object.entries(input.defaults), name);
  if (fromDefaults === undefined || fromDefaults !== value) return null;
  const fromCase = input.caseAnswers === undefined ? undefined : lookup([...input.caseAnswers].map(([key, answer]) => [key, answer.value] as const), name);
  // A case answer that the body changed, such as a value with an HTML entity, gives no certain source.
  if (fromCase !== undefined) return fromCase === value ? { kind: "case" } : null;
  return { kind: "default" };
}

// The reason of each question in play that a Show trigger brings into play, by its answer name in upper case.
export function shownBecauseOf(set: QuestionSet, quoteType: QuoteType, input: ShownInput): Map<string, ShownBecause> {
  const decided = [...input.draft].flatMap(([name, answer]) => (DECIDED.has(answer.source) ? [[name, answer.value] as const] : []));
  const body = foldedAnswers(
    input.defaults,
    input.answers.map((answer) => [answer.name, answer.value] as const),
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
    reasons.set(
      fold(question.name),
      question.shownBy.map((branch) =>
        branch.conditions.map((condition) => ({
          name: condition.name,
          text: texts.get(fold(condition.name.replace(ROW_SUFFIX, ""))) ?? null,
          value: condition.value,
          source: condition.value === "" ? null : sourceOf(condition.name, condition.value, input),
        })),
      ),
    );
  }
  return reasons;
}

// The decisions with the current reasons. Only a required or an invalid decision gets one. A decision that the review
// keeps from an earlier render loses an earlier reason, so no stale answer shows.
export function withShownBecause(decisions: readonly Decision[], reasons: ReadonlyMap<string, ShownBecause>): Decision[] {
  return decisions.map((decision) => {
    const reason = decision.kind === "required" || decision.kind === "invalid" ? reasons.get(fold(decision.name)) : undefined;
    if (reason === undefined) {
      if (decision.shownBecause === undefined) return decision;
      const copy = { ...decision };
      delete copy.shownBecause;
      return copy;
    }
    return { ...decision, shownBecause: reason };
  });
}
