import { actsOn, type Decisions, type DecisionGroup, type GroupAnswer, type GroupKind, type GroupMember } from "../../domain/build/rules/decision-groups";
import { asksAction } from "../../domain/build/rules/untested-question";
import type { ReviewPair } from "../../domain/build/rules/review";
import { decidingKeys } from "../../domain/build/rules/review-choice";
import type { Answer } from "./rules-groups-text";
import { isJoined, type Entry, type Row } from "./rules-review-list";

// The groups of the decisions in the list of the review (slice 18 Task 8c): which groups show, where each rule has its actions, and what
// the person answered. It is pure. rules/decision-groups.ts makes the groups.

// A group of these kinds shows also with one rule, because its words must be on the page with no click.
const ALWAYS: readonly GroupKind[] = ["remark", "remark-referral", "default"];

const NEVER_OPEN: readonly GroupKind[] = ["remark-referral", "default"];
// These groups show each rule also with no open question. A wrong remark, or a wrong default, hides a decision.
// A text that goes out here has no rule in SchemeServe, so the person can always see which ones these are.
export const showsRules = (kind: GroupKind) => ALWAYS.includes(kind) || asksAction(kind) || kind === "missing-fact";

// A decline that the person left out stays on the page in each group.
export const isLostDecline = ({ itemIds, isOut }: GroupMember, rows: ReadonlyMap<string, Row>) => isOut && itemIds.some((id) => rows.get(id)?.state === "left-out" && rows.get(id)?.rule?.result.kind === "decline");

// What the view remembers of the groups:
// - grouped: the groups that had more than one member at some time. So a group stays when a choice takes a member out of it.
// - single: the keys of the results that had a question in the lists at some time. Such an item stays in the lists after the choice.
// - answered: the keys of the members of each answered group, to say what is new when it opens again.
export type GroupsSeen = { decisions: Decisions | undefined; grouped: ReadonlySet<string>; single: ReadonlySet<string>; answered: ReadonlyMap<string, ReadonlySet<string>>; isRunning: boolean };
export const NO_GROUPS_SEEN: GroupsSeen = { decisions: undefined, grouped: new Set(), single: new Set(), answered: new Map(), isRunning: false };

// isRunning: a call is in progress. A group with one member can still get more, so its item does not stay in the lists for this reason.
export function groupsSeenNow(old: GroupsSeen, decisions: Decisions, rows: readonly Row[], pairs: readonly ReviewPair[], isRunning: boolean): GroupsSeen {
  const { groups, singles, pairs: openPairs } = decisions;
  const before = old.isRunning || old.decisions === undefined ? [] : hiddenItems(old.decisions, shownGroups(old.decisions, old));
  const alone = new Set([...before, ...singles.map(({ itemId }) => itemId), ...pairs.filter(({ id }) => openPairs.includes(id)).flatMap(({ itemIds }) => itemIds)]);
  return {
    decisions,
    isRunning,
    grouped: new Set([...old.grouped, ...groups.filter(({ members }) => members.length > 1).map(({ id }) => id)]),
    single: new Set([...old.single, ...rows.filter(({ id }) => alone.has(id)).flatMap(decidingKeys)]),
    answered: new Map([...old.answered, ...groups.filter(({ isOpen }) => !isOpen).map(({ id, members }) => [id, new Set(members.map(({ key }) => key))] as const)]),
  };
}

// The groups that show. A group with one member is easier as an item, with the question at it. The ones that never need a choice go last.
export function shownGroups({ groups }: Decisions, { grouped }: GroupsSeen): DecisionGroup[] {
  const shown = groups.filter(({ id, kind }) => grouped.has(id) || ALWAYS.includes(kind));
  return [...shown.filter(({ kind }) => !NEVER_OPEN.includes(kind)), ...shown.filter(({ kind }) => NEVER_OPEN.includes(kind))];
}

