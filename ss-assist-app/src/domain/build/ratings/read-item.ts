import { DATE_QUESTION_TYPES, parseControlType } from "../../question-set/control-types";
import type { QuestionSet } from "../../question-set/types";
import type { SpecUnit } from "../rules/units";
import { specQuoteFinder } from "../spec-quote";
import { checkItems } from "./check-items";
import type { BandRates, Basis, Cell, Cover, Match, OpenWords, RatingItem, ShareOn } from "./items";
import { questionWords, ratedQuestions, stepOf, type RatedQuestion } from "./questions";
import type { GivenCell, GivenCover, GivenItem, GivenMatch } from "./reply";
import { defaultOf, factOf } from "./choice";
import { closeSmallGaps } from "./band-gaps";
import { countedOf, OF_WHOLE, type PriceText } from "./each-thing";
import { eachThing, sentencesOf } from "./left-over";
import { columnHeader, hasMixedUnits } from "./price-places";
import { isFree } from "./price-words";
import { givenRates, hasOneNumber, normalRate } from "./normal-rate";
import { referHigherNumbers } from "./higher-numbers";
import { referUnnamed, type SpecText } from "./no-rate";
import { numbersIn, PLAIN_NUMBER } from "./source-numbers";
import { SUM_OF_ALL, sumOf } from "./slice-sums";
import { toCome } from "./to-come";
import { asPercentages } from "./factor-words";
import { withRowCount } from "./row-count";
import { itemInPlace } from "./same-question";
import { isProse, sentencesFor } from "./sentences";
import { readBands } from "./slices";
import { coverPhrase, hasWords, wordsOf } from "./source-words";

// One item of a reply as a rating item, with its checks (slice 12 Part B Task 19).
//
// - built: the rating can use it.
// - aside: the item is read, and no rating can use it yet. reasons says why. The person sees it.
// - wrong: it has a fault. The model gets the faults one time.

export type ReadItem =
  | { state: "built"; given: GivenItem; item: RatingItem }
  | { state: "aside"; given: GivenItem; reasons: string[] }
  | { state: "wrong"; given: GivenItem; faults: string[] };

// above and before are the texts above the unit. A unit of a rate, such as "for each 1,000", can be there.
export type PlacedUnit = SpecUnit & { above?: string[]; before?: string };
// texts: each text of the specification outside the rules.
// inPlace: the required question to use in place of an optional one (same-question.ts).
// partOf: the cover of each part that code made (cover-parts.ts).
// fixedCovers: the covers with a fixed price and no rate, in lower case (fixedCoversOf).
export type ItemContext = { set: QuestionSet; units: ReadonlyMap<string, PlacedUnit>; covers: readonly GivenCover[]; fixedCovers?: ReadonlySet<string>; texts?: readonly SpecText[]; inPlace?: ReadonlyMap<string, string>; partOf?: ReadonlyMap<string, string> };

export const unitsOf = ({ cells, alsoFrom }: GivenItem): string[] => [...new Set([...cells.map(({ unitId }) => unitId), ...alsoFrom])];

const BASES: Partial<Record<GivenItem["basis"], Basis>> = { "rate-per-1000": "per-1000", "percent-of-sum-insured": "percent", "flat-premium": "fixed", loading: "loading", minimum: "minimum", fee: "fee", commission: "commission", tax: "tax" };
export const NEEDS_SUM: readonly GivenItem["basis"][] = ["rate-per-1000", "percent-of-sum-insured"];
const ON_COVER: readonly GivenItem["basis"][] = [...NEEDS_SUM, "percent-of-premium", "flat-premium"];

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const coverOf = ({ covers }: ItemContext, name: string) => covers.find((cover) => sameName(cover.name, name));

