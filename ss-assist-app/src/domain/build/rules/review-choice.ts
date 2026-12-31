import type { MeasuredAt } from "../../rules/date-limit";
import type { Review, ReviewItem, ReviewSource } from "./review";
import { amountKey, type ChosenAmounts } from "./which-amount";
import { typedWordingReasons, wordingKey, type TypedWording, type TypedWordings } from "./typed-wording";
import type { WarningAnswer } from "./warning-questions";

// The choices of the person in the review of the rules (slice 18 Task 8a). Only decide changes them, so code never chooses.
//
// A choice belongs to one source of an item, with the content of its result. The key of a source holds both. When a new match call or a
// change of the question set changes the result, the key changes too, so the choice does not move to the new result. The old entry stays.
// It shows that the person must decide again. It applies again when the old result comes back, but not when the person decided about another
// result of the unit in the meantime (isStale in review.ts).

// - level: the authority level of a referral with no level, or with more than one.
// - isGroupLevel: the level came from one choice for a group. Another level for the group replaces only such a level.
// - insurerId: absent for any insurer.
// - answer: the kind of answer of the question of a warning. Absent for the one that the words of the warning need.
// - endorsement: the identifier for a trigger whose text names no endorsement.
// - isAlone: the person divided the item, so this source is an item of its own.
// - action: refer or decline, for a text that gives no action. The compare uses it in place of the kind of the result.
// - measuredAt: the date of an age or a period, for a text that does not say it. Each source of the item has it, also a covered one, so that
//   a narrower rule stays inside the wider one.
// - amounts: the question for each amount that fits two or more, by the limit (which-amount.ts). Each source of the item has it.
// - isInPair: the person chose for a pair with this source. The pair has the choice.
export type Choice = { isAccepted?: true; isLeftOut?: true; level?: number; isGroupLevel?: true; insurerId?: number; answer?: WarningAnswer; endorsement?: string; isAlone?: true; isInPair?: true; action?: RiskAction; measuredAt?: MeasuredAt; amounts?: ChosenAmounts };
export type RiskAction = "refer" | "decline";

// beside has the keys of the sources of the same unit at the time of the choice. A source that was there is not a new result.
// at goes up with each decision: an accept, a leave-out, or a choice for a pair. It is 0 for an entry with no decision.
// seen has the untested texts of the rules that the item covered at that time, and the ids of the texts that disagree with it (opposite.ts). A
// later text asks again. Only an accept or a leave-out answers a text that disagrees.
// outBy is on a rule that "only" left out. for has the texts of the rule that stays, and old is the entry before that action. The rule is out only
// while the rule that stays is in the build or open (goneOf in review.ts). A new reading can change that rule, so its text names it and not its key.
// outBy goes away with the next decision about the rule that is out.
export type RuleText = { unitId: string; quote: ReviewSource["quote"] };
type Entry = { unitId: string; beside: readonly string[]; at: number; seen: readonly string[]; choice: Choice; outBy?: { for: readonly RuleText[]; old: Entry | undefined } };
// keep is the side that stays. lost has the keys of the sources of the other side, and kept has those of each side that stays. A later
// decision to build a source takes it out of lost. The choice then no longer applies to the pair, so the person decides again.
type PairEntry = { keep: 0 | 1 | "both"; kept: readonly string[]; lost: readonly string[] };
// items is by the key of a source, and pairs by the id of a pair. wordings has the wordings of the person (typed-wording.ts).
export type ReviewChoices = { items: ReadonlyMap<string, Entry>; pairs: ReadonlyMap<string, PairEntry>; wordings: TypedWordings };

export const NO_CHOICES: ReviewChoices = { items: new Map(), pairs: new Map(), wordings: new Map() };

