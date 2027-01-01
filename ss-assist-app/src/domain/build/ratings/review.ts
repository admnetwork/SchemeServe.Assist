import { addedToAsk } from "./added-loadings";
import { leftOutNote, minimumNote } from "./example-notes";
import type { QuestionSet } from "../../question-set/types";
import { chargesWithNoPrice, noBasePrice, openCharges } from "./no-base-price";
import { sumsToAsk } from "./slice-sums";
import { inEachCase, ratesToCome } from "./to-come";
import { noPriceReferrals, type NoPriceView, type SpecReferrals } from "../rules/no-price-rules";
import { amountOf, eachCaseRefers, hasCover, minimumText, unpricedViews, type UnpricedCover } from "./unpriced";
import { referCells, type ReferCellView } from "../rules/refer-cells";
import { emptyNumbers } from "./empty-number";
import { buildRating, type BuildRatingResult } from "./build-rating";
import { absentCharges, chargeNames, chargesThatRefer } from "./absent-charges";
import { inUse } from "./choice";
import { checkItems, type ItemFault, type OpenDecision } from "./check-items";
import { priceDifferences } from "./compare-prices";
import { applyEdits, placeOf, type EditPlace, type RatingEdit } from "./edits";
import { caseForCell, exampleCases, type ExampleCase } from "./example-cases";
import { expectedPrice } from "./expected-price";
import { TAX_ID } from "./item-id";
import { leftLine, withoutTested } from "./left-texts";
import { withoutIdleWords } from "./no-price-texts";
import type { CellState, Cover, NotBuilt, RatingItem, RatingSpec } from "./items";
import { afterRenewalView, otherViews, type OtherView } from "./other-prices";
import { prepareSet, type PreparedSet } from "./prepare-set";
import { priceState } from "./price-state";
import { coverNeeds } from "./priced-questions";
import { ratedQuestions } from "./questions";
import { isUplift, itemsFor, QUOTE_TYPE_LIST, RECORD_TYPE, type QuoteType } from "./quote-types";
import { priceRating } from "./price";
import { amountRows, amountsToAsk } from "./rate-base";
import { HIGH_VALUE, LOW_VALUE, RATING_SETTINGS, type CoverChoice, type RatingSettings } from "./settings";

// What the editor shows of a rating, slice 12 Part B Task 20: the items with the changes in them, the checks, the open
// decisions, and the example prices before and after. It is pure code, so each design of the UI can use it.

// The standard rate of IPT in the UK. The example prices use it until the person gives a rate. The rating itself then sets no
// IPT, and a new case takes the rate of the scheme.
export const EXAMPLE_IPT_RATE = "12";

export type Amounts = { net: string; ipt: string; fee: string; total: string; insurerCommission: string };
export type PriceView =
  | { kind: "price" | "part"; amounts: Amounts; text: string | null; reasons: string[]; notes: string[] }
  | { kind: "none"; text: string; reasons: string[] }
  // The calculator does not know the form, a check fails, or the two calculations do not agree.
  | { kind: "unknown"; text: string; reasons: string[] };
export const NO_PRICE_TEXT = "Assist has no price for this.";
export const NOT_EQUAL = "The two calculations of Assist do not agree.";

// change: the new total less the old one, in pounds. null: one of the two has no price.
export type ExampleView = ExampleCase & { before: PriceView; now: PriceView; change: string | null };

// - ipt: the IPT rate. cell: a cell with no value. check: a question of the checks, and the person can agree with the default.
export type OpenQuestion = OpenDecision & { kind: "ipt" | "cell" | "check"; cell?: number };

// item and cell: the place to change. An example has none.
export type NotEqual = { label: string; item?: string; cell?: number };

