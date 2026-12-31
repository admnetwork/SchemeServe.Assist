import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { specEndorsements } from "../../domain/build/rules/endorsement-record";
import { buildReview, inOrder, promoted, type Review, type ReviewItem } from "../../domain/build/rules/review";
import { decide, NO_CHOICES, type ReviewAction, type ReviewChoices } from "../../domain/build/rules/review-choice";
import { withWarnings, type WarningAnswer, type WithWarnings } from "../../domain/build/rules/warning-questions";
import { suggestionsFor, type PicturePage } from "../../domain/build/rules/review-signs";
import type { AcceptedQuestion, Suggestion } from "../../domain/build/spec-suggest";
import { plainText } from "../plain-text";
import { useRuleMatch, type RuleMatchState } from "./useRuleMatch";

// The review of the rules, the warnings, and the endorsements of a specification (slice 18 Task 8a). It joins the match calls
// (useRuleMatch.ts) with the choices of the person (rules/review.ts). A view draws what this hook gives and calls its functions.
//
// All of it stays in React state. Nothing is stored. A new specification starts with no choice.

// The suggested questions of slice 11 Task 34, from useSpecBuild.
// - accepted: the ids of the accepted ones. added: the ones that are in the set, with their names there.
// - canAccept: false while the calls of the build run.
export type SuggestedQuestions = {
  suggestions: readonly Pick<Suggestion, "id" | "at">[];
  accepted: readonly string[];
  added: readonly Pick<AcceptedQuestion, "id" | "name">[];
  canAccept: boolean;
  accept: (id: string) => void;
};

// set is the set of the build with the accepted suggestions.
type Options = Parameters<typeof useRuleMatch>[0] & { pictures: readonly PicturePage[]; suggested: SuggestedQuestions };

// The units that wait for their call with an accepted question.
type Ask = { suggestionId: string; unitIds: readonly string[] };
type State = { sections: Options["sections"]; choices: ReviewChoices; asks: readonly Ask[]; first: ReadonlySet<string>; rankedFor: unknown };

export type RulesReview = Omit<Review, "items"> & {
  match: RuleMatchState;
  // In the order of the list. suggestionIds has the suggested questions whose words are in a unit of the item.
  items: (ReviewItem & { suggestionIds: string[] })[];
  // The set of the build with the questions of the accepted warnings, for the hand over. The set of the options never has them.
  withWarnings: WithWarnings;
  // The ids of the referrals with no authority level, for one choice for all of them.
  noLevel: string[];
  accept: (ids: readonly string[]) => void;
  leaveOut: (ids: readonly string[]) => void;
  setBack: (id: string) => void;
  setLevel: (ids: readonly string[], level: number) => void;
  // 0 is any insurer.
  setInsurer: (id: string, insurerId: number) => void;
  // The kind of answer of the question of a warning.
  setAnswer: (id: string, answer: WarningAnswer) => void;
  // keep is the id of the item that stays, or "both".
  choosePair: (pairId: string, keep: string) => void;
  divide: (id: string) => void;
  join: (id: string) => void;
  // Accepts the suggested question when it is not in the build yet, and then calls the units of the item again.
  addQuestion: (itemId: string, suggestionId: string) => void;
};

const start = (sections: Options["sections"]): State => ({ sections, choices: NO_CHOICES, asks: [], first: new Set(), rankedFor: undefined });

// The object of an earlier render, while the content is the same.
function useSameContent<T>(value: T): T {
  const content = useMemo(() => JSON.stringify(value), [value]);
  const held = useRef({ content, value });
  if (held.current.content !== content) held.current = { content, value };
  return held.current.value;
}

export function useRulesReview({ pictures, suggested, ...options }: Options): RulesReview {
  const { sections, set } = options;
  const match = useRuleMatch(options);
  const [held, setState] = useState<State>(() => start(sections));
  let state = held;
  if (state.sections !== sections) {
    state = start(sections);
    setState(state);
  }
  const { choices, asks } = state;
  const { units, work, askAgain } = match;

  const endorsements = useMemo(() => specEndorsements(sections), [sections]);
  const asking = useMemo(() => new Set(asks.flatMap(({ unitIds }) => unitIds)), [asks]);
  const review = useMemo(() => buildReview({ units, set, endorsements, sections, pictures, toPlain: plainText, asking }, choices), [units, set, endorsements, sections, pictures, asking, choices]);
  // Only new results change the order, and not an action of the person.
  if (state.rankedFor !== units) {
    state = { ...state, first: promoted(state.first, review.items), rankedFor: units };
    setState(state);
  }
  const { first } = state;

  const latest = useRef({ review, suggested });
  latest.current = { review, suggested };
  const act = useCallback((action: ReviewAction) => setState((old) => ({ ...old, choices: decide(old.choices, latest.current.review, action) })), []);

  const addQuestion = useCallback((itemId: string, suggestionId: string) => {
    const { review, suggested } = latest.current;
    const item = review.items.find(({ id }) => id === itemId);
    const isAccepted = suggested.accepted.includes(suggestionId);
    if (!item?.can.question || (!isAccepted && !(suggested.canAccept && suggested.suggestions.some(({ id }) => id === suggestionId)))) return;
    setState((old) => ({ ...old, asks: [...old.asks, { suggestionId, unitIds: item.unitIds }] }));
    if (!isAccepted) suggested.accept(suggestionId);
  }, []);

  // The call needs the set that has the question, and it waits for the end of a run. A question that does not fit the set gives no call.
  const { added } = suggested;
  useEffect(() => {
    if (asks.length === 0 || work !== undefined) return;
    askAgain(asks.flatMap(({ suggestionId, unitIds }) => added.filter(({ id }) => id === suggestionId).map(({ name }) => ({ unitIds, questions: [name] }))));
    setState((old) => ({ ...old, asks: old.asks.filter((one) => !asks.includes(one)) }));
  }, [asks, work, added, askAgain]);

  const { suggestions } = suggested;
  const items = useMemo(() => inOrder(review.items, first).map((item) => ({ ...item, suggestionIds: item.can.question ? suggestionsFor(item, suggestions) : [] })), [review, first, suggestions]);
  const noLevel = useMemo(() => review.items.filter(({ open }) => open.includes("level")).map(({ id }) => id), [review]);
  const warnings = useSameContent(review.accepted.warnings);
  const builtSet = useSameContent(set);
  const built = useMemo(() => withWarnings(builtSet, warnings), [builtSet, warnings]);
  const actions = useMemo(
    () => ({
      accept: (ids: readonly string[]) => act({ do: "accept", ids }),
      leaveOut: (ids: readonly string[]) => act({ do: "leave-out", ids }),
      setBack: (id: string) => act({ do: "set-back", id }),
      setLevel: (ids: readonly string[], level: number) => act({ do: "level", ids, level }),
      setInsurer: (id: string, insurerId: number) => act({ do: "insurer", id, insurerId }),
      setAnswer: (id: string, answer: WarningAnswer) => act({ do: "answer", id, answer }),
      choosePair: (pairId: string, keep: string) => act({ do: "pair", pairId, keep }),
      divide: (id: string) => act({ do: "divide", id }),
      join: (id: string) => act({ do: "join", id }),
    }),
    [act],
  );
  return { ...review, match, items, noLevel, withWarnings: built, ...actions, addQuestion };
}
