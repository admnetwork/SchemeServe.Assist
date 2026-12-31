import type { QuestionSet } from "../../question-set/types";
import type { QuestionTexts, Words } from "../../rules/words";
import { oncePer } from "../once-per-source";
import { specOutline } from "../spec-rule-text";
import type { SpecSection } from "../spec-sections";
import { contentWords } from "../spec-texts";
import { isUnnamed, type ComparedItem, type ItemPair, type ItemSource } from "./compare";
import type { BuiltEndorsement } from "./endorsement-record";
import type { MatchedUnit, ProposedNumber } from "./match";
import { isDateMeasure, isForEach, isOnRow, type CheckedResult, type RuleTest } from "./result";
import { decidingKeys, withBack, type Choice, type RuleText, type ReviewChoices, type RiskAction } from "./review-choice";
import { oppositesByItem, type Opposite, type OtherRule } from "./opposite";
import type { DoubtfulNumber } from "./quote-numbers";
import { draftsOf, sameIdentifier, type Draft, type ReviewInput, type ReviewSource } from "./review-items";
import { sumInParts, type SumInParts } from "./sum-in-parts";
import { tooWideFinder } from "./too-wide";
import { wordingKey } from "./typed-wording";
import type { SpecUnit } from "./units";
import { answerFor, withWarnings, type AcceptedWarning, type WarningAnswer, type WarningQuestion } from "./warning-questions";
import { withAmounts, type ChosenAmounts, type TimedSentence } from "./which-amount";
import { asksAction, isSettled, orSum, untestedQuestion, type UntestedQuestion } from "./untested-question";
import { formulaOptions, hiddenFinder, resultWords, ruleTexts } from "./review-signs";

export type { ItemKind, NotBuiltReason, ReviewInput, ReviewSource } from "./review-items";

// The state of the review of the rules, the warnings, and the endorsements of a specification (slice 18 Task 8a). It joins the results of
// the match with the choices of the person (review-choice.ts). The module is pure, and it stores nothing.
//
// The state of an item:
// - built: the hand over has it. An item with no decision is built without an accept, because the person confirms the import after it.
// - decision: the person must decide.
// - left-out: the person left it out, or kept the other side of a pair.
// - not-built: Assist cannot build it. reason says why.
//
// The count of a unit. One unit can have more than one item, and it counts one time, with the first state in this order that one of its
// items has: decision, not-built, built, left-out. So a unit counts as built only when nothing of it is open or missing. A unit with no
// item has no rule. It counts as not built, and noRule says how many of these there are.

export type ItemState = "built" | "decision" | "left-out" | "not-built";

// Why an item blocks the hand over. Only waiting and failed can be with the state not-built.
// - changed: the result is not the one of the earlier choice, the sources of the item have different choices, or the other side of a pair is
//   not the one that the person chose. When choices do not agree, code asks and never builds.
// - pair: a pair with the item has no choice, or the side that the person kept is not there now.
// - untested: a text that no condition tests. level, levels: no authority level, or more than one.
// - record: the endorsement of a trigger has no record in the hand over.
// - amount: a limit fits two or more questions, and the text does not say which one it means (which-amount.ts).
// - measured-at: a text with an age or a period does not say up to which date it counts, such as the start of the policy.
// - place: the question of a warning has no place in the question set. warning.reason says why.
// - together: the question of a warning does not fit in the question set with that of another warning. warning.notWith names the other one.
// - number: Assist took the number of a condition from the text, because the model gave none. The person must accept it.
// - endorsement: the text of the trigger names no endorsement, so the person must choose one.
// - opposite: another text of the specification disagrees with the rule, and the person did not accept the rule with that text on the page.
// - reasons: the texts of the rule have reasons that name different levels, insurers, or amounts.
// - missing: the model gave no result that code can read.
export type OpenReason = "changed" | "pair" | "opposite" | "untested" | "number" | "endorsement" | "reasons" | "level" | "levels" | "measured-at" | "amount" | "record" | "place" | "together" | "missing" | "waiting" | "failed";

// words of a source: one text for each of its rules. A covered rule has its own ones, and the other sources have those of the item.
// chosen: the action that the person chose for this text, which gives none.
export type ShownSource = ReviewSource & { words: (Words | null)[]; chosen: RiskAction | null };