export type RatingReview = {
  // What Assist read, with a place for the IPT rate.
  read: RatingSpec;
  spec: RatingSpec;
  // The same items with the ones that the person left out, so that the editor can still show them.
  shown: RatingSpec;
  places: EditPlace[];
  // The rating with only what the specification and the person give. It has no default rate of IPT.
  rating: BuildRatingResult;
  // The question set that the rating needs. Undefined when the rating is not built.
  prepared: PreparedSet | undefined;
  faults: ItemFault[];
  open: OpenQuestion[];
  // The questions that the person agreed with. key is the change to undo, and Assist then asks again.
  agreed: (OpenDecision & { key: string })[];
  noRow: OpenDecision[];
  notBuilt: NotBuilt[];
  // Each cover with no price, and each cell that refers, with what such a case does. ratingReferrals gives the rules.
  noPrice: NoPriceView[];
  referCells: ReferCellView[];
  iptRate: string | undefined;
  examples: ExampleView[];
  // The cells and the examples for which the two calculations do not agree. It never changes with the row that the person is in.
  notEqual: NotEqual[];
  // An example price of an adjustment and of a renewal.
  others: OtherView[];
  // The example of an adjustment after a renewal. Undefined: the specification has no uplift, or the two examples have no price.
  afterRenewal: { label: string; total: string } | undefined;
};
// rules: what the review of the rules gives (specReferrals). Undefined before the read of the rules.
export type ReviewInput = { read: RatingSpec; set: QuestionSet; edits: readonly RatingEdit[]; settings: RatingSettings; cases: readonly ExampleCase[]; rules?: SpecReferrals };

// A specification with no word of IPT still needs the rate, so it gets an item with an open decision.
export function withTax(read: RatingSpec): RatingSpec {
  if (read.items.length === 0 || read.items.some(({ basis }) => basis === "tax")) return read;
  const tax: RatingItem = {
    id: TAX_ID,
    label: "IPT",
    basis: "tax",
    target: { kind: "policy" },
    factors: [],
    cells: [{ label: "IPT", when: [], state: "decision", reason: "The specification gives no IPT rate." }],
    source: { section: "", text: "" },
  };
  return { ...read, items: [...read.items, tax] };
}

function iptRateOf({ items }: RatingSpec): string | undefined {
  const cell = items.find(({ basis }) => basis === "tax")?.cells.find(({ state }) => state === "built");
  return cell?.state === "built" ? cell.value : undefined;
}

type Built = { rating: BuildRatingResult; prepared: PreparedSet | undefined };

// The rating of one type of quote, and the question set that the three ratings need. The set of the hand over has the questions of the parts before it.
export function ratingOf(all: RatingSpec, set: QuestionSet, settings: RatingSettings, iptRate: string | undefined, type: QuoteType = "new-business"): Built {
  const spec = inUse(all);
  const labels = new Map(spec.items.map(({ id, label }) => [id, label]));
  // checkItems comes first, because prepareSet and buildRating name an item by its id.
  const faults = checkItems(spec, set).faults.map(({ item, message }) => `${labels.get(item) ?? item}: ${message}`);
  if (faults.length > 0) return { rating: { ok: false, reasons: faults }, prepared: undefined };
  const made = prepareSet(set, spec, settings);
  if (!made.ok) return { rating: { ok: false, reasons: [made.reason] }, prepared: undefined };
  const rating = buildRating(spec, made.prepared, { iptRate, settings, type });
  return { rating, prepared: rating.ok ? made.prepared : undefined };
}

// The prices of the cases, from both calculations. refersFor: the covers that are not in the rating and that a rule refers.
function pricesOf(all: RatingSpec, set: QuestionSet, settings: RatingSettings, cases: readonly ExampleCase[], type: QuoteType = "new-business", refersFor: readonly UnpricedCover[] = []): PriceView[] {
  const spec = inUse(all);
  const iptRate = iptRateOf(spec) ?? EXAMPLE_IPT_RATE;
  const { rating, prepared } = ratingOf(spec, set, settings, iptRate, type);
  const none = (...reasons: string[]): PriceView => ({ kind: "unknown", text: NO_PRICE_TEXT, reasons });
  return cases.map((example): PriceView => {
    const { priced } = example;
    if (!rating.ok || prepared === undefined) return none(...(rating.ok ? [] : rating.reasons));
    const expected = expectedPrice(spec, priced, { iptRate, settings, type });
    if (!expected.ok) return none(expected.reason);
    const calculated = priceRating(rating.built.body, prepared.set, priced);
    if (!calculated.ok) return none(calculated.reason);
    const { kind, text, reasons, notes } = priceState({ ...expected.price, noPrice: [...expected.price.noPrice, ...refersFor.filter((one) => hasCover(one, priced, expected.price.covers)).map(({ name, minimum }) => (minimum === undefined ? `${name} has no price.` : minimumText(minimum)))] });
    if (kind === "none") return { kind, text: text ?? "", reasons };
    if (priceDifferences(calculated.price, expected.price).length > 0) return none(NOT_EQUAL);
    const { net, ipt, fee, total, insurerCommission } = calculated.price;
    return { kind, text, reasons, notes: [...notes, ...minimumNote(expected.price), ...leftOutNote(example, refersFor, hasCover)], amounts: { net, ipt, fee, total, insurerCommission } };
  });
}

