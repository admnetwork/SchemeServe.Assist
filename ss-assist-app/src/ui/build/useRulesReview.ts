import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { specEndorsements } from "../../domain/build/rules/endorsement-record";
import { buildReview, inOrder, promoted, type Review, type ReviewItem } from "../../domain/build/rules/review";
import { SUM_FACT } from "../../domain/build/rules/sum-in-parts";
import { decide, draftKey, NO_CHOICES, otherIdentifiers, type ReviewAction, type ReviewChoices, type RiskAction } from "../../domain/build/rules/review-choice";
import { withWarnings, type WarningAnswer, type WithWarnings } from "../../domain/build/rules/warning-questions";
import { decideGroup, decisionGroups, stillSame, type Decisions, type DecisionGroup, type GroupChoice } from "../../domain/build/rules/decision-groups";
import { suggestionsFor, type PicturePage } from "../../domain/build/rules/review-signs";
import type { AcceptedQuestion, MissingFact, NotWritten, PlaceInSpec, Suggestion, WrittenQuestion } from "../../domain/build/spec-suggest";
import type { MeasuredAt } from "../../domain/rules/date-limit";
import { typedWordingFaults, type TypedWording } from "../../domain/build/rules/typed-wording";
import { plainText } from "../plain-text";
import { hasWords, type QuestionDraft } from "./RulesQuestionForm";
import { useOpposites, type Opposites } from "../../jobs/build/useOpposites";
import { useRuleMatch, type RuleMatchState } from "./useRuleMatch";

// The review of the rules, the warnings, and the endorsements of a specification (slice 18 Task 8a). It joins the match calls
// (useRuleMatch.ts) with the choices of the person (rules/review.ts). A view draws what this hook gives and calls its functions.
//
// All of it stays in React state. Nothing is stored. A new specification starts with no choice.

// The suggested questions of slice 11 Task 34, from useSpecBuild.
// - accepted: the ids of the accepted ones. added: the ones that are in the set, with their names there.
// - canAccept: false while the calls of the build run.
export type SuggestedQuestions = {
  suggestions: readonly Pick<Suggestion, "id" | "at" | "more">[];
  accepted: readonly string[];
  added: readonly Pick<AcceptedQuestion, "id" | "name">[];
  canAccept: boolean;
  accept: (id: string) => void;
  // Adds a question of the person, and accepts it.
  write: (question: WrittenQuestion, places: readonly PlaceInSpec[]) => { id: string } | NotWritten;
  // Asks Assist for the questions of the rules that need a fact. False when no call can start now.
  suggestFor: (facts: readonly MissingFact[]) => boolean;
  // The last such call failed, or the person stopped it.
  factsFailed?: boolean;
};

// set is the set of the build with the accepted suggestions.
type Options = Parameters<typeof useRuleMatch>[0] & { pictures: readonly PicturePage[]; suggested: SuggestedQuestions };

// The units that wait for their call with an accepted question.
// questions: the names in the set of the questions that the person said give the fact.
type Ask = ({ suggestionId: string } | { questions: readonly string[] }) & { unitIds: readonly string[] };
// drafts has the wordings that the person typed and did not use, by draftKey. They stay when the form goes from the page.
// questionDrafts has the questions that the person typed and did not add, by the id of the group or of the item with the form.
type State = { drafts: ReadonlyMap<string, TypedWording>; questionDrafts: ReadonlyMap<string, QuestionDraft>; sections: Options["sections"]; choices: ReviewChoices; asks: readonly Ask[]; first: ReadonlySet<string>; rankedFor: unknown; rankedWith?: unknown };

