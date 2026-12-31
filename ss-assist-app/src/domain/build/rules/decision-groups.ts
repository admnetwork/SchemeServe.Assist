import { coveredTexts, decide, decidingKeys, type ReviewAction, type ReviewChoices, type RiskAction } from "./review-choice";
import type { MeasuredAt } from "../../rules/date-limit";
import { wordsText } from "../../rules/words";
import type { OpenReason, Review, ReviewItem, ReviewPair } from "./review";
import { sameIdentifier } from "./review-items";
import type { ResultKind, UntestedKind } from "./result";
import { wordingKey } from "./typed-wording";
import { amountsOf, saidAbout, type AmountQuestion, type TimedSentence } from "./which-amount";
import type { UntestedQuestion } from "./untested-question";

// The groups of the decisions of the review (slice 18). Many items ask the same kind of question, so one choice can answer them together.
// A group has no state. Each choice becomes the choice of each item, so the person can open the group and change one item.
//
// Code never sorts by the words of a text. The kind of a group comes from the kinds of the model (untested-question.ts), from a suggested
// question, or from the compare.

// - missing-question: the rules that need one suggested question. missing-fact: the ones that no suggestion is for.
// - no-action: the texts that do not say to refer or to decline.
// - one-cover: the declines that can be about one cover. SchemeServe can stop only the case.
// - limits: a pair where a closed range is inside the wider rule. level: the referrals with no authority level.
// - measured-at: the rules on an age or a period whose text does not say up to which date it counts.
// - amount: the rules whose limit fits the same two or more questions. There is one group for each list of questions. A rule with a period in its text asks alone.
// - no-wording: the rules that add an endorsement whose wording the specification does not give.
// - The others: see untested-question.ts. The groups "default" and "remark-referral" are never open.
export type GroupKind = Exclude<UntestedQuestion, "other" | "too-wide" | "always" | "sum"> | "missing-fact" | "limits" | "level" | "measured-at" | "amount" | "no-wording";
// add-question is not for decideGroup, because it needs the build. The hook has it.
export type GroupAnswer = "build-all" | "refer-all" | "decline-all" | "leave-out-all" | "keep-all" | "add-question" | "set-level" | "at-start-all" | "at-today-all" | "set-question";
export type GroupChoice = Exclude<GroupAnswer, "set-level" | "set-question"> | { level: number } | { question: string };

// - id: the id of the item, or of the pair. itemIds has one item, or the two of the pair.
// - key: the results that the person saw. A choice for the group applies to a member only while they are the same.
// - isOut: the rule is left out, or one side of the pair is.
// - hasOwnLevel: the person set the level for this item, and not for the group.
// - action: the choice of the person for a text that gives none.
// - measuredAt: the choice of the person for the date of an age or a period.
// - amount: the form name of the question that the person chose for the limit.
// - testsAll: one choice of an action for the group can build this text. Without a condition for each part of the text, the rule applies to too
//   many cases, so the person decides about it alone.
// - untested: the texts that no condition tests, with their kinds, so that the person knows what a rule does not do.
export type GroupMember = { id: string; itemIds: string[]; key: string; isOpen: boolean; isOut: boolean; hasOwnLevel: boolean; action?: RiskAction; measuredAt?: MeasuredAt; amount?: string; testsAll: boolean; untested: { unitId: string; text: string; kinds: UntestedKind[] }[] };
// questions has the questions to choose from, said has sentences of the specification that give a period for such an amount, and saidCount
// counts all of them. Only the kind "amount" has these. said is only for the person to read.
// choices has what one choice can do. The person can always decide about one member with the actions of the review.
export type DecisionGroup = { id: string; kind: GroupKind; suggestionId: string | null; members: GroupMember[]; choices: GroupAnswer[]; isOpen: boolean; questions?: AmountQuestion[]; said?: TimedSentence[]; saidCount?: number };

// - singles: the items with a question that no group has. pairs: the ids of the open pairs that no group has.
// - toMake: the number of choices that the person must make. An open group counts as one. A unit that waits for a call, or whose call
//   failed, is not a choice.
export type Decisions = { groups: DecisionGroup[]; singles: { itemId: string; why: OpenReason[] }[]; pairs: string[]; toMake: number };

