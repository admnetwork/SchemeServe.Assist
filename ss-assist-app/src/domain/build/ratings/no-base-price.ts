import type { QuestionSet } from "../../question-set/types";
import type { SpecUnit } from "../rules/units";
import type { ChargeText, RatingItem, RatingSpec } from "./items";
import { hasAnyNumber, sentencesOf } from "./left-over";
import { contentWords, namesIt, stemsOf } from "./price-words";
import { questionWords, ratedQuestions } from "./questions";
import { rowCells } from "./source-words";
import { BASE_PRICE, EACH_CASE, type UnpricedCover } from "./unpriced";
import type { NoPriceView } from "../rules/no-price-rules";
import type { OpenDecision } from "./check-items";

// A rating with no price that each case pays (slice 12 Part B Task 24). A specification can say "The starting price comes from the vehicles",
// and the rate table comes later. The model then gives no item for it. When each other cover is a choice of the client, a normal case gets a
// price of zero, or only the minimum. So each case refers by default, and an underwriter can take the rule out.
//
// A client can also choose one or more of several covers that all have a price. A referral of each case is wrong there. So code refers only when a
// text names a charge and gives no number for it.

const CHARGE = String.raw`(?:premium|price|charge|rate|cost)s?`;
const LIST = String.raw`(?:premiums?|prices?|rates?|figures|(?:rate|price|premium) (?:tables?|lists?))`;
// "The starting price comes from the vehicles".
const FROM = new RegExp(String.raw`\b${CHARGE}\b[^.;:]{0,40}?\b(?:comes? from|depends? (?:up)?on|var(?:y|ies) (?:by|with)|(?:is|are) (?:set|based|worked out|calculated|taken|rated|priced) (?:by|on|from|with|in))\b(.*)`, "i");
// "Each driver adds a charge". "The broker gets a price" is about a quote, so "gets" is not here.
const HAS = new RegExp(String.raw`^(.*?)\b(?:adds?|has|have|carr(?:y|ies)|attracts?|pays?|brings?)\s+(?:a|an|its|their|another|extra|additional|one|some)\b[^.;:]{0,30}?\b${CHARGE}\b`, "i");
// "The rates will follow".
const LATER = new RegExp(String.raw`\b${LIST}\b[^.;:]{0,60}?\b(?:(?:will|to) follow|to come|(?:comes?|sent|send|given|give|supplied|provided|is|are) later|to be (?:confirmed|agreed|sent|supplied|provided)|not (?:yet|in this)|in (?:another|a separate|the other) \w+)\b|\b(?:send|give|supply|provide)\b[^.;:]{0,30}\b${LIST}\b[^.;:]{0,40}\blater\b`, "i");
const NOT = /\b(?:not|never|nothing|nobody)\b/i;
// The other parts of a price have their own items and their own checks.
const OTHER_PART = /\b(?:minimum|smallest|commission|fees?|tax|ipt|refunds?|excess)\b/i;
// These words are about how the client takes the cover, and not about a thing with a price.
const TAKING = new Set(stemsOf("choose chooses chosen select selects selected want wants wanted need needs needed require requires required include includes included like would wish wishes do does together own"));

// from: the words that say what the charge comes from, when the text has that form.
function chargeOf(sentence: string): { isCharge: boolean; from?: string } {
  if (OTHER_PART.test(sentence)) return { isCharge: false };
  if (LATER.test(sentence)) return { isCharge: true };
  if (NOT.test(sentence) || hasAnyNumber(sentence)) return { isCharge: false };
  const from = FROM.exec(sentence)?.[1];
  if (from !== undefined && contentWords(from, TAKING).length > 0) return { isCharge: true, from };
  const thing = HAS.exec(sentence)?.[1];
  return { isCharge: thing !== undefined && contentWords(thing, TAKING).length > 0 };
}

const cleaned = (text: string) => { const cells = rowCells(text); return cells.length > 0 ? cells.join(" | ") : text.replace(/^[-*\s]+/, "").replace(/\.$/, "").trim(); };
export function chargeTexts(units: readonly Pick<SpecUnit, "text" | "sectionTitle">[]): ChargeText[] {
  const all = units.flatMap(({ text, sectionTitle }) => sentencesOf(text).flatMap((sentence) => (chargeOf(sentence).isCharge ? [{ section: sectionTitle.trim(), text: cleaned(sentence) }] : [])));
  return [...new Map(all.map((one) => [JSON.stringify([one.section, one.text]), one])).values()];
}