// The covers whose only price is a fixed one. A cover with a rate keeps its sum insured, and its fixed price goes aside.
export function fixedCoversOf(items: readonly GivenItem[]): Set<string> {
  const of = (bases: readonly GivenItem["basis"][]) => items.flatMap(({ basis, cover }) => (cover !== null && bases.includes(basis) ? [cover.trim().toLowerCase()] : []));
  const rated = new Set(of(NEEDS_SUM));
  return new Set(of(["flat-premium"]).filter((name) => !rated.has(name)));
}

// The cover of a rating, or undefined when no question gives its sum insured and it has no fixed price.
export function pricedCover({ name, sumInsured, chosenBy }: GivenCover, { fixedCovers }: Pick<ItemContext, "fixedCovers">): Cover | undefined {
  const selected = chosenBy === null ? {} : { selectedBy: chosenBy };
  if (fixedCovers?.has(name.trim().toLowerCase())) return { name, ...selected };
  return sumInsured === null ? undefined : { name, sumInsured, ...selected };
}

// The faults of a cover, as checkItems gives them.
function coverFaults(cover: GivenCover, context: ItemContext): string[] {
  const { set, covers } = context;
  const own = pricedCover(cover, context);
  const other = covers.find((one) => sameName(one.name, cover.name) && one.sumInsured !== null && cover.sumInsured !== null && one.sumInsured !== cover.sumInsured);
  return [
    ...(own === undefined ? [] : checkItems({ covers: [own], items: [] }, set).faults.filter(({ kind }) => kind !== "no-rate").map(({ message }) => `${cover.name}: ${message}`)),
    ...(other === undefined ? [] : [`${cover.name} has two sums insured: ${cover.sumInsured} and ${other.sumInsured}.`]),
  ];
}

function cellFaults(cell: GivenCell, given: GivenItem, { units }: ItemContext): string[] {
  const at = `The cell ${cell.label}`;
  const unit = units.get(cell.unitId);
  if (unit === undefined) return [`${at} names a unit that is not in the call.`];
  if (cell.when.length !== given.factors.length) return [`${at} does not have one entry in "when" for each factor.`];
  if (cell.result !== "number") return cell.value === null ? [] : [`${at} has a number, and its result is ${cell.result}.`];
  if (cell.value === null || !PLAIN_NUMBER.test(cell.value)) return [`${at} has no plain number in "value".`];
  if (cell.isDiscount && given.basis !== "loading") return [`${at} is a discount, and the basis of the item is not loading.`];
  if (Number(cell.value) === 0 && given.basis === "flat-premium" && isFree(unit.text, given.cover ?? "")) return [];
  return numbersIn(unit.text).has(Number(cell.value)) ? [] : [`The unit of the cell ${cell.label} does not give the number ${cell.value}.`];
}

function formFaults(given: GivenItem, context: ItemContext, questions: ReadonlyMap<string, RatedQuestion>): string[] {
  const text = unitsOf(given).map((id) => context.units.get(id)?.text ?? "").join("\n");
  const named = [...(given.cover === null ? [] : [given.cover]), ...(given.covers ?? [])];
  const used = named.flatMap((name) => coverOf(context, name) ?? []);
  const faults = used.map((cover) => coverFaults(cover, context));
  // A loading stays on its good covers. The rate of the cover with the fault names the fault, and that cover then has no price.
  const isPartOnly = given.basis === "loading" && used.some((cover, index) => faults[index]?.length === 0 && pricedCover(cover, context) !== undefined);
  return [
    ...given.alsoFrom.filter((id) => !context.units.has(id)).map((id) => `${id} is not a unit of the call.`),
    ...given.cells.flatMap((cell) => cellFaults(cell, given, context)),
    ...given.factors.flatMap(({ question }) => (question === null || questions.has(question) ? [] : [`The question set has no question ${question}.`])),
    ...named.filter((name) => coverOf(context, name) === undefined).map((name) => `The list "covers" of the reply has no cover ${name}.`),
    ...(isPartOnly ? [] : new Set(faults.flat())),
    ...((given.target === "cover") === (given.cover !== null) ? [] : ['"cover" must have a name when the target is cover, and only then.']),
    ...(ON_COVER.includes(given.basis) && given.target !== "cover" ? [`The basis ${given.basis} needs the target cover.`] : []),
    ...(given.coverWords === null || specQuoteFinder(text)(given.coverWords) !== null ? [] : [`The text of the units does not have the words "${given.coverWords}".`]),
  ];
}

