import type { Review, ReviewItem, ReviewPair, ReviewSource } from "./review";

// The choices of the person in the review of the rules (slice 18 Task 8a). Only decide changes them, so code never chooses.
//
// A choice belongs to one source of an item, with the content of its result. The key of a source holds both. When a new match call or a
// change of the question set changes the result, the key changes too, so the choice does not move to the new result. The old entry stays.
// It shows that the person must decide again, and it applies again when the old result comes back.

// - level: the authority level of a referral with no level, or with more than one.
// - insurerId: absent for any insurer.
// - isAlone: the person divided the item, so this source is an item of its own.
// - inPair: the side that a choice for a pair gave to the source. The pair itself has the choice. This shows what to ask again when the
//   pair goes away.
export type Choice = { isAccepted?: true; isLeftOut?: true; level?: number; insurerId?: number; isAlone?: true; inPair?: "kept" | "lost" };

// beside has the keys of the sources of the same unit at the time of the choice. A source that was there is not a new result.
type Entry = { unitId: string; beside: readonly string[]; choice: Choice };
// keep is the side that stays. sides has the keys of the sources of each side.
type PairEntry = { keep: 0 | 1 | "both"; sides: readonly [readonly string[], readonly string[]] };
// items is by the key of a source, and pairs by the id of a pair.
export type ReviewChoices = { items: ReadonlyMap<string, Entry>; pairs: ReadonlyMap<string, PairEntry> };

export const NO_CHOICES: ReviewChoices = { items: new Map(), pairs: new Map() };

// - accept: build the item as it is, also with no exception for an "untested" text. For a unit that code could not read, it says that the
//   person read the unit.
// - set-back: the item has no choice, and each pair with it is open. A divided item stays divided.
// - join: puts the parts of a divided item together.
export type ReviewAction =
  | { do: "accept" | "leave-out"; ids: readonly string[] }
  | { do: "set-back" | "divide" | "join"; id: string }
  | { do: "level"; ids: readonly string[]; level: number }
  | { do: "insurer"; id: string; insurerId: number }
  | { do: "pair"; pairId: string; keep: string };

const isLevel = (level: number) => Number.isInteger(level) && level >= 1 && level <= 10;
const without = (choice: Choice, ...names: (keyof Choice)[]): Choice => Object.fromEntries(Object.entries(choice).filter(([name]) => !names.includes(name as keyof Choice)));

export const decidingKeys = ({ sources }: Pick<ReviewItem, "sources">) => sources.filter(({ decides }) => decides).map(({ key }) => key);

// An action that the item does not permit changes nothing.
export function decide(choices: ReviewChoices, review: Pick<Review, "items" | "pairs">, action: ReviewAction): ReviewChoices {
  const items = new Map(choices.items);
  const pairs = new Map(choices.pairs);
  const all = review.items.flatMap(({ sources }) => sources);
  const byId = (id: string) => review.items.find((item) => item.id === id);

  const edit = (sources: readonly ReviewSource[], change: (old: Choice) => Choice) => {
    for (const { key, unitId } of sources) {
      const choice = change(items.get(key)?.choice ?? {});
      if (Object.keys(choice).length === 0) items.delete(key);
      else items.set(key, { unitId, beside: all.filter((one) => one.unitId === unitId).map((one) => one.key), choice });
    }
  };
  const editItem = (item: ReviewItem, change: (old: Choice) => Choice) =>
    // The sources can have different choices after a join. The new choice is then the only one.
    edit(item.sources.filter(({ decides }) => decides), (old) => change(item.isMixed ? without(old, "isAccepted", "isLeftOut", "level") : old));
  // Sets the side of each item of a pair again, after a change of the pairs.
  const markPair = ({ itemIds }: ReviewPair) => {
    for (const item of itemIds.flatMap((id) => byId(id) ?? [])) {
      const own = review.pairs.flatMap((pair) => {
        const entry = pairs.get(pair.id);
        return entry !== undefined && pair.itemIds.includes(item.id) ? [entry.keep === "both" || pair.itemIds[entry.keep] === item.id] : [];
      });
      editItem(item, (old) => ({ ...without(old, "inPair"), ...(own.length === 0 ? {} : { inPair: own.includes(false) ? "lost" : "kept" }) }));
    }
  };

  switch (action.do) {
    case "accept":
    case "leave-out":
      for (const item of action.ids.flatMap((id) => byId(id) ?? [])) {
        if (action.do === "accept" && item.can.accept) editItem(item, (old) => ({ ...without(old, "isLeftOut"), isAccepted: true }));
        if (action.do === "leave-out" && item.can.leaveOut) editItem(item, (old) => ({ ...without(old, "isAccepted"), isLeftOut: true }));
      }
      break;
    case "level":
      if (isLevel(action.level)) for (const item of action.ids.flatMap((id) => byId(id) ?? [])) if (item.can.level) editItem(item, (old) => ({ ...old, level: action.level }));
      break;
    case "insurer": {
      const item = byId(action.id);
      if (item?.can.insurer && Number.isInteger(action.insurerId) && action.insurerId >= 0) edit(item.sources, (old) => ({ ...without(old, "insurerId"), ...(action.insurerId === 0 ? {} : { insurerId: action.insurerId }) }));
      break;
    }
    case "set-back": {
      const item = byId(action.id);
      if (item === undefined) break;
      const own = review.pairs.filter(({ itemIds }) => itemIds.includes(item.id));
      for (const { id } of own) pairs.delete(id);
      own.forEach(markPair);
      edit(item.sources, ({ isAlone }) => (isAlone ? { isAlone } : {}));
      break;
    }
    case "pair": {
      const pair = review.pairs.find(({ id }) => id === action.pairId);
      const keep = pair === undefined ? -1 : action.keep === "both" ? "both" : pair.itemIds.indexOf(action.keep);
      if (pair === undefined || (keep !== 0 && keep !== 1 && keep !== "both")) break;
      const sides = pair.itemIds.map((id) => byId(id)!);
      pairs.set(pair.id, { keep, sides: [decidingKeys(sides[0]!), decidingKeys(sides[1]!)] });
      // The choice for the pair takes the place of an earlier choice for an item. So the other side does not come back as an accepted one.
      sides.forEach((item, side) => editItem(item, (old) => without(old, "isLeftOut", ...(keep === "both" || keep === side ? [] : ["isAccepted" as const]))));
      markPair(pair);
      break;
    }
    case "divide": {
      const item = byId(action.id);
      if (item?.can.divide) edit(item.sources, (old) => ({ ...old, isAlone: true }));
      break;
    }
    case "join": {
      const item = byId(action.id);
      if (item?.can.join) edit(all.filter(({ key }) => item.parts.includes(key)), (old) => without(old, "isAlone"));
      break;
    }
  }
  return { items, pairs };
}
