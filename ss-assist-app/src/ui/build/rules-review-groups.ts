import { actsOn, type Decisions, type DecisionGroup, type GroupAnswer, type GroupKind, type GroupMember } from "../../domain/build/rules/decision-groups";
import type { ReviewPair } from "../../domain/build/rules/review";
import { decidingKeys } from "../../domain/build/rules/review-choice";
import type { Answer } from "./rules-groups-text";
import type { Entry, Row } from "./rules-review-list";

// The groups of the decisions in the list of the review (slice 18 Task 8c): which groups show, where each rule has its actions, and what
// the person answered. It is pure. rules/decision-groups.ts makes the groups.

// A group of these kinds shows also with one rule, because its words must be on the page with no click.
const ALWAYS: readonly (GroupKind | "remark")[] = ["default", "remark"];

// What the view remembers of the groups:
// - grouped: the groups that had more than one member at some time. So a group stays when a choice takes a member out of it.
// - single: the keys of the results that had a question of their own at some time. Such an item stays in the list after the choice.
// - answered: the keys of the members of each answered group, to say what is new when it opens again.
export type GroupsSeen = { decisions: Decisions | undefined; grouped: ReadonlySet<string>; single: ReadonlySet<string>; answered: ReadonlyMap<string, ReadonlySet<string>> };
export const NO_GROUPS_SEEN: GroupsSeen = { decisions: undefined, grouped: new Set(), single: new Set(), answered: new Map() };

export function groupsSeenNow(old: GroupsSeen, decisions: Decisions, rows: readonly Row[], pairs: readonly ReviewPair[]): GroupsSeen {
  const { groups, singles, pairs: openPairs } = decisions;
  const alone = new Set([...singles.map(({ itemId }) => itemId), ...pairs.filter(({ id }) => openPairs.includes(id)).flatMap(({ itemIds }) => itemIds)]);
  return {
    decisions,
    grouped: new Set([...old.grouped, ...groups.filter(({ members }) => members.length > 1).map(({ id }) => id)]),
    single: new Set([...old.single, ...rows.filter(({ id }) => alone.has(id)).flatMap(decidingKeys)]),
    answered: new Map([...old.answered, ...groups.filter(({ isOpen }) => !isOpen).map(({ id, members }) => [id, new Set(members.map(({ key }) => key))] as const)]),
  };
}

// The groups that show. A group with one member is easier as an item, with the question at it. The ones that never need a choice, or whose words must always show, go last.
export function shownGroups({ groups }: Decisions, { grouped }: GroupsSeen): DecisionGroup[] {
  const shown = groups.filter(({ id, kind }) => grouped.has(id) || ALWAYS.includes(kind));
  return [...shown.filter(({ kind }) => !ALWAYS.includes(kind)), ...shown.filter(({ kind }) => ALWAYS.includes(kind))];
}

// The entries that the lists below the groups have. Each entry has its actions at one place, so a group takes only the entries whose every
// question is in a group.
export function besideGroups(entries: readonly Entry[], groups: readonly DecisionGroup[], { single }: GroupsSeen): Entry[] {
  const itemIds = new Set(groups.flatMap(({ members }) => members.flatMap((member) => member.itemIds)));
  const pairIds = new Set(groups.flatMap(({ kind, members }) => (kind === "limits" ? members.map(({ id }) => id) : [])));
  return entries.filter(({ items, pairs }) => !items.every((row) => itemIds.has(row.id) && !decidingKeys(row).some((key) => single.has(key))) || !pairs.every(({ id }) => pairIds.has(id)));
}

// The entries with the members of a group.
export const entriesIn = (entries: readonly Entry[], { members }: DecisionGroup): Entry[] => {
  const itemIds = new Set(members.flatMap((member) => member.itemIds));
  return entries.filter(({ items }) => items.some(({ id }) => itemIds.has(id)));
};

// The number of open choices of an entry that no group on the page asks. The groups and the lists together give decisions.toMake.
export function openIn({ singles, pairs, groups }: Decisions, shown: readonly DecisionGroup[]): (entry: Entry) => number {
  const ids = new Set(shown.map(({ id }) => id));
  const ask = new Map<string, number>();
  const add = (id: string) => ask.set(id, (ask.get(id) ?? 0) + 1);
  singles.forEach(({ itemId }) => add(itemId));
  pairs.forEach(add);
  for (const { id, isOpen, members } of groups) if (isOpen && !ids.has(id)) members.filter((member) => member.isOpen).slice(0, 1).forEach((member) => add(member.id));
  return ({ items, pairs }) => [...items, ...pairs].reduce((sum, { id }) => sum + (ask.get(id) ?? 0), 0);
}

const isOut = ({ itemIds }: GroupMember, rows: ReadonlyMap<string, Row>) => itemIds.some((id) => rows.get(id)?.state === "left-out");

// The members that the choice changes. A choice that builds skips a member that the person left out.
export const changedBy = (group: DecisionGroup, answer: GroupAnswer, rows: ReadonlyMap<string, Row>): GroupMember[] =>
  actsOn(group).filter((member) => member.isOpen || (answer !== "build-all" && answer !== "keep-all") || !isOut(member, rows));

// The answers of the members that are not open. A default has no answer of the person.
export function answerOf({ kind, members }: DecisionGroup, rows: ReadonlyMap<string, Row>, pairs: readonly ReviewPair[]): Answer {
  const levels = new Map<number, number>();
  const answer = { built: 0, leftOut: 0, keptBoth: 0, keptOne: 0, levels };
  for (const member of members) {
    const row = rows.get(member.id);
    if (member.isOpen) continue;
    if (kind === "limits") {
      const chosen = pairs.find(({ id }) => id === member.id)?.chosen;
      if (chosen === "both") answer.keptBoth++;
      else if (chosen) answer.keptOne++;
      else answer.leftOut++;
    } else if (row?.state === "left-out") answer.leftOut++;
    else if (kind === "level") {
      if (row?.choice.level !== undefined) levels.set(row.choice.level, (levels.get(row.choice.level) ?? 0) + 1);
    } else if (row !== undefined && !row.isDefault) answer.built++;
  }
  return answer;
}

// The members of an open group that were not there at the time of the answer, and the ones that the person set back. Null: the group had no
// answer before.
export function openedAgain({ id, isOpen, members }: DecisionGroup, { answered }: GroupsSeen): { added: ReadonlySet<string>; back: number } | null {
  const keys = answered.get(id);
  if (!isOpen || keys === undefined) return null;
  const open = members.filter((member) => member.isOpen);
  const added = new Set(open.filter(({ key }) => !keys.has(key)).map((member) => member.id));
  return { added, back: open.length - added.size };
}

// The rules that need a fact, and that one more question can help. A rule that only the underwriter or a step decides gets no question.
export const needsFact = ({ can, question, state, sources }: Row): boolean =>
  can.question && (state === "decision" || state === "not-built") && question !== "underwriter-decision" && question !== "process" && (!can.accept || sources.some(({ untestedKinds }) => untestedKinds.includes("missing-fact")));