export type RulesReview = Omit<Review, "items"> & {
  match: RuleMatchState;
  // The check of the rules against the whole specification.
  opposites: Opposites;
  // In the order of the list. suggestionIds has the suggested questions with a rule in a unit of the item.
  // draft is the wording that the person typed for its endorsement and did not use.
  items: (ReviewItem & { suggestionIds: string[]; draft?: TypedWording })[];
  // The count of these wordings, also of the ones whose rule is not there now.
  drafts: number;
  // The form for a question at each group and item, and the count of the ones with typed words, also when the group or the item is not there now.
  questionDrafts: ReadonlyMap<string, QuestionDraft>;
  typedQuestions: number;
  // Undefined takes the draft away.
  setQuestionDraft: (id: string, draft: QuestionDraft | undefined) => void;
  // The set of the build with the questions of the accepted warnings, for the hand over. The set of the options never has them.
  withWarnings: WithWarnings;
  // The ids of the referrals with no authority level, for one choice for all of them.
  noLevel: string[];
  accept: (ids: readonly string[]) => void;
  buildOnly: (id: string, others: readonly string[]) => void;
  setAction: (ids: readonly string[], action: RiskAction) => void;
  leaveOut: (ids: readonly string[]) => void;
  setBack: (id: string) => void;
  setLevel: (ids: readonly string[], level: number) => void;
  setMeasuredAt: (ids: readonly string[], at: MeasuredAt) => void;
  // among has the questions to choose from (amountKey in which-amount.ts).
  setAmount: (ids: readonly string[], among: string, question: string) => void;
  // 0 is any insurer.
  setInsurer: (id: string, insurerId: number) => void;
  // The kind of answer of the question of a warning.
  setAnswer: (id: string, answer: WarningAnswer) => void;
  // The title of each endorsement of the specification, by its identifier.
  titles: ReadonlyMap<string, string>;
  // identifier is one of endorsementChoices of the item.
  setEndorsement: (id: string, identifier: string) => void;
  // The wording of an endorsement that the specification does not give. wordingFaults says why Assist cannot save one.
  setWording: (id: string, wording: TypedWording) => void;
  // Undefined takes the draft away.
  setDraft: (id: string, wording: TypedWording | undefined) => void;
  // The call for the questions of the rules that need a fact did not end, and the new call.
  factsFailed: boolean;
  askFactsAgain: () => void;
  removeWording: (id: string) => void;
  wordingFaults: (id: string, wording: TypedWording) => ReturnType<typeof typedWordingFaults>;
  // keep is the id of the item that stays, or "both".
  choosePair: (pairId: string, keep: string) => void;
  // sourceId takes out one covered rule only.
  divide: (id: string, sourceId?: string) => void;
  join: (id: string) => void;
  // Accepts the suggested question when it is not in the build yet, and then calls the units of the items again.
  addQuestion: (itemIds: string | readonly string[], suggestionId: string) => void;
  // The texts that wait for a call with a question.
  asking: ReadonlySet<string>;
  // Calls the units of the items again with a question of the build that the person says gives the fact. question is its name in the set.
  askWithBuilt: (itemIds: readonly string[], question: string) => void;
  // The same as addQuestion with a question that the person wrote. It gives the id of the question, or why the build cannot have it.
  writeQuestion: (itemIds: readonly string[], question: WrittenQuestion) => { id: string } | NotWritten;
  // The groups, and the number of choices to make (rules/decision-groups.ts).
  decisions: Decisions;
  // group is the one that the view showed. A member that changed after that keeps its question.
  chooseGroup: (group: DecisionGroup, choice: GroupChoice) => void;
};

const start = (sections: Options["sections"]): State => ({ sections, drafts: new Map(), questionDrafts: new Map(), choices: NO_CHOICES, asks: [], first: new Set(), rankedFor: undefined });