const QUOTE_TEXT = { adjustment: "It is for an adjustment.", renewal: "It is for a renewal." } as const;
// A line above the price that says what each price of the list is for. A paragraph above it has its own prices.
const PRICE_LINE = /\b(?:premiums?|prices?|costs?|charges?|amounts?|rates?)\b/i;

// What each fixed price of the item is for, such as "horse" of "£15 for each horse".
function thingsOf(given: GivenItem, { units }: ItemContext): string[] {
  const texts = given.cells.flatMap(({ unitId, value }) => (value === null ? [] : [units.get(unitId)!])).flatMap(({ text, header, before = "" }) => [sentencesFor(text, given) ?? text, ...header, ...before.split("\n").filter((line) => PRICE_LINE.test(line) && !line.includes("|") && !isProse(line))]);
  return texts.flatMap((text) => eachThing(text) ?? []);
}

// The text of each price of the item. A price of 0 is 0 for each thing too.
const pricesOf = (given: GivenItem, { units }: ItemContext): PriceText[] =>
  given.cells.flatMap(({ unitId, value }) => {
    const unit = value === null || Number(value) === 0 ? undefined : units.get(unitId);
    if (value === null || unit === undefined) return [];
    const lines = (unit.before ?? "").split("\n").filter((line) => PRICE_LINE.test(line) && !line.includes("|") && !isProse(line));
    const later = [...units.values()].filter((other) => other.sectionId === unit.sectionId && other.source !== "row" && !given.cells.some((cell) => cell.unitId === other.id)).flatMap(({ text }) => sentencesOf(text)).filter((text) => PRICE_LINE.test(text) && OF_WHOLE.test(text) && !/\d/.test(text) && !lines.includes(text));
    return [{ value, row: unit.text, around: [columnHeader(unit.text, unit.header, Number(value)) ?? "", ...lines], later }];
  });

function fixedReasons(given: GivenItem, isCounted: boolean, cover: GivenCover | undefined, context: ItemContext, questions: ReadonlyMap<string, RatedQuestion>): string[] {
  if (given.basis !== "flat-premium" || cover === undefined) return [];
  const own = pricedCover(cover, context);
  if (own?.sumInsured !== undefined || own === undefined) return [`${cover.name} has a rate for its sum insured too. Assist can use one price for each cover.`];
  const [each] = isCounted ? [] : thingsOf(given, context);
  if (each !== undefined) return [`The specification gives this premium for each ${each}, and Assist can build a fixed premium for the policy only.`];
  const asked = [...given.factors.map(({ question }) => question), own.selectedBy?.question ?? null];
  const table = asked.flatMap((question) => (question === null ? [] : (questions.get(question)?.table ?? [])))[0];
  return table === undefined ? [] : [`It depends on an answer of each row of "${questionWords(context.set).textOf(table)}", and Assist can build a fixed premium for the policy only.`];
}

// A fixed price without the question that chooses its cover, and without a fact that no question asks. The first one is a condition of the
// cover. The second one needs a choice, when no other question is left. Undefined: the item gives a price for a client who does not want the cover.
function plainFixed(given: GivenItem, cover: GivenCover | undefined): { given: GivenItem; isUnasked: boolean } | undefined {
  const without = (item: GivenItem, isOut: (index: number) => boolean): GivenItem => ({ ...item, factors: item.factors.filter((_, index) => !isOut(index)), cells: item.cells.map((cell) => ({ ...cell, when: cell.when.filter((_, index) => !isOut(index)) })) });
  const chosen = cover?.chosenBy ?? null;
  const at = chosen === null ? -1 : given.factors.findIndex(({ question }) => question === chosen.question);
  let next = given;
  if (at !== -1 && chosen !== null) {
    const isOther = ({ when }: GivenCell) => { const wanted = when[at]!.answers; return wanted !== null && !wanted.includes(chosen.answer); };
    if (given.cells.some((cell) => isOther(cell) && (cell.result === "refer" || (cell.result === "number" && Number(cell.value) !== 0)))) return undefined;
    next = without({ ...given, cells: given.cells.filter((cell) => !isOther(cell)) }, (index) => index === at);
  }
  const asked = next.factors.filter(({ question }) => question !== null).length;
  if (asked > 0) return { given: next, isUnasked: false };
  return { given: without(next, () => true), isUnasked: next.factors.length > 0 || next.cells.length > 1 };
}

