import type { QuestionSet } from "../../question-set/types";
import type { OpenDecision } from "./check-items";
import type { BandRates, RatingItem, RatingSpec } from "./items";
import { sentencesOf } from "./left-over";
import { contentWords, stemsOf } from "./price-words";
import { questionWords, ratedQuestions } from "./questions";

// The limits of slices on a sum of each property (slice 12 Part B Task 24). "First £20,000: £3.00, above that: £1.00" gives one price when the
// limits are for each property, and another price when they are for the total of all properties. A text can say it in many places and in many
// words. So the person always answers, unless the text of each price says "each property", and no text of its section speaks of a total.

const OF_ALL = /\b(?:total|all|together|combined|aggregate)\b/i;
// A title or a line above can be about other things too, such as "Rates for all covers". So these words must be about the sum there.
const SUM = String.raw`(?:sums?|values?|amounts?)`;
export const SUM_OF_ALL = new RegExp(String.raw`\b(?:total|combined|aggregate|together)\b[^.;|]{0,30}\b${SUM}\b|\b${SUM}\b[^.;|]{0,40}\b(?:all|together|combined|total|aggregate)\b`, "i");
const TOGETHER = /\b(?:total|together|combined|aggregate)\b/i;
const EACH_WORD = /\b(?:each|every|per)\s+([a-z]+)/gi;
const PROPERTY = stemsOf("property properties building buildings premises location locations");

// prices: the text and the header of each price. section: each text of the section, with its title.
export function sumOf(sum: string, cover: string, prices: readonly (readonly string[])[], section: { id: string; texts: readonly string[] }, set: QuestionSet): NonNullable<BandRates["sum"]> | undefined {
  const table = ratedQuestions(set).get(sum)?.table;
  if (table === undefined) return undefined;
  const { textOf } = questionWords(set);
  const things = new Set([...PROPERTY, ...[textOf(table), table, textOf(sum), cover].flatMap((text) => contentWords(text)).flatMap(stemsOf)]);
  const saysEach = (text: string) => [...text.matchAll(EACH_WORD)].some(([, word]) => stemsOf(word!).some((one) => things.has(one)));
  const isEach = prices.length > 0 && prices.every((texts) => texts.some(saysEach)) && !section.texts.some((text) => OF_ALL.test(text));
  // "The bands are for all the stables together" names no sum.
  const isTotal = section.texts.flatMap(sentencesOf).some((text) => SUM_OF_ALL.test(text) || (TOGETHER.test(text) && stemsOf(text).some((word) => things.has(word))));
  return { of: isEach ? "each" : null, section: section.id, ...(isTotal ? { isTotal: true as const } : {}) };
}

const pounds = (value: number, decimals = 0) => `£${value.toLocaleString("en-GB", { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`;

// The price of two properties, each with the sum of the first slice. Empty: a slice has no rate.
function exampleOf({ basis, cells, factors, bands }: RatingItem, sum: string): string {
  const place = factors.findIndex(({ question }) => question === sum);
  const other = (cell: RatingItem["cells"][number]) => JSON.stringify(cell.when.filter((_, index) => index !== place));
  const slices = cells.flatMap((cell) => {
    const match = cell.when[place];
    return match?.kind === "range" ? [{ other: other(cell), from: Number(match.from ?? 0), to: Number(match.to ?? Infinity), rate: cell.state === "built" ? Number(cell.value) : NaN }] : [];
  });
  const [first] = slices.filter(({ from, to }) => from === 0 && to !== Infinity);
  if (first === undefined) return "";
  const own = slices.filter((one) => one.other === first.other).sort((a, b) => a.from - b.from);
  const unit = basis === "per-1000" ? 1000 : 100;
  const onFull = (value: number) => (value * (own.find(({ to }) => value <= to)?.rate ?? NaN)) / unit;
  const onParts = (value: number) => own.reduce((total, { to, rate }, index) => { const start = own[index - 1]?.to ?? 0; return value > start ? total + ((Math.min(value, to) - start) * rate) / unit : total; }, 0);
  const priceOf = bands?.used === "full" ? onFull : onParts;
  const [each, total] = [2 * priceOf(first.to), priceOf(2 * first.to)];
  return Number.isNaN(each + total) ? "" : ` Two properties of ${pounds(first.to)} each give ${pounds(each, 2)} for each property, and ${pounds(total, 2)} for the total.`;
}

export const OWN_BAND = "Assist uses the band of each property on its own.";
export const SUM_QUESTION = "Are these limits for each property, or for the total of all properties?";
const quoteOf = (text: string) => text.split("\n").map((line) => line.replace(/^\s*[-*•]\s+/, "").replace(/^\||\|$/g, "").replace(/\.$/, "").trim()).join("; ");

