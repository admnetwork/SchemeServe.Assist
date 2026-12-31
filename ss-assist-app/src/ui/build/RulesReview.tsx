import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { FetchLike } from "../../client/auth";
import { ruleTexts } from "../../domain/build/rules/review-signs";
import { actsOn } from "../../domain/build/rules/decision-groups";
import type { SpecSection } from "../../domain/build/spec-sections";
import { nearFinder, pagesOf, placesOf, type NearQuestion, type Suggestion } from "../../domain/build/spec-suggest";
import { isMultiRow } from "../../domain/question-set/control-types";
import type { QuestionSet } from "../../domain/question-set/types";
import type { Opposites } from "../../jobs/build/useOpposites";
import { useLeave } from "../../jobs/useLeave";
import type { ModelProgress } from "../../jobs/usage/model-progress";
import { LeaveBox } from "../parts/LeaveBox";
import { plainText } from "../plain-text";
import { repeatQuestion } from "./repeat-question";
import { DecisionGroupView, SelectForQuestion } from "./RulesReviewGroups";
import { besideGroups, entriesIn, groupsSeenNow, needsFact, NO_GROUPS_SEEN, openIn, shownGroups, weakerDeclines } from "./rules-review-groups";
import { GROUP_TEXT, QUESTION_TEXT } from "./rules-groups-text";
import { untestedOf, agreesWith, countsOf, decidedCount, entriesOf, filtered, groupsOf, isBroken, isJoined, isFiltered, isNotRead, KINDS, namesOf, NO_FILTERS, NOT_SEEN, PAGE_ROWS, seenNow, STATE_FILTERS, withMade, type Filters, type GroupId, type ListState, type Made, type Row, type RowKind, type StateFilter } from "./rules-review-list";
import { RULES_TEXT } from "./rules-review-text";
import { RulesReviewCalls } from "./RulesReviewCalls";
import type { QuestionPlace } from "./RulesQuestionForm";
import { type ImportedRules, type Insurer, type ItemContext, type SuggestedText } from "./RulesReviewItem";
import { NoRuleLists, RulesReviewGroup, SectionNotes } from "./RulesReviewList";
import { typeWords } from "./SpecCorrection";
import type { RulesReview as Review, SuggestedQuestions } from "./useRulesReview";

// The review of the rules, declines, warnings, and endorsements of a specification (slice 18 Task 8b). The state is outside this view (useRulesReview.ts), because the
// hand over needs it too. The groups of decisions come first (Task 8c), and then the single ones. Nothing here writes to SchemeServe. The hand over gives the rules to the bundle
// (SpecRules.tsx).

// running: a call is in progress. decisions: the items that the person decided. It is absent before the first result.
// drafts: the wordings that the person typed and did not use. questions: the questions that the person typed and did not add. Each is absent when there is none.
// bundleId: the bundle with these decisions that went to the import panel last.
export type RulesActivity = { running: boolean; decisions?: number; drafts?: number; questions?: number; bundleId?: string };
export type RulesCalls = { send: FetchLike; onCall?: (failed: boolean) => void; onSessionEnded: () => void; onActivity?: (activity: RulesActivity | undefined) => void; imported?: readonly ImportedRules[] };

type Props = {
  review: Review;
  sections: readonly SpecSection[];
  // The set with the accepted suggestions.
  set: QuestionSet;
  suggested: Omit<SuggestedQuestions, "suggestions"> & { suggestions: readonly Suggestion[] };
  // The insurers of the reference scheme.
  insurers: readonly Insurer[];
  // The build is complete, and no call of it runs.
  isReady: boolean;
  // The person chose to import with no rules.
  withoutRules?: boolean;
  calls: RulesCalls;
  progress?: ModelProgress;
};

