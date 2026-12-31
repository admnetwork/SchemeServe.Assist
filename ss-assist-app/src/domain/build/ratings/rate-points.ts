import type { QuestionSet } from "../../question-set/types";
import type { Cell, OpenWords, RatingItem, RatingSpec } from "./items";
import { sentencesOf } from "./left-over";
import { ratedQuestions } from "./questions";
import { columnHeader } from "./price-places";
import { numbersIn } from "./source-numbers";

// A percentage that goes on the rate, such as "add 0.15% to the rate" (slice 12 Part B Task 24). The model gives it as a loading, and a loading
// of 0.15% of the premium is almost nothing. SchemeServe has one rate for each premium. So each row of the rate gets a second row for the case,
// with the two numbers together. The rate table then has one more question, and the engine needs no new action.
//
// "Increase the rate by 15%" is a percentage of the premium, because it is much more than the rate itself. "Add 15% to the rate" and a percentage
// near the size of the rate can be each of the two. So the person answers for each form here.
//
// "1.5% of the sum insured" is a percentage of that thing, whatever its size. The rating has only a percentage of the premium, so it blocks.
//
// A text has too many forms for a list of words. So the size decides: each loading below 1%, and each one that is not larger than the largest
// rate of its covers as a percentage, blocks. It does not block when code made it points, or when the text says that it is on the premium.

const RATE = String.raw`(?:\w+\s+){0,3}rates?\b`;
const ON_RATE = new RegExp(String.raw`^\s*(?:%|per ?cent\b)\s*(?:(?:is|are)\s+)?(?:(?:added|more)\s+)?(?:on top of|onto|on|to)\s+(?:the|that|this|these|those|each|every|its|their|any|all)\s+${RATE}`, "i");
const RATE_BY = /\brates?\b[^.;%\d]*\bby\s*$/i;
const POINTS = /^\s*(?:%\s*)?(?:percentage|per ?cent)\s+points?\b/i;

const placesOf = (text: string, value: string) =>
  [...text.matchAll(/\d[\d,]*(?:\.\d+)?/g)].filter(([number]) => Number(number.replaceAll(",", "")) === Number(value)).map((match) => ({ before: text.slice(0, match.index), after: text.slice(match.index + match[0].length) }));

// The header of the column that has the number.
const headerOf = ({ source }: RatingItem, cell: Cell, value: string) =>
  (source.header ?? []).flatMap((row) => columnHeader(cell.source ?? source.text, row.split(" | "), Number(value)) ?? []);

// "0.5% to the premium", directly after the number, or in the header of a table.
const ON_PREMIUM = String.raw`(?:%|per ?cent(?:age)?\b)\s*(?:(?!rates?\b)[a-z]+\s+){0,2}(?:to|of|off)\s+the\s+premium\b(?!\s+rates?\b)`;
const AFTER_IS_PREMIUM = new RegExp(String.raw`^\s*${ON_PREMIUM}`, "i");
const HEADER_IS_PREMIUM = new RegExp(ON_PREMIUM, "i");
const isOnPremium = (item: RatingItem, cell: Cell, value: string) =>
  placesOf(cell.source ?? item.source.text, value).some(({ after }) => AFTER_IS_PREMIUM.test(after)) || headerOf(item, cell, value).some((text) => HEADER_IS_PREMIUM.test(text));