// - accept: build the item as it is, also with no exception for an "untested" text. For a unit that code could not read, it says that the
//   person read the unit. For an item that Assist cannot build, it closes only the question "changed", and the item stays not built.
// - only: accepts the item, and leaves out the rules of others that are not out. It is one answer. When the item goes away on
//   any path, each of these rules has its earlier choice again. A rule that the person left out before, or decided about later, stays as it is.
// - set-back: the item has no choice, and each pair with it is open. A divided item stays divided. It does not settle "changed": the
//   choices that do not agree stay until an accept, a leave-out, or a choice for a pair of the item. An action of a text
//   goes away in each case.
// - action: builds a text that gives no action as a referral or a decline.
// - measured-at: the date up to which the ages and the periods of a text count.
// - amount: the question of the amounts that fit the questions of among (amountKey in which-amount.ts).
// - divide: makes an item of each deciding source. A covered rule becomes an item too. With sourceId, only that covered rule does.
// - wording: gives the wording of the endorsement of the item. The rules of this endorsement are then ready. no-wording takes it away.
// - join: puts the parts of a divided item together. A covered rule that the person took out can go under the wider rule again.
export type ReviewAction =
  | { do: "accept" | "leave-out"; ids: readonly string[] }
  | { do: "only"; id: string; others: readonly string[] }
  | { do: "action"; ids: readonly string[]; action: RiskAction }
  | { do: "measured-at"; ids: readonly string[]; at: MeasuredAt }
  | { do: "amount"; ids: readonly string[]; among: string; question: string }
  | { do: "set-back" | "join"; id: string }
  | { do: "divide"; id: string; sourceId?: string }
  | { do: "level"; ids: readonly string[]; level: number; isGroup?: boolean }
  | { do: "insurer"; id: string; insurerId: number }
  | { do: "answer"; id: string; answer: WarningAnswer }
  | { do: "endorsement"; id: string; identifier: string }
  | { do: "wording"; id: string; wording: TypedWording }
  | { do: "no-wording"; id: string }
  | { do: "pair"; pairId: string; keep: string };

const isLevel = (level: number) => Number.isInteger(level) && level >= 1 && level <= 10;
const without = (choice: Choice, ...names: (keyof Choice)[]): Choice => Object.fromEntries(Object.entries(choice).filter(([name]) => !names.includes(name as keyof Choice)));

export const decidingKeys = ({ sources }: { sources: readonly ReviewSource[] }) => sources.filter(({ decides }) => decides).map(({ key }) => key);

export const coveredTexts = ({ sources }: { sources: readonly ReviewSource[] }) => sources.flatMap(({ isCovered, untested }) => (isCovered ? (untested ?? []) : []));

// The choices with the earlier entry of each of these rules that "only" left out.
export function withBack(choices: ReviewChoices, keys: readonly string[]): ReviewChoices {
  if (keys.length === 0) return choices;
  const items = new Map(choices.items);
  for (const key of keys) {
    const outBy = items.get(key)?.outBy;
    if (outBy === undefined) continue;
    if (outBy.old === undefined) items.delete(key);
    else items.set(key, outBy.old);
  }
  return { ...choices, items };
}