// - rule: the compared item of a result, with the level and the identifier that the hand over gets. words has one text for each rule.
// - endorsement, refused, wrong: the record, the refused row, or the result with a fault.
// - question: what the untested texts ask (untested-question.ts), also after the person answered. isDefault: built with the default of such a
//   text, because the person made no choice.
// - rowsOf: the tables whose rows the rule tests. SchemeServe works out the rule for each row, and not for the case as a whole.
// - dateQuestions: the questions whose date gives an age or a period of the rule. With no date, such a condition is never true. isInEach is false
//   when the rule also has an entry without this date, so the rule can still apply.
// - textId: the same for the items of one text with the same action, such as one item for each answer. The view shows them together. Null for
//   an item whose text gives no other one.
// - hidden: the questions that SchemeServe can hide while the rule still applies. formulas: the options that read as a formula or a date.
// - proposed: the numbers that Assist took from the text. Empty when another text of the item gives the same rule with its number.
// - doubtful: the numbers of the rule that its text does not have, each with the numbers of the text. One text with such a number is sufficient
//   for the question, because the rule of that text is then lost.
// - opposite: the texts that disagree with the rule (opposite.ts). They stay after the answer of the person. rules has the rules that such a text
//   gave. A choice about this item does not change them. isOpen is true for one with a decision of its own.
// - back: the keys of the sources that "only" (review-choice.ts) left out for a rule that is gone. They have their earlier choice again. The next
//   action of the person empties it.
// - remarks: the remarks of a text that names no endorsement. They make no question, so the view shows them beside the item.
// - endorsementChoices: the endorsements of the hand over, for a trigger whose text names none. The ones with near conditions are first.
// - can: the actions that change the item now. divide is also for an item with a covered rule. question is for "Add a question".
//   wording is for an endorsement with no record of its own. wordingFor is its name in the text, or null when the text names none.
//   amount is for a limit that fits two or more questions.
//   action is for a text that gives no action. measuredAt is for an age or a period whose text does not say the date.
// - parts: the keys of the sources of the whole item, for a part of a divided one.
// - warning: only for a warning with a condition. added has its questions, or reason says why it has none. The names of added can get a
//   number in the hand over, when two warnings have the same words.
export type ReviewItem = Omit<Draft, "isMissing" | "sources" | "near" | "wordingFor"> & {
  wordingFor: string | null;
  sources: ShownSource[];
  state: ItemState;
  open: OpenReason[];
  question: UntestedQuestion | null;
  // One limit of a text that the rule tests on each answer alone. It can be there beside another question.
  sum: SumInParts | null;
  isDefault: boolean;
  unitIds: string[];
  words: (Words | null)[];
  rowsOf: { name: string; text: string }[];
  dateQuestions: { text: string; isMandatory: boolean; isInEach: boolean }[];
  textId: string | null;
  hidden: { name: string; text: string }[];
  formulas: string[];
  proposed: ProposedNumber[];
  doubtful: DoubtfulNumber[];
  opposite: (Opposite & { rules: (OtherRule & { words: (Words | null)[]; isOpen: boolean })[] })[];
  back: string[];
  remarks: string[];
  endorsementChoices: string[];
  // No one of them has near conditions, or a word of its own in the text of the rule.
  matchesNoEndorsement: boolean;
  choice: Choice;
  isMixed: boolean;
  warning?: { answer: WarningAnswer; added: WarningQuestion[]; reason: string | null; notWith?: string[] };
  can: { accept: boolean; leaveOut: boolean; setBack: boolean; action: boolean; level: boolean; measuredAt: boolean; amount: boolean; wording: boolean; insurer: boolean; endorsement: boolean; answer: boolean; divide: boolean; join: boolean; question: boolean };
};

// chosen is the id of the item that the person kept, or "both".
export type ReviewPair = ItemPair & { id: string; chosen: string | null; isOpen: boolean };
export type ReviewCounts = { built: number; needsDecision: number; leftOut: number; notBuilt: number; noRule: number; total: number };
export type OpenItem = { itemId: string; unitIds: string[]; why: OpenReason[] };

// - items: in the order of the specification. inOrder gives the order of the list.
// - noRule: the units with no item, for the closed list.
// - open: each open decision blocks the hand over.
// - notes: the paragraphs and the items with no rule, of a section that has rules and of each section above it. An example is "These are
//   declined, unless the scheme agrees". isAboutRules is true when the words can say when the rules apply. The text is then about each rule
//   of its section, and the view shows it one time for the section. For another text, the view says only that Assist made no rule from it.
//   isMissedRow is true for a row with no result in a table that refers or declines. It is the most important text to read again.
// - accepted: the input of Task 9. ruleItems (record.ts) takes rules as they are, and withWarnings (warning-questions.ts) takes warnings.
export type Review = {
  items: ReviewItem[];
  pairs: ReviewPair[];
  units: readonly MatchedUnit[];
  noRule: MatchedUnit[];
  notes: { unitId: string; sectionId: string; sectionTitle: string; text: string; isAboutRules: boolean; isMissedRow: boolean }[];
  // The sentences outside the rules that give a period. The question for an amount shows the ones about it.
  timed: TimedSentence[];
  counts: ReviewCounts;
  open: OpenItem[];
  accepted: { rules: ComparedItem[]; endorsements: BuiltEndorsement[]; warnings: AcceptedWarning[] };
};

