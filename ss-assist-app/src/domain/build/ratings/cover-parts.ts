import type { QuestionSet } from "../../question-set/types";
import type { OpenWords } from "./items";
import { sentencesOf } from "./left-over";
import { contentWords, stemsOf } from "./price-words";
import { questionWords, ratedQuestions } from "./questions";
import type { RatingRead } from "./read";
import type { GivenCell, GivenCover, GivenItem } from "./reply";
import { hasWords, rowCells, wordsOf } from "./source-words";

// Two forms of a price that the reply cannot say as one rate of one cover (slice 12 Part B Task 24):
//
// - A rate for each kind of a thing, when the build asks one amount for each kind, such as the income of each kind of lesson. SchemeServe
//   multiplies one amount for each cover. So each row becomes a part of the cover, with its own amount. The model can also give a rate for each
//   row, each with the question of its amount.
// - A cover with the rate of another cover, such as "The rate is the stables rate". The cover gets a copy of that rate on its own amount, and
//   the person answers for it.
//
// Code makes them from the reply. The state keeps the reply.

// partOf: the cover of each part. asks: what the person must answer for an item that code made.
// copies: each copied rate, with the rate that it comes from.
export type MadeParts = { partOf: ReadonlyMap<string, string>; asks: ReadonlyMap<GivenItem, OpenWords>; copies: ReadonlyMap<GivenItem, { rate: GivenItem; cover: string }> };

const RATES: readonly GivenItem["basis"][] = ["rate-per-1000", "percent-of-sum-insured"];
const PRICES: readonly GivenItem["basis"][] = [...RATES, "flat-premium", "percent-of-premium"];
const key = (name: string) => name.trim().toLowerCase();
const isOf = (item: GivenItem, name: string) => item.cover !== null && key(item.cover) === key(name);
const stems = (text: string) => [...new Set(contentWords(text).flatMap(stemsOf))];

type Part = { cell: GivenCell; name: string; sum: string };

// Each priced row with the only amount that has all its words. isClear: the other words of these questions are the same, so nothing else makes
// them different.
function partsOf(item: GivenItem, chosen: GivenCover["chosenBy"], { units }: RatingRead, set: QuestionSet): { parts: Part[]; isClear: boolean } | undefined {
  const at = item.factors.findIndex(({ question }) => question === null);
  if (at === -1 || item.factors.some(({ question }, index) => index !== at && question !== chosen?.question)) return undefined;
  const cells = item.cells.filter(({ result }) => result === "number" || result === "refer");
  const { textOf } = questionWords(set);
  const amounts = [...ratedQuestions(set).values()].filter(({ controlType }) => controlType === "Money").map(({ name, table }) => ({ name, table, words: stems(textOf(name)) }));
  const found = cells.map((cell) => {
    const row = rowCells(units.get(cell.unitId)?.unit.text ?? "")[0] ?? cell.label;
    const words = stems(row);
    const own = words.length === 0 ? [] : amounts.filter((amount) => words.every((word) => amount.words.includes(word)));
    return own.length === 1 ? { cell, name: row, sum: own[0]!.name, table: own[0]!.table, rest: JSON.stringify(own[0]!.words.filter((word) => !words.includes(word)).sort()) } : undefined;
  });
  const parts = found.flatMap((part) => part ?? []);
  if (parts.length < 2 || parts.length < cells.length || cells.some(({ result }) => result !== "number")) return undefined;
  if (new Set(parts.map(({ sum }) => sum)).size < parts.length || new Set(parts.map(({ name }) => key(name))).size < parts.length || new Set(parts.map(({ table }) => table)).size > 1) return undefined;
  return { parts, isClear: new Set(parts.map(({ rest }) => rest)).size === 1 };
}

const list = new Intl.ListFormat("en-GB");

type OwnAmount = { item: GivenItem; name: string; sum: string; at: number };