// A date question gives an age, so no question is absent. The rating of SchemeServe cannot use it as Assist builds the rating now.
const AGE = /\b(?:ages?|aged|date of birth|birthday|years? old)\b/i;
const hasDate = ({ questionPages }: QuestionSet) => questionPages.flatMap(({ questions }) => questions).flatMap((question) => [question, ...question.columns]).some(({ controlType }) => DATE_QUESTION_TYPES.some((type) => type !== "InceptionDate" && type === parseControlType(controlType ?? "")));
const unaskedText = (fact: string, set: QuestionSet) => (AGE.test(fact) && hasDate(set) ? "It depends on an age. Assist cannot use an age from a date in a rating yet." : `No question asks this: ${fact}`);

const textsOf = (units: ItemContext["units"]) => ({ unitId }: GivenCell): string[] => { const unit = units.get(unitId); return unit === undefined ? [] : [unit.text, ...unit.header]; };

// The money question of the slices of a rate, when their text has the clear form. The rate is on that amount, also when the model names no
// sum insured for the cover.
export function slicedSum(given: GivenItem, units: ItemContext["units"], questions: ReadonlyMap<string, RatedQuestion>): string | undefined {
  if (!NEEDS_SUM.includes(given.basis)) return undefined;
  const [sum, ...others] = given.factors.flatMap(({ question }) => (question !== null && questions.get(question)?.controlType === "Money" && readBands(given, question, textsOf(units))?.bands.used === "slices" ? [question] : []));
  return others.length === 0 ? sum : undefined;
}

// The bands of a rate on its own sum that no answer about the bands can make right.
const OF_ALL = /\b(?:total|all|together|combined|aggregate)\b/i;
// isFull: each rate is on the full sum. A title or a line above then gives a question (slice-sums.ts).
function bandReasons(given: GivenItem, cover: GivenCover | undefined, isFull: boolean, { units }: ItemContext, questions: ReadonlyMap<string, RatedQuestion>): string[] {
  const place = given.factors.findIndex(({ question }) => question !== null && question === cover?.sumInsured);
  if (!NEEDS_SUM.includes(given.basis) || place === -1 || !given.cells.some(({ when }) => when[place]?.from != null || when[place]?.to != null)) return [];
  const prices = given.cells.flatMap(({ unitId, value }) => { const unit = units.get(unitId); return unit === undefined || value === null || Number(value) === 0 ? [] : [{ row: unit.text, header: unit.header, value: Number(value), above: [unit.sectionTitle, ...(unit.before ?? "").split("\n").filter((line) => !line.includes("|"))] }]; });
  return [
    ...(hasMixedUnits(prices) ? ["One of its numbers has a unit, and another one has none. The second one can be a fixed amount for a part of the sum, and Assist can use only rates here."] : []),
    ...(questions.get(cover?.sumInsured ?? "")?.table !== undefined && prices.some(({ row, header, above }) => [row, ...header].some((text) => OF_ALL.test(text)) || (!isFull && above.some((text) => SUM_OF_ALL.test(text)))) ? ["Its bands are for the sum of all the properties together, and Assist can use the sum of each property only."] : []),
  ];
}