const CHOICES: Readonly<Record<GroupKind, GroupAnswer[]>> = {
  "missing-question": ["add-question", "leave-out-all"],
  "missing-fact": ["leave-out-all"],
  "no-action": ["leave-out-all", "refer-all", "decline-all"],
  "one-cover": ["refer-all", "leave-out-all", "decline-all"],
  exception: ["build-all", "leave-out-all"],
  "partly-tested": ["build-all"],
  "underwriter-decision": ["leave-out-all"],
  process: ["leave-out-all"],
  limits: ["keep-all"],
  level: ["set-level"],
  "measured-at": ["at-start-all", "at-today-all"],
  amount: ["set-question"],
  "no-wording": ["leave-out-all"],
  remark: ["build-all", "leave-out-all"],
  default: ["build-all", "leave-out-all"],
  "remark-referral": ["build-all", "leave-out-all"],
};
const KINDS = Object.keys(CHOICES) as GroupKind[];

type Seen = Pick<Review, "items" | "pairs"> & Partial<Pick<Review, "timed">>;

// Such an item needs a look of its own: the choices do not agree, code could not read a result, or a number, an endorsement, or a limit for
// two answers needs the person.
const isAlone = ({ open, sum }: ReviewItem) => sum !== null || open.some((why) => ["changed", "missing", "number", "endorsement", "reasons", "opposite"].includes(why));
const untestedOf = ({ sources }: ReviewItem) => sources.flatMap(({ unitId, untested, untestedKinds }) => (untested === null ? [] : [{ unitId, text: untested, kinds: untestedKinds }]));

const isLeftOut = ({ state }: ReviewItem) => state === "left-out";
// True when the only open point of the texts is their action.
export const testsAll = (item: Pick<ReviewItem, "sources">) => item.sources.every(({ untested, untestedKinds }) => untested === null || (untestedKinds.length > 0 && untestedKinds.every((kind) => kind === "doubt" || kind === "remark")));
// The texts of the covered rules are in the key, because the person decides about them too.
const keyOf = (item: ReviewItem) => [decidingKeys(item), coveredTexts(item)];

function itemMember(item: ReviewItem, why: OpenReason): GroupMember {
  return { id: item.id, itemIds: [item.id], key: JSON.stringify(keyOf(item)), isOpen: item.open.includes(why), isOut: isLeftOut(item), hasOwnLevel: item.choice.level !== undefined && !item.choice.isGroupLevel, action: item.choice.action, measuredAt: item.choice.measuredAt, testsAll: item.can.action && testsAll(item), untested: untestedOf(item) };
}

// A pair with a side that needs a look of its own is a question of its own too. Else one choice for the group answers "changed".
const isLimits = ({ isClosedInside, itemIds }: ReviewPair, byId: ReadonlyMap<string, ReviewItem>) => isClosedInside && !itemIds.some((id) => isAlone(byId.get(id)!));

// The members of each kind, before the links to the suggestions.
function membersOf({ items, pairs }: Seen, kind: GroupKind): GroupMember[] {
  const byId = new Map(items.map((item) => [item.id, item]));
  if (kind === "limits") {
    return pairs.filter((pair) => isLimits(pair, byId)).map(({ id, itemIds, isOpen }: ReviewPair) => {
      const sides = itemIds.map((itemId) => byId.get(itemId)!);
      return { id, itemIds: [...itemIds], key: JSON.stringify(sides.map(keyOf)), isOpen, isOut: sides.some(isLeftOut), hasOwnLevel: false, testsAll: false, untested: sides.flatMap(untestedOf) };
    });
  }
  const rules = items.filter((item) => item.kind === "rule" && !isAlone(item));
  if (kind === "level") return rules.filter(({ can, rule, state }) => can.level && rule!.levels.length === 0 && state !== "left-out").map((item) => itemMember(item, "level"));
  // Not a rule that names no endorsement, because the person can choose one for it.
  if (kind === "no-wording") return rules.filter(({ can }) => can.wording && !can.endorsement).map((item) => itemMember(item, "record"));
  if (kind === "measured-at") return rules.filter(({ can, state }) => can.measuredAt && state !== "left-out").map((item) => itemMember(item, "measured-at"));
  if (kind === "amount") return rules.filter(({ can, state }) => can.amount && state !== "left-out").map((item) => itemMember(item, "amount"));
  // The links to the suggestions divide these two.
  const own = kind === "missing-fact" ? "missing-question" : kind;
  return rules.filter(({ question }) => question === own).map((item) => itemMember(item, "untested"));
}