export const withoutLeaveOut = (read: RatingSpec, edits: readonly RatingEdit[]): RatingSpec => applyEdits(read, edits.filter(({ kind }) => kind !== "leave-out")).spec;

const pence = (amount: string) => BigInt(amount.replace(".", ""));

// The second total less the first one.
export function totalChange(before: PriceView, now: PriceView): string | null {
  if (!("amounts" in before) || !("amounts" in now)) return null;
  const change = pence(now.amounts.total) - pence(before.amounts.total);
  const size = change < 0n ? -change : change;
  return `${change < 0n ? "-" : ""}${size / 100n}.${String(size % 100n).padStart(2, "0")}`;
}

const HIGH_TEXT: Record<RatingItem["basis"], string> = { "per-1000": "a rate for each £1,000", percent: "a percentage of the sum insured", fixed: "a premium in pounds", loading: "a loading or a discount", minimum: "a minimum in pounds", fee: "a fee in pounds", commission: "a commission", tax: "a tax" };
const LOW_TEXT = (basis: RatingItem["basis"]) => (basis === "per-1000" || basis === "percent" ? "A sum insured of £1,000,000 gives no premium." : "It is less than one penny.");
// The size of a value can be a slip, and no default is safe for it. A value of 0 has its own question (row-checks.ts).
const strangeValues = ({ items }: RatingSpec): OpenDecision[] =>
  items.flatMap(({ id, basis, cells }) =>
    cells.flatMap((cell): OpenDecision[] => {
      if (cell.state !== "built") return [];
      const value = Number(cell.value);
      const ask = (reason: string): OpenDecision[] => [{ item: id, label: cell.label, reason: `${cell.value} is ${reason} Say if it is correct.`, blocks: true }];
      if (value > HIGH_VALUE[basis]) return ask(`very high for ${HIGH_TEXT[basis]}.`);
      return value > 0 && value < LOW_VALUE[basis] ? ask(`very low for ${HIGH_TEXT[basis]}. ${LOW_TEXT(basis)}`) : [];
    }),
  );

// The covers of the rating with no price: no cell gives a number, and no cell is an open decision, because that one blocks by itself. A
// number in one of the cells takes the cover out of the list. With no question for the cover, a table that only refers has the rules of its
// cells (refer-cells.ts).
export function coversWithNoPrice({ covers, items, noPrice = [] }: RatingSpec, set: QuestionSet): UnpricedCover[] {
  if (items.length === 0) return [];
  const own = covers.flatMap(({ name, selectedBy }): UnpricedCover[] => {
    const own = items.filter(({ target, appliesTo }) => appliesTo === undefined && target.kind === "cover" && target.cover === name);
    const cells = own.flatMap((item) => item.cells);
    if (cells.length === 0 || cells.some(({ state }) => state === "built" || state === "decision")) return [];
    if (selectedBy !== undefined) return [{ name, chosenBy: [selectedBy] }];
    // A referral with no condition is for each case, so no rule of a cell can say it. inEachCase has the rates that are still to come.
    return cells.every(({ state }) => state === "refer") && (own.every(({ factors }) => factors.length > 0) || cells.some((cell) => cell.toCome)) ? [] : [{ name, chosenBy: [], ...amountOf(name, covers, set) }];
  });
  return [...noPrice, ...own];
}