// Two suggestions can have the same words and other answers, so then the text has the answers too.
function suggestedTexts(suggestions: readonly Suggestion[], sections: readonly SpecSection[]): SuggestedText[] {
  const titles = new Map(sections.map(({ id, title }) => [id, title]));
  return suggestions.map((one) => {
    const isSame = suggestions.some((other) => other !== one && other.text === one.text);
    return {
      id: one.id,
      text: isSame ? `${one.text} (${[typeWords(one.type), ...(one.options.length === 0 ? [] : [one.options.join(", ")])].join(": ")})` : one.text,
      rules: placesOf(one).map(({ quote, mark, sectionId, at }) => ({ section: titles.get(sectionId) ?? "", words: quote.slice(mark.start, mark.end).replace(/\s+/g, " ").trim(), at })),
    };
  });
}

const NO_TEXTS: ReadonlySet<string> = new Set();
// The texts of the rules that "Build only this rule" left out for these ones.
const outWith = (rows: readonly Row[], ids: readonly string[]): ReadonlySet<string> => {
  const own = new Set(rows.flatMap((row) => (ids.includes(row.id) ? row.outWith : [])));
  return new Set(rows.filter((row) => own.has(row.id)).flatMap(sourceIdsOf));
};
const sourceIdsOf = (row: Row | undefined) => row?.sources.map((source) => source.id) ?? [];

// The state of the check against the whole specification (jobs/build/useOpposites.ts). It blocks nothing.
export function OppositesLine({ opposites }: { opposites: Omit<Opposites, "found"> | undefined }) {
  if (opposites?.check === undefined) return null;
  const { check, missing, runAgain } = opposites;
  const text = check === "done" && missing > 0 ? RULES_TEXT.opposites.missing(missing) : RULES_TEXT.opposites[check];
  return (
    <div className="export-row">
      <span className="compare__note">{text}</span>
      {(check === "failed" || missing > 0) && check !== "running" && (
        <button type="button" className="small-button" onClick={runAgain}>
          {RULES_TEXT.opposites.again}
        </button>
      )}
    </div>
  );
}