const unique = <T>(items: readonly T[]): T[] => [...new Set(items)];
const BUILDABLE = ["rule", "warning", "endorsement"];
const HAS_CONDITIONS = ["rule", "warning"];
// The words of a permission or an exception. A wrong answer changes only the words of a note, and it hides nothing.
const ABOUT_RULES = /\b(unless|except|exceptions?|may|can|could|agree[ds]?|agreements?|permit(s|ted)?|permission|allow(s|ed)?|discretion|override|waive[ds]?|choose|decide)\b/i;
// The words of a table that refers or declines. They mark a row for the person, and they make no rule. "Reference" is not one of them.
const REFERS = /\b(refer(s|red|rals?)?|declin(e|es|ed|ing))\b/i;
const HAS_NOTHING = /^([^\p{L}\p{N}]*|no|none|n\/a)$/iu;
// A row of such a table. When only the header of a column has these words, the row must have something in that column.
function isRefersRow({ source, sectionTitle, cells, header }: SpecUnit): boolean {
  const own = header.flatMap((name, index) => (REFERS.test(name) ? [cells[index] ?? ""] : []));
  return source === "row" && (own.length > 0 ? own.some((cell) => !HAS_NOTHING.test(cell.trim())) : REFERS.test(sectionTitle));
}
// The sections above each section, by id.
const parentsOf = oncePer((sections: readonly SpecSection[]) => {
  const outline = specOutline(sections);
  return new Map(sections.map(({ id }, index) => [id, outline.parents(index).flatMap((at) => sections[at]?.id ?? [])]));
});

// own has the choice of each deciding source. isStale is true when the person decided later about another result of the unit, so the old
// accept or leave-out no longer applies. choice has only what the sources agree on.
// joined has the ids of the texts with no action that the choice of the person put at a rule of another text. Their questions have an answer.
type Chosen = Draft & { joined: ReadonlySet<string>; own: { source: ReviewSource; choice: Choice; isStale: boolean }[]; choice: Choice; isMixed: boolean };

// The choices whose result is not there now, by unit. A unit that waits for a call can still get its results back.
function lostChoices({ units, asking }: ReviewInput, drafts: readonly Draft[], choices: ReviewChoices) {
  const present = new Set(drafts.flatMap(({ sources }) => sources.map(({ key }) => key)));
  const waiting = new Set(units.filter(({ unit, state }) => state === "waiting" || asking?.has(unit.id)).map(({ unit }) => unit.id));
  const lost = [...choices.items].filter(([key, { unitId }]) => !present.has(key) && !waiting.has(unitId)).map(([, entry]) => entry);
  // The ones whose result was there without this source, so this source can be a new result for them.
  return ({ key, unitId }: ReviewSource) => lost.filter((entry) => entry.unitId === unitId && !entry.beside.includes(key));
}

function withChoice(draft: Draft, choices: ReviewChoices, lostFor: ReturnType<typeof lostChoices>): Chosen {
  const own = draft.sources.filter(({ decides }) => decides).map((source): Chosen["own"][number] => {
    const { at, choice: saved } = choices.items.get(source.key) ?? { at: 0, choice: {} };
    // A question for an amount can be out of the build now.
    const { amounts: _saved, ...rest } = saved;
    const choice: Choice = Object.keys(source.chosenAmounts).length > 0 ? { ...rest, amounts: source.chosenAmounts } : rest;
    // Two results that the person left out agree.
    const isStale = at > 0 && lostFor(source).some((newer) => newer.at > at && !(choice.isLeftOut && newer.choice.isLeftOut));
    const { isAccepted: _accepted, isLeftOut: _leftOut, ...undecided } = choice;
    return { source, choice: isStale ? undecided : choice, isStale };
  });
  const all = own.map(({ choice }) => choice);
  const answers = unique(all.flatMap(({ answer }) => answer ?? []));
  const answered = own.filter(({ choice, isStale }) => choice.action !== undefined && choice.isAccepted && !isStale);
  const others = own.filter((one) => !answered.includes(one)).map(({ choice }) => choice);
  const isJoined = answered.length > 0 && others.length > 0 && others.every((one) => !one.isLeftOut);
  const deciding = isJoined ? others : all;
  const isMixed = unique(deciding.map(({ isAccepted, isLeftOut }) => JSON.stringify([isAccepted, isLeftOut]))).length > 1 || answers.length > 1;
  const { isAccepted, isLeftOut } = deciding[0]!;
  const { level, insurerId, endorsement } = all[0]!;
  const agreed: Choice = {
    ...(isMixed ? {} : { isAccepted, isLeftOut }),
    ...(all.every((one) => one.level === level) ? { level } : {}),
    ...(all.every((one) => one.endorsement === endorsement) ? { endorsement } : {}),
    ...(answers.length === 1 ? { answer: answers[0] } : {}),
    // The compare joins only the sources with the same insurer.
    insurerId,
    isGroupLevel: all.every((one) => one.isGroupLevel) || undefined,
    action: all.find((one) => one.action !== undefined)?.action,
    ...(unique(all.map(({ amounts }) => JSON.stringify(amounts))).length === 1 ? { amounts: all[0]!.amounts } : {}),
    ...(all.every((one) => one.measuredAt === all[0]!.measuredAt) ? { measuredAt: all[0]!.measuredAt } : {}),
    isAlone: all.some((one) => one.isAlone) || undefined,
    isInPair: all.some((one) => one.isInPair) || undefined,
  };
  return { ...draft, own, joined: new Set(isJoined ? answered.map(({ source }) => source.id) : []), isMixed, choice: Object.fromEntries(Object.entries(agreed).filter(([, value]) => value !== undefined)) };
}