// A cover with no price and no rule. A person must agree to a price that leaves it out.
const leftOutOfPrice = (views: readonly NoPriceView[]): OpenDecision[] =>
  views.flatMap((view) =>
    view.state === "no-rule" ? [{ item: view.cover, label: view.cover, reason: `It has no price in the rating. ${view.reason} A case with it gets a price that leaves it out.`, does: "Import without the price of this cover", blocks: true }] : [],
  );

// The cells that refer in the rating and in no rule. One question for each reason, because an import with no rules has many cells.
const REFERRALS = "Referrals of the rating";
export function cellPlaces(views: readonly ReferCellView[]): string[] {
  const items = new Map<string, string[]>();
  for (const { itemLabel, label } of views) items.set(itemLabel, [...(items.get(itemLabel) ?? []), label]);
  return [...items].map(([item, labels]) => `${item}: ${new Intl.ListFormat("en-GB").format(labels)}`);
}
function cellsWithNoRule(views: readonly ReferCellView[]): OpenDecision[] {
  const open = views.flatMap((view) => (view.state === "no-rule" ? [view] : []));
  return [...new Set(open.map(({ reason }) => reason))].map((reason) => ({
    item: REFERRALS,
    label: REFERRALS,
    reason: `${reason} The rating refers these cases, and SchemeServe gives them a premium of zero or a price that is too low: ${cellPlaces(open.filter((view) => view.reason === reason)).join("; ")}.`,
    does: "Import without these referrals",
    blocks: true,
  }));
}

export const NO_RATE = "Options with no rate";
// The options and the numbers that no row gives (no-rate.ts, higher-numbers.ts). Most of them refer by default. The others get no loading.
function optionsWithNoRate({ items }: RatingSpec): OpenDecision[] {
  const reasonsFor = (wanted: CellState["state"]) => items.flatMap(({ label, cells }) => cells.flatMap(({ state, noRate }) => (state === wanted && noRate !== undefined ? [`${label}: ${noRate}`] : [])));
  const [refer, none] = [reasonsFor("refer"), reasonsFor("not-built")];
  if (refer.length + none.length === 0) return [];
  const reason = [...refer, ...(refer.length === 0 ? [] : ["These cases refer to an underwriter."]), ...none, ...(none.length === 0 ? [] : ["These cases get no loading."])].join(" ");
  return [{ item: NO_RATE, label: NO_RATE, reason, does: none.length === 0 ? "Refer these cases" : refer.length === 0 ? "Give no loading" : "Refer the first cases, and give no loading for the others" }];
}

// The order of a percentage among the loadings changes the price, and a specification often leaves it out.
const sharesToAsk = ({ items }: RatingSpec, { shareOn }: RatingSettings): OpenDecision[] =>
  items.flatMap(({ id, label, share, covers = [] }) => {
    const others = items.flatMap((other) => (other.id !== id && other.share !== undefined && other.covers?.some((name) => covers.includes(name)) ? [other.share.cover] : []));
    const beside = others.length === 0 ? "" : ` It is not on the percentage of ${new Intl.ListFormat("en-GB").format(others)}.`;
    return share === undefined || share.on !== undefined
      ? []
      : [{ item: id, label, reason: `The specification does not say if the percentage of ${share.cover} is on the premium with its loadings or without them. The rating puts the amount in the premiums of ${new Intl.ListFormat("en-GB").format(covers)}.${beside}`, does: `Use the premium ${shareOn === "base" ? "without" : "with"} its loadings` }];
  });

