import { isForEach, partEnds } from "./second-reading";
import type { PriceCase } from "./case";
import { assumedText } from "./choice";
import type { Cell, Cover, RatingItem, RatingSpec } from "./items";
import { RATING_SETTINGS, type RatingSettings } from "./settings";

// The price of a case directly from the rating items, as a person reads the specification (slice 12 Part B Task 18). It
// knows no rating, no question set, and no engine. It uses exact fractions, and it rounds only the net of each cover, the
// IPT, and the commission. It shares no calculation with price.ts, prepare-set.ts, or build-rating.ts on purpose: it
// checks them. So it has its own number code and its own match of an answer to a cell.

export type Amounts = { net: string; ipt: string; fee: string; total: string; insurerCommission: string };
export type ExpectedPrice = Amounts & {
  // The premium of each cover after the loadings, before the policy minimum.
  covers: Record<string, string>;
  // The cells that refer. A case that refers can still have a price.
  refers: string[];
  // The cells that refer in place of a rate, so the cover has no price.
  noPrice: string[];
  // The covers with no price, because the specification gives none or the case has no sum insured.
  open: string[];
  // The numbers of the case that are above the last band of a loading, because the price has no loading for them. Also each limit that the
  // price assumes.
  notes: string[];
  // For a premium below one penny for each cover. The rating rounds in more places, so it can be on the other side of 0.00, and the policy
  // minimum then applies or not. This is the price on that side.
  otherSide?: Amounts;
  // What the specification asks and the rating does not have, such as a minimum for each property. It is the same for each case.
  notBuilt: string[];
};
export type ExpectedResult = { ok: true; price: ExpectedPrice } | { ok: false; reason: string };
export type ExpectedOptions = { iptRate?: string; settings?: RatingSettings; type?: "new-business" | "adjustment" | "renewal" };

type Fraction = readonly [top: bigint, bottom: bigint];
const ZERO: Fraction = [0n, 1n];
const add = (a: Fraction, b: Fraction): Fraction => [a[0] * b[1] + b[0] * a[1], a[1] * b[1]];
const times = (a: Fraction, b: Fraction): Fraction => [a[0] * b[0], a[1] * b[1]];
const less = (a: Fraction, b: Fraction) => a[0] * b[1] < b[0] * a[1];
const over = (a: Fraction, by: bigint): Fraction => [a[0], a[1] * by];

function toFraction(text: string): Fraction | undefined {
  const [whole, part = "", ...rest] = text.trim().split(".");
  if (rest.length > 0 || !/^[0-9]+$/.test(`${whole}${part}`) || whole === "") return undefined;
  return [BigInt(whole + part), 10n ** BigInt(part.length)];
}

// The nearest penny. No amount here is below zero, so a half goes up.
const pence = ([top, bottom]: Fraction): Fraction => [(top * 100n + bottom / 2n) / bottom, 100n];
const money = (amount: Fraction): string => {
  const [count] = pence(amount);
  return `${count / 100n}.${String(count % 100n).padStart(2, "0")}`;
};

// The case or the items do not give one price.
class Unanswered extends Error {}

function given(name: string, priced: PriceCase, property: number): string {
  const text = priced.properties[property]?.[name] ?? priced.answers[name];
  if (text === undefined) throw new Unanswered(`The case has no answer for ${name}.`);
  return text;
}

function fits(item: RatingItem, cell: Cell, priced: PriceCase, property: number): boolean {
  return item.factors.every(({ question }, index) => {
    const want = cell.when[index];
    const text = given(question, priced, property);
    if (want.kind === "any") return true;
    if (want.kind === "answers") return want.answers.some((answer) => answer.toLowerCase() === text.trim().toLowerCase());
    const number = toFraction(text);
    if (number === undefined) return false;
    const low = want.from === undefined ? undefined : toFraction(want.from);
    const high = want.to === undefined ? undefined : toFraction(want.to);
    return !(low && less(number, low)) && !(high && less(high, number));
  });
}

const builtNumber = (cell: Cell | undefined): Fraction => (cell?.state === "built" ? toFraction(cell.value) : undefined) ?? ZERO;

function changes(item: RatingItem, cover: Cover, settings: RatingSettings): boolean {
  if (item.covers) return item.covers.includes(cover.name);
  const wanted = item.theftExposedOnly ? settings.theftExposedCovers : settings.loadingCovers;
  return wanted === "all" ? cover.sumInsured !== undefined : wanted.includes(cover.name);
}