// An action that the item does not permit changes nothing.
export function decide(choices: ReviewChoices, review: Pick<Review, "items" | "pairs">, action: ReviewAction): ReviewChoices {
  // The rules that came back keep their earlier choice from now on (back in review.ts).
  const items = new Map(withBack(choices, review.items.flatMap(({ back }) => back)).items);
  const pairs = new Map(choices.pairs);
  const wordings = new Map(choices.wordings);
  const all = review.items.flatMap(({ sources }) => sources);
  const byId = (id: string) => review.items.find((item) => item.id === id);

  const last = Math.max(0, ...[...items.values()].map(({ at }) => at));
  // An action that is not a decision, such as a new insurer, keeps the number of the entry.
  const edit = (sources: readonly ReviewSource[], change: (old: Choice) => Choice, at?: number, seen?: readonly string[]) => {
    for (const { key, unitId } of sources) {
      const old = items.get(key);
      const choice = change(old?.choice ?? {});
      if (Object.keys(choice).length === 0) items.delete(key);
      else items.set(key, { unitId, beside: all.filter((one) => one.unitId === unitId).map((one) => one.key), at: at ?? old?.at ?? 0, seen: seen ?? old?.seen ?? [], choice, ...(at === undefined && choice.isLeftOut && old?.outBy ? { outBy: old.outBy } : {}) });
    }
  };
  const deciding = (item: ReviewItem) => item.sources.filter(({ decides }) => decides);
  const settle = (item: ReviewItem, change: (old: Choice) => Choice, isWhole = false) => {
    const isKnown = (id: string) => deciding(item).every(({ key }) => items.get(key)?.seen.includes(id));
    edit(deciding(item), change, last + 1, [...coveredTexts(item), ...item.opposite.map(({ id }) => id).filter((id) => isWhole || isKnown(id))]);
  };
  // The person wants these sources built. So an earlier choice for a pair cannot leave them out later.
  const keepSources = (keys: readonly string[], isIncluded: (pairId: string) => boolean) => {
    for (const [id, entry] of pairs) {
      const lost = entry.lost.filter((key) => !keys.includes(key));
      if (lost.length === entry.lost.length || !isIncluded(id)) continue;
      if (lost.length === 0) pairs.delete(id);
      else pairs.set(id, { ...entry, lost });
    }
  };
  // A level that the item cannot use, or that only some of its sources have, goes away with a decision about the item. The answers of a
  // warning go away when they do not agree.
  const stale = (item: ReviewItem): (keyof Choice)[] => [...(item.can.level && item.choice.level !== undefined ? [] : ["level" as const, "isGroupLevel" as const]), ...(item.choice.answer === undefined ? ["answer" as const] : [])];

  switch (action.do) {
    case "only": {
      const item = byId(action.id);
      if (!item?.can.accept) break;
      const before = new Map(items);
      const others = action.others.flatMap((id) => byId(id) ?? []).filter((other) => other !== item && other.can.leaveOut);
      settle(item, (old) => ({ ...without(old, "isLeftOut", ...stale(item)), isAccepted: true }), true);
      keepSources(decidingKeys(item), () => true);
      for (const other of others) {
        settle(other, (old) => ({ ...without(old, "isAccepted", "action", ...stale(other)), isLeftOut: true }), true);
        for (const key of decidingKeys(other)) items.set(key, { ...items.get(key)!, outBy: { for: deciding(item).map(({ unitId, quote }) => ({ unitId, quote })), old: before.get(key) } });
      }
      break;
    }
    case "accept":
    case "leave-out":
      // A rule that is out for another one is now out by itself.
      if (action.do === "leave-out") for (const key of action.ids.flatMap((id) => decidingKeys(byId(id) ?? { sources: [] }))) if (items.get(key)?.choice.isLeftOut) items.set(key, { ...items.get(key)!, outBy: undefined });
      for (const item of action.ids.flatMap((id) => byId(id) ?? [])) {
        if (action.do === "accept" && item.can.accept) {
          settle(item, (old) => ({ ...without(old, "isLeftOut", ...stale(item)), isAccepted: true }), true);
          keepSources(decidingKeys(item), () => true);
        }
        if (action.do === "leave-out" && item.can.leaveOut) settle(item, (old) => ({ ...without(old, "isAccepted", "action", ...stale(item)), isLeftOut: true }), true);
      }
      break;
    case "action":
      for (const item of action.ids.flatMap((id) => byId(id) ?? [])) {
        if (!item.can.action) continue;
        // A decline has no level.
        const level: (keyof Choice)[] = action.action === "decline" ? ["level", "isGroupLevel"] : stale(item);
        settle(item, (old) => ({ ...without(old, "isLeftOut", ...level), isAccepted: true, action: action.action }));
        keepSources(decidingKeys(item), () => true);
      }
      break;
    case "level":
      if (isLevel(action.level)) for (const item of action.ids.flatMap((id) => byId(id) ?? [])) if (item.can.level) edit(item.sources.filter(({ decides, isCovered, key }) => decides || (isCovered && items.get(key)?.choice.level !== undefined)), (old) => ({ ...without(old, "isGroupLevel"), level: action.level, ...(action.isGroup ? { isGroupLevel: true } : {}) }));
      break;
    case "measured-at":
      for (const item of action.ids.flatMap((id) => byId(id) ?? [])) if (item.can.measuredAt) edit(item.sources.filter(({ asksDate }) => asksDate), (old) => ({ ...old, measuredAt: action.at }));
      break;
    case "amount":
      for (const { sources, can } of action.ids.flatMap((id) => byId(id) ?? [])) {
        if (!can.amount) continue;
        for (const source of sources) {
          const own = source.amounts.filter((amount) => amountKey(amount) === action.among && amount.among.some(({ name }) => name === action.question));
          if (own.length > 0) edit([source], (old) => ({ ...old, amounts: { ...old.amounts, ...Object.fromEntries(own.map(({ id }) => [id, action.question])) } }));
        }
      }
      break;
    case "insurer": {
      const item = byId(action.id);
      if (item?.can.insurer && Number.isInteger(action.insurerId) && action.insurerId >= 0) edit(deciding(item), (old) => ({ ...without(old, "insurerId"), ...(action.insurerId === 0 ? {} : { insurerId: action.insurerId }) }));
      break;
    }
    case "answer": {
      const item = byId(action.id);
      if (item?.can.answer) edit(deciding(item), (old) => ({ ...old, answer: action.answer }));
      break;
    }
    case "endorsement": {
      const item = byId(action.id);
      if (item?.can.endorsement && item.endorsementChoices.includes(action.identifier)) edit(deciding(item), (old) => ({ ...old, endorsement: action.identifier }));
      break;
    }
    case "wording": {
      const item = byId(action.id);
      const identifier = action.wording.identifier.trim();
      if (!item?.can.wording || typedWordingReasons(action.wording, otherIdentifiers(review, item)).length > 0) break;
      const name = item.wordingFor ?? identifier;
      wordings.set(wordingKey(name), action.wording);
      // A wording says that the person wants the endorsement. A rule that names none gets this one.
      const isNamed = ({ wordingFor }: ReviewItem) => wordingFor !== null && wordingKey(wordingFor) === wordingKey(name);
      for (const one of review.items.filter((other) => other === item || (other.kind !== "rule" && isNamed(other)))) edit(deciding(one), (old) => ({ ...without(old, "isLeftOut", ...(one.kind === "rule" ? [] : ["isAccepted" as const])), ...(one.can.endorsement ? { endorsement: name } : {}) }));
      break;
    }
    case "no-wording": {
      const item = byId(action.id);
      if (item?.typed !== undefined && item.wordingFor !== null) wordings.delete(wordingKey(item.wordingFor));
      break;
    }
    case "set-back": {
      const item = byId(action.id);
      if (item === undefined) break;
      for (const { id, itemIds, chosen } of review.pairs) if (chosen !== null && itemIds.includes(item.id)) pairs.delete(id);
      const hasChanged = item.open.includes("changed");
      edit(item.sources.filter(({ asksDate }) => asksDate), (old) => without(old, "measuredAt"));
      edit(item.sources.filter(({ key }) => items.get(key)?.choice.amounts !== undefined), (old) => without(old, "amounts"));
      // The insurer of a covered rule is a choice about that rule only.
      // A text with no action asks again, also when the action put it at a rule with another choice.
      edit(item.sources.filter(({ isCovered }) => !isCovered), (old) => without(old, "insurerId", "endorsement", ...(hasChanged && old.action === undefined ? [] : ["action" as const, "isAccepted" as const, "isLeftOut" as const, "level" as const, "isGroupLevel" as const, "answer" as const])));
      break;
    }
    case "pair": {
      const pair = review.pairs.find(({ id }) => id === action.pairId);
      const keep = pair === undefined ? -1 : action.keep === "both" ? "both" : pair.itemIds.indexOf(action.keep);
      if (pair === undefined || (keep !== 0 && keep !== 1 && keep !== "both")) break;
      const sides = pair.itemIds.map((id) => byId(id)!);
      const isLost = (side: number) => keep !== "both" && keep !== side;
      // The choice for the pair takes the place of an earlier choice for an item. So the other side does not come back as an accepted one.
      sides.forEach((item, side) => settle(item, (old) => ({ ...without(old, "isLeftOut", ...(isLost(side) || item.isMixed ? ["isAccepted" as const] : [])), isInPair: true })));
      const keysOf = (isIn: (side: number) => boolean) => sides.flatMap((item, side) => (isIn(side) ? decidingKeys(item) : []));
      const kept = keysOf((side) => !isLost(side));
      // The choices for the other pairs in the list stay, because the item can be in more than one pair.
      keepSources(kept, (id) => !review.pairs.some((one) => one.id === id && one.chosen !== null));
      pairs.set(pair.id, { keep, kept, lost: keysOf(isLost) });
      break;
    }
    case "divide": {
      const item = byId(action.id);
      if (!item?.can.divide) break;
      const covered = item.sources.filter(({ isCovered }) => isCovered);
      const own = deciding(item);
      const apart = action.sourceId === undefined ? [...(own.length > 1 ? own : []), ...covered] : covered.filter(({ id }) => id === action.sourceId);
      edit(apart, (old) => ({ ...old, isAlone: true }));
      break;
    }
    case "join": {
      const item = byId(action.id);
      if (item?.can.join) edit(all.filter(({ key }) => (item.parts.length > 0 ? item.parts : decidingKeys(item)).includes(key)), (old) => without(old, "isAlone"));
      break;
    }
  }
  // A source with no choice for a pair any more has no mark. The entry of a result that is not there now stays, because it asks the person
  // about the new one.
  const present = new Set(all.map(({ key }) => key));
  const inPairs = new Set([...pairs.values()].flatMap(({ kept, lost }) => [...kept, ...lost]));
  for (const [key, entry] of items) {
    if (!entry.choice.isInPair || inPairs.has(key) || !present.has(key)) continue;
    const choice = without(entry.choice, "isInPair");
    if (Object.keys(choice).length === 0) items.delete(key);
    else items.set(key, { ...entry, choice });
  }
  return { items, pairs, wordings };
}

// The key of a wording that the person types for the item and did not use yet. Each item of the same endorsement has the same one. An item with
// no name has the key of its first source, with a space in front, so that no name can be the same.
export const draftKey = (item: Pick<ReviewItem, "wordingFor" | "sources">): string => (item.wordingFor === null ? ` ${decidingKeys(item)[0] ?? ""}` : wordingKey(item.wordingFor));

// The identifiers that the endorsement of the item cannot have.
export const otherIdentifiers = ({ items }: Pick<Review, "items">, item: Pick<ReviewItem, "id">): string[] => items.flatMap(({ id, endorsement }) => (endorsement === undefined || id === item.id ? [] : [endorsement.identifier]));