// What a percentage is of: the words directly after "of", up to the end of their part of the sentence.
const OF_THING = String.raw`(?:%|per ?cent(?:age)?\b)\s*of\s+([^.,;:()|\n]+)`;
const AFTER_OF = new RegExp(String.raw`^\s*${OF_THING}`, "i");
const HEADER_OF = new RegExp(OF_THING, "i");
const IS_PREMIUM = /^(?:(?:the|its|their|this|that|each|every|any|all)\s+)?(?:(?!of\b)[a-z'-]+\s+)?premiums?\b(?!\s+rates?\b)/i;
type OfThing = { quote: string; value: string; thing: string };
function ofThing(item: RatingItem, cells: readonly (Cell & { state: "built" })[]): OfThing | undefined {
  return cells.flatMap((cell): OfThing[] => {
    const { value } = cell;
    const text = cell.source ?? item.source.text;
    const found = [
      ...sentencesOf(text).flatMap((quote) => placesOf(quote, value).map(({ after }) => ({ quote, thing: AFTER_OF.exec(after)?.[1] }))),
      ...headerOf(item, cell, value).map((header) => ({ quote: header, thing: HEADER_OF.exec(header)?.[1] })),
    ];
    return found.flatMap(({ quote, thing }) => (thing === undefined || IS_PREMIUM.test(thing) ? [] : [{ quote: quote.replace(/\.$/, ""), value, thing: thing.trim() }]));
  })[0];
}
// A rate for each £1,000 is ten times its percentage.
const percentOf = (basis: RatingItem["basis"], value: string) => (basis === "per-1000" ? Math.round(Number(value) * 1e5) / 1e6 : Number(value));

// isToRate: "to the rate". Without it, the text has only "increase the rate by".
type Said = { quote: string; value: string; isPoints: boolean; isToRate: boolean };
function saidOf(item: RatingItem, value: string): Said | undefined {
  return sentencesOf(item.source.text).flatMap((sentence): Said[] => {
    const places = placesOf(sentence, value);
    const isPoints = places.some(({ after }) => POINTS.test(after));
    const isToRate = places.some(({ after }) => ON_RATE.test(after));
    const isRateBy = places.some(({ before, after }) => RATE_BY.test(before) && /^\s*(?:%|per ?cent)/i.test(after));
    return isPoints || isToRate || isRateBy ? [{ quote: sentence.replace(/\.$/, ""), value, isPoints, isToRate }] : [];
  })[0];
}

// It is text work, so it loses no decimal. Undefined: the result is below 0.
export function plusPoints(rate: string, points: string, isLess: boolean): string | undefined {
  const [a, b] = [rate, points].map((text) => text.split(".")) as [string[], string[]];
  const size = Math.max(a[1]?.length ?? 0, b[1]?.length ?? 0);
  const [first, second] = [a, b].map(([whole = "0", part = ""]) => BigInt(whole + part.padEnd(size, "0"))) as [bigint, bigint];
  const total = isLess ? first - second : first + second;
  if (total < 0n) return undefined;
  const digits = String(total).padStart(size + 1, "0");
  return size === 0 ? digits : `${digits.slice(0, -size)}.${digits.slice(-size)}`;
}

// The rate with a second row for each case of the loading. Undefined: Assist cannot build it.
function withPoints(rate: RatingItem, extra: RatingItem, set: QuestionSet): RatingItem | undefined {
  const questions = ratedQuestions(set);
  const names = new Set(rate.factors.map(({ question }) => question));
  if (rate.basis !== "percent" || rate.bands !== undefined || rate.choice !== undefined || rate.copyOf !== undefined || rate.cells.some(({ plus }) => plus)) return undefined;
  if (extra.factors.length === 0 || extra.factors.some(({ question, kind }) => kind !== "answers" || names.has(question))) return undefined;
  const tables = new Set([...rate.factors, ...extra.factors].flatMap(({ question }) => questions.get(question)?.table ?? []));
  if (tables.size > 1) return undefined;
  const cells: Cell[] = [];
  const any = extra.factors.map(() => ({ kind: "any" as const }));
  for (const cell of rate.cells) {
    if (cell.state !== "built") {
      cells.push({ ...cell, when: [...cell.when, ...any] });
      continue;
    }
    const plain = cells.length;
    const others = extra.cells.filter(({ state }) => state === "not-built");
    // The row without the points comes first, because the other rows take their number from it.
    others.forEach((one) => void cells.push({ ...cell, when: [...cell.when, ...one.when] }));
    for (const one of extra.cells) {
      if (one.state === "not-built") continue;
      if (one.state === "decision" || others.length === 0) return undefined;
      const base = { label: `${cell.label}, ${one.label}`, when: [...cell.when, ...one.when], source: [cell.source, one.source].filter((text) => text !== undefined).join("\n") };
      if (one.state === "refer") { cells.push({ ...base, state: "refer" }); continue; }
      const value = plusPoints(cell.value, one.value, one.discount === true);
      if (value === undefined) return undefined;
      cells.push({ ...base, state: "built", value, plus: { cell: plain, value: one.value, ...(one.discount ? { isLess: true as const } : {}) }, ...(cell.alsoRefers || one.alsoRefers ? { alsoRefers: true as const } : {}) });
    }
  }
  const given = cells.flatMap((cell) => (cell.state === "built" && cell.plus !== undefined ? [cell.value] : []));
  const join = <One>(a: readonly One[] | undefined, b: readonly One[] | undefined) => [...(a ?? []), ...(b ?? [])];
  const [openWords, leftTexts, around] = [join(rate.openWords, extra.openWords), join(rate.leftTexts, extra.leftTexts), join(rate.around, extra.around)];
  return {
    ...rate,
    factors: [...rate.factors, ...extra.factors],
    cells,
    given: [...(rate.given ?? []), ...given],
    source: { ...rate.source, text: `${rate.source.text}\n${extra.source.text}` },
    ...(openWords.length === 0 ? {} : { openWords }),
    ...(leftTexts.length === 0 ? {} : { leftTexts }),
    ...(around.length === 0 ? {} : { around }),
  };
}

export function addPoints(all: readonly RatingItem[], covers: RatingSpec["covers"], set: QuestionSet): RatingItem[] {
  let items = [...all];
  const questions = ratedQuestions(set);
  for (const extra of all) {
    const built = extra.cells.flatMap((cell) => (cell.state === "built" ? [cell] : []));
    const [first] = built;
    if (extra.basis !== "loading" || extra.share !== undefined || extra.isFactor || first === undefined) continue;
    const rates = items.filter(({ basis, target }) => (basis === "percent" || basis === "per-1000") && target.kind === "cover" && (extra.covers === undefined || extra.covers.includes(target.cover)));
    const found = rates.flatMap(({ basis, cells }) => cells.flatMap((cell) => (cell.state === "built" ? [{ percent: percentOf(basis, cell.value), text: basis === "percent" ? `${cell.value}%` : `£${cell.value} for each £1,000, which is ${percentOf(basis, cell.value)}%` }] : [])));
    const top = found.reduce((most, one) => (one.percent > most.percent ? one : most), { percent: 0, text: "" });
    const largest = top.percent;
    const addAsk = (reason: string) => {
      const ask: OpenWords = { reason, does: "Use a percentage of the premium" };
      items = items.map((item) => (item === extra ? { ...item, asks: [...(item.asks ?? []), ask] } : item));
    };
    const other = ofThing(extra, built);
    if (other !== undefined) {
      addAsk(`The specification says: "${other.quote}". There, ${other.value}% is a percentage of "${other.thing}". The rating uses ${other.value}% of the premium, and the price is then wrong. Say if this is correct, or change the rates.`);
      continue;
    }
    const all = built.map(({ value }) => saidOf(extra, value));
    const said = all.find((one) => one !== undefined);
    if (said === undefined) {
      const small = built.find((cell) => Number(cell.value) > 0 && (Number(cell.value) < 1 || Number(cell.value) <= largest) && !isOnPremium(extra, cell, cell.value));
      if (small === undefined) continue;
      const quote = sentencesOf(small.source ?? extra.source.text).find((sentence) => numbersIn(sentence).has(Number(small.value))) ?? extra.label;
      addAsk(`The specification says: "${quote.replace(/\.$/, "")}". The rating uses ${small.value}% of the premium. ${Number(small.value) <= largest ? `The largest rate of these covers is ${top.text}, so` : "This is almost nothing, so"} the text can mean that ${small.value}% goes on the rate, and the price is then wrong. Say if this is correct, or change the rates.`);
      continue;
    }
    // Ten times the rate and more is a percentage of the premium, but not a loading that is almost nothing, and not "to the rate".
    const isMuchMore = ({ value }: { value: string }) => Number(value) >= 1 && Number(value) >= largest * 10;
    if (largest > 0 && built.every(isMuchMore) && !all.some((one) => one?.isPoints || one?.isToRate)) continue;
    const isOne = (rate: RatingItem) => rates.filter(({ target }) => target.kind === "cover" && rate.target.kind === "cover" && target.cover === rate.target.cover).length === 1;
    const isOfPolicy = (rate: RatingItem) => { const sum = covers.find(({ name }) => rate.target.kind === "cover" && name === rate.target.cover)?.sumInsured; return sum !== undefined && questions.get(sum)?.table === undefined; };
    const canBuild = extra.covers !== undefined && extra.appliesTo === undefined && built.every(({ value }, index) => all[index] !== undefined && (all[index].isPoints || Number(value) <= largest)) &&
      rates.length === extra.covers.length && rates.every((rate) => isOne(rate) && rate.appliesTo === undefined && !items.some(({ copyOf }) => copyOf?.item === rate.id) && !(isOfPolicy(rate) && extra.factors.some(({ question }) => questions.get(question)?.table !== undefined)));
    const made = canBuild ? rates.map((rate) => withPoints(rate, extra, set)) : [];
    if (made.length === 0 || made.includes(undefined)) {
      // Ten times the rate and more can be each of the two.
      const isLarge = !said.isPoints && largest > 0 && isMuchMore(said);
      addAsk(isLarge
        ? `The specification says: "${said.quote}". The rating uses ${said.value}% of the premium. The text can also mean that ${said.value}% goes on the rate, and the price is then wrong. Say if this is correct, or change the rates.`
        : `The specification says: "${said.quote}". Assist cannot add it to the rate here, so the rating uses ${said.value}% of the premium, and the price is then wrong. Leave this item out, or change the rates.`);
      continue;
    }
    items = items.filter((item) => item !== extra).map((item) => {
      const next = made[rates.indexOf(item)];
      if (next === undefined) return item;
      const cell = next.cells.find(({ plus }) => plus);
      const from = cell?.plus === undefined ? undefined : next.cells[cell.plus.cell];
      const example = cell?.state === "built" && from?.state === "built" ? `, so ${from.value}% becomes ${cell.value}%` : "";
      const verb = first.discount ? `takes ${first.value}% off the rate` : `adds ${first.value}% to the rate`;
      return { ...next, asks: [...(extra.asks ?? []), ...(next.asks ?? []), { reason: `The specification says: "${said.quote}". The rating ${verb}${example}. It is no percentage of the premium. Say if this is correct.`, does: "Add it to the rate" }] };
    });
  }
  return items;
}

// After a change of the first row by the person, the rows that come from it get the new number. A row that the person changed keeps its own.
export function followRows(item: RatingItem): void {
  item.cells.forEach((cell, index) => {
    const first = cell.plus === undefined ? undefined : item.cells[cell.plus.cell];
    if (cell.plus === undefined || cell.edited || !first?.edited) return;
    const value = first.state === "built" ? plusPoints(first.value, cell.plus.value, cell.plus.isLess === true) : undefined;
    const { label, when, source, plus } = cell;
    item.cells[index] = { label, when, ...(source === undefined ? {} : { source }), plus, edited: true, ...(first.state === "built" ? (value === undefined ? { state: "decision", reason: "The rate is below 0." } : { state: "built", value }) : { state: "refer" }) };
    if (value !== undefined) item.given = [...(item.given ?? []), value];
  });
}