// The object of an earlier render, while the content is the same.
export function useSameContent<T>(value: T): T {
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
  const opposites = useOpposites({ send: options.send, onSessionEnded: options.onSessionEnded, sections, units, set, isReading: work !== undefined || asks.length > 0 });
  const { found } = opposites;
  const reviewWith = useCallback((made: ReviewChoices) => buildReview({ units, set, endorsements, sections, pictures, toPlain: plainText, asking, opposites: found }, made), [units, set, endorsements, sections, pictures, asking, found]);
  const review = useMemo(() => reviewWith(choices), [reviewWith, choices]);
  // Only new results change the order, and not an action of the person.
  if (state.rankedFor !== units || state.rankedWith !== found) {
    state = { ...state, first: promoted(state.first, review.items), rankedFor: units, rankedWith: found };
    setState(state);
  }
  const { first } = state;

  // The titles change only with a wording of the person, so most actions keep the same object.
  const titleList = useSameContent([...endorsements.built, ...review.items.flatMap(({ typed, endorsement }) => (typed === undefined ? [] : [endorsement!]))].map(({ identifier, title }) => [identifier, title] as const));
  const titles = useMemo(() => new Map(titleList), [titleList]);

  // reviewOf calculates the review again only when an earlier action of the same step changed the choices.
  const reviewOf = useCallback((made: ReviewChoices) => (made === choices ? review : reviewWith(made)), [choices, review, reviewWith]);
  const latest = useRef({ review, reviewOf, suggested });
  latest.current = { review, reviewOf, suggested };
  // The input of the review at the moment of the click, with the choices of the updater. An updater must not read latest: React can call it again (StrictMode does), and latest then has
  // the review with the answer, so the action finds nothing to change.
  const act = useCallback((action: ReviewAction) => {
    const { reviewOf } = latest.current;
    setState((old) => ({ ...old, choices: decide(old.choices, reviewOf(old.choices), action) }));
  }, []);

  const setDraft = useCallback((id: string, wording: TypedWording | undefined) => {
    const item = latest.current.review.items.find((one) => one.id === id);
    if (item === undefined) return;
    const key = draftKey(item);
    setState((old) => ({ ...old, drafts: new Map([...[...old.drafts].filter(([other]) => other !== key), ...(wording === undefined ? [] : [[key, wording] as const])]) }));
  }, []);

  const setQuestionDraft = useCallback((id: string, draft: QuestionDraft | undefined) => {
    setState((old) => ({ ...old, questionDrafts: new Map([...[...old.questionDrafts].filter(([other]) => other !== id), ...(draft === undefined ? [] : [[id, draft] as const])]) }));
  }, []);

  const addQuestion = useCallback((itemIds: string | readonly string[], suggestionId: string) => {
    const { review, suggested } = latest.current;
    const items = review.items.filter(({ id, can }) => can.question && (typeof itemIds === "string" ? id === itemIds : itemIds.includes(id)));
    const isAccepted = suggested.accepted.includes(suggestionId);
    if (items.length === 0 || (!isAccepted && !(suggested.canAccept && suggested.suggestions.some(({ id }) => id === suggestionId)))) return;
    setState((old) => ({ ...old, asks: [...old.asks, { suggestionId, unitIds: [...new Set(items.flatMap(({ unitIds }) => unitIds))] }] }));
    if (!isAccepted) suggested.accept(suggestionId);
  }, []);

  const askWithBuilt = useCallback((itemIds: readonly string[], question: string) => {
    const unitIds = [...new Set(latest.current.review.items.filter(({ id, can }) => can.question && itemIds.includes(id)).flatMap((item) => item.unitIds))];
    if (unitIds.length > 0) setState((old) => ({ ...old, asks: [...old.asks, { questions: [question], unitIds }] }));
  }, []);

  const writeQuestion = useCallback((itemIds: readonly string[], question: WrittenQuestion): { id: string } | NotWritten => {
    const { review, suggested } = latest.current;
    const items = review.items.filter(({ id, can }) => can.question && itemIds.includes(id));
    if (items.length === 0 || !suggested.canAccept) return { why: "refused" };
    const places = items.flatMap(({ sources }) => sources.filter(({ decides }) => decides)).map(({ unit, quote }) => (quote === null ? { start: unit.start, end: unit.end } : { start: unit.start + quote.start, end: unit.start + quote.end }));
    const result = suggested.write(question, places);
    if ("id" in result) setState((old) => ({ ...old, asks: [...old.asks, { suggestionId: result.id, unitIds: [...new Set(items.flatMap(({ unitIds }) => unitIds))] }] }));
    return result;
  }, []);

  const chooseGroup = useCallback(
    (group: DecisionGroup, choice: GroupChoice) => {
      const { review, reviewOf } = latest.current;
      if (choice !== "add-question") return setState((old) => ({ ...old, choices: decideGroup(old.choices, reviewOf(old.choices), group, choice) }));
      if (group.suggestionId !== null) addQuestion(stillSame(review, group, choice).map(({ id }) => id), group.suggestionId);
    },
    [addQuestion],
  );

  // The call needs the set that has the question, and it waits for the end of a run. A question that does not fit the set gives no call.
  const { added } = suggested;
  // The asks that went out. With an immediate reply, a call can end before the state has no such ask.
  const sent = useRef(new WeakSet<Ask>());
  useEffect(() => {
    if (asks.length === 0 || work !== undefined) return;
    const open = asks.filter((one) => !sent.current.has(one));
    for (const one of open) sent.current.add(one);
    askAgain(open.flatMap((one) => ("questions" in one ? [one] : added.filter(({ id }) => id === one.suggestionId).map(({ name }) => ({ unitIds: one.unitIds, questions: [name] })))));
    setState((old) => ({ ...old, asks: old.asks.filter((one) => !asks.includes(one)) }));
  }, [asks, work, added, askAgain]);

  const { suggestions } = suggested;
  const ordered = useMemo(() => inOrder(review.items, first).map((item) => ({ ...item, suggestionIds: item.can.question ? suggestionsFor(item, suggestions) : [] })), [review, first, suggestions]);
  const { drafts, questionDrafts } = state;
  const items = useMemo(
    () =>
      drafts.size === 0
        ? ordered
        : ordered.map((item) => {
            const draft = item.can.wording ? drafts.get(draftKey(item)) : undefined;
            return draft === undefined ? item : { ...item, draft };
          }),
    [ordered, drafts],
  );
  const decisions = useMemo(() => decisionGroups(review, (item) => suggestionsFor(item, suggestions)), [review, suggestions]);
  // After the reading, one call asks for the questions that the rules still need, the declines first. A text is in one such call only, so a
  // fact with no answer does not make a call again and again.
  const factsAsked = useRef<{ sections: unknown; unitIds: Set<string> }>({ sections, unitIds: new Set() });
  const { canAccept, suggestFor, factsFailed = false } = suggested;
  const facts = useMemo(() => {
    const lacking = review.items.filter((item) => item.kind === "rule" && item.open.includes("untested") && item.can.question && suggestionsFor(item, suggestions).length === 0);
    const isDecline = ({ rule }: ReviewItem) => rule?.result.kind === "decline";
    return [...lacking.filter(isDecline), ...lacking.filter((item) => !isDecline(item))].flatMap(({ sum, sources }) =>
      sources.flatMap(({ decides, unit, lead, untested, untestedKinds }) => (decides && ((untested !== null && untestedKinds.includes("missing-fact")) || sum !== null) ? [{ id: unit.id, text: unit.text, sectionTitle: unit.sectionTitle, lead, start: unit.start, fact: untestedKinds.includes("missing-fact") ? (untested ?? SUM_FACT) : SUM_FACT }] : [])),
    );
  }, [review, suggestions]);
  const askFacts = useCallback(
    (own: typeof facts) => {
      if (own.length > 0 && suggestFor(own.map(({ id: _id, ...fact }) => fact))) for (const { id } of own) factsAsked.current.unitIds.add(id);
    },
    [suggestFor],
  );
  useEffect(() => {
    if (factsAsked.current.sections !== sections) factsAsked.current = { sections, unitIds: new Set() };
    const { unitIds } = factsAsked.current;
    if (!canAccept || work !== undefined || asks.length > 0 || units.length === 0 || units.some(({ state: now }) => now === "waiting")) return;
    askFacts(facts.filter(({ id }) => !unitIds.has(id)));
  }, [sections, canAccept, work, asks, units, facts, askFacts]);
  const askFactsAgain = useCallback(() => askFacts(facts), [askFacts, facts]);
  const noLevel = useMemo(() => review.items.filter(({ open }) => open.includes("level")).map(({ id }) => id), [review]);
  const warnings = useSameContent(review.accepted.warnings);
  const builtSet = useSameContent(set);
  const built = useMemo(() => withWarnings(builtSet, warnings), [builtSet, warnings]);
  const actions = useMemo(
    () => ({
      accept: (ids: readonly string[]) => act({ do: "accept", ids }),
      buildOnly: (id: string, others: readonly string[]) => act({ do: "only", id, others }),
      setAction: (ids: readonly string[], action: RiskAction) => act({ do: "action", ids, action }),
      leaveOut: (ids: readonly string[]) => act({ do: "leave-out", ids }),
      setBack: (id: string) => act({ do: "set-back", id }),
      setLevel: (ids: readonly string[], level: number) => act({ do: "level", ids, level }),
      setMeasuredAt: (ids: readonly string[], at: MeasuredAt) => act({ do: "measured-at", ids, at }),
      setAmount: (ids: readonly string[], among: string, question: string) => act({ do: "amount", ids, among, question }),
      setInsurer: (id: string, insurerId: number) => act({ do: "insurer", id, insurerId }),
      setAnswer: (id: string, answer: WarningAnswer) => act({ do: "answer", id, answer }),
      setEndorsement: (id: string, identifier: string) => act({ do: "endorsement", id, identifier }),
      setWording: (id: string, wording: TypedWording) => {
        setDraft(id, undefined);
        act({ do: "wording", id, wording });
      },
      setDraft,
      removeWording: (id: string) => act({ do: "no-wording", id }),
      wordingFaults: (id: string, wording: TypedWording) => typedWordingFaults(wording, otherIdentifiers(latest.current.review, { id })),
      choosePair: (pairId: string, keep: string) => act({ do: "pair", pairId, keep }),
      divide: (id: string, sourceId?: string) => act({ do: "divide", id, ...(sourceId === undefined ? {} : { sourceId }) }),
      join: (id: string) => act({ do: "join", id }),
    }),
    [act, setDraft],
  );
  return { ...review, match, opposites, items, drafts: drafts.size, questionDrafts, typedQuestions: [...questionDrafts.values()].filter(hasWords).length, setQuestionDraft, factsFailed, askFactsAgain, noLevel, withWarnings: built, ...actions, addQuestion, asking, askWithBuilt, writeQuestion, decisions, chooseGroup, titles };
}