// The rates of one cover, each with a money question of its own that takes each answer. Such a question chooses no row, so it is the amount of
// the rate. isOneTable: the rates are rows of one table. isClear: as for partsOf.
function amountsOf(rates: readonly GivenItem[], { units }: RatingRead, set: QuestionSet): { parts: OwnAmount[]; isClear: boolean; isOneTable: boolean } | undefined {
  const questions = ratedQuestions(set);
  const { textOf } = questionWords(set);
  const found = rates.flatMap((item) => {
    const own = item.factors.flatMap(({ question }, at) => (question !== null && questions.get(question)?.controlType === "Money" && item.cells.every(({ when }) => { const match = when[at]; return match !== undefined && match.answers === null && match.from === null && match.to === null; }) ? [{ sum: question, at }] : []));
    const unit = units.get(item.cells.find(({ result }) => result === "number")?.unitId ?? "")?.unit;
    if (own.length !== 1 || unit === undefined) return [];
    const row = unit.source === "row" ? (rowCells(unit.text)[0] ?? item.label) : item.label;
    const words = stems(row);
    const asked = stems(textOf(own[0]!.sum));
    const table = unit.source === "row" ? JSON.stringify([unit.sectionId, unit.header]) : undefined;
    return [{ item, name: row, ...own[0]!, place: questions.get(own[0]!.sum)?.table, table, hasRow: words.every((word) => asked.includes(word)), rest: JSON.stringify(asked.filter((word) => !words.includes(word)).sort()) }];
  });
  const count = (values: readonly unknown[]) => new Set(values).size;
  if (found.length < 2 || found.length < rates.length || count(found.map(({ sum }) => sum)) < found.length || count(found.map(({ place }) => place)) > 1) return undefined;
  const parts = count(found.map(({ name }) => key(name))) === found.length ? found : found.map((one) => ({ ...one, name: one.item.label }));
  if (count(parts.map(({ name }) => key(name))) < parts.length) return undefined;
  return { parts, isClear: found.every(({ hasRow }) => hasRow) && count(found.map(({ rest }) => rest)) === 1, isOneTable: found[0]!.table !== undefined && count(found.map(({ table }) => table)) === 1 };
}

// The rate of the only other cover that a sentence about this cover names, such as "the stables rate".
function sameRate(cover: GivenCover, items: readonly GivenItem[], covers: readonly GivenCover[], { units }: RatingRead): { rate: GivenItem; quote: string; other: string } | undefined {
  const sections = new Set(items.filter((item) => isOf(item, cover.name) || (item.covers?.length === 1 && key(item.covers[0]!) === key(cover.name))).flatMap(({ cells }) => cells).flatMap(({ unitId }) => units.get(unitId)?.unit.sectionId ?? []));
  const own = [...units.values()].filter(({ unit }) => sections.has(unit.sectionId) || hasWords(wordsOf(unit.sectionTitle), wordsOf(cover.name)));
  const names = [...new Map(covers.filter(({ name }) => key(name) !== key(cover.name)).map(({ name }) => [key(name), name])).values()];
  const found = own.flatMap(({ unit }) => sentencesOf(unit.text)).filter((text) => !/\b(?:not|never|no)\b/i.test(text)).flatMap((quote) => names.filter((name) => {
    const [words, wanted] = [wordsOf(quote), wordsOf(name)];
    return ["rate", "rates"].some((rate) => hasWords(words, [...wanted, rate]) || hasWords(words, [rate, "for", ...wanted]) || hasWords(words, [rate, "of", ...wanted]));
  }).map((other) => ({ quote: quote.trim().replace(/\.$/, ""), other })));
  const [first] = found;
  if (first === undefined || found.some(({ other }) => other !== first.other)) return undefined;
  const rates = items.filter((item) => RATES.includes(item.basis) && item.appliesTo === "new-business" && isOf(item, first.other));
  return rates.length === 1 ? { ...first, rate: rates[0]! } : undefined;
}