function asideReasons(given: GivenItem, isCounted: boolean, isFull: boolean, context: ItemContext, questions: ReadonlyMap<string, RatedQuestion>): string[] {
  const cover = given.cover === null ? undefined : coverOf(context, given.cover);
  const changes = given.covers?.flatMap((name) => coverOf(context, name) ?? []);
  return [
    ...(given.basis === "tax" && given.appliesTo !== "new-business" ? ["Assist uses one IPT rate for each type of quote."] : []),
    ...(given.basis === "minimum" && given.appliesTo === "adjustment" ? ["On an adjustment, the rating of SchemeServe has the premium of the full term, so it cannot give a minimum for the charge. The Adjustment rating keeps the minimum of the policy."] : []),
    ...(given.basis === "minimum" && given.target !== "policy" ? [`SchemeServe has no action for a minimum for each ${given.target}.`] : []),
    ...(hasOneNumber(given) && given.factors.length > 0 ? [`Assist cannot build a ${given.basis} that depends on an answer yet.${givenRates(given, (id) => context.units.get(id)?.text ?? "")}`] : []),
    ...(hasOneNumber(given) && given.basis !== "minimum" && given.target !== "policy" ? [`Assist cannot build a ${given.basis} for each ${given.target} yet.`] : []),
    ...(NEEDS_SUM.includes(given.basis) && cover?.sumInsured === null ? [`No question gives the sum insured of ${cover.name}.`] : []),
    ...(given.basis === "loading" && changes !== undefined && changes.length > 0 && changes.every((one) => pricedCover(one, context) === undefined) ? ["It changes only covers that Assist cannot price yet."] : []),
    ...fixedReasons(given, isCounted, cover, context, questions),
    ...bandReasons(given, cover, isFull, context, questions),
    ...given.factors.flatMap(({ question, fact }) => (question === null ? [unaskedText(fact, context.set)] : [])),
  ];
}

const NO_PRICE = "The specification gives no price for this answer.";
const NO_CHANGE = "The specification gives no loading for this answer.";
const NOT_DECIDED = "The specification does not decide this.";

function matchOf({ answers, from, to }: GivenMatch): Match {
  if (answers !== null) return { kind: "answers", answers };
  if (from === null && to === null) return { kind: "any" };
  return { kind: "range", ...(from === null ? {} : { from }), ...(to === null ? {} : { to }) };
}

function cellOf({ label, when, result, value, isDiscount, alsoRefers, reason }: GivenCell, source: string | undefined, basis: Basis, cover: string | null): Cell {
  const base = { label, when: when.map(matchOf), ...(source === undefined ? {} : { source }) };
  if (result === "number") return { ...base, state: "built", value: value ?? "", ...(isDiscount ? { discount: true } : {}), ...(alsoRefers ? { alsoRefers: true } : {}) };
  if (result === "refer") return { ...base, state: "refer" };
  // A limit that is included costs nothing more. Without such a word, the person decides.
  if (basis === "fixed" && result === "no-change") return isFree(source ?? "", cover ?? "") ? { ...base, state: "built", value: "0" } : { ...base, state: "decision", reason: reason ?? NO_PRICE };
  return result === "no-change" ? { ...base, state: "not-built", reason: reason ?? NO_CHANGE } : { ...base, state: "decision", reason: reason ?? NOT_DECIDED };
}

// The covers of a loading. The text must name each one, or give words for them. When it does not, the loading has no covers here, and the
// default of the settings applies. The model can leave the words out, so code looks for them too.
function loadingCoversOf(given: GivenItem, units: readonly PlacedUnit[], context: ItemContext): Pick<RatingItem, "covers" | "theftExposedOnly" | "coverWords"> {
  const near = units.flatMap(({ text, header, before = "", sectionTitle }) => [text, ...header, before, sectionTitle]).map(wordsOf);
  const names = [...(given.covers ?? []), ...(given.cover === null ? [] : [given.cover])].filter((name) => near.some((words) => hasWords(words, wordsOf(context.partOf?.get(name) ?? name))));
  const covers = names.flatMap((name) => coverOf(context, name) ?? []).filter((cover) => pricedCover(cover, context) !== undefined).map(({ name }) => name);
  if (covers.length > 0) return { covers: [...new Set(covers)] };
  const words = given.coverWords ?? units.flatMap(({ text }) => coverPhrase(text) ?? [])[0];
  if (words === undefined) return {};
  return /\btheft\b/i.test(words) ? { theftExposedOnly: true } : { coverWords: words };
}