// The items of the groups that do not show. Their question is at the item, in the lists.
const hiddenItems = ({ groups }: Decisions, shown: readonly DecisionGroup[]): string[] => {
  const ids = new Set(shown.map(({ id }) => id));
  return groups.filter(({ id }) => !ids.has(id)).flatMap(({ members }) => members.flatMap(({ itemIds }) => itemIds));
};

// The entries that the lists below the groups have. Each entry has its actions at one place, so a group takes only the entries whose every
// question is in a group on the page.
export function besideGroups(entries: readonly Entry[], groups: readonly DecisionGroup[], { single }: GroupsSeen, decisions: Decisions): Entry[] {
  const hidden = new Set(hiddenItems(decisions, groups));
  const itemIds = new Set(groups.flatMap(({ members }) => members.flatMap((member) => member.itemIds)));
  const pairIds = new Set(groups.flatMap(({ kind, members }) => (kind === "limits" ? members.map(({ id }) => id) : [])));
  return entries.filter(({ items, pairs }) => !items.every((row) => itemIds.has(row.id) && !hidden.has(row.id) && !decidingKeys(row).some((key) => single.has(key))) || !pairs.every(({ id }) => pairIds.has(id)));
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

// The members that the choice changes. The level itself makes no difference here. When all are out, "leave out" changes nothing.
export function changedBy(group: DecisionGroup, answer: GroupAnswer): GroupMember[] {
  const members = actsOn(group, answer === "set-level" ? { level: 1 } : answer === "set-question" ? { question: "" } : answer);
  return answer === "leave-out-all" && members.every(({ isOut }) => isOut) ? [] : members;
}

// The answers of the members that are not open. A default has no answer of the person.
export function answerOf({ kind, members, questions = [] }: DecisionGroup, rows: ReadonlyMap<string, Row>, pairs: readonly ReviewPair[]): Answer {
  const levels = new Map<number, number>();
  const chosen = new Map<string, number>();
  const answer = { built: 0, referred: 0, declined: 0, leftOut: 0, keptBoth: 0, keptOne: 0, atStart: 0, atToday: 0, levels, questions: chosen };
  for (const member of members) {
    const row = rows.get(member.id);
    if (member.isOpen) continue;
    if (kind === "limits") {
      const chosen = pairs.find(({ id }) => id === member.id)?.chosen;
      if (chosen === "both") answer.keptBoth++;
      else if (chosen) answer.keptOne++;
      else answer.leftOut++;
    } else if (member.isOut) answer.leftOut++;
    else if (kind === "level") {
      if (row?.choice.level !== undefined) levels.set(row.choice.level, (levels.get(row.choice.level) ?? 0) + 1);
    } else if (kind === "amount") {
      const text = questions.find(({ name }) => name === member.amount)?.text;
      if (text !== undefined) chosen.set(text, (chosen.get(text) ?? 0) + 1);
    } else if (kind === "measured-at") {
      if (member.measuredAt !== undefined) answer[member.measuredAt === "today" ? "atToday" : "atStart"]++;
    } else if (asksAction(kind) && row?.choice.isAccepted) answer[row.rule?.result.kind === "decline" ? "declined" : "referred"]++;
    else if (row?.choice.isAccepted) answer.built++;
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
// The declines about a cover that the person made a referral: all, and the ones that then joined a referral of another text.
export function weakerDeclines(rows: Iterable<Row>): { count: number; joined: number } {
  const own = [...rows].flatMap((row) => (row.state === "left-out" ? [] : row.sources.filter(({ isOneCover, chosen }) => isOneCover && chosen === "refer").map((source) => ({ id: row.id, isJoined: isJoined(row, source) }))));
  const joined = own.filter((one) => one.isJoined).length;
  return { count: new Set(own.filter((one) => !one.isJoined).map(({ id }) => id)).size + joined, joined };
}

export const needsFact = ({ can, question, sum, state, sources }: Row): boolean =>
  can.question && (state === "decision" || state === "not-built") && question !== "underwriter-decision" && question !== "process" && (!can.accept || sum !== null || sources.some(({ untestedKinds }) => untestedKinds.includes("missing-fact")));