// The items that a person uses for one type of quote. The build has its own selection (quote-types.ts), and this one checks it.
// A loading of a type with the same questions as another loading takes its place.
function forType({ items }: RatingSpec, type: "new-business" | "adjustment" | "renewal"): RatingItem[] {
  const subject = ({ basis, target, factors, label }: RatingItem) => {
    if (basis === "loading") return `loading ${factors.length === 0 ? label : factors.map(({ question }) => question).sort().join()}`;
    return target.kind === "cover" ? `rate ${target.cover}` : basis;
  };
  const special = new Set(items.filter(({ appliesTo }) => appliesTo === type).map(subject));
  return items.filter((item) => item.appliesTo === type || (item.appliesTo === undefined && !special.has(subject(item))));
}

export function expectedPrice(spec: RatingSpec, priced: PriceCase, { iptRate, settings = RATING_SETTINGS, type = "new-business" }: ExpectedOptions = {}): ExpectedResult {
  try {
    return { ok: true, price: calculate({ ...spec, items: forType(spec, type) }, priced, iptRate, type === "adjustment" ? { ...settings, iptOnFee: false } : settings) };
  } catch (error) {
    if (error instanceof Unanswered) return { ok: false, reason: error.message };
    throw error;
  }
}

function calculate(spec: RatingSpec, priced: PriceCase, iptRate: string | undefined, settings: RatingSettings): ExpectedPrice {
  const refers = new Set<string>();
  const noPrice = new Set<string>();
  const open = new Set<string>();
  const notes = new Set<string>();
  const loadings = spec.items.filter(({ basis }) => basis === "loading");
  // A cell of a property names it. A cell of the policy is the same for each property, so it has no number.
  const place = (item: RatingItem, property: number) => (item.factors.some(({ question }) => Object.hasOwn(priced.properties[property], question)) ? `Property ${property + 1}: ` : "");

  const cellsOf = (item: RatingItem, property: number): Cell[] => {
    const found = item.cells.filter((cell) => fits(item, cell, priced, property));
    for (const cell of found) if (cell.state === "refer" || (cell.state === "built" && cell.alsoRefers)) refers.add(`${place(item, property)}${cell.label}`);
    return found;
  };

  // A sum insured of the policy has one amount, and its cells name no property.
  const isOfPolicy = ({ sumInsured }: Cover) => sumInsured !== undefined && Object.hasOwn(priced.answers, sumInsured) && !priced.properties.some((own) => Object.hasOwn(own, sumInsured));

  const rateOf = (cover: Cover, property: number): Fraction => {
    const at = isOfPolicy(cover) ? "" : `Property ${property + 1}: `;
    let rate: Fraction | undefined;
    let hasItem = false;
    for (const item of spec.items) {
      if ((item.basis !== "per-1000" && item.basis !== "percent") || item.target.kind !== "cover" || item.target.cover !== cover.name) continue;
      hasItem = true;
      const found = cellsOf(item, property);
      const priceCell = found.find(({ state }) => state === "built");
      if (priceCell && rate !== undefined) throw new Unanswered(`${cover.name} has two rates for the same case.`);
      if (priceCell) rate = over(builtNumber(priceCell), item.basis === "per-1000" ? 1000n : 100n);
      else if (found.length === 0) open.add(`${at}${item.label} has no cell for the answers.`);
      else for (const { state, label } of found) (state === "refer" ? noPrice : open).add(`${at}${label}`);
    }
    if (!hasItem) open.add(`${cover.name} has no rate.`);
    return rate ?? ZERO;
  };

  // The premium with a rate for each slice: each slice that starts below the sum takes its rate on its own part of the sum.
  const slicesOf = (cover: Cover, property: number, insured: Fraction): Fraction | undefined => {
    const item = spec.items.find(({ bands, target }) => bands !== undefined && target.kind === "cover" && target.cover === cover.name);
    if (item === undefined) return undefined;
    const { sumInsured = "" } = cover;
    const place = item.factors.findIndex(({ question }) => question === sumInsured);
    const parts = item.cells.flatMap((cell) => {
      const band = cell.when[place];
      return band?.kind === "range" && fits(item, { ...cell, when: cell.when.map((match, index) => (index === place ? { kind: "any" } : match)) }, priced, property) ? [{ cell, end: band.to === undefined ? undefined : (toFraction(band.to) ?? ZERO) }] : [];
    });
    parts.sort((a, b) => (a.end === undefined ? 1 : b.end === undefined ? -1 : less(a.end, b.end) ? -1 : 1));
    const ends = partEnds(item, parts.map(({ cell }) => cell), place);
    if (ends === undefined) return undefined;
    let premium = ZERO;
    let start = ZERO;
    for (const [index, { cell, end: given }] of parts.entries()) {
      if (!less(start, insured)) break;
      const size = ends === "of-the-bands" ? undefined : ends[index];
      const end = ends === "of-the-bands" ? given : size === undefined ? undefined : toFraction(String(size));
      const stop = end !== undefined && less(end, insured) ? end : insured;
      // A slice that refers has no premium, and the case then has no price for the cover.
      if (cell.state !== "built") return less(stop, insured) ? ZERO : undefined;
      premium = add(premium, times(add(stop, [-start[0], start[1]]), over(builtNumber(cell), item.basis === "per-1000" ? 1000n : 100n)));
      start = stop;
    }
    return premium;
  };

  // The one amount of a cover with no sum insured.
  const fixedOf = (cover: Cover): Fraction => {
    let amount: Fraction | undefined;
    for (const item of spec.items) {
      if (item.basis !== "fixed" || item.target.kind !== "cover" || item.target.cover !== cover.name) continue;
      const found = cellsOf(item, 0);
      const priceCell = found.find(({ state }) => state === "built");
      if (priceCell && amount !== undefined) throw new Unanswered(`${cover.name} has two prices for the same case.`);
      if (priceCell) {
        amount = builtNumber(priceCell);
        if (item.each !== undefined && isForEach(item, priceCell)) {
          const text = given(item.each, priced, 0).trim();
          const count = text === "" ? ZERO : toFraction(text);
          if (count === undefined) throw new Unanswered(`${item.each} has the answer ${text}, and it is not a plain number.`);
          if (text === "") open.add(`The number for ${cover.name} is blank.`);
          amount = times(amount, count);
        }
        const assumed = assumedText(item);
        if (assumed !== undefined) notes.add(`${cover.name}: ${assumed}.`);
      } else if (found.length === 0) open.add(`${item.label} has no cell for the answers.`);
      else for (const { state, label } of found) if (state !== "not-built") (state === "refer" ? noPrice : open).add(`${cover.name}: ${label}`);
    }
    return amount ?? ZERO;
  };

  // A number above each band of a loading, when no cell fits the case. The end of the last band is the largest "to".
  const noteAbove = (item: RatingItem, property: number) =>
    item.factors.forEach(({ question, kind }, index) => {
      if (kind !== "range") return;
      const bands = item.cells.filter((cell) => fits(item, { ...cell, when: cell.when.map((match, at) => (at === index ? { kind: "any" } : match)) }, priced, property)).flatMap(({ when }) => (when[index]!.kind === "range" ? [when[index]!.to] : []));
      const number = toFraction(given(question, priced, property));
      const ends = bands.flatMap((end) => (end === undefined ? [] : [{ end, size: toFraction(end) ?? ZERO }])).sort((a, b) => (less(a.size, b.size) ? 1 : -1));
      if (number !== undefined && ends.length > 0 && ends.length === bands.length && less(ends[0]!.size, number)) notes.add(`${place(item, property)}${item.label} has no loading above ${ends[0]!.end}.`);
    });

  // 1.25 for a loading of 25%, and 0.90 for a discount of 10%.
  const loadingFactor = (cover: Cover, property: number): Fraction => {
    let factor: Fraction = [1n, 1n];
    // The uplift of a renewal is on the premium with each loading, also when the loadings add.
    let uplift: Fraction = [1n, 1n];
    // The loadings of one section that says that they add, by the section. Each total multiplies the premium one time.
    const totals = new Map<string, Fraction>();
    // A factor of the text, such as "multiply by 1.25", never adds.
    let multiplied: Fraction = [1n, 1n];
    // The price of another cover, as a percentage of this premium with its loadings, or of the premium of the rate.
    // One such percentage is not on another one, so they add.
    let onLoaded: Fraction = [1n, 1n];
    let onBase = ZERO;
    for (const item of loadings) {
      const found = cellsOf(item, property);
      if (found.length === 0) noteAbove(item, property);
      const cell = found.find(({ state }) => state === "built");
      if (cell?.state !== "built" || !changes(item, cover, settings)) continue;
      // A loading of each property has no property to change in a premium of the policy.
      if ((cover.sumInsured === undefined || isOfPolicy(cover)) && item.factors.some(({ question }) => Object.hasOwn(priced.properties[property], question))) continue;
      const [top, bottom] = over(builtNumber(cell), 100n);
      const change: Fraction = [cell.discount ? -top : top, bottom];
      if (item.appliesTo === "renewal" && item.factors.length === 0) uplift = times(uplift, add([1n, 1n], change));
      else if (item.share) {
        if ((item.share.on ?? settings.shareOn) === "base") onBase = add(onBase, change);
        else onLoaded = add(onLoaded, change);
      } else if (item.isFactor) multiplied = times(multiplied, add([1n, 1n], change));
      else if (item.adds && settings.addAsText && settings.loadings === "multiply") totals.set(item.adds.section, add(totals.get(item.adds.section) ?? [1n, 1n], change));
      else factor = settings.loadings === "multiply" ? times(factor, add([1n, 1n], change)) : add(factor, change);
    }
    for (const total of totals.values()) multiplied = times(multiplied, total);
    return times(add(times(times(factor, multiplied), onLoaded), onBase), uplift);
  };

  let exact = ZERO;
  const covers = spec.covers.map((cover): [string, Fraction] => {
    let premium = ZERO;
    const { sumInsured } = cover;
    if (sumInsured === undefined) {
      if (!cover.selectedBy || given(cover.selectedBy.question, priced, 0) === cover.selectedBy.answer) premium = times(fixedOf(cover), loadingFactor(cover, 0));
      exact = add(exact, premium);
      return [cover.name, pence(premium)];
    }
    (isOfPolicy(cover) ? [0] : priced.properties.map((_, index) => index)).forEach((property) => {
      if (cover.selectedBy && given(cover.selectedBy.question, priced, property) !== cover.selectedBy.answer) return;
      const text = given(sumInsured, priced, property);
      if (text.trim() === "") open.add(`${isOfPolicy(cover) ? "" : `Property ${property + 1}: `}The sum insured of ${cover.name} is blank.`);
      const insured = text.trim() === "" ? ZERO : toFraction(text);
      if (insured === undefined) throw new Unanswered(`${sumInsured} has the answer ${text}, and it is not a plain number.`);
      const rate = rateOf(cover, property);
      premium = add(premium, times(slicesOf(cover, property, insured) ?? times(insured, rate), loadingFactor(cover, property)));
    });
    exact = add(exact, premium);
    return [cover.name, pence(premium)];
  });

  const policy = (basis: RatingItem["basis"]) => {
    const [found, other] = spec.items.filter((item) => item.basis === basis).flatMap(({ cells }) => cells).filter(({ state }) => state === "built");
    if (other !== undefined) throw new Unanswered(`The specification gives two numbers for the ${basis}.`);
    return builtNumber(found);
  };
  const premium = covers.reduce((total, [, amount]) => add(total, amount), ZERO);
  const minimum = policy("minimum");
  // A case with no premium refers or has no cover. It has no price, so it has no minimum.
  const net = less(ZERO, premium) && less(premium, minimum) ? minimum : premium;
  const fee = policy("fee");
  const amounts = (own: Fraction): Amounts => {
    const ipt = pence(times(settings.iptOnFee ? add(own, fee) : own, over(toFraction(iptRate ?? "0") ?? ZERO, 100n)));
    return { net: money(own), ipt: money(ipt), fee: money(fee), total: money(add(add(own, ipt), fee)), insurerCommission: money(times(own, over(policy("commission"), 100n))) };
  };
  const isTiny = less(ZERO, exact) && less(ZERO, minimum) && !less([BigInt(covers.length), 100n], exact);
  return {
    covers: Object.fromEntries(covers.map(([name, amount]) => [name, money(amount)])),
    ...amounts(net),
    ...(isTiny ? { otherSide: amounts(less(ZERO, premium) ? ZERO : minimum) } : {}),
    refers: [...refers],
    noPrice: [...noPrice],
    open: [...open],
    notes: [...notes],
    notBuilt: [
      ...(spec.notBuilt ?? []).filter(({ isOtherType }) => !isOtherType).map(({ label, reason }) => `${label}: ${reason}`),
      ...spec.items.filter(({ basis }) => basis === "minimum").flatMap(({ cells }) => cells.flatMap((cell) => (cell.state === "not-built" || cell.state === "decision" ? [`${cell.label}: ${cell.reason}`] : []))),
    ],
  };
}