// An uplift with no question is on the premium of the policy, so it changes each cover. The switch of the covers is for the other loadings.
const wholePremium = (given: GivenItem, context: ItemContext): Pick<RatingItem, "covers"> =>
  given.appliesTo === "new-business" || given.factors.length > 0 ? {} : { covers: context.covers.flatMap((cover) => pricedCover(cover, context)?.name ?? []) };

function itemOf(given: GivenItem, basis: Basis, context: ItemContext, questions: ReadonlyMap<string, RatedQuestion>, id: string): RatingItem {
  const own = unitsOf(given).flatMap((unitId) => context.units.get(unitId) ?? []);
  const headers = [...new Set(own.map(({ header }) => header.join(" | ")))].filter((header) => header !== "");
  return {
    id,
    label: given.label,
    basis,
    target: given.cover === null || basis === "loading" ? { kind: "policy" } : { kind: "cover", cover: coverOf(context, given.cover)!.name },
    ...(given.appliesTo === "new-business" ? {} : { appliesTo: given.appliesTo }),
    ...(basis === "loading" ? { ...wholePremium(given, context), ...loadingCoversOf(given, own, context) } : {}),
    factors: given.factors.flatMap(({ question }) => (question === null ? [] : [{ question, kind: stepOf(questions.get(question)!) === undefined ? ("answers" as const) : ("range" as const) }])),
    cells: given.cells.map((cell) => cellOf(cell, context.units.get(cell.unitId)?.text, basis, given.cover)),
    source: { section: own[0]?.sectionTitle ?? "", text: own.map(({ text }) => text).join("\n"), context: [...new Set(own.flatMap(({ sectionTitle, above = [], before = "", header }) => [sectionTitle, ...above, before, header.join(" | ")]))].filter((text) => text !== "").join("\n"), ...(headers.length === 0 ? {} : { header: headers }) },
  };
}

const OWN_LIMIT = /\b(?:minimum|maximum|at least|at most|capped|subject to|no less than|no more than)\b/i;
// The words after "% of" name the premium. The name of the cover itself can have the name of another cover in it.
const premiumWords = (text: string) => /(?:%|\bper ?cent)\s+of\s+(.*)/i.exec(text)?.[1] ?? "";
const orderOf = (text: string): ShareOn | undefined => (/\bbefore (?:the |any |all |other )*(?:loading|discount)|\b(?:base|unloaded) premium\b/i.test(text) ? "base" : /\b(?:after|with|including) (?:the |any |all |other |its )*(?:loading|discount)|\bloaded premium\b/i.test(text) ? "loaded" : undefined);

