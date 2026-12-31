import type { GivenResult } from "../../domain/build/rules/match-reply";
import type { MatchedUnit } from "../../domain/build/rules/match";
import { ALL_ROWS_TEXT, type RuleTest } from "../../domain/build/rules/result";
import { promoted, type ItemState, type Review, type ReviewPair, type ReviewSource } from "../../domain/build/rules/review";
import { decidingKeys } from "../../domain/build/rules/review-choice";
import type { SpecUnit } from "../../domain/build/rules/units";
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

const plainWords = (text: string) => text.replace(/\s+/g, " ").trim();
const MAX_NAME = 120;
const short = (text: string) => (text.length > MAX_NAME ? `${text.slice(0, MAX_NAME)}…` : text);

// The quoted words of the first text, with no cut.
const wordsOfFirst = ({ sources: [source] }: Row) => (source === undefined || source.quote === null ? null : plainWords(source.unit.text.slice(source.quote.start, source.quote.end)));

// The name of an item on the page. A long text has no cut there, because the person must read it.
export function titleOf(row: Row): string {
  const [name, words] = [nameOf(row), wordsOfFirst(row)];
  return words !== null && short(words) === name ? words : name;
}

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

// The name of each item. Items with the same words also have their place, or else a number, so each control has its own name.
export function namesOf(rows: readonly Row[]): Map<string, string> {
  const words = new Map(rows.map((row) => [row.id, nameOf(row)]));
  const countBy = (names: Iterable<string>) => {
    const counts = new Map<string, number>();
    for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
    return counts;
  };
  const same = countBy(words.values());
  const withPlace = rows.map((row): [string, string] => {
    const name = words.get(row.id) ?? "";
    const [source] = row.sources;
    return [row.id, (same.get(name) ?? 0) < 2 || source === undefined ? name : `${name} (${source.reference ?? source.unit.sectionTitle})`];
  });
  const used = new Map<string, number>();
  const stillSame = countBy(withPlace.map(([, name]) => name));
  return new Map(
    withPlace.map(([id, name]) => {
      if ((stillSame.get(name) ?? 0) < 2) return [id, name];
      const number = (used.get(name) ?? 0) + 1;
      used.set(name, number);
      return [id, `${name}, ${number}`];
    }),
  );
}

export type Cell = { heading: string; text: string; marks: { start: number; end: number }[] };

