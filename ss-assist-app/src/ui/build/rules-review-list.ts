import type { GivenResult } from "../../domain/build/rules/match-reply";
import type { MatchedUnit } from "../../domain/build/rules/match";
import { promoted, type ItemState, type ReviewPair } from "../../domain/build/rules/review";
import { decidingKeys } from "../../domain/build/rules/review-choice";
import { wordsText } from "../../domain/rules/words";
import { RULES_TEXT } from "./rules-review-text";
import type { RulesReview } from "./useRulesReview";

// The list of the review of the rules (slice 18 Task 8b): the groups, the pairs that show side by side, and the filters. It is pure.
// useRulesReview gives the items and their order.

export type Row = RulesReview["items"][number];

// The rows of a group on the page at first, and the rows that each "Show more" adds.
export const PAGE_ROWS = 20;

const KINDS = ["refer", "decline", "trigger", "endorsement", "warning", "text"] as const;
export type RowKind = (typeof KINDS)[number];
export const GROUPS = ["broken", "decisions", ...KINDS] as const;
export type GroupId = (typeof GROUPS)[number];
export const STATE_FILTERS = ["all", "decision", "built", "left-out", "not-built"] as const satisfies readonly ("all" | ItemState)[];
export type StateFilter = (typeof STATE_FILTERS)[number];
export { KINDS };

// A result of the model that code could not check has the kind that the model gave.
export function kindOf({ kind, rule, wrong }: Row): RowKind {
  if (kind === "endorsement" || kind === "refused" || kind === "no-record") return "endorsement";
  if (kind === "warning") return "warning";
  const given = rule?.result.kind ?? wrong?.given.kind;
  if (given === "refer" || given === "decline" || given === "warning" || given === "endorsement") return given;
  return given === "endorsement-trigger" ? "trigger" : "text";
}

const MAX_NAME = 120;
const short = (text: string) => (text.length > MAX_NAME ? `${text.slice(0, MAX_NAME)}…` : text);

// The rule in words, or else the first words of the text.
export function nameOf({ kind, words, rule, endorsement, refused, sources }: Row): string {
  const record = endorsement ?? refused;
  if (record !== undefined) return RULES_TEXT.endorsement(record.identifier, record.title);
  if (kind === "no-record") return RULES_TEXT.endorsement(rule?.result.endorsement ?? "", "");
  const [first] = words;
  if (first) return `${wordsText(first)}${words.length > 1 ? ` (+${words.length - 1})` : ""}`;
  const [source] = sources;
  return source === undefined ? RULES_TEXT.noWords : short((source.quote === null ? source.unit.text : source.unit.text.slice(source.quote.start, source.quote.end)).replace(/\s+/g, " ").trim());
}

// What the view remembers between two results of the calls:
// - first: the items that needed a decision (review.ts has the same list for its order).
// - good: the results that had no fault at some time. A fault in one of these comes from a change of the questions.
export type Seen = { units: readonly MatchedUnit[]; first: ReadonlySet<string>; good: ReadonlySet<GivenResult> };
export const NOT_SEEN: Seen = { units: [], first: new Set(), good: new Set() };

export function seenNow(old: Seen, units: readonly MatchedUnit[], items: readonly Row[]): Seen {
  return { units, first: promoted(old.first, items), good: new Set([...old.good, ...units.flatMap(({ results }) => results.map(({ given }) => given))]) };
}

export const isBroken = ({ wrong }: Row, { good }: Seen): boolean => wrong !== undefined && good.has(wrong.given);

// One place in the list: an item, or the items that pairs link, which show side by side.
export type Entry = { key: string; items: Row[]; pairs: ReviewPair[] };

export function entriesOf(items: readonly Row[], pairs: readonly ReviewPair[]): Entry[] {
  const linked = new Map<string, string[]>();
  for (const { itemIds: [a, b] } of pairs) {
    linked.set(a, [...(linked.get(a) ?? []), b]);
    linked.set(b, [...(linked.get(b) ?? []), a]);
  }
  const placed = new Set<string>();
  return items.flatMap(({ id }) => {
    if (placed.has(id)) return [];
    const all = new Set([id]);
    for (const one of all) for (const other of linked.get(one) ?? []) all.add(other);
    for (const one of all) placed.add(one);
    return [{ key: id, items: items.filter((item) => all.has(item.id)), pairs: pairs.filter(({ itemIds }) => all.has(itemIds[0])) }];
  });
}

export type Filters = { state: StateFilter; kind: RowKind | "all"; search: string };
export const NO_FILTERS: Filters = { state: "all", kind: "all", search: "" };
export const isFiltered = ({ state, kind, search }: Filters) => state !== "all" || kind !== "all" || search.trim() !== "";

const textOf = (row: Row) => [nameOf(row), row.rule?.result.reason ?? "", row.endorsement?.text ?? "", ...row.sources.flatMap(({ unit }) => [unit.sectionTitle, unit.text])].join("\n").toLowerCase();

// kept has the items that had the state at the last change of a filter. So an item that the person decides does not go away.
export function filtered(entries: readonly Entry[], { state, kind, search }: Filters, kept: ReadonlySet<string>): Entry[] {
  const words = search.trim().toLowerCase();
  const agrees = (row: Row) => (state === "all" || row.state === state || kept.has(row.id)) && (kind === "all" || kindOf(row) === kind) && (words === "" || textOf(row).includes(words));
  return entries.filter(({ items }) => items.some(agrees));
}

export type Group = { id: GroupId; entries: Entry[]; count: number };

// The rules that Assist can no longer build, then the items that needed a decision, and then each kind. asked has the texts that the person
// added a question for.
export function groupsOf(entries: readonly Entry[], seen: Seen, asked: ReadonlySet<string>): Group[] {
  const isFirst = (row: Row) => row.unitIds.some((id) => asked.has(id)) || decidingKeys(row).some((key) => seen.first.has(key));
  const groupOf = ({ items }: Entry): GroupId => (items.some((row) => isBroken(row, seen)) ? "broken" : items.some(isFirst) ? "decisions" : (items.map(kindOf)[0] ?? "text"));
  const byGroup = new Map<GroupId, Entry[]>();
  for (const entry of entries) {
    const id = groupOf(entry);
    const own = byGroup.get(id);
    if (own === undefined) byGroup.set(id, [entry]);
    else own.push(entry);
  }
  return GROUPS.flatMap((id) => {
    const own = byGroup.get(id);
    return own === undefined ? [] : [{ id, entries: own, count: own.reduce((sum, { items }) => sum + items.length, 0) }];
  });
}