const groupOf = (kind: GroupKind, members: GroupMember[], suggestionId: string | null = null): DecisionGroup[] =>
  members.length === 0 ? [] : [{ id: suggestionId === null ? kind : `${kind}:${suggestionId}`, kind, suggestionId, members, choices: [...CHOICES[kind]], isOpen: members.some(({ isOpen }) => isOpen) }];

// One group for each suggested question. An item with more than one goes to the question that most of the items need.
function byQuestion(members: readonly GroupMember[], linksOf: (itemId: string) => readonly string[]): DecisionGroup[] {
  const links = new Map(members.map(({ id }) => [id, [...new Set(linksOf(id))]]));
  const count = new Map<string, number>();
  for (const id of [...links.values()].flat()) count.set(id, (count.get(id) ?? 0) + 1);
  const groups = new Map<string, GroupMember[]>();
  for (const member of members) {
    const [first, ...others] = links.get(member.id)!;
    if (first === undefined) continue;
    const best = others.reduce((one, other) => (count.get(other)! > count.get(one)! ? other : one), first);
    groups.set(best, [...(groups.get(best) ?? []), member]);
  }
  return [...groups].flatMap(([id, own]) => groupOf("missing-question", own, id));
}

// One group for each list of questions. A rule can be in two of them.
function byAmount({ items, timed = [] }: Seen, members: readonly GroupMember[]): DecisionGroup[] {
  const groups = new Map<string, { questions: AmountQuestion[]; members: GroupMember[] }>();
  for (const member of members) {
    for (const { key, among, chosen, isOpen, isAlone } of amountsOf(items.find(({ id }) => id === member.id)!)) {
      if (isAlone) continue;
      const group = groups.get(key) ?? { questions: among, members: [] };
      group.members.push({ ...member, isOpen, amount: chosen });
      groups.set(key, group);
    }
  }
  return [...groups].flatMap(([key, { questions, members: own }]) => groupOf("amount", own).map((group) => ({ ...group, id: `amount:${key}`, questions, ...saidAbout(questions, timed) })));
}

// suggestionIds gives the suggested questions whose words are in a unit of the item (suggestionsFor in review-signs.ts).
export function decisionGroups(review: Seen, suggestionIds: (item: ReviewItem) => readonly string[]): Decisions {
  const byId = new Map(review.items.map((item) => [item.id, item]));
  const groups = KINDS.flatMap((kind) => {
    const members = membersOf(review, kind);
    const linksOf = (id: string) => suggestionIds(byId.get(id)!);
    if (kind === "missing-question") return byQuestion(members, linksOf);
    if (kind === "amount") return byAmount(review, members);
    return groupOf(kind, kind === "missing-fact" ? members.filter(({ id }) => linksOf(id).length === 0) : members);
  });
  const isIn = (id: string, isKind: (kind: GroupKind) => boolean) => groups.some(({ kind, members }) => isKind(kind) && members.some((member) => member.id === id));
  const singles = review.items.flatMap((item) => {
    const why = item.open.filter((reason) => {
      if (reason === "pair" || reason === "waiting" || reason === "failed") return false;
      // A rule can be in the group with one limit, and ask alone for another one.
      if (reason === "amount" && amountsOf(item).some(({ isAlone, isOpen }) => isAlone && isOpen)) return true;
      if (reason === "level" || reason === "measured-at" || reason === "amount") return !isIn(item.id, (kind) => kind === reason);
      if (reason === "record") return !isIn(item.id, (kind) => kind === "no-wording");
      return reason !== "untested" || !isIn(item.id, (kind) => !["level", "measured-at", "amount", "no-wording"].includes(kind));
    });
    return why.length === 0 ? [] : [{ itemId: item.id, why }];
  });
  const pairs = review.pairs.filter((pair) => pair.isOpen && !isLimits(pair, byId)).map(({ id }) => id);
  return { groups, singles, pairs, toMake: groups.filter(({ isOpen }) => isOpen).length + singles.length + pairs.length };
}

