import type { QuestionSet } from "../../question-set/types";
import type { SpecUnit } from "../rules/units";
import { specQuoteFinder } from "../spec-quote";
import { checkItems } from "./check-items";
import type { Basis, Cell, Cover, Match, RatingItem } from "./items";
import { ratedQuestions, stepOf, type RatedQuestion } from "./questions";
import type { GivenCell, GivenCover, GivenItem, GivenMatch } from "./reply";
import { numbersIn, PLAIN_NUMBER } from "./source-numbers";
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
export type ItemContext = { set: QuestionSet; units: ReadonlyMap<string, PlacedUnit>; covers: readonly GivenCover[] };

export const unitsOf = ({ cells, alsoFrom }: GivenItem): string[] => [...new Set([...cells.map(({ unitId }) => unitId), ...alsoFrom])];

const BASES: Partial<Record<GivenItem["basis"], Basis>> = { "rate-per-1000": "per-1000", "percent-of-sum-insured": "percent", loading: "loading", minimum: "minimum", fee: "fee", commission: "commission", tax: "tax" };
const NEEDS_SUM: readonly GivenItem["basis"][] = ["rate-per-1000", "percent-of-sum-insured"];
const ONE_NUMBER: readonly GivenItem["basis"][] = ["minimum", "fee", "commission", "tax"];
const ON_COVER: readonly GivenItem["basis"][] = [...NEEDS_SUM, "percent-of-premium", "flat-premium"];

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const coverOf = ({ covers }: ItemContext, name: string) => covers.find((cover) => sameName(cover.name, name));

// The cover of a rating, or undefined when no question gives its sum insured.
export const pricedCover = ({ name, sumInsured, chosenBy }: GivenCover): Cover | undefined => (sumInsured === null ? undefined : { name, sumInsured, ...(chosenBy === null ? {} : { selectedBy: chosenBy }) });

// The faults of a cover, as checkItems gives them.
function coverFaults(cover: GivenCover, { set, covers }: ItemContext): string[] {
  const own = pricedCover(cover);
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
  return numbersIn(unit.text).has(Number(cell.value)) ? [] : [`The unit of the cell ${cell.label} does not give the number ${cell.value}.`];
}

function formFaults(given: GivenItem, context: ItemContext, questions: ReadonlyMap<string, RatedQuestion>): string[] {
  const text = unitsOf(given).map((id) => context.units.get(id)?.text ?? "").join("\n");
  const named = [...(given.cover === null ? [] : [given.cover]), ...(given.covers ?? [])];
  const used = named.flatMap((name) => coverOf(context, name) ?? []);
  return [
    ...given.alsoFrom.filter((id) => !context.units.has(id)).map((id) => `${id} is not a unit of the call.`),
    ...given.cells.flatMap((cell) => cellFaults(cell, given, context)),
    ...given.factors.flatMap(({ question }) => (question === null || questions.has(question) ? [] : [`The question set has no question ${question}.`])),
    ...named.filter((name) => coverOf(context, name) === undefined).map((name) => `The list "covers" of the reply has no cover ${name}.`),
    ...new Set(used.flatMap((cover) => coverFaults(cover, context))),
    ...((given.target === "cover") === (given.cover !== null) ? [] : ['"cover" must have a name when the target is cover, and only then.']),
    ...(ON_COVER.includes(given.basis) && given.target !== "cover" ? [`The basis ${given.basis} needs the target cover.`] : []),
    ...(given.coverWords === null || specQuoteFinder(text)(given.coverWords) !== null ? [] : [`The text of the units does not have the words "${given.coverWords}".`]),
  ];
}

const QUOTE_TEXT = { adjustment: "It is for an adjustment.", renewal: "It is for a renewal." } as const;
const UNBUILT_TEXT: Partial<Record<GivenItem["basis"], string>> = {
  "percent-of-premium": "Assist cannot build a percentage of the premium of another cover yet.",
  "flat-premium": "Assist cannot build a fixed premium yet.",
};

function asideReasons(given: GivenItem, context: ItemContext): string[] {
  const cover = given.cover === null ? undefined : coverOf(context, given.cover);
  const changes = given.covers?.flatMap((name) => coverOf(context, name) ?? []);
  const unbuilt = UNBUILT_TEXT[given.basis];
  return [
    ...(given.basis === "tax" && given.appliesTo !== "new-business" ? ["Assist uses one IPT rate for each type of quote."] : []),
    ...(unbuilt === undefined ? [] : [unbuilt]),
    ...(given.basis === "minimum" && given.target !== "policy" ? [`SchemeServe has no action for a minimum for each ${given.target}.`] : []),
    ...(ONE_NUMBER.includes(given.basis) && given.factors.length > 0 ? [`Assist cannot build a ${given.basis} that depends on an answer yet.`] : []),
    ...(ONE_NUMBER.includes(given.basis) && given.basis !== "minimum" && given.target !== "policy" ? [`Assist cannot build a ${given.basis} for each ${given.target} yet.`] : []),
    ...(NEEDS_SUM.includes(given.basis) && cover?.sumInsured === null ? [`No question gives the sum insured of ${cover.name}.`] : []),
    ...(given.basis === "loading" && changes !== undefined && changes.length > 0 && changes.every(({ sumInsured }) => sumInsured === null) ? ["It changes only covers that Assist cannot price yet."] : []),
    ...given.factors.flatMap(({ question, fact }) => (question === null ? [`No question asks this: ${fact}`] : [])),
  ];
}