// A cover with a percentage of the premium of other covers. For SchemeServe it is a loading of those covers, for each property or policy
// that has the cover. So its amount is in the premiums of the other covers. Or the reason why Assist cannot build it.
function shareOf(given: GivenItem, context: ItemContext, questions: ReadonlyMap<string, RatedQuestion>, id: string): { item: RatingItem } | { reason: string } {
  const cover = coverOf(context, given.cover ?? "");
  const [cell, ...others] = given.cells;
  const asked = given.factors.filter(({ question }) => question !== cover?.chosenBy?.question);
  if (cover === undefined || cell === undefined || others.length > 0 || cell.result !== "number" || asked.length > 0) return { reason: "Assist can build one percentage of the premium of other covers only, with no other condition." };
  if (cover.chosenBy === null) return { reason: `No question says that the client wants ${cover.name}.` };
  const text = context.units.get(cell.unitId)!.text;
  if (OWN_LIMIT.test(text)) return { reason: "The percentage has its own minimum or maximum, and Assist cannot build that yet." };
  const words = wordsOf(premiumWords(text));
  // A cover with parts has its premium in the parts.
  const partsOwner = (name: string) => [...(context.partOf?.values() ?? [])].includes(name);
  const named = context.covers.filter((other) => other !== cover && !partsOwner(other.name) && hasWords(words, wordsOf(context.partOf?.get(other.name) ?? other.name)));
  if (named.length === 0) return { reason: "The text does not name the covers whose premium the percentage uses." };
  const open = named.find((other) => pricedCover(other, context) === undefined);
  if (open !== undefined) return { reason: `${open.name} has no price, and the percentage uses its premium.` };
  const { question, answer } = cover.chosenBy;
  const rest = (questions.get(question)?.answers ?? []).filter((one) => one !== answer);
  const on = orderOf(text);
  const base = itemOf({ ...given, cover: null, factors: [], cells: [{ ...cell, when: [] }] }, "loading", context, questions, id);
  const [built] = base.cells;
  return {
    item: {
      ...base,
      covers: [...new Set(named.map(({ name }) => name))],
      share: { cover: cover.name, ...(on === undefined ? {} : { on }) },
      factors: [{ question, kind: "answers" }],
      cells: [{ ...built!, when: [{ kind: "answers", answers: [answer] }] }, ...(rest.length === 0 ? [] : [{ label: `No ${cover.name}`, when: [{ kind: "answers" as const, answers: rest }], state: "not-built" as const, reason: "The client does not want the cover." }])],
    },
  };
}

function choiceOf(given: GivenItem, plain: GivenItem, context: ItemContext): Pick<RatingItem, "choice"> {
  const labels = plain.cells.map(({ label }) => label);
  const sections = new Set(unitsOf(given).map((unitId) => context.units.get(unitId)?.sectionId));
  const texts = [...context.units.values()].filter(({ sectionId }) => sections.has(sectionId)).map(({ text }) => text);
  const fact = factOf(given, labels);
  const columns = given.cells.flatMap(({ unitId }) => context.units.get(unitId)?.header[0] ?? []);
  return { choice: { fact, used: null, ...defaultOf(labels, texts, [fact, ...columns]) } };
}

// id is the id that code made for the item.
export function readItem(reply: GivenItem, all: ItemContext, id: string): ReadItem {
  const source = itemInPlace(reply, all.inPlace ?? new Map());
  const context: ItemContext = { ...all, fixedCovers: all.fixedCovers ?? fixedCoversOf([source]) };
  const questions = ratedQuestions(context.set);
  const wrong = formFaults(source, context, questions);
  if (wrong.length > 0) return { state: "wrong", given: reply, faults: wrong };
  const rows = withRowCount(source, context.set);
  const counted = countedOf(source, pricesOf(source, context), context.set, questions);
  const each = counted?.each;
  const factors = asPercentages(rows.given, ({ unitId }) => context.units.get(unitId));
  const own = readGiven(counted?.given ?? factors?.given ?? rows.given, { each, eachAsk: counted?.asks, counted: rows.counted, calculated: factors?.ask === undefined ? factors?.numbers : undefined, factorAsk: factors?.ask }, context, questions, id);
  // The state keeps what the model gave.
  return { ...own, given: reply };
}

// What the text says about the sum of the bands, when it is a question of each property.
function sumPlace(given: GivenItem, sum: string, { set, units }: ItemContext): Pick<BandRates, "sum"> {
  const own = given.cells.flatMap(({ unitId, value }) => { const unit = units.get(unitId); return unit === undefined || value === null || Number(value) === 0 ? [] : [unit]; });
  const [first] = own;
  if (first === undefined) return {};
  const inSection = [...units.values()].filter(({ sectionId }) => own.some((unit) => unit.sectionId === sectionId));
  const section = [...own.map(({ sectionTitle }) => sectionTitle), ...inSection.flatMap(({ text, header, before = "" }) => [text, ...header, before])];
  const found = sumOf(sum, given.cover ?? "", own.map(({ text, header }) => [sentencesFor(text, given) ?? text, ...header]), { id: first.sectionId, texts: section }, set);
  return found === undefined ? {} : { sum: found };
}