// The members that a choice for the group changes. The open ones, so a choice never changes an answer for one member while the group still
// has a question. When none is open:
// - leave-out-all: all of them.
// - a level: the ones whose level came from the group.
// - the others: the ones that are not out, or all of them when all are out. So the person can bring back a group that they left out.
const ACTIONS: Readonly<Record<"refer-all" | "decline-all", RiskAction>> = { "refer-all": "refer", "decline-all": "decline" };
const DATES: Readonly<Record<"at-start-all" | "at-today-all", MeasuredAt>> = { "at-start-all": "start", "at-today-all": "today" };
// An action changes only the ones that can get it, and that do not have it.
export function actsOn(group: DecisionGroup, choice: GroupChoice): GroupMember[] {
  const members = changeable(group, choice);
  if (choice === "at-start-all" || choice === "at-today-all") return members.filter((one) => one.measuredAt !== DATES[choice]);
  if (typeof choice !== "string" && "question" in choice) return members.filter((one) => one.amount !== choice.question);
  if (choice !== "refer-all" && choice !== "decline-all") return members;
  return members.filter((one) => one.testsAll && one.action !== ACTIONS[choice]);
}

function changeable({ members }: DecisionGroup, choice: GroupChoice): GroupMember[] {
  const open = members.filter(({ isOpen }) => isOpen);
  if (open.length > 0) return open;
  if (typeof choice !== "string" && "level" in choice) return members.filter(({ hasOwnLevel }) => !hasOwnLevel);
  const inside = members.filter(({ isOut }) => !isOut);
  return choice === "leave-out-all" || inside.length === 0 ? members : inside;
}

// The members that are still as the person saw them. group is the one that the view showed.
export function stillSame(review: Seen, group: DecisionGroup, choice: GroupChoice): GroupMember[] {
  const all = membersOf(review, group.kind);
  const own = group.kind === "amount" ? (byAmount(review, all).find(({ id }) => id === group.id)?.members ?? []) : all;
  const now = new Map(own.map((member) => [member.id, member]));
  return actsOn(group, choice).filter(({ id, key, isOpen, isOut, hasOwnLevel, action, measuredAt, amount }) => {
    const own = now.get(id);
    return own?.key === key && own.isOpen === isOpen && own.isOut === isOut && own.hasOwnLevel === hasOwnLevel && own.action === action && own.measuredAt === measuredAt && own.amount === amount;
  });
}

// Gives each member the choice, with the actions of the review. A member that the person did not see keeps its question.
export function decideGroup(choices: ReviewChoices, review: Seen, group: DecisionGroup, choice: GroupChoice): ReviewChoices {
  if (!CHOICES[group.kind].includes(typeof choice === "string" ? choice : "level" in choice ? "set-level" : "set-question")) return choices;
  const ids = stillSame(review, group, choice).map(({ id }) => id);
  const act = (action: ReviewAction) => decide(choices, review, action);
  if (typeof choice !== "string" && "question" in choice) return act({ do: "amount", ids, among: group.id.slice("amount:".length), question: choice.question });
  if (typeof choice !== "string") return act({ do: "level", ids, level: choice.level, isGroup: true });
  if (choice === "build-all") return act({ do: "accept", ids });
  if (choice === "refer-all" || choice === "decline-all") return act({ do: "action", ids, action: ACTIONS[choice] });
  if (choice === "at-start-all" || choice === "at-today-all") return act({ do: "measured-at", ids, at: DATES[choice] });
  if (choice === "leave-out-all") return act({ do: "leave-out", ids });
  return choice === "keep-all" ? ids.reduce((all, pairId) => decide(all, review, { do: "pair", pairId, keep: "both" }), choices) : choices;
}

// A rule, a warning, an endorsement, or a text that the person left out, for the last look before the hand over.
// - kind: what the text gives, so that the view can name it. unread: the model gave no result that code can read, or its call failed.
// - words: one text for each rule. Empty when there is no rule with a condition that Assist can build.
// - texts: the quoted words of each text of the rule, with their place.
// - isLostPair: the person kept the other rule of a pair.
export type LeftOutKind = ResultKind | "unread";
export type QuotedText = { quote: string; sectionTitle: string; reference: string | null };
export type LeftOutRule = { itemId: string; kind: LeftOutKind; words: ReviewItem["words"]; isLostPair: boolean; texts: QuotedText[] };

