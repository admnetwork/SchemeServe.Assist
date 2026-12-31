import { decide, decidingKeys, type ReviewAction, type ReviewChoices } from "./review-choice";
import type { OpenReason, Review, ReviewItem, ReviewPair } from "./review";
import type { UntestedQuestion } from "./untested-question";

// The groups of the decisions of the review (slice 18). Many items ask the same kind of question, so one choice can answer them together.
// A group has no state. Each choice becomes the choice of each item, so the person can open the group and change one item.
//
// Code never sorts by the words of a text. The kind of a group comes from the kinds of the model (untested-question.ts), from a suggested
// question, or from the compare.

// - missing-question: the rules that need one suggested question. A rule with no link to a suggestion has a question of its own.
// - limits: a pair where a closed range is inside the wider rule. level: the referrals with no authority level.
// - The others: see untested-question.ts. A group "default" is never open.
export type GroupKind = Exclude<UntestedQuestion, "other"> | "limits" | "level";
// add-question is not for decideGroup, because it needs the build. The hook has it.
export type GroupAnswer = "build-all" | "leave-out-all" | "keep-all" | "add-question" | "set-level";
export type GroupChoice = Exclude<GroupAnswer, "set-level"> | { level: number };

// - id: the id of the item, or of the pair. itemIds has one item, or the two of the pair.
// - key: the results that the person saw. A choice for the group applies to a member only while they are the same.
// - untested: the texts that no condition tests, so that the person knows what a rule does not do.
export type GroupMember = { id: string; itemIds: string[]; key: string; isOpen: boolean; untested: { unitId: string; text: string }[] };
// choices has what one choice can do. The person can always decide about one member with the actions of the review.
export type DecisionGroup = { id: string; kind: GroupKind; suggestionId: string | null; members: GroupMember[]; choices: GroupAnswer[]; isOpen: boolean };

// - singles: the items with a question that no group has. pairs: the ids of the open pairs that no group has.
// - toMake: the number of choices that the person must make. An open group counts as one. A unit that waits for a call, or whose call
//   failed, is not a choice.
export type Decisions = { groups: DecisionGroup[]; singles: { itemId: string; why: OpenReason[] }[]; pairs: string[]; toMake: number };

const CHOICES: Readonly<Record<GroupKind, GroupAnswer[]>> = {
  "missing-question": ["add-question", "leave-out-all"],
  exception: ["build-all", "leave-out-all"],
  "partly-tested": ["build-all"],
  "underwriter-decision": ["leave-out-all"],
  process: ["leave-out-all"],
  limits: ["keep-all"],
  level: ["set-level"],
  default: ["build-all", "leave-out-all"],
};
const KINDS = Object.keys(CHOICES) as GroupKind[];

type Seen = Pick<Review, "items" | "pairs">;

// Such an item needs a look of its own: the choices do not agree, or code could not read a result.
const isAlone = ({ open }: ReviewItem) => open.includes("changed") || open.includes("missing");
const untestedOf = ({ sources }: ReviewItem) => sources.flatMap(({ unitId, untested }) => (untested === null ? [] : [{ unitId, text: untested }]));

function itemMember(item: ReviewItem, why: OpenReason): GroupMember {
  return { id: item.id, itemIds: [item.id], key: JSON.stringify(decidingKeys(item)), isOpen: item.open.includes(why), untested: untestedOf(item) };
}

// The members of each kind, before the links to the suggestions.
function membersOf({ items, pairs }: Seen, kind: GroupKind): GroupMember[] {
  const byId = new Map(items.map((item) => [item.id, item]));
  if (kind === "limits") {
    return pairs.filter(({ isClosedInside }) => isClosedInside).map(({ id, itemIds, isOpen }: ReviewPair) => {
      const sides = itemIds.map((itemId) => byId.get(itemId)!);
      return { id, itemIds: [...itemIds], key: JSON.stringify(sides.map(decidingKeys)), isOpen, untested: sides.flatMap(untestedOf) };
    });
  }
  const rules = items.filter((item) => item.kind === "rule" && !isAlone(item));
  if (kind === "level") return rules.filter(({ can, rule, state }) => can.level && rule!.levels.length === 0 && state !== "left-out").map((item) => itemMember(item, "level"));
  return rules.filter(({ question }) => question === kind).map((item) => itemMember(item, "untested"));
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

// suggestionIds gives the suggested questions whose words are in a unit of the item (suggestionsFor in review-signs.ts).
export function decisionGroups(review: Seen, suggestionIds: (item: ReviewItem) => readonly string[]): Decisions {
  const byId = new Map(review.items.map((item) => [item.id, item]));
  const groups = KINDS.flatMap((kind) => {
    const members = membersOf(review, kind);
    return kind === "missing-question" ? byQuestion(members, (id) => suggestionIds(byId.get(id)!)) : groupOf(kind, members);
  });
  const isIn = (id: string, isKind: (kind: GroupKind) => boolean) => groups.some(({ kind, members }) => isKind(kind) && members.some((member) => member.id === id));
  const singles = review.items.flatMap((item) => {
    const why = item.open.filter((reason) => {
      if (reason === "pair" || reason === "waiting" || reason === "failed") return false;
      if (reason === "level") return !isIn(item.id, (kind) => kind === "level");
      return reason !== "untested" || !isIn(item.id, (kind) => kind !== "level");
    });
    return why.length === 0 ? [] : [{ itemId: item.id, why }];
  });
  const pairs = review.pairs.filter(({ isOpen, isClosedInside }) => isOpen && !isClosedInside).map(({ id }) => id);
  return { groups, singles, pairs, toMake: groups.filter(({ isOpen }) => isOpen).length + singles.length + pairs.length };
}

// The members that a choice for the group changes: the open ones, or all of them when none is open. So a choice never changes an answer
// for one member while the group still has a question.
export function actsOn({ members }: DecisionGroup): GroupMember[] {
  const open = members.filter(({ isOpen }) => isOpen);
  return open.length > 0 ? open : members;
}

// The members that are still as the person saw them. group is the one that the view showed.
export function stillSame(review: Seen, group: DecisionGroup): GroupMember[] {
  const now = new Map(membersOf(review, group.kind).map((member) => [member.id, member]));
  return actsOn(group).filter(({ id, key, isOpen }) => now.get(id)?.key === key && now.get(id)?.isOpen === isOpen);
}

// Gives each member the choice, with the actions of the review. A member that the person did not see keeps its question.
export function decideGroup(choices: ReviewChoices, review: Seen, group: DecisionGroup, choice: GroupChoice): ReviewChoices {
  if (!CHOICES[group.kind].includes(typeof choice === "string" ? choice : "set-level")) return choices;
  const ids = stillSame(review, group).map(({ id }) => id);
  const act = (action: ReviewAction) => decide(choices, review, action);
  if (typeof choice !== "string") return act({ do: "level", ids, level: choice.level });
  if (choice === "build-all") return act({ do: "accept", ids });
  if (choice === "leave-out-all") return act({ do: "leave-out", ids });
  return choice === "keep-all" ? ids.reduce((all, pairId) => decide(all, review, { do: "pair", pairId, keep: "both" }), choices) : choices;
}