// The filled cells of a row of a table, with the quoted words marked. null: the text is not a row, or code does not find a cell in it.
export function cellsOf({ text, cells, header }: SpecUnit, quote: { start: number; end: number } | null): Cell[] | null {
  if (cells.length === 0) return null;
  const found: Cell[] = [];
  let from = 0;
  for (const [index, cell] of cells.entries()) {
    if (cell === "") continue;
    // The words of a cell have one space where its text can have more.
    const pattern = new RegExp(cell.split(" ").map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+"), "g");
    pattern.lastIndex = from;
    const match = pattern.exec(text);
    if (match === null) return null;
    const [start, end] = [match.index, match.index + match[0].length];
    from = end;
    const mark = quote === null ? null : { start: Math.max(quote.start, start) - start, end: Math.min(quote.end, end) - start };
    found.push({ heading: header[index] ?? "", text: match[0], marks: mark !== null && mark.end > mark.start ? [mark] : [] });
  }
  return found.length === 0 ? null : found;
}

// The texts that Assist did not read: the call failed, or it is still necessary.
export const isNotRead = ({ kind, reason, state }: Pick<Row, "kind" | "reason" | "state">): boolean => kind === "unit" && state !== "left-out" && (reason === "waiting" || reason === "failed");

type Counts = Review["counts"] & { notRead: number };

// review.ts counts a text with no rule, and a text that Assist did not read, as not built. Here each one has its own count, so the counts
// add up to the total. A text that waits can keep a result with a decision, and it then counts only as not read.
export function countsOf({ counts, items }: Pick<Review, "counts" | "items">): Counts {
  const withDecision = new Set(items.filter(({ state }) => state === "decision").flatMap(({ unitIds }) => unitIds));
  const notRead = [...new Set(items.filter(isNotRead).flatMap(({ unitIds }) => unitIds))];
  const both = notRead.filter((id) => withDecision.has(id)).length;
  return { ...counts, needsDecision: counts.needsDecision - both, notRead: notRead.length, notBuilt: counts.notBuilt - counts.noRule - (notRead.length - both) };
}

// The words of a text for its line in a closed item, so that the person can compare them with the rule. null: the item shows the text in
// another way, such as its title or the whole text.
export function quotedOf(row: Row, { quote, unit }: ReviewSource): string | null {
  if (quote === null && row.kind !== "fault") return null;
  // The quote has no cut, because the person compares it with the rule. A whole text can be a table.
  const words = quote === null ? short(plainWords(unit.text)) : plainWords(unit.text.slice(quote.start, quote.end));
  return words === titleOf(row) ? null : words;
}

// The untested texts of the sources that are not covered, each one time, with the words that say what the text is.
export function untestedOf({ sources, question }: Row): Map<string, string> {
  return new Map(sources.flatMap(({ untested, untestedKinds, isCovered, lacksAction }) => {
    if (untested === null || isCovered) return [];
    const only = (...names: string[]) => untestedKinds.length > 0 && untestedKinds.every((kind) => names.includes(kind));
    return [[untested, only("remark") ? RULES_TEXT.remark : lacksAction && question !== "no-action" && only("doubt", "remark") ? RULES_TEXT.actionElsewhere : RULES_TEXT.notTested] as const];
  }));
}

// The questions of the build that the person named for the texts of the rows.
export const namedFor = (rows: readonly Pick<Row, "unitIds">[], named: ReadonlyMap<string, string>): string[] => [...new Set(rows.flatMap(({ unitIds }) => unitIds.flatMap((id) => named.get(id) ?? [])))];

const isByLevel = ({ rule, state }: Row, { id }: ReviewSource): boolean => {
  const result = rule?.covers.find((cover) => cover.id === id)?.result;
  return state !== "left-out" && result?.kind === "refer" && result.authorityLevel === null && (rule?.levels.length ?? 0) > 0;
};

// The rules with a level that already refer the cases of referrals with no level, with the words of these referrals.
export function levelledRules(rows: readonly Row[]): { id: string; level: number; texts: string[] }[] {
  return rows.flatMap((row) => {
    const texts = row.sources.filter((source) => isByLevel(row, source)).map(({ quote, unit }) => short(plainWords(quote === null ? unit.text : unit.text.slice(quote.start, quote.end))));
    const level = row.rule?.levels[0];
    return texts.length === 0 || level === undefined ? [] : [{ id: row.id, level: row.rule?.result.authorityLevel ?? level, texts }];
  });
}

// True when each rule of the first list is in the second one. The order of the conditions has no effect.
function isSameRule(own: readonly (readonly RuleTest[])[], all: readonly (readonly RuleTest[])[]): boolean {
  const keyOf = (tests: readonly RuleTest[]) => JSON.stringify(tests.map(({ measure, question, column, operator, testValue, measuredAt }) => JSON.stringify([measure, question, column, operator, testValue, measuredAt])).sort());
  const keys = new Set(all.map(keyOf));
  return own.length > 0 && own.every((tests) => keys.has(keyOf(tests)));
}

// What the person must read at a covered text: it names no endorsement, or it is a narrower rule. The conditions can be narrower too.
export function coveredText(row: Row, source: ReviewSource): string {
  const [{ rule }, { id, isUnnamed }] = [row, source];
  const result = rule?.covers.find((cover) => cover.id === id)?.result;
  if (!isUnnamed) return isByLevel(row, source) ? RULES_TEXT.coveredByLevel : isSameRule(result?.rules ?? [], rule?.result.rules ?? []) ? RULES_TEXT.coveredSame : RULES_TEXT.covered;
  const own = result?.rules;
  return JSON.stringify(own) === JSON.stringify(rule?.result.rules) ? RULES_TEXT.unnamed : RULES_TEXT.unnamedInside;
}

// What each empty date does to a rule on an age or a period.
export const noDateTexts = ({ rule, dateQuestions }: Row): string[] => dateQuestions.map((one) => RULES_TEXT.noDate(one.text, { ...one, isDecline: rule?.result.kind === "decline" }));

// The texts that already refer some of the cases of a referral with no level, so that the person sees the two texts together.
export const narrowerTexts = (row: Row): string[] => row.narrower.map(({ level, source }) => RULES_TEXT.narrower(quotedOf(row, source) ?? titleOf(row), placeOf(source, null), level));

// The question about all rows, or null. When the text of the effect is on the page, the question does not say the effect again.
export function allRowsText(row: Row): string | null {
  if (!isOnAllRows(row)) return null;
  return row.sources.some(({ isCovered, untested }) => !isCovered && untested?.includes(ALL_ROWS_TEXT)) ? RULES_TEXT.rowsOrAll : RULES_TEXT.allRows;
}

// True when the only question is if the text is about one row or about all of them. The conditions then test each part of the text.
export const isOnlyRows = ({ sources }: Row): boolean => {
  const kinds = sources.flatMap(({ isCovered, untested, untestedKinds }) => (isCovered || untested === null ? [] : untestedKinds.length === 0 ? [null] : untestedKinds));
  return kinds.length > 0 && kinds.every((kind) => kind === "all-rows");
};

const isOnAllRows = ({ sources }: Row): boolean => sources.some(({ isCovered, untestedKinds }) => !isCovered && untestedKinds.includes("all-rows"));

// True for a text with no action that the choice of the person put at a rule of another text.
export const isJoined = ({ sources }: Row, { chosen }: Pick<Row["sources"][number], "chosen">): boolean => chosen !== null && sources.some((other) => other.decides && other.chosen === null);

// The place of a text, its level, and the number that Assist took from it.
export const placeOf = ({ unit, reference, proposed }: ReviewSource, level: number | null): string =>
  [RULES_TEXT.source(RULES_TEXT.place(unit.sectionTitle, reference), level), ...(proposed === null ? [] : [RULES_TEXT.tookNumber([proposed.number])])].join(" ");

// One choice of the person, for one item or for all the items of a group. ids has the items, or the pairs.
export type Made = { about: "build" | "level" | "measured-at" | "amount" | "insurer" | "endorsement" | "pair"; ids: readonly string[] };

// A later choice about the same thing takes the place of the earlier one, only for its own items.
export const withMade = (made: readonly Made[], next: Made): Made[] => [...made.map((one) => (one.about === next.about ? { ...one, ids: one.ids.filter((id) => !next.ids.includes(id)) } : one)).filter(({ ids }) => ids.length > 0), next];

// The decisions of the person: one for each choice that still applies to one of its items or pairs.
export function decidedCount(made: readonly Made[], rows: readonly Row[], pairs: readonly ReviewPair[]): number {
  const choices = new Map(rows.map(({ id, choice }) => [id, choice]));
  const chosen = new Set(pairs.flatMap((pair) => (pair.chosen === null ? [] : [pair.id])));
  const applies = ({ about, ids }: Made) =>
    ids.some((id) => {
      const choice = choices.get(id);
      if (about === "pair") return chosen.has(id);
      // 0 is any insurer, and that is no choice.
      return about === "build" ? choice?.isAccepted || choice?.isLeftOut : about === "level" ? choice?.level !== undefined : about === "amount" ? choice?.amounts !== undefined : about === "measured-at" ? choice?.measuredAt !== undefined : about === "endorsement" ? choice?.endorsement !== undefined : Boolean(choice?.insurerId);
    });
  return made.filter(applies).length;
}

// Each action makes new items. So the view draws only the items whose content changed.
const contents = new WeakMap<Row, string>();
export function sameRow(a: Row, b: Row): boolean {
  if (a === b) return true;
  const contentOf = (row: Row) => {
    const known = contents.get(row) ?? JSON.stringify(row);
    contents.set(row, known);
    return known;
  };
  return contentOf(a) === contentOf(b);
}

// The lists that the person opened or closed, and the count of the rows that each one shows.
export type ListState = { isOpen?: boolean; limit: number };

// What the view remembers between two results of the calls:
// - first: the items that needed a decision (review.ts has the same list for its order).
// - good: the results that had no fault at some time. A fault in one of these comes from a change of the questions.
export type Seen = { units: readonly MatchedUnit[]; first: ReadonlySet<string>; good: ReadonlySet<GivenResult> };
export const NOT_SEEN: Seen = { units: [], first: new Set(), good: new Set() };

export function seenNow(old: Seen, units: readonly MatchedUnit[], items: readonly Row[]): Seen {
  return { units, first: promoted(old.first, items), good: new Set([...old.good, ...units.flatMap(({ results }) => results.map(({ given }) => given))]) };
}

export const isBroken = ({ wrong }: Row, { good }: Seen): boolean => wrong !== undefined && good.has(wrong.given);

// One place in the list: an item, or the items that pairs or one text link.
export type Entry = { key: string; items: Row[]; pairs: ReviewPair[] };

// In a pair where one rule refers and the other one declines, the decline comes first, in each specification. If the person keeps the referral
// by mistake, SchemeServe can take a case that the specification declines.
const declinesFirst = (items: readonly Row[]): Row[] => [...items.filter(({ rule }) => rule?.result.kind === "decline"), ...items.filter(({ rule }) => rule?.result.kind !== "decline")];

export function entriesOf(items: readonly Row[], pairs: readonly ReviewPair[]): Entry[] {
  const linked = new Map<string, string[]>();
  for (const { itemIds: [a, b] } of pairs) {
    linked.set(a, [...(linked.get(a) ?? []), b]);
    linked.set(b, [...(linked.get(b) ?? []), a]);
  }
  const byText = new Map<string, string[]>();
  for (const { id, textId } of items) if (textId !== null) byText.set(textId, [...(byText.get(textId) ?? []), id]);
  for (const ids of byText.values()) for (const id of ids) linked.set(id, [...(linked.get(id) ?? []), ...ids.filter((other) => other !== id)]);
  const placed = new Set<string>();
  return items.flatMap(({ id }): Entry[] => {
    if (placed.has(id)) return [];
    const all = new Set([id]);
    for (const one of all) for (const other of linked.get(one) ?? []) all.add(other);
    for (const one of all) placed.add(one);
    const [own, asked] = [items.filter((item) => all.has(item.id)), pairs.filter(({ itemIds }) => all.has(itemIds[0]))];
    return [{ key: id, items: asked.some(({ kind }) => kind === "conflict") ? declinesFirst(own) : own, pairs: asked }];
  });
}

export type Filters = { state: StateFilter; kind: RowKind | "all"; search: string };
export const NO_FILTERS: Filters = { state: "all", kind: "all", search: "" };
export const isFiltered = ({ state, kind, search }: Filters) => state !== "all" || kind !== "all" || search.trim() !== "";

const textOf = (row: Row) => [nameOf(row), row.rule?.result.reason ?? "", row.endorsement?.text ?? "", ...row.sources.flatMap(({ unit }) => [unit.sectionTitle, unit.text])].join("\n").toLowerCase();

// kept has the items that had the state at the last change of a filter. So an item that the person decides does not go away.
export function agreesWith({ state, kind, search }: Filters, kept: ReadonlySet<string>): (row: Row) => boolean {
  const words = search.trim().toLowerCase();
  return (row) => (state === "all" || row.state === state || kept.has(row.id)) && (kind === "all" || kindOf(row) === kind) && (words === "" || textOf(row).includes(words));
}

export function filtered(entries: readonly Entry[], filters: Filters, kept: ReadonlySet<string>): Entry[] {
  const agrees = agreesWith(filters, kept);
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