function readGiven(given: GivenItem, { each, eachAsk, counted, calculated, factorAsk }: { each: string | undefined; eachAsk: string | undefined; counted: string | undefined; calculated: string[] | undefined; factorAsk: OpenWords | undefined }, context: ItemContext, questions: ReadonlyMap<string, RatedQuestion>, id: string): ReadItem {
  const normal = normalRate(given, unitsOf(given).map((unitId) => context.units.get(unitId)?.text ?? ""));
  const plain = normal !== undefined ? { given: normal.given, isUnasked: false } : given.basis === "flat-premium" ? plainFixed(given, coverOf(context, given.cover ?? "")) : { given, isUnasked: false };
  if (plain === undefined) return { state: "aside", given, reasons: ["It gives a price for an answer that does not choose the cover."] };
  const sum = coverOf(context, given.cover ?? "")?.sumInsured;
  const read = NEEDS_SUM.includes(given.basis) && sum != null ? readBands(plain.given, sum, textsOf(context.units)) : undefined;
  const banded = read === undefined || sum == null ? undefined : { ...read, bands: { ...read.bands, ...sumPlace(given, sum, context) } };
  const reasons = asideReasons(plain.given, each !== undefined, banded?.bands.used === "full", context, questions);
  const share = given.basis === "percent-of-premium" && reasons.length === 0 ? shareOf(given, context, questions, id) : undefined;
  if (share !== undefined && "reason" in share) return { state: "aside", given, reasons: [share.reason] };
  const basis = BASES[given.basis];
  if (reasons.length > 0 || (basis === undefined && share === undefined)) return { state: "aside", given, reasons };
  const made: RatingItem = share !== undefined || basis === undefined ? share!.item : { ...itemOf(banded?.given ?? plain.given, basis, context, questions, id), ...(plain.isUnasked ? choiceOf(given, plain.given, context) : {}), ...(normal === undefined ? {} : { otherCases: normal.others }), ...(each === undefined ? {} : { each }), ...(eachAsk === undefined ? {} : { eachAsk }), ...(counted === undefined ? {} : { counted }), ...(calculated === undefined ? {} : { given: calculated, isFactor: true as const }), ...(factorAsk === undefined ? {} : { asks: [factorAsk] }), ...(banded === undefined ? {} : { bands: banded.bands }) };
  // The other rows of its table too, because the model can give one of them as a rule.
  const own = unitsOf(given).flatMap((unitId) => context.units.get(unitId) ?? []);
  const isOfTable = (unit: PlacedUnit) => own.some((one) => one.source === "row" && unit.source === "row" && one.sectionId === unit.sectionId && one.header.join("|") === unit.header.join("|"));
  const table = [...new Set([...own, ...[...context.units.values()].filter(isOfTable)])];
  const isOfOther = ({ covers }: SpecText) => covers.length > 0 && covers.every((name) => name !== null && given.cover !== null && !sameName(name, given.cover));
  const item = toCome(referHigherNumbers(referUnnamed(closeSmallGaps(made, questions), table, context.set, (context.texts ?? []).filter((text) => !table.some(({ id: unit }) => unit === text.id) && !isOfOther(text))), context.set), own.map(({ text }) => text));
  const covers = context.covers.flatMap((cover) => pricedCover(cover, context) ?? []);
  const found = checkItems({ covers, items: [item] }, context.set).faults.filter((fault) => fault.item === id && fault.kind !== "no-rate");
  return found.length > 0 ? { state: "wrong", given, faults: found.map(({ message }) => message) } : { state: "built", given, item };
}