// The pairs with their choice, and what they do to each item.
function pairsOf(pairs: readonly ItemPair[], byId: ReadonlyMap<string, Chosen>, choices: ReviewChoices) {
  const sides = new Map([...byId.values()].filter(({ kind }) => HAS_CONDITIONS.includes(kind)).map((item) => [item.id, [item.rule!.insurerId, ...decidingKeys(item).sort()]]));
  const all = pairs.map((pair) => {
    const id = JSON.stringify([pair.kind, ...pair.itemIds.map((itemId) => sides.get(itemId))]);
    const entry = choices.pairs.get(id);
    if (entry === undefined || entry.keep === "both") return { ...pair, id, chosen: entry === undefined ? null : "both" };
    // A later decision about a part of the other side ends the choice. So does a later decision about another result of one of the units.
    const isWhole = decidingKeys(byId.get(pair.itemIds[1 - entry.keep]!)!).every((key) => entry.lost.includes(key));
    const isStale = pair.itemIds.some((itemId) => byId.get(itemId)!.own.some((one) => one.isStale));
    return { ...pair, id, chosen: isWhole && !isStale ? pair.itemIds[entry.keep] : null };
  });
  // The sources that lost a pair whose choice does not apply now, for example because the other side changed.
  const applied = new Set(all.filter(({ chosen }) => chosen !== null).map(({ id }) => id));
  const lostBefore = new Set([...choices.pairs].flatMap(([id, { lost }]) => (applied.has(id) ? [] : lost)));
  const byItem = new Map<string, typeof all>();
  for (const pair of all) for (const id of pair.itemIds) {
    const own = byItem.get(id);
    if (own === undefined) byItem.set(id, [pair]);
    else own.push(pair);
  }
  const isDirectlyOut = (id: string) => byId.get(id)!.choice.isLeftOut === true;
  // The other side of each pair where the person did not keep this item.
  const lostTo = new Map([...byItem].map(([id, own]) => [id, own.flatMap(({ chosen }) => (chosen !== null && chosen !== "both" && chosen !== id ? [chosen] : []))]));
  // A side that the person kept, and that is not there now, leaves out nothing. Else both rules could go away with no question.
  const isLost = (id: string) => (lostTo.get(id) ?? []).length > 0;
  const canBeOut = (id: string) => isDirectlyOut(id) || isLost(id);
  const isOut = (id: string) => isDirectlyOut(id) || (lostTo.get(id) ?? []).some((other) => !canBeOut(other));
  const isOpen = ({ itemIds, chosen }: (typeof all)[number]) => {
    if (chosen === null) return !itemIds.some(isOut);
    return chosen !== "both" && canBeOut(chosen) && !itemIds.some((id) => id !== chosen && isOut(id));
  };
  const list = all.map((pair): ReviewPair => ({ ...pair, isOpen: isOpen(pair) }));
  // For an open pair with a choice, only the side that the person did not keep has a question.
  const withQuestion = new Set(list.filter((pair) => pair.isOpen).flatMap(({ itemIds, chosen }) => itemIds.filter((id) => id !== chosen)));
  return { list, isOut, lostBefore, hasOpen: (id: string) => withQuestion.has(id), hasChoice: (id: string) => (byItem.get(id) ?? []).some(({ chosen }) => chosen !== null) };
}

function dateQuestionsOf({ rules }: CheckedResult, set: QuestionSet, names: QuestionTexts): ReviewItem["dateQuestions"] {
  const nameOf = ({ question, column }: RuleTest) => (column === null ? question : `${question}_${column}`);
  const dates = new Map(rules.flat().filter(({ measure }) => isDateMeasure(measure)).map((test) => [nameOf(test), test]));
  return [...dates].map(([name, { question, column }]) => {
    const own = set.questionPages.flatMap(({ questions }) => questions).find(({ formName }) => formName === question);
    const asked = column === null ? own : own?.columns.find(({ formName }) => formName === column);
    return { text: names.get(name) ?? name, isMandatory: asked?.required === true, isInEach: rules.every((tests) => tests.some((test) => isDateMeasure(test.measure) && nameOf(test) === name)) };
  });
}

// The words that can tell one endorsement from another one.
const ANY_ENDORSEMENT = new Set(["clause", "condition", "cover", "endorsement", "insurance", "policy", "text", "wording"]);
const ownWords = (text: string) => new Set([...contentWords(text)].filter((word) => !ANY_ENDORSEMENT.has(word)));

type Question = NonNullable<ReviewItem["warning"]>;
// The questions of each warning for a set. The review runs again after each action of the person, and only the set changes them.
const questionsBySet = new WeakMap<QuestionSet, Map<string, Question>>();

// The question of one warning by itself, so that the state of an item does not depend on the other warnings.
function questionOf(set: QuestionSet, id: string, result: CheckedResult, answer: WarningAnswer = answerFor(result.reason ?? "")): Question {
  const known = questionsBySet.get(set) ?? new Map<string, Question>();
  questionsBySet.set(set, known);
  const key = JSON.stringify([id, result, answer]);
  const held = known.get(key);
  if (held !== undefined) return held;
  const { added, notAdded } = withWarnings(set, [{ id, result, answer }]);
  const question = { answer, added, reason: notAdded[0]?.reason ?? null };
  known.set(key, question);
  return question;
}