export function RulesReview({ review, sections, set, suggested, insurers, isReady, withoutRules = false, calls, progress }: Props) {
  const id = useId();
  const { items, pairs, units, match, decisions, drafts, typedQuestions, questionDrafts, setQuestionDraft, factsFailed, askFactsAgain } = review;
  const counts = useMemo(() => countsOf(review), [review.items, review.counts]);
  const [seen, setSeen] = useState(NOT_SEEN);
  let now = seen;
  const [lists, setLists] = useState<Partial<Record<GroupId, ListState>>>({});
  // A text that disagrees with a rule moves the rule to the decisions, also when its list is closed.
  const found = review.opposites.found;
  const [foundBefore, setFoundBefore] = useState(found);
  // Its list opens, also when the person closed it.
  if (foundBefore !== found && items.some(({ open, opposite }) => open.includes("opposite") && opposite.some((one) => !foundBefore.some((old) => old.id === one.id)))) setLists(({ decisions: list, broken, ...rest }) => ({ ...rest, ...(list && { decisions: { limit: list.limit } }), ...(broken && { broken: { limit: broken.limit } }) }));
  if (seen.units !== units || foundBefore !== found) {
    now = seenNow(seen, units, items);
    setSeen(now);
    setFoundBefore(found);
  }
  // A text that waits for its call has only a count.
  const rows = useMemo(() => items.filter(({ reason }) => reason !== "waiting"), [items]);
  const entries = useMemo(() => entriesOf(rows, pairs), [rows, pairs]);
  const labels = useMemo(() => namesOf(rows), [rows]);
  // For the actions, so that they stay the same function.
  const latestRows = useRef(rows);
  useLayoutEffect(() => void (latestRows.current = rows));
  const byId = useMemo(() => new Map(rows.map((row) => [row.id, row])), [rows]);
  const [remembered, setRemembered] = useState(NO_GROUPS_SEEN);
  const running = match.work !== undefined;
  let groupsSeen = remembered;
  if (groupsSeen.decisions !== decisions || groupsSeen.isRunning !== running) {
    groupsSeen = groupsSeenNow(groupsSeen, decisions, rows, pairs, running);
    setRemembered(groupsSeen);
  }
  const groups = useMemo(() => shownGroups(decisions, groupsSeen), [decisions, groupsSeen]);
  // An item with a rule that Assist can no longer build stays in the first list.
  const single = useMemo(() => {
    const beside = new Set(besideGroups(entries, groups, groupsSeen, decisions));
    return entries.filter((entry) => beside.has(entry) || entry.items.some((row) => isBroken(row, now)));
  }, [entries, groups, groupsSeen, decisions, now]);
  // The groups that the person opened one by one.
  const [oneByOne, setOneByOne] = useState<ReadonlySet<string>>(new Set());
  const names = useMemo(() => ruleTexts(set, plainText), [set]);
  const pages = useMemo(() => new Map(set.questionPages.map(({ questionPageId, pageTitle }) => [questionPageId ?? "", pageTitle ?? questionPageId ?? ""])), [set]);

  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [kept, setKept] = useState<ReadonlySet<string>>(new Set());
  const filter = (next: Filters) => {
    // Another state or kind starts each list again, with its first part. The items stay, with their open details.
    if (next.state !== filters.state || next.kind !== filters.kind) setLists({});
    setFilters(next);
    setKept(new Set(next.state === "all" ? [] : rows.filter(({ state }) => state === next.state).map((row) => row.id)));
  };
  // The texts that the person added a question for, or read again. Their new results stay with the decisions.
  const [asked, setAsked] = useState<ReadonlySet<string>>(new Set());
  // The question of the build that the person named for each text.
  const [namedFor, setNamed] = useState<ReadonlyMap<string, string>>(new Map());
  // Only the texts whose new reading has ended with a result.
  const named = useMemo(() => {
    const ended = new Set(units.filter(({ unit, state }) => state === "done" && !review.asking.has(unit.id)).map(({ unit }) => unit.id));
    return new Map([...namedFor].filter(([unitId]) => ended.has(unitId)));
  }, [namedFor, units, review.asking]);
  const shown = useMemo(() => groupsOf(filtered(single, filters, kept), now, asked), [single, filters, kept, now, asked]);

  const root = useRef<HTMLElement>(null);
  const status = useRef<HTMLParagraphElement>(null);
  const [said, setSaid] = useState("");
  // The texts that got an action from the last choice.
  const [acted, setActed] = useState<ReadonlySet<string>>(NO_TEXTS);
  // The texts whose rule can come back with the last choice.
  const [returning, setReturning] = useState<ReadonlySet<string>>(NO_TEXTS);
  // The question that the person added last. When it does not fit the build, Assist makes no call, and the status says so.
  const [added, setAdded] = useState<SuggestedText>();
  // The texts of the last question, until Assist read them again. Their new results are new items, and the control with the focus goes.
  const askedLast = useRef<readonly string[]>();
  // The focus is on the status only because the item went away. A person who moves the focus keeps it.
  const isParked = useRef(false);
  const focusItem = (row: Row | undefined) => {
    const box = [...(root.current?.querySelectorAll<HTMLElement>("[data-rule]") ?? [])].find((one) => one.dataset.rule === row?.id);
    const name = box?.querySelector<HTMLElement>("[data-rule-name]");
    isParked.current = !name;
    (name ?? status.current)?.focus();
  };
  // Where the focus goes after the next render. An action keeps the focus on its control when the control is still there.
  const focus = useRef<{ sourceIds: readonly string[]; groupId?: string; isMove: boolean }>();
  useLayoutEffect(() => {
    const next = focus.current;
    focus.current = undefined;
    if (next === undefined || (!next.isMove && document.activeElement !== document.body)) return;
    const title = [...(root.current?.querySelectorAll<HTMLElement>("[data-group]") ?? [])].find((one) => one.dataset.group === next.groupId)?.querySelector<HTMLElement>("[data-group-title]");
    if (title) return title.focus();
    // The first source goes first, so that a rule that the person takes out does not take the focus with it.
    focusItem(next.sourceIds.map((sourceId) => items.find(({ sources }) => sources.some((source) => source.id === sourceId))).find((row) => row !== undefined));
  });
  // "Show more" changes only its group, so the review renders too.
  const [, setMoves] = useState(0);
  const run = useCallback((row: Row | undefined, words: string, action: () => void, groupId?: string) => {
    focus.current = { sourceIds: sourceIdsOf(row), groupId, isMove: false };
    setSaid(words);
    setAdded(undefined);
    setActed(NO_TEXTS);
    setReturning(NO_TEXTS);
    action();
  }, []);
  const goTo = (row: Row | undefined, groupId?: string) => {
    focus.current = { sourceIds: sourceIdsOf(row), groupId, isMove: true };
    setMoves((old) => old + 1);
  };

  const { toMake } = decisions;
  const openInEntry = useMemo(() => openIn(decisions, groups), [decisions, groups]);
  // The choices of the person, for their count. One choice for a group is one decision.
  const [made, setMade] = useState<readonly Made[]>([]);
  const make = useCallback((about: Made["about"], ids: readonly string[]) => setMade((old) => withMade(old, { about, ids })), []);
  const decided = decidedCount(made, items, pairs);
  const { notRead } = counts;
  // A failed call gives nothing that a click can lose.
  const hasResult = decided > 0 || units.some(({ state }) => state === "done" || state === "not-built");
  const hasEnded = units.some(({ state }) => state !== "waiting");
  const wasRunning = useRef(false);
  useEffect(() => {
    if (wasRunning.current && !running) setSaid(match.stopped === undefined && notRead === 0 ? RULES_TEXT.done.read : "");
    wasRunning.current = running;
  }, [running, match.stopped, notRead]);
  useEffect(() => {
    const unitIds = askedLast.current;
    if (running || unitIds === undefined) return;
    const own = items.filter((item) => item.unitIds.some((one) => unitIds.includes(one)));
    // The question can wait for the end of another reading.
    if (match.stopped === undefined && own.some(({ reason }) => reason === "waiting")) return;
    askedLast.current = undefined;
    const { activeElement } = document;
    if (activeElement === document.body || (isParked.current && activeElement === status.current)) focusItem(own.find(({ kind }) => kind !== "unit") ?? own[0]);
  }, [running, items, match.stopped]);
  const { onActivity, imported } = calls;
  useEffect(() => onActivity?.({ running, ...(hasResult ? { decisions: decided } : {}), ...(drafts > 0 ? { drafts } : {}), ...(typedQuestions > 0 ? { questions: typedQuestions } : {}) }), [onActivity, running, hasResult, decided, drafts, typedQuestions]);
  useEffect(() => () => onActivity?.(undefined), [onActivity]);

  const broken = rows.filter((row) => row.state !== "left-out" && isBroken(row, now)).length;
  const notAdded = useMemo(() => suggested.accepted.filter((one) => !suggested.added.some((item) => item.id === one)), [suggested.accepted, suggested.added]);
  const groupOf = useMemo(() => new Map(units.map(({ unit, groupId }) => [unit.id, groupId])), [units]);
  const { accept, buildOnly, setAction, leaveOut, setBack, setLevel: setLevels, setMeasuredAt, setAmount, setInsurer, setEndorsement, setWording, setDraft, removeWording, wordingFaults, choosePair, divide, join, addQuestion, askWithBuilt, writeQuestion, setAnswer, titles } = review;
  const { runAgain } = match;
  const suggestions = useMemo(() => suggestedTexts(suggested.suggestions, sections), [suggested.suggestions, sections]);
  const leaving = useLeave();
  const { ask } = leaving;
  // The question of the build that a new question can repeat. An accepted suggestion is in the build, so the person chose before.
  const near = useMemo(() => nearFinder(set), [set]);
  const nearOf = useCallback(
    (questionId: string) => {
      const own = suggested.accepted.includes(questionId) ? undefined : suggested.suggestions.find((one) => one.id === questionId);
      return own === undefined ? null : near(own);
    },
    [near, suggested.accepted, suggested.suggestions],
  );
  // Reads the texts of the rules again with the question. The focus goes to the new result of the first text.
  const readWith = useCallback(
    (own: readonly Row[], question: SuggestedText, action: () => void, groupId?: string) => {
      const unitIds = [...new Set(own.flatMap((row) => row.unitIds))];
      run(
        own[0],
        unitIds.length === 1 ? RULES_TEXT.done.question(question.text) : RULES_TEXT.done.questions(question.text, unitIds.length),
        () => {
          askedLast.current = unitIds;
          setAsked((old) => new Set([...old, ...unitIds]));
          setNamed((old) => new Map([...old].filter(([unitId]) => !unitIds.includes(unitId))));
          action();
        },
        groupId,
      );
      setAdded(question);
    },
    [run],
  );
  // The same with a question of the build. The next result can still say that it does not give the fact, and the rule then stays open.
  const readWithBuilt = useCallback(
    (own: readonly Row[], { name, text }: NearQuestion, groupId?: string) => {
      const unitIds = [...new Set(own.flatMap((row) => row.unitIds))];
      run(
        own[0],
        unitIds.length === 1 ? RULES_TEXT.done.question(text) : RULES_TEXT.done.questions(text, unitIds.length),
        () => {
          askedLast.current = unitIds;
          setAsked((old) => new Set([...old, ...unitIds]));
          setNamed((old) => new Map([...old, ...unitIds.map((unitId) => [unitId, text] as const)]));
          askWithBuilt(own.map((row) => row.id), name);
        },
        groupId,
      );
    },
    [run, askWithBuilt],
  );
  const askFirst = useCallback(
    (own: readonly Row[], found: NearQuestion | null, text: string, add: () => void, groupId?: string, onAnswer?: () => void) =>
      ask(repeatQuestion(found?.text, text, [...new Set(own.flatMap((row) => [...untestedOf(row).keys()]))]), () => {
        onAnswer?.();
        add();
      }, found === null ? undefined : () => {
        onAnswer?.();
        readWithBuilt(own, found, groupId);
      }),
    [ask, readWithBuilt],
  );
  // onAnswer: runs after an answer, and not when the person only closes the box.
  const askFor = useCallback(
    (own: readonly Row[], question: SuggestedText, action: () => void, groupId?: string, onAnswer?: () => void) => askFirst(own, nearOf(question.id), question.text, () => readWith(own, question, action, groupId), groupId, onAnswer),
    [askFirst, nearOf, readWith],
  );
  const places = useMemo(
    (): QuestionPlace[] => pagesOf(set).flatMap(({ id: page, title, questions }) => [
      { value: `page:${page}`, text: QUESTION_TEXT.page(title || page), page, table: null },
      ...questions.filter(({ type }) => isMultiRow(type)).map(({ name, text }) => ({ value: `table:${name}`, text: QUESTION_TEXT.table(text || name), page: null, table: name })),
    ]),
    [set],
  );
  // It is the same object while nothing of it changes, so an action draws only the items that it changes.
  const context = useMemo(
    (): ItemContext => ({
      accept: (ids) => {
        make("build", ids);
        accept(ids);
      },
      setAction: (ids, action) => {
        make("build", ids);
        setActed(new Set(latestRows.current.filter(({ id: rowId }) => ids.includes(rowId)).flatMap(sourceIdsOf)));
        setAction(ids, action);
      },
      buildOnly: (rowId, others) => {
        make("build", [rowId]);
        setReturning(new Set(latestRows.current.filter((row) => others.includes(row.id)).flatMap(({ sources }) => sources.flatMap((source) => (source.isCovered ? [source.id] : [])))));
        buildOnly(rowId, others);
      },
      leaveOut: (ids) => {
        make("build", ids);
        setReturning(outWith(latestRows.current, ids));
        leaveOut(ids);
      },
      setBack: (rowId) => {
        setReturning(outWith(latestRows.current, [rowId]));
        setBack(rowId);
      },
      setLevel: (ids, level) => {
        make("level", ids);
        setLevels(ids, level);
      },
      setMeasuredAt: (ids, at) => {
        make("measured-at", ids);
        setMeasuredAt(ids, at);
      },
      setAmount: (ids, among, question) => {
        make("amount", ids);
        setAmount(ids, among, question);
      },
      setInsurer: (rowId, insurerId) => {
        make("insurer", [rowId]);
        setInsurer(rowId, insurerId);
      },
      setEndorsement: (rowId, identifier) => {
        make("endorsement", [rowId]);
        setEndorsement(rowId, identifier);
      },
      setWording: (rowId, wording) => {
        make("endorsement", [rowId]);
        setWording(rowId, wording);
      },
      setDraft,
      removeWording,
      wordingFaults,
      choosePair: (pairId, keep) => {
        make("pair", [pairId]);
        choosePair(pairId, keep);
      },
      setAnswer,
      divide,
      join,
      run,
      readAgain: (row, groupId) =>
        run(row, "", () => {
          askedLast.current = row.unitIds;
          setAsked((old) => new Set([...old, ...row.unitIds]));
          runAgain(groupId);
        }),
      ask: (row, question) => askFor([row], question, () => addQuestion(row.id, question.id)),
      write: (own, question, onEnd) => {
        const text = question.question.trim();
        askFirst(own, near({ text, table: question.table, options: question.options }), text, () => {
          const result = writeQuestion(own.map((row) => row.id), question);
          if ("why" in result) return onEnd(result);
          readWith(own, { id: result.id, text, rules: [] }, () => undefined);
          onEnd(null);
        });
      },
      named,
      questionDrafts,
      setQuestionDraft,
      askFacts: factsFailed ? (row, groupId) => run(row, GROUP_TEXT.askedFactsAgain, askFactsAgain, groupId) : undefined,
      places,
      groupOf,
      names,
      pages,
      insurers,
      titles,
      suggestions,
      notAdded,
      imported,
      canAsk: isReady,
      canRead: isReady && !running,
    }),
    [make, accept, buildOnly, setAction, leaveOut, setBack, setLevels, setMeasuredAt, setAmount, setInsurer, setEndorsement, setWording, setDraft, removeWording, wordingFaults, choosePair, divide, join, run, runAgain, addQuestion, writeQuestion, askFor, askFirst, near, readWith, named, questionDrafts, setQuestionDraft, factsFailed, askFactsAgain, places, setAnswer, groupOf, names, pages, insurers, titles, suggestions, notAdded, imported, isReady, running],
  );
  const goToFirst = () => {
    const next: Filters = { ...NO_FILTERS, state: "decision" };
    filter(next);
    // This opens the lists again, also when the person closed one of them.
    setLists({});
    const group = groups.find(({ isOpen }) => isOpen);
    const entry = groupsOf(filtered(single, next, new Set()), now, asked).flatMap((one) => one.entries).find((one) => openInEntry(one) > 0);
    goTo(entry?.items.find(({ state }) => state === "decision"), group?.id);
  };
  // "No decision is open" is true only when Assist read each text.
  const openWords = toMake > 0 ? RULES_TEXT.decisions(toMake) : !hasEnded ? "" : notRead === 0 ? RULES_TEXT.noDecision : RULES_TEXT.noDecisionYet;
  const stateWords = running || units.length === 0 ? [] : [match.stopped === undefined ? "" : RULES_TEXT.stopped[match.stopped], openWords, notRead === 0 ? "" : RULES_TEXT.unfinished(notRead)];
  // A filter shows a group when it agrees with one of its rules. The group stays whole, because a choice acts on all of it.
  const agrees = agreesWith(filters, kept);
  const rowAgrees = (row: Row | undefined) => row !== undefined && agrees(row);
  const visible = groups.filter(({ members }) => members.some(({ itemIds }) => itemIds.some((itemId) => rowAgrees(byId.get(itemId)))));
  // Each entry has its actions at one place: in the lists, or in the first group that the person opened.
  const listed = new Set(shown.flatMap((group) => group.entries.flatMap((entry) => entry.items.map((row) => row.id))));
  const taken = new Set(listed);
  const placed = visible.map((group) => {
    const isOneByOne = oneByOne.has(group.id);
    const own = isOneByOne ? entriesIn(entries, group).filter((entry) => !entry.items.some((row) => taken.has(row.id))) : [];
    for (const row of own.flatMap((entry) => entry.items)) taken.add(row.id);
    return { group, own, isOneByOne };
  });
  // The group of these declines says it, while it is there.
  const weaker = weakerDeclines(groups.some(({ kind }) => kind === "one-cover") ? [] : rows);
  // A rule that a change of the questions broke has its own list.
  const lacking = rows.filter((row) => needsFact(row) && !isBroken(row, now));
  // With no suggestion, the group of these rules says so.
  const inFact = new Set(suggestions.length > 0 ? [] : groups.filter(({ kind }) => kind === "missing-fact").flatMap(({ members }) => members.map(({ id: itemId }) => itemId)));
  const lost = added !== undefined && notAdded.includes(added.id) ? RULES_TEXT.done.notAdded(added.text) : undefined;
  // Where the texts of the last choice of an action are, when this is a rule of another text.
  const joinedAt = rows.filter((row) => row.sources.some((source) => acted.has(source.id) && isJoined(row, source))).map(({ id: rowId }) => labels.get(rowId) ?? "");
  const back = rows.filter((row) => row.sources.some(({ id: sourceId, decides }) => decides && returning.has(sourceId)));
  const namesIn = (state: Row["state"]) => back.filter((row) => row.state === state).map((row) => labels.get(row.id) ?? "");
  const statusWords = [lost ?? said, RULES_TEXT.done.back(namesIn("built")), RULES_TEXT.done.backOpen(namesIn("decision")), joinedAt.length === 0 ? "" : RULES_TEXT.done.joined(joinedAt), ...stateWords].filter((text) => text !== "").join(" ");

  return (
    <section ref={root} className="export-card" aria-labelledby={id}>
      <h2 id={id} data-rules="" tabIndex={-1} className="export-card__title">
        {RULES_TEXT.title}
      </h2>
      <p className="compare__note">{RULES_TEXT.lead}</p>
      {(withoutRules ? [RULES_TEXT.withoutRules] : [RULES_TEXT.today, RULES_TEXT.enabled]).map((text) => (
        <p key={text} className="compare__note">
          {text}
        </p>
      ))}
      <p ref={status} role="status" aria-label={RULES_TEXT.statusLabel} tabIndex={-1} className="mapping-row__name">
        {statusWords}
      </p>
      <RulesReviewCalls
        review={review}
        isReady={isReady}
        progress={progress}
        onLeaveOut={(ids, count) => run(undefined, RULES_TEXT.done.texts(count), () => context.leaveOut(ids))}
        onStart={() => run(undefined, RULES_TEXT.done.start, match.start)}
        onStop={() => run(undefined, "", match.stop)}
        onGoOn={() => run(undefined, "", match.goOn)}
      />
      <OppositesLine opposites={review.opposites} />
      {units.length > 0 && (
        <>
          {broken > 0 && (
            <p className="error" role="alert">
              {RULES_TEXT.brokenCount(broken)}
            </p>
          )}
          {/* The status has the number of the decisions. These are counts of texts, and two texts can need one decision. */}
          <p className="compare__note">{RULES_TEXT.countsNote}</p>
          <dl className="import-facts rule-counts" role="group" aria-label={RULES_TEXT.counts}>
            {(
              [
                [RULES_TEXT.count.needsDecision, counts.needsDecision],
                [RULES_TEXT.count.built, counts.built],
                [RULES_TEXT.count.leftOut, counts.leftOut],
                [RULES_TEXT.count.notBuilt, counts.notBuilt],
                ...(counts.notRead === 0 ? [] : [[RULES_TEXT.count.notRead, counts.notRead] as const]),
                [RULES_TEXT.count.noRule, counts.noRule],
                [RULES_TEXT.count.total, counts.total],
              ] as const
            ).map(([term, value]) => (
              <div key={term} className="import-facts__row">
                <dt>{term}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          {insurers.length === 0 && <p className="compare__note">{RULES_TEXT.anyInsurerOnly}</p>}
        </>
      )}
      <SectionNotes review={review} labels={labels} insurers={insurers} />
      {rows.length > 0 && (
        <>
          <div className="export-row">
            <button type="button" className="small-button" disabled={toMake === 0} onClick={goToFirst}>
              {RULES_TEXT.toFirst}
            </button>
            <label>
              {`${RULES_TEXT.stateLabel} `}
              <select aria-label={RULES_TEXT.stateLabel} value={filters.state} onChange={({ target }) => filter({ ...filters, state: target.value as StateFilter })}>
                {STATE_FILTERS.map((state) => (
                  <option key={state} value={state}>{RULES_TEXT.filters[state]}</option>
                ))}
              </select>
            </label>
            <label>
              {`${RULES_TEXT.kindLabel} `}
              <select aria-label={RULES_TEXT.kindLabel} value={filters.kind} onChange={({ target }) => filter({ ...filters, kind: target.value as RowKind | "all" })}>
                <option value="all">{RULES_TEXT.allKinds}</option>
                {KINDS.map((kind) => (
                  <option key={kind} value={kind}>
                    {RULES_TEXT.groups[kind]}
                  </option>
                ))}
              </select>
            </label>
            <input type="search" className="input build-input" aria-label={RULES_TEXT.searchLabel} placeholder={RULES_TEXT.searchLabel} value={filters.search} onChange={({ target }) => filter({ ...filters, search: target.value })} />
          </div>
          {filters.state !== "all" && <p className="compare__note">{RULES_TEXT.filterNote}</p>}
          {shown.length === 0 && visible.length === 0 && (
            <div className="export-row">
              <span className="compare__note">{RULES_TEXT.noMatch}</span>
              <button type="button" className="small-button" onClick={() => run(undefined, "", () => filter(NO_FILTERS))}>
                {RULES_TEXT.clear}
              </button>
            </div>
          )}
          {placed.map(({ group, own, isOneByOne }) => (
            <DecisionGroupView
              key={group.id}
              group={group}
              entries={own}
              rows={byId}
              pairs={pairs}
              remembered={groupsSeen}
              listed={listed}
              isOneByOne={isOneByOne}
              onOneByOne={() => setOneByOne((old) => new Set(isOneByOne ? [...old].filter((one) => one !== group.id) : [...old, group.id]))}
              onChoose={(choice, words) => {
                const question = choice === "add-question" ? suggestions.find((one) => one.id === group.suggestionId) : undefined;
                const own = actsOn(group, choice);
                const action = () => {
                  if (choice !== "add-question") make(typeof choice !== "string" ? ("level" in choice ? "level" : "amount") : choice === "keep-all" ? "pair" : choice === "at-start-all" || choice === "at-today-all" ? "measured-at" : "build", own.map((member) => member.id));
                  if (choice === "refer-all" || choice === "decline-all") setActed(new Set(own.flatMap((member) => sourceIdsOf(byId.get(member.id)))));
                  review.chooseGroup(group, choice);
                };
                if (question === undefined) run(undefined, words, action, group.id);
                else askFor(own.flatMap((member) => byId.get(member.id) ?? []), question, action, group.id);
              }}
              seen={now}
              labels={labels}
              context={context}
            />
          ))}
          <SelectForQuestion
            rows={lacking.filter((row) => !inFact.has(row.id))}
            labels={labels}
            suggestions={suggestions}
            notAdded={notAdded}
            canAsk={isReady}
            askFacts={context.askFacts}
            onAsk={(own, question, onAnswer) => askFor(own, question, () => addQuestion(own.map((row) => row.id), question.id), undefined, onAnswer)}
          />
          {weaker.count > 0 && <p className="rule-question">{GROUP_TEXT.weaker(weaker.count, weaker.joined)}</p>}
          {placed.length > 0 && shown.length > 0 && <p className="compare__note">{GROUP_TEXT.notInLists}</p>}
          {shown.map((group) => (
            <RulesReviewGroup key={group.id} group={group} list={lists[group.id] ?? { limit: PAGE_ROWS }} onList={(next) => setLists((old) => ({ ...old, [group.id]: next }))} startsOpen={group.id === "broken" || group.id === "decisions" || group.entries.some(({ items }) => items.some(isNotRead)) || isFiltered(filters)} openIn={openInEntry} seen={now} labels={labels} context={context} onMore={goTo} />
          ))}
        </>
      )}
      <NoRuleLists review={review} />
      <LeaveBox leaving={leaving} isEscapeClose />
    </section>
  );
}