function openQuestions(spec: RatingSpec, set: QuestionSet, settings: RatingSettings, edits: readonly RatingEdit[], noPrice: readonly NoPriceView[], cells: readonly ReferCellView[], rules: SpecReferrals, places: readonly EditPlace[], charges: ReadonlyMap<NotBuilt, string>): Pick<RatingReview, "open" | "agreed"> {
  const undecided = spec.items.flatMap((item) =>
    item.cells.flatMap((cell, index): OpenQuestion[] => (cell.state === "decision" ? [{ kind: item.basis === "tax" ? "ipt" : "cell", item: item.id, label: cell.label, reason: cell.reason, cell: index }] : [])),
  );
  const { accepted, warnings = [] } = rules;
  const undoOf = (item: string) => places.flatMap(({ key, edit }) => ((edit.kind === "amount" || edit.kind === "count" || edit.kind === "one-part") && edit.item === item ? [key] : []));
  // The person agreed with a list. A shorter list needs no new answer.
  const agreementOf = ({ item, label, reason, texts, amounts, agreeTo = reason }: OpenDecision) =>
    edits.find((edit) => edit.kind === "agree" && edit.item === item && (edit.reason === agreeTo || (texts !== undefined && texts.every((text) => edit.reason.includes(leftLine(text)))) || (amounts !== undefined && amounts.every(({ key }) => edit.reason.includes(key)))) && (edit.label ?? label) === label);
  const isCell = (one: OpenDecision) => undecided.some(({ item, label, reason }) => item === one.item && label === one.label && reason === one.reason);
  const { spec: shown, idle } = withoutIdleWords(withoutTested(spec, set, accepted), set, [...(accepted ?? []), ...warnings], settings.textsWithPrice);
  const asked = [...checkItems(shown, set).decisions.filter((one) => !isCell(one)), ...strangeValues(spec), ...sumsToAsk(spec), ...sharesToAsk(spec, settings), ...addedToAsk(spec, settings), ...optionsWithNoRate(spec), ...ratesToCome(spec), ...eachCaseRefers(noPrice, inEachCase(spec)), ...noBasePrice(noPrice, openCharges(spec, set)), ...leftOutOfPrice(noPrice.filter(({ cover }) => ![...charges].some(([{ shownBy }, name]) => name === cover && shownBy !== undefined))), ...cellsWithNoRule(cells), ...absentCharges(spec, charges, noPrice), ...amountsToAsk(amountRows(spec, set, rules, undoOf)), ...idle];
  const checks = asked.filter((one) => agreementOf(one) === undefined).map((one): OpenQuestion => ({ ...one, kind: "check" }));
  const order = { ipt: 0, cell: 1, check: 2 } as const;
  return {
    open: [...undecided, ...checks].sort((a, b) => order[a.kind] - order[b.kind]),
    agreed: asked.flatMap((one) => {
      const edit = agreementOf(one);
      return edit === undefined ? [] : [{ ...one, key: placeOf(edit) }];
    }),
  };
}

// The example of an adjustment uses the full prices of two cases, and the example of a renewal uses the second one.
function othersOf(read: RatingSpec, now: RatingSpec, set: QuestionSet, settings: RatingSettings, cases: readonly ExampleCase[]): OtherView[] {
  const pair = cases.slice(0, 2);
  const prices = (spec: RatingSpec, own: RatingSettings) => ({
    iptRate: iptRateOf(spec) ?? EXAMPLE_IPT_RATE,
    adjustment: pricesOf(spec, set, own, pair, "adjustment"),
    renewal: pricesOf(spec, set, own, pair, "renewal"),
  });
  return otherViews(read, prices(read, RATING_SETTINGS), prices(now, settings));
}

// A case keeps its uplift at an adjustment. So the example has the premiums of the renewal, and the fee of the adjustment.
function afterRenewalOf(read: RatingSpec, spec: RatingSpec, set: QuestionSet, settings: RatingSettings, cases: readonly ExampleCase[]): RatingReview["afterRenewal"] {
  if (!spec.items.some(isUplift)) return undefined;
  const pair = cases.slice(0, 2);
  const prices = { iptRate: iptRateOf(spec) ?? EXAMPLE_IPT_RATE, adjustment: pricesOf(spec, set, settings, pair, "adjustment"), renewal: pricesOf(spec, set, settings, pair, "renewal") };
  return afterRenewalView(read, prices);
}

// The numbers with no row in one of the three ratings.
export function noRowsOf(spec: RatingSpec, set: QuestionSet, settings: RatingSettings, iptRate: string | undefined): OpenDecision[] {
  const all = QUOTE_TYPE_LIST.flatMap((type) => {
    const { rating } = ratingOf(spec, set, settings, iptRate, type);
    return rating.ok ? rating.noRow : [];
  });
  return [...new Map(all.map((one) => [JSON.stringify(one), one])).values()];
}