// The built warnings that do not fit together, each with the words of the others. A warning that fits with each single other one, but not with
// all of them, has no other one to name.
const conflictsBySet = new WeakMap<QuestionSet, { key: string; found: ReadonlyMap<string, string[]> }>();
function warningConflicts(set: QuestionSet, warnings: readonly AcceptedWarning[]): ReadonlyMap<string, string[]> {
  const key = JSON.stringify(warnings);
  const held = conflictsBySet.get(set);
  if (held?.key === key) return held.found;
  const found = new Map<string, string[]>();
  const add = (id: string, others: string[]) => void found.set(id, [...(found.get(id) ?? []), ...others]);
  const wordsOf = ({ result }: AcceptedWarning) => result.reason ?? "";
  for (const { id } of withWarnings(set, warnings).notAdded) {
    const own = warnings.find((one) => one.id === id)!;
    const others = warnings.filter((one) => one.id !== id && withWarnings(set, [one, own]).notAdded.length > 0);
    add(id, others.map(wordsOf));
    for (const other of others) add(other.id, [wordsOf(own)]);
  }
  conflictsBySet.set(set, { key, found });
  return found;
}

const warningsOf = (items: readonly ReviewItem[]): AcceptedWarning[] => items.flatMap(({ id, state, rule, warning }) => (state !== "built" || warning === undefined ? [] : [{ id, result: rule!.result, answer: warning.answer }]));

// The keys of the rules that "only" left out for a rule that is gone. That rule stays while it is in the build or open, and the person accepted it or
// must decide about it again. A text that waits for a call, or whose call failed, can still give it.
function goneOf({ items }: Pick<Review, "items">, choices: ReviewChoices): string[] {
  const isText = ({ unitId, quote }: ReviewSource, text: RuleText) => unitId === text.unitId && (quote === null || text.quote === null || (quote.start < text.quote.end && text.quote.start < quote.end));
  const isThere = (text: RuleText) =>
    items.some(({ state, open, unitIds, choice, sources }) => {
      if (unitIds.includes(text.unitId) && open.some((why) => why === "waiting" || why === "failed" || why === "missing")) return true;
      return (state === "built" || state === "decision") && (choice.isAccepted === true || open.includes("changed")) && sources.some((source) => source.decides && isText(source, text));
    });
  return [...choices.items].flatMap(([key, { outBy }]) => (outBy === undefined || outBy.for.some(isThere) ? [] : [key]));
}

export function buildReview(input: ReviewInput, choices: ReviewChoices): Review {
  let [review, now, back] = [reviewOf(input, choices), choices, [] as string[]];
  // A rule that comes back can change the other ones, for example when it covers one of them. Each pass takes away an outBy, so this ends.
  for (let gone = goneOf(review, now); gone.length > 0; gone = goneOf(review, now)) {
    now = withBack(now, gone);
    back = [...back, ...gone];
    review = reviewOf(input, now);
  }
  return back.length === 0 ? review : { ...review, items: review.items.map((item) => ({ ...item, back: item.sources.flatMap(({ key }) => (back.includes(key) ? [key] : [])) })) };
}