const quotedTexts = (sources: ReviewItem["sources"]): QuotedText[] =>
  sources.filter(({ decides }) => decides).map(({ unit, quote, reference }) => ({ quote: (quote === null ? unit.text : unit.text.slice(quote.start, quote.end)).replace(/\s+/g, " ").trim(), sectionTitle: unit.sectionTitle, reference }));

export function leftOutRules({ items }: Pick<Review, "items">): LeftOutRule[] {
  return items.flatMap(({ id, kind, state, rule, wrong, words, choice, sources }) => {
    // A text that the person read and accepted is not left out.
    if (state !== "left-out" || (kind === "unit" && !choice.isLeftOut)) return [];
    return [{
      itemId: id,
      kind: rule?.result.kind ?? wrong?.given.kind ?? (kind === "unit" ? "unread" : "endorsement"),
      words,
      isLostPair: kind === "rule" && !choice.isLeftOut,
      texts: quotedTexts(sources),
    }];
  });
}

// SchemeServe can give a price for a case of such a rule.
export const leftOutDeclines = (review: Pick<Review, "items">): Omit<LeftOutRule, "kind">[] => leftOutRules(review).flatMap(({ kind, ...one }) => (kind === "decline" ? [one] : []));

// The declines that Assist cannot build and that the person did not leave out. The new scheme does not have them.
export const unbuiltDeclines = ({ items }: Pick<Review, "items">): { itemId: string; texts: QuotedText[] }[] =>
  items.flatMap(({ id, state, wrong, sources }) => (state === "not-built" && wrong?.given.kind === "decline" ? [{ itemId: id, texts: quotedTexts(sources) }] : []));

// The endorsements that the import creates and that no rule adds for any insurer, so an underwriter must add each one by hand.
// onlyFor: the insurers whose cases get it from a rule. It is there only when a rule does this. The cases of each other insurer do not get it.
// when: only for an endorsement that the import does not create, because it has no wording. It has each rule that adds it, in words, or the
// text of a rule with no words. identifier is then the name in the specification, or "" when no text names it.
export type EndorsementByHand = { identifier: string; title: string; isRuleLeftOut: boolean; onlyFor?: number[]; when?: string[] };

export function endorsementsByHand({ items }: Pick<Review, "items">): EndorsementByHand[] {
  const created = items.flatMap(({ kind, state, endorsement }): EndorsementByHand[] => {
    if (kind !== "endorsement" || state === "left-out" || endorsement === undefined) return [];
    const { identifier, title } = endorsement;
    const rules = items.filter(({ rule, wrong }) => [rule?.result, wrong?.given].some((one) => one?.kind === "endorsement-trigger" && one.endorsement !== null && sameIdentifier(one.endorsement, identifier)));
    const onlyFor = [...new Set(rules.flatMap(({ state: now, rule }) => (now === "built" || now === "decision" ? [rule?.insurerId ?? 0] : [])))];
    if (onlyFor.includes(0)) return [];
    return [{ identifier, title, isRuleLeftOut: rules.some((one) => one.state === "left-out"), ...(onlyFor.length === 0 ? {} : { onlyFor }) }];
  });
  // The ones with no wording, by the name in the text. An open rule still asks for the wording.
  const missing = new Map<string, EndorsementByHand & { when: string[] }>();
  for (const { id, kind, state, can, wordingFor, words, sources } of items) {
    if (!can.wording || kind === "endorsement" || state === "decision") continue;
    const isRule = kind === "rule";
    const key = wordingFor === null ? `item ${id}` : `name ${wordingKey(wordingFor)}`;
    const own = missing.get(key) ?? { identifier: wordingFor ?? "", title: "", isRuleLeftOut: false, when: [] };
    const texts = words.some((one) => one === null) || words.length === 0 ? quotedTexts(sources).map(({ quote }) => `“${quote}”`) : words.map((one) => wordsText(one!));
    missing.set(key, { ...own, isRuleLeftOut: own.isRuleLeftOut || isRule, when: [...own.when, ...(isRule ? texts : [])] });
  }
  return [...created, ...missing.values()];
}