// Compares the two calculations for one case of each cell, at each end of its band, and for the examples, in each of the three ratings.
export function notEqualOf({ read, set, edits, settings }: Omit<ReviewInput, "cases" | "rules">): NotEqual[] {
  const { spec } = applyEdits(withTax(read), edits);
  // One case serves the three ratings. Many cells give the same case, and one price is enough for them.
  const cells = spec.items.flatMap(({ id: item, label, cells }) => cells.flatMap((one, cell) => (["from", "to"] as const).map((end) => ({ item, cell, label: one.label === label ? label : `${label}, ${one.label}`, priced: caseForCell(spec, set, item, cell, "all", end) }))));
  const examples = exampleCases(spec, set).map(({ label, priced }) => ({ label, priced }));
  const found = QUOTE_TYPE_LIST.flatMap((type) => {
    const ids = new Set(itemsFor(spec, type).items.map(({ id }) => id));
    const own = [...cells.filter(({ item }) => ids.has(item)), ...examples].flatMap(({ priced, ...place }) => (priced === undefined ? [] : [{ place, priced }]));
    const cases = [...new Map(own.reverse().map((one) => [JSON.stringify(one.priced), one])).values()].reverse();
    const prices = pricesOf(spec, set, settings, cases.map(({ place, priced }, index) => ({ id: String(index), label: place.label, priced })), type);
    return cases.flatMap(({ place }, index) => (isNotEqual(prices[index]!) ? [{ ...place, label: type === "new-business" ? place.label : `${RECORD_TYPE[type]}: ${place.label}` }] : []));
  });
  // The two ends of a band have one name.
  return [...new Map(found.map((one) => [JSON.stringify(one), one])).values()];
}
const isNotEqual = (price: PriceView) => price.kind === "unknown" && price.reasons.includes(NOT_EQUAL);

// An example has an answer for the amount of the specification only. After a change of the amount, it has the same number there.
function withNewAmounts(cases: readonly ExampleCase[], edits: readonly RatingEdit[], set: QuestionSet): readonly ExampleCase[] {
  const questions = ratedQuestions(set);
  return edits.reduce((all, edit) => {
    if (edit.kind !== "amount" && edit.kind !== "count") return all;
    const { was, to } = edit;
    return all.map((one) => {
      const { answers, properties } = one.priced;
      const value = answers[was] ?? properties[0]?.[was];
      if (value === undefined || [answers, ...properties].some((own) => Object.hasOwn(own, to))) return one;
      return { ...one, priced: questions.get(to)?.table === undefined ? { answers: { ...answers, [to]: value }, properties } : { answers, properties: properties.map((own) => ({ ...own, [to]: own[was] ?? value })) } };
    });
  }, cases);
}