function reviewOf(input: ReviewInput, choices: ReviewChoices): Review {
  const { units, set, toPlain } = input;
  const { drafts, pairs: found, timed } = draftsOf(input, choices);
  const lostFor = lostChoices(input, drafts, choices);
  const chosen = drafts.map((draft) => withChoice(draft, choices, lostFor));
  const byId = new Map(chosen.map((item) => [item.id, item]));
  const pairs = pairsOf(found, byId, choices);
  const names = ruleTexts(set, toPlain);
  const isWide = tooWideFinder(set);
  const hiddenIn = hiddenFinder(set, names);

  // The match never takes away a result with no new one for it, so a lost choice always has a new result to ask about.
  const isNew = (source: ReviewSource) => lostFor(source).length > 0;

  const needsLevel = ({ kind, rule }: Pick<Chosen, "kind" | "rule">) => kind === "rule" && rule!.result.rules.length > 0 && rule!.result.kind === "refer" && rule!.levels.length !== 1;
  // True when the choices do not agree. It looks at each source, so the order of the sources has no effect.
  function hasChanged(one: Chosen): boolean {
    const { own, isMixed, rule } = one;
    // The specification now gives one level, and the person chose another one.
    const hasOtherLevel = !needsLevel(one) && own.some(({ choice: { level } }) => level !== undefined && level !== rule?.levels[0]);
    return isMixed || hasOtherLevel || own.some(({ source, choice, isStale }) => isStale || (!choice.isAccepted && !choice.isLeftOut && (pairs.lostBefore.has(source.key) || (!choice.isInPair && isNew(source)))));
  }

  // False when the item now covers a rule with a text that was not there at the time of the choice.
  const hasSeen = ({ own, sources }: Chosen) => sources.every(({ isCovered, untested }) => !isCovered || untested === null || own.every(({ source }) => choices.items.get(source.key)?.seen.includes(untested)));
  const textOf = ({ kind, rule, sources: [first] }: Chosen) => (kind === "rule" && first!.quote !== null ? JSON.stringify([first!.unitId, first!.quote.start, first!.quote.end, rule!.result.kind, rule!.result.endorsement]) : null);
  const inText = new Map<string, number>();
  for (const id of chosen.flatMap((one) => textOf(one) ?? [])) inText.set(id, (inText.get(id) ?? 0) + 1);

  const isOut = ({ id, choice }: Chosen) => choice.isLeftOut === true || pairs.isOut(id);
  const oppositesOf = oppositesByItem(chosen, input.opposites ?? [], found, isOut);
  const recordFor = (identifier: string | null) => chosen.find((item) => item.kind === "endorsement" && !isOut(item) && [item.endorsement!.identifier, item.wordingFor ?? ""].some((name) => name !== "" && sameIdentifier(name, identifier ?? "")))?.endorsement;
  // An endorsement with a text in the specification needs no other wording, also when the person left it out.
  const hasText = (name: string) => chosen.some(({ kind, endorsement }) => kind === "endorsement" && wordingKey(endorsement!.identifier) === wordingKey(name));

  const identifiers = unique(chosen.flatMap((item) => (item.kind === "endorsement" && !isOut(item) ? [item.endorsement!.identifier] : [])));

  // The words of each endorsement in the hand over. The quoted words count, because another sentence of the text can name another endorsement.
  let words: [string, ReadonlySet<string>][] | undefined;
  const wordsOf = () => (words ??= chosen.flatMap((item) => (item.kind === "endorsement" && !isOut(item) ? [[item.endorsement!.identifier, ownWords(`${item.endorsement!.identifier} ${item.endorsement!.title}`)]] : [])));
  const isNamedIn = ({ sources }: Chosen, near: readonly string[]) => {
    const texts = sources.filter(({ decides }) => decides).map(({ quote, unit }) => ownWords(quote === null ? unit.text : unit.text.slice(quote.start, quote.end)));
    return wordsOf().some(([identifier, own]) => near.some((name) => sameIdentifier(name, identifier)) || texts.some((text) => [...own].some((word) => text.has(word))));
  };

  // The model can give one result for each answer, with the same words. The text for the look at the sum then has the words of all of them.
  const unitOf = new Map(units.map((one) => [one.unit.id, one]));
  // The questions that the person chose for the amounts of a text. The rules of the match have the ones of the model.
  const amountsIn = (unitId: string): ChosenAmounts => Object.assign({}, ...drafts.flatMap(({ sources }) => sources.flatMap((source) => (source.unitId === unitId ? [source.chosenAmounts] : []))));
  const sumOf = ({ unitId, quote, result }: ItemSource): SumInParts | null => {
    const { unit, results } = unitOf.get(unitId)!;
    const near = results.filter((one) => one.quote.start < quote.end && quote.start < one.quote.end);
    const [start, end] = [Math.min(quote.start, ...near.map((one) => one.quote.start)), Math.max(quote.end, ...near.map((one) => one.quote.end))];
    return sumInParts(result, { text: unit.text.slice(start, end), untested: result.untested, beside: withAmounts(near.flatMap((one) => one.result.rules), amountsIn(unitId)) }, (name) => names.get(name) ?? name);
  };

  const alone = chosen.map((one): ReviewItem => {
    const { isMissing, own, near, joined, wordingFor: ofItem, ...item } = one;
    const { id, kind, reason, choice, rule, sources, wrong, parts } = item;
    const [isRule, needsRules, hasRules] = [kind === "rule", HAS_CONDITIONS.includes(kind), (rule?.result.rules.length ?? 0) > 0];
    const warning = kind === "warning" && hasRules ? questionOf(set, id, rule!.result, choice.answer) : undefined;
    const isBuildable = BUILDABLE.includes(kind) && (warning?.reason ?? null) === null;
    // The compare already put in the endorsement that the person chose.
    const canEndorse = isRule && rule!.sources.every((source) => source.isNamedByPerson || isUnnamed(source.result));
    const endorsement = rule?.result.endorsement ?? null;
    const endorsementChoices = canEndorse ? unique([...near.flatMap((name) => identifiers.find((other) => sameIdentifier(name, other)) ?? []), ...identifiers]) : [];
    const record = rule?.result.kind === "endorsement-trigger" ? recordFor(endorsement) : undefined;
    const isTrigger = rule?.result.kind === "endorsement-trigger" && isRule;
    const wordingFor = ofItem ?? (isTrigger ? endorsement : null);
    const canWrite = isTrigger ? record === undefined && !hasText(endorsement ?? "") : ofItem !== undefined;
    const deciding = sources.filter(({ decides }) => decides);
    const proposed = deciding.every((source) => source.proposed !== null) ? deciding.flatMap((source) => source.proposed ?? []) : [];
    const doubtful = deciding.flatMap((source) => (joined.has(source.id) ? [] : source.doubtful));
    const canLevel = needsLevel(one);
    const isChanged = hasChanged(one);
    // The compare already put in the date that the person chose.
    const lacksDate = isRule && [...rule!.sources, ...rule!.covers].some(({ result }) => result.rules.flat().some(({ measuredAt }) => measuredAt === "not-said"));
    const lacksAmount = isRule && sources.some(({ amounts, chosenAmounts }) => amounts.some(({ id: limit }) => chosenAmounts[limit] === undefined));
    const untested = sources.some((source) => source.decides && source.untested !== null);
    const asked = isBuildable ? untestedQuestion(sources.filter((source) => !joined.has(source.id)), { kind: needsRules ? rule!.result.kind : null, hasRules: hasRules || !needsRules, isWide: isRule && untested && isWide(rule!.result), isAlways: isRule && isForEach(rule!.result) }) : null;
    // Also for the text of a narrower rule inside this one. The clear one comes first.
    const sums = needsRules && isBuildable && hasRules ? [...rule!.sources, ...rule!.covers].flatMap((source) => sumOf(source) ?? []) : [];
    const sum = sums.find(({ isClear }) => isClear) ?? sums[0] ?? null;
    const question = orSum(asked, sum);
    // An accept does not say if the text stops the cover or the case.
    const asksCover = isRule && hasRules && deciding.filter((source) => !joined.has(source.id)).some((source) => source.isOneCover);
    // An accept answers only the texts that were on the page.
    const opposite = oppositesOf.get(id) ?? [];
    const hasNewOpposite = opposite.some((other) => own.some(({ source }) => !choices.items.get(source.key)?.seen.includes(other.id)));
    const isDone = isOut(one) || (isMissing && choice.isAccepted === true);
    const open = isDone
      ? []
      : ([
          [isChanged, "changed"],
          [pairs.hasOpen(id), "pair"],
          [opposite.length > 0 && (hasNewOpposite || !choice.isAccepted), "opposite"],
          // With no condition there is no rule, so an accept cannot settle it.
          [!isSettled(question) && !(choice.isAccepted && (hasRules || !needsRules) && hasSeen(one) && !(asksCover && choice.action === undefined)), "untested"],
          [canLevel && choice.level === undefined, rule?.levels.length === 0 ? "level" : "levels"],
          [lacksDate, "measured-at"],
          [lacksAmount, "amount"],
          [proposed.length + doubtful.length > 0 && !choice.isAccepted, "number"],
          [canEndorse && endorsement === null, "endorsement"],
          [rule?.hasOtherNames === true && !choice.isAccepted, "reasons"],
          [rule?.result.kind === "endorsement-trigger" && endorsement !== null && record === undefined, "record"],
          [warning !== undefined && !isBuildable, "place"],
          [isMissing, "missing"],
          [reason === "waiting" || reason === "failed", reason],
        ] as [boolean, OpenReason][]).flatMap(([is, why]) => (is ? [why] : []));
    const state: ItemState = isDone ? "left-out" : open.some((why) => why !== "waiting" && why !== "failed") ? "decision" : isBuildable ? "built" : "not-built";
    const result = rule === undefined ? undefined : { ...rule.result, authorityLevel: canLevel ? (choice.level ?? null) : rule.result.authorityLevel, endorsement: record?.identifier ?? endorsement };
    // A set back with "changed" keeps the choices that do not agree, so there it only opens the pairs and clears the insurer.
    const hasOwn = (...names: (keyof Choice)[]) => own.some(({ choice: one }) => names.some((name) => one[name] !== undefined));
    const setBack = pairs.hasChoice(id) || hasOwn("insurerId", "endorsement", "action", "measuredAt", "amounts") || (!open.includes("changed") && hasOwn("isAccepted", "isLeftOut", "level", "answer"));
    const words = needsRules ? resultWords({ ...rule!, result: result! }, set, names) : [];
    const coverOf = (source: ReviewSource) => (source.isCovered ? rule!.covers.find((cover) => cover.id === source.id) : undefined);
    const shown = sources.map((source): ShownSource => {
      const cover = coverOf(source);
      const chosen = own.find((other) => other.source.id === source.id)?.choice.action ?? null;
      return { ...source, chosen, words: cover === undefined ? words : resultWords({ ...cover, insurerId: rule!.insurerId }, set, names) };
    });
    return {
      ...item,
      wordingFor,
      ...(warning === undefined ? {} : { warning }),
      ...(result === undefined ? {} : { rule: { ...rule!, result } }),
      state,
      open,
      question,
      sum,
      isDefault: question === "default" && state === "built" && !choice.isAccepted,
      unitIds: unique(sources.map(({ unitId }) => unitId)),
      words,
      sources: shown,
      rowsOf: isRule ? unique(rule!.result.rules.flat().filter(isOnRow).map(({ question: table }) => table)).map((name) => ({ name, text: names.get(name) ?? name })) : [],
      dateQuestions: isRule ? dateQuestionsOf(rule!.result, set, names) : [],
      textId: (inText.get(textOf(one) ?? "") ?? 0) > 1 ? textOf(one) : null,
      hidden: needsRules ? hiddenIn(rule!.result) : [],
      formulas: needsRules ? formulaOptions(rule!.result) : [],
      proposed,
      doubtful,
      opposite: opposite.map(({ ruleIds: _ruleIds, ...other }) => ({ ...other, rules: [] })),
      back: [],
      remarks: unique(sources.flatMap(({ isUnnamed: isNone, untested: text, untestedKinds: kinds }) => (isNone && text !== null && kinds.length > 0 && kinds.every((one) => one === "remark") ? [text] : []))),
      endorsementChoices,
      matchesNoEndorsement: endorsementChoices.length > 0 && !isNamedIn(one, near),
      can: {
        accept: (needsRules && isBuildable ? hasRules : kind === "endorsement" || isMissing || (isChanged && reason !== "waiting")) && !(pairs.isOut(id) && !choice.isLeftOut),
        leaveOut: reason !== "waiting" && !isDone,
        setBack,
        action: (asksAction(question) || asksCover) && hasRules && !(pairs.isOut(id) && !choice.isLeftOut),
        level: canLevel,
        measuredAt: isRule && sources.some(({ asksDate }) => asksDate),
        amount: isRule && sources.some(({ amounts }) => amounts.length > 0),
        wording: canWrite,
        insurer: isRule,
        endorsement: canEndorse,
        answer: warning !== undefined && isBuildable,
        divide: isRule && (own.length > 1 || sources.some(({ isCovered }) => isCovered)),
        join: parts.length > 0 || (isRule && choice.isAlone === true && sources.length === 1),
        question: (needsRules && isBuildable && (untested || sum !== null) && question !== "always") || (wrong?.faults.some((fault) => fault.kind === "question") ?? false),
      },
    };
  });

  const conflicts = warningConflicts(set, warningsOf(alone));
  const aloneById = new Map(alone.map((item) => [item.id, item]));
  const rulesOf = (id: string, index: number) => oppositesOf.get(id)![index]!.ruleIds.flatMap(({ id: ruleId, isWider }) => {
    const { state, words } = aloneById.get(ruleId)!;
    return state === "built" || state === "decision" ? [{ id: ruleId, isWider, words, isOpen: state === "decision" }] : [];
  });
  const items = alone.map((one): ReviewItem => {
    const item = one.opposite.length === 0 ? one : { ...one, opposite: one.opposite.map((other, index) => ({ ...other, rules: rulesOf(one.id, index) })) };
    const notWith = conflicts.get(item.id);
    return notWith === undefined ? item : { ...item, state: "decision", open: ["together"], warning: { ...item.warning!, notWith: unique(notWith) }, can: { ...item.can, accept: false } };
  });

  const statesBy = new Map<string, ItemState[]>();
  for (const { unitIds, state } of items) for (const id of unitIds) statesBy.set(id, [...(statesBy.get(id) ?? []), state]);
  const stateOf = (id: string): ItemState => (["decision", "not-built", "built", "left-out"] as const).find((state) => statesBy.get(id)?.includes(state)) ?? "not-built";
  const count = (state: ItemState) => units.filter(({ unit }) => stateOf(unit.id) === state).length;
  const noRule = units.filter(({ unit }) => !statesBy.has(unit.id));
  // The sections with a result, a rule, or a record.
  const withRule = new Set(items.flatMap(({ kind, sources }) => (kind === "unit" ? [] : sources.map(({ unit }) => unit.sectionId))));
  const parents = parentsOf(input.sections);
  const withNotes = new Set([...withRule].flatMap((id) => [id, ...(parents.get(id) ?? [])]));
  const isNote = (unit: SpecUnit) => unit.source !== "row" && withNotes.has(unit.sectionId) && !/^#{1,6}\s.*$/.test(unit.text.trim());
  const notes = units.flatMap(({ unit, state, results }) => {
    const isMissedRow = isRefersRow(unit);
    if (state !== "done" || results.length > 0 || !(isMissedRow || isNote(unit))) return [];
    return [{ unitId: unit.id, sectionId: unit.sectionId, sectionTitle: unit.sectionTitle, text: unit.text, isAboutRules: !isMissedRow && ABOUT_RULES.test(unit.text), isMissedRow }];
  });
  const built = items.filter(({ state }) => state === "built");
  return {
    items,
    pairs: pairs.list,
    units,
    noRule,
    notes,
    timed,
    counts: { built: count("built"), needsDecision: count("decision"), leftOut: count("left-out"), notBuilt: count("not-built"), noRule: noRule.length, total: units.length },
    open: items.filter(({ open }) => open.length > 0).map(({ id, unitIds, open }) => ({ itemId: id, unitIds, why: open })),
    accepted: {
      rules: built.flatMap(({ kind, rule }) => (kind === "rule" ? [rule!] : [])),
      endorsements: built.flatMap(({ endorsement }) => endorsement ?? []),
      warnings: warningsOf(items),
    },
  };
}

// The keys of the sources that go first in the list. Call it when the match or the set changes, and not after an action of the person. So
// an item keeps its place while the person works.
export function promoted(first: ReadonlySet<string>, items: readonly ReviewItem[]): ReadonlySet<string> {
  return new Set([...first, ...items.filter(({ state }) => state === "decision").flatMap(decidingKeys)]);
}

// The items that needed a decision come first, and each part is in the order of the specification.
export function inOrder(items: readonly ReviewItem[], first: ReadonlySet<string>): ReviewItem[] {
  const isFirst = (item: ReviewItem) => decidingKeys(item).some((key) => first.has(key));
  return [...items.filter(isFirst), ...items.filter((item) => !isFirst(item))];
}