export function withParts(read: RatingRead, set: QuestionSet): RatingRead & { made: MadeParts } {
  if (read.made !== undefined) return { ...read, made: read.made };
  const partOf = new Map<string, string>();
  const asks = new Map<GivenItem, OpenWords>();
  const items = read.groups.flatMap((group) => group.items);
  const covers = read.groups.flatMap((group) => group.covers);
  const questions = ratedQuestions(set);
  const splits = new Map<GivenItem, { items: GivenItem[]; covers: GivenCover[] }>();
  const names = new Map<string, string[]>();
  for (const item of items) {
    if (!RATES.includes(item.basis) || item.appliesTo !== "new-business" || item.cover === null || names.has(key(item.cover))) continue;
    const { cover } = item;
    const chosenBy = covers.find((one) => key(one.name) === key(cover) && one.chosenBy !== null)?.chosenBy ?? null;
    const text = (question: string) => `"${questionWords(set).textOf(question)}"`;
    const askAmount = (name: string, sum: string): OpenWords => ({ reason: `The specification gives a rate for "${name}". The rating multiplies it by the answer of ${text(sum)}. Say if it is the same amount.`, does: "Use this amount" });
    const prices = items.filter((other) => PRICES.includes(other.basis) && other.appliesTo === "new-business" && isOf(other, cover));
    if (prices.length > 1) {
      // With two rates and one amount, nobody knows which one is for the parts.
      const amounts = prices.every(({ basis }) => RATES.includes(basis)) ? amountsOf(prices, read, set) : undefined;
      if (amounts === undefined) continue;
      const labels = amounts.parts.map(({ name }) => name);
      amounts.parts.forEach(({ item: rate, name, sum, at }, index) => {
        const own = `${cover}: ${name}`;
        const made: GivenItem = { ...rate, label: name, cover: own, factors: rate.factors.filter((_, place) => place !== at), cells: rate.cells.map((cell) => ({ ...cell, when: cell.when.filter((_, place) => place !== at) })) };
        // Rates in different places can have different loadings.
        if (!amounts.isOneTable && index === 0) asks.set(made, { reason: `The rating adds these rates of ${cover}: ${labels.map((label, place) => `"${label}" on the answer of ${text(amounts.parts[place]!.sum)}`).join(", and ")}. Each loading of ${cover} changes each of them. Say if this is correct.`, does: "Add them" });
        else if (amounts.isOneTable && !amounts.isClear) asks.set(made, askAmount(name, sum));
        partOf.set(own, cover);
        splits.set(rate, { items: [made], covers: [{ name: own, sumInsured: sum, chosenBy }] });
      });
      names.set(key(cover), labels.map((name) => `${cover}: ${name}`));
      continue;
    }
    const found = partsOf(item, chosenBy, read, set);
    if (found === undefined) continue;
    const own = found.parts.map(({ cell, name, sum }) => ({ name: `${cover}: ${name}`, sum, cell }));
    const made = own.map(({ name, cell }): GivenItem => ({ ...item, label: name, cover: name, factors: [], cells: [{ ...cell, when: [] }] }));
    own.forEach(({ name }) => partOf.set(name, cover));
    if (!found.isClear) made.forEach((one, index) => asks.set(one, askAmount(found.parts[index]!.name, own[index]!.sum)));
    names.set(key(cover), own.map(({ name }) => name));
    splits.set(item, { items: made, covers: own.map(({ name, sum }) => ({ name, sumInsured: sum, chosenBy })) });
  }
  const copies = new Map<GivenItem, GivenItem[]>();
  const sources = new Map<GivenItem, { rate: GivenItem; cover: string }>();
  for (const cover of new Map(covers.map((one) => [key(one.name), one])).values()) {
    const sum = covers.find((one) => key(one.name) === key(cover.name) && one.sumInsured !== null && questions.get(one.sumInsured)?.controlType === "Money")?.sumInsured;
    if (sum === undefined || items.some((item) => PRICES.includes(item.basis) && item.appliesTo === "new-business" && isOf(item, cover.name))) continue;
    const found = sameRate(cover, items, covers, read);
    if (found === undefined || splits.has(found.rate)) continue;
    const copy = { ...found.rate, label: `${cover.name}: ${found.rate.label}`, cover: cover.name };
    asks.set(copy, { reason: `The specification says: "${found.quote}". The rating uses the rate of ${found.other} on the answer of "${questionWords(set).textOf(sum!)}". Say if this is correct.`, does: "Use this rate" });
    sources.set(copy, { rate: found.rate, cover: found.other });
    copies.set(found.rate, [...(copies.get(found.rate) ?? []), copy]);
  }
  const expand = (list: readonly string[]) => list.flatMap((name) => names.get(key(name)) ?? [name]);
  const change = (item: GivenItem): GivenItem => {
    if (item.basis !== "loading" || names.size === 0) return item;
    if (item.cover !== null && names.has(key(item.cover))) return { ...item, target: "policy", cover: null, covers: expand([item.cover, ...(item.covers ?? []).filter((name) => key(name) !== key(item.cover ?? ""))]) };
    return item.covers === null || !item.covers.some((name) => names.has(key(name))) ? item : { ...item, covers: expand(item.covers) };
  };
  const groups = read.groups.map((group) => ({
    ...group,
    // The cover itself stays with no amount, because a smallest premium can name it.
    covers: [...group.covers.map((cover) => (names.has(key(cover.name)) ? { ...cover, sumInsured: null } : cover)), ...group.items.flatMap((item) => splits.get(item)?.covers ?? [])],
    items: group.items.flatMap((item) => splits.get(item)?.items ?? [change(item), ...(copies.get(item) ?? [])]),
  }));
  return { ...read, groups, made: { partOf, asks, copies: sources } };
}

// The names of the parts in one text, such as "Lessons: Group and Private".
export function coverNames(covers: readonly { name: string; partOf?: string }[]): string {
  return list.format([...new Set(covers.map(({ name, partOf }) => partOf ?? name))]);
}