// before gives the prices of the specification with each default, and notEqual the result of notEqualOf. A caller that has them saves the work.
export function reviewRating({ read: source, set, edits, settings, cases: given, rules }: ReviewInput, before = specPrices(source, set, given), notEqual = notEqualOf({ read: source, set, edits, settings })): RatingReview {
  const read = withTax(source);
  const { spec: applied, places } = applyEdits(read, edits);
  const spec = inUse(applied);
  const cases = withNewAmounts(given, edits, set);
  const iptRate = iptRateOf(spec);
  const { rating, prepared } = ratingOf(spec, set, settings, iptRate);
  const known = [...coversWithNoPrice(spec, set), ...inEachCase(spec)];
  const noBase = [...known, ...chargesWithNoPrice(spec, set, known)];
  const names = chargeNames(spec, [...noBase, ...spec.covers].map(({ name }) => name));
  const charges = chargesThatRefer(names, spec.covers, prepared?.groups);
  const unpriced = [...noBase, ...charges];
  const noPrice = unpricedViews(unpriced, { set, rules, pricedWithout: settings.pricedWithout, level: settings.noPriceLevel });
  // A cover of the rating has its own text from its cells.
  const refersFor = unpriced.filter(({ name }) => !spec.covers.some((cover) => cover.name === name) && noPrice.some(({ cover, state }) => cover === name && state !== "without" && state !== "no-rule"));
  const now = pricesOf(spec, set, settings, cases, "new-business", refersFor);
  const switches = { rules, noPrice, without: settings.cellsWithoutRule, level: settings.noPriceLevel };
  const refers = referCells({ read, spec, set, ...switches });
  const referrals = [...noPriceReferrals(noPrice), ...refers.flatMap((view) => (view.state === "refers" ? [view.source] : []))];
  const cells = [...refers, ...emptyNumbers({ spec, set, needs: coverNeeds({ spec, referCells: [] }), referrals, ...switches })];
  return {
    read,
    spec,
    shown: withoutLeaveOut(read, edits),
    places,
    rating,
    prepared,
    faults: checkItems(spec, set).faults,
    ...openQuestions(spec, set, settings, edits, noPrice, cells, rules ?? {}, places, names),
    noPrice,
    referCells: cells,
    noRow: noRowsOf(spec, set, settings, iptRate),
    notBuilt: [
      ...(spec.notBuilt ?? []),
      ...spec.items.filter(({ basis }) => basis === "minimum").flatMap(({ cells }) => cells.flatMap((cell) => (cell.state === "not-built" ? [{ label: cell.label, reason: cell.reason, source: cell.source }] : []))),
    ],
    iptRate,
    examples: cases.map((one, index) => ({ ...one, before: before[index], now: now[index], change: totalChange(before[index], now[index]) })),
    notEqual,
    others: othersOf(read, spec, set, settings, cases),
    afterRenewal: afterRenewalOf(read, spec, set, settings, cases),
  };
}

export const specPrices = (read: RatingSpec, set: QuestionSet, cases: readonly ExampleCase[]): PriceView[] => pricesOf(withTax(read), set, RATING_SETTINGS, cases);

// What the other choice of a switch does to the total, on the example that it changes most.
export type SettingEffect = { change: string; example: string } | null;
export type CoverSetting = "loadingCovers" | "theftExposedCovers";
export type SettingEffects = { loadings: SettingEffect; addAsText: SettingEffect; iptOnFee: SettingEffect; shareOn: SettingEffect } & Record<CoverSetting, Record<string, SettingEffect>>;

// all has the covers of the rating. "all" leaves out the ones with a fixed price.
export const coversOf = (choice: CoverChoice, all: readonly Cover[]): readonly string[] => (choice === "all" ? all.flatMap(({ name, sumInsured }) => (sumInsured === undefined ? [] : [name])) : choice);
// The covers of the default together are the choice "all".
export function otherCovers(choice: CoverChoice, cover: string, all: readonly Cover[]): CoverChoice {
  const now = coversOf(choice, all);
  const base = coversOf("all", all);
  const next = now.includes(cover) ? now.filter((name) => name !== cover) : [...now, cover];
  return next.length === base.length && base.every((name) => next.includes(name)) ? "all" : next;
}

export function settingEffects({ read: source, set, edits, settings, cases }: ReviewInput): SettingEffects {
  const { spec } = applyEdits(withTax(source), edits);
  const now = pricesOf(spec, set, settings, cases);
  const size = (change: string) => Number(change.replace("-", ""));
  const effect = (other: Partial<RatingSettings>): SettingEffect =>
    pricesOf(spec, set, { ...settings, ...other }, cases).reduce<SettingEffect>((most, price, index) => {
      const change = totalChange(now[index], price);
      return change === null || (most !== null && size(change) <= size(most.change)) ? most : { change, example: cases[index].label };
    }, null);
  const covers = (key: CoverSetting) => Object.fromEntries(spec.covers.map(({ name }) => [name, effect({ [key]: otherCovers(settings[key], name, spec.covers) })]));
  return {
    loadings: effect({ loadings: settings.loadings === "multiply" ? "add" : "multiply" }),
    addAsText: effect({ addAsText: !settings.addAsText }),
    shareOn: effect({ shareOn: settings.shareOn === "base" ? "loaded" : "base" }),
    iptOnFee: effect({ iptOnFee: !settings.iptOnFee }),
    loadingCovers: covers("loadingCovers"),
    theftExposedCovers: covers("theftExposedCovers"),
  };
}