const NO_CHANGE = "The specification gives no loading for this answer.";
const NOT_DECIDED = "The specification does not decide this.";

function matchOf({ answers, from, to }: GivenMatch): Match {
  if (answers !== null) return { kind: "answers", answers };
  if (from === null && to === null) return { kind: "any" };
  return { kind: "range", ...(from === null ? {} : { from }), ...(to === null ? {} : { to }) };
}

function cellOf({ label, when, result, value, isDiscount, alsoRefers, reason }: GivenCell, source: string | undefined): Cell {
  const base = { label, when: when.map(matchOf), ...(source === undefined ? {} : { source }) };
  if (result === "number") return { ...base, state: "built", value: value ?? "", ...(isDiscount ? { discount: true } : {}), ...(alsoRefers ? { alsoRefers: true } : {}) };
  if (result === "refer") return { ...base, state: "refer" };
  return result === "no-change" ? { ...base, state: "not-built", reason: reason ?? NO_CHANGE } : { ...base, state: "decision", reason: reason ?? NOT_DECIDED };
}

// The covers of a loading. The text must name each one, or give words for them. When it does not, the loading has no covers here, and the
// default of the settings applies. The model can leave the words out, so code looks for them too.
function loadingCoversOf(given: GivenItem, units: readonly PlacedUnit[], context: ItemContext): Pick<RatingItem, "covers" | "theftExposedOnly" | "coverWords"> {
  const near = units.flatMap(({ text, header, before = "", sectionTitle }) => [text, ...header, before, sectionTitle]).map(wordsOf);
  const names = [...(given.covers ?? []), ...(given.cover === null ? [] : [given.cover])].filter((name) => near.some((words) => hasWords(words, wordsOf(name))));
  const covers = names.flatMap((name) => coverOf(context, name) ?? []).filter(({ sumInsured }) => sumInsured !== null).map(({ name }) => name);
  if (covers.length > 0) return { covers: [...new Set(covers)] };
  const words = given.coverWords ?? units.flatMap(({ text }) => coverPhrase(text) ?? [])[0];
  if (words === undefined) return {};
  return /\btheft\b/i.test(words) ? { theftExposedOnly: true } : { coverWords: words };
}

// An uplift with no question is on the premium of the policy, so it changes each cover. The switch of the covers is for the other loadings.
const wholePremium = (given: GivenItem, { covers }: ItemContext): Pick<RatingItem, "covers"> =>
  given.appliesTo === "new-business" || given.factors.length > 0 ? {} : { covers: covers.flatMap((cover) => pricedCover(cover)?.name ?? []) };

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
    cells: given.cells.map((cell) => cellOf(cell, context.units.get(cell.unitId)?.text)),
    source: { section: own[0]?.sectionTitle ?? "", text: own.map(({ text }) => text).join("\n"), context: [...new Set(own.flatMap(({ sectionTitle, above = [], before = "", header }) => [sectionTitle, ...above, before, header.join(" | ")]))].filter((text) => text !== "").join("\n"), ...(headers.length === 0 ? {} : { header: headers }) },
  };
}

// id is the id that code made for the item.
export function readItem(given: GivenItem, context: ItemContext, id: string): ReadItem {
  const questions = ratedQuestions(context.set);
  const faults = formFaults(given, context, questions);
  if (faults.length > 0) return { state: "wrong", given, faults };
  const reasons = asideReasons(given, context);
  const basis = BASES[given.basis];
  if (reasons.length > 0 || basis === undefined) return { state: "aside", given, reasons };
  const item = itemOf(given, basis, context, questions, id);
  const covers = context.covers.flatMap((cover) => pricedCover(cover) ?? []);
  const own = checkItems({ covers, items: [item] }, context.set).faults.filter((fault) => fault.item === id && fault.kind !== "no-rate");
  return own.length > 0 ? { state: "wrong", given, faults: own.map(({ message }) => message) } : { state: "built", given, item };
}

// A short id of lower case words, as items.ts asks. A name of SchemeServe comes from it, so it starts with a letter.
export function itemId(label: string, taken: ReadonlySet<string>): string {
  const words = label.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  const base = (/^[a-z]/.test(words[0] ?? "") ? words : ["item", ...words]).join("-");
  for (let n = 1; ; n += 1) if (!taken.has(n === 1 ? base : `${base}-${n}`)) return n === 1 ? base : `${base}-${n}`;
}