// One question for all the items of one section and one type of quote. The referral of each type is a rule of its own.
export function sumsToAsk({ items, covers }: RatingSpec): OpenDecision[] {
  const sections = new Map<string, RatingItem[]>();
  const hasRate = ({ cells }: RatingItem) => cells.some(({ state }) => state === "built");
  const notes: OpenDecision[] = [];
  for (const item of items) {
    const { used, sum } = item.bands ?? {};
    if (!hasRate(item) || sum?.of !== null || used == null) continue;
    // Rates by band of the sum of a property are usual, so the full sum asks only when the section speaks of a total.
    if (used === "full" && !sum.isTotal) notes.push({ item: item.id, label: item.label, reason: OWN_BAND, does: "Use the band of each property" });
    else {
      const key = `${sum.section} ${used} ${item.appliesTo ?? "new-business"}`;
      sections.set(key, [...(sections.get(key) ?? []), item]);
    }
  }
  const questions = [...sections].flatMap(([section, own]): OpenDecision[] => {
    const [first] = own;
    if (first === undefined) return [];
    const cover = first.target.kind === "cover" ? first.target.cover : "";
    const label = new Intl.ListFormat("en-GB").format(own.map((one) => one.label));
    return [{ item: own.length === 1 ? first.id : `sums ${section}`, label, reason: `The specification says: "${own.map(({ source }) => quoteOf(source.text)).join("; ")}". ${SUM_QUESTION}${exampleOf(first, covers.find(({ name }) => name === cover)?.sumInsured ?? "")}`, does: "Each property", blocks: true as const, sums: own.map(({ id }) => id) }];
  });
  return [...questions, ...notes];
}

export const OF_TOTAL = "You chose that its limits are for the total of all properties. Assist can use the sum of each property only.";
const NO_NEW_PRICE = "Its cover has no price for a new policy.";
const NO_COVER = "It changes only covers that Assist cannot price.";

// The rating with no price for these covers. Each one then refers, as each cover with no price. totals: the items whose limits are for the total.
export function withoutCovers(spec: RatingSpec, names: ReadonlySet<string>, totals: ReadonlySet<string>): RatingSpec {
  if (names.size === 0) return spec;
  const isOf = ({ target }: RatingItem) => target.kind === "cover" && names.has(target.cover);
  // A percentage of the premium of such a cover has no price too.
  const shares = spec.items.filter(({ share, covers = [] }) => share !== undefined && covers.some((name) => names.has(name)));
  const changed = spec.items.filter((item) => !isOf(item) && !shares.includes(item)).map((item) => ({ item, covers: item.covers?.filter((name) => !names.has(name)) }));
  const isEmpty = ({ item, covers }: (typeof changed)[number]) => covers?.length === 0 && (item.covers?.length ?? 0) > 0;
  const priced = spec.covers.filter(({ name }) => names.has(name));
  return {
    ...spec,
    covers: spec.covers.filter(({ name }) => !names.has(name)),
    items: changed.filter((one) => !isEmpty(one)).map(({ item, covers }) => (covers === undefined ? item : { ...item, covers })),
    notBuilt: [
      ...(spec.notBuilt ?? []),
      ...spec.items.filter(isOf).map(({ id, label }) => (totals.has(id) ? { label, reason: OF_TOTAL, item: id } : { label, reason: NO_NEW_PRICE })),
      ...[...shares, ...changed.filter(isEmpty).map(({ item }) => item)].map(({ label }) => ({ label, reason: NO_COVER })),
    ],
    noPrice: [
      ...(spec.noPrice ?? []),
      ...priced.map(({ name, selectedBy, sumInsured }) => {
        if (selectedBy !== undefined) return { name, chosenBy: [selectedBy] };
        // An amount of 0 says that the client does not want the cover, when no other cover has the same question.
        const isShared = spec.covers.some((other) => other.name !== name && other.sumInsured === sumInsured);
        return { name, chosenBy: [], ...(sumInsured === undefined || isShared ? {} : { amount: sumInsured }) };
      }),
      ...shares.flatMap(({ share, factors, cells }) => {
        const [match] = cells.find(({ state }) => state !== "not-built")?.when ?? [];
        return share === undefined ? [] : [{ name: share.cover, chosenBy: match?.kind === "answers" ? match.answers.map((answer) => ({ question: factors[0]?.question ?? "", answer })) : [] }];
      }),
    ],
  };
}