const isBuilt = ({ appliesTo, cells }: RatingItem) => appliesTo === undefined && cells.some(({ state }) => state === "built");
const coverOf = ({ target, share }: RatingItem) => (target.kind === "cover" ? target.cover : share?.cover);
const names = (text: string, name: string) => contentWords(name).length > 0 && namesIt(text, name);

// The texts whose charge is not in the rating: they name no cover with a price, and no loading that the price comes from.
export function openCharges({ items, chargeTexts: all = [] }: RatingSpec, set: QuestionSet): ChargeText[] {
  const { textOf } = questionWords(set);
  const built = items.filter(isBuilt);
  const priced = built.flatMap((item) => { const cover = coverOf(item); return cover === undefined ? [] : [cover, item.label]; });
  const known = new Set(built.filter(({ basis }) => basis === "loading").flatMap(({ label, factors }) => [label, ...factors.map(({ question }) => textOf(question))]).flatMap(stemsOf));
  return all.filter(({ text }) => {
    const { from } = chargeOf(text);
    return !priced.some((name) => names(text, name)) && !(from !== undefined && contentWords(from, TAKING).every((word) => stemsOf(word).every((one) => known.has(one))));
  });
}

const ASKS_COVER = /\b(?:covers?|covered|insure[ds]?|insurance|wants?|needs?|requires?|includes?|add)\b/i;
// The covers and the base price that a text names and that the rating does not have. noPrice: the covers that Assist knows already.
export function chargesWithNoPrice(spec: RatingSpec, set: QuestionSet, noPrice: readonly UnpricedCover[]): UnpricedCover[] {
  if (spec.items.length === 0) return [];
  const { textOf } = questionWords(set);
  const taken = new Set([...spec.covers.flatMap(({ selectedBy }) => selectedBy?.question ?? []), ...noPrice.flatMap(({ chosenBy }) => chosenBy.map(({ question }) => question))]);
  const covers = [...ratedQuestions(set).values()].flatMap(({ name, controlType }) => {
    const things = controlType === "YesNo" && !taken.has(name) && ASKS_COVER.test(textOf(name)) ? contentWords(textOf(name), TAKING) : [];
    return things.length === 0 ? [] : [{ things: things.flatMap(stemsOf), cover: { name: things.join(" ").replace(/^./, (first) => first.toUpperCase()), chosenBy: [{ question: name, answer: "Yes" }] } }];
  });
  const open = baseTexts(spec, set, noPrice);
  const named = covers.filter(({ things }) => open.some(({ text }) => { const words = stemsOf(text); return things.every((word) => words.includes(word)); }));
  const rest = open.filter(({ text }) => { const words = stemsOf(text); return !named.some(({ things }) => things.every((word) => words.includes(word))); });
  // A cover with no question that has a price, or that refers each case already, is in each case.
  const inEach = spec.covers.some(({ name, selectedBy }) => selectedBy === undefined && spec.items.some((item) => isBuilt(item) && item.target.kind === "cover" && item.target.cover === name));
  const refersEach = noPrice.some(({ chosenBy, amount }) => chosenBy.length === 0 && amount === undefined);
  return [...named.map(({ cover }) => cover), ...(rest.length === 0 || inEach || refersEach ? [] : [{ name: BASE_PRICE, chosenBy: [], texts: rest }])];
}

// A text about a cover with no price refers that cover only.
const baseTexts = (spec: RatingSpec, set: QuestionSet, noPrice: readonly UnpricedCover[]) => openCharges(spec, set).filter(({ text }) => !noPrice.some(({ name }) => names(text, name)));

export const chargeLine = ({ section, text }: ChargeText): string => `"${text}"${section === "" ? "" : ` (${section})`}`;

// The same question as for a cover that is in each case (unpriced.ts), with the texts as the reason.
export function noBasePrice(views: readonly NoPriceView[], texts: readonly ChargeText[]): OpenDecision[] {
  if (!views.some(({ cover, state }) => cover === BASE_PRICE && (state === "refers" || state === "needs-level"))) return [];
  return [{ item: EACH_CASE, label: EACH_CASE, reason: `Each case of this scheme refers to an underwriter, because the rating has no price that each case pays. The specification says: ${texts.map(chargeLine).join(" ")}. You can take out this rule.`, does: "Refer each case" }];
}
