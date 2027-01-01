import type { QuestionSet } from "../../question-set/types";
import { parseControlType } from "../../question-set/control-types";
import { isDateType } from "../spec-answer-types";
import type { NoPriceView } from "../rules/no-price-rules";
import type { OpenDecision } from "./check-items";
import { coverNames } from "./cover-parts";
import type { NotBuilt, RatingSpec } from "./items";
import type { GivenItem, GivenMatch } from "./reply";
import type { PreparedGroup } from "./prepare-set";
import { ratedQuestions, wordsOfName } from "./questions";
import type { ChargePeriod, UnpricedCover } from "./unpriced";

// A charge of the specification that changes a price and that is not in the rating (slice 12 Part B Task 24): a loading, a smallest premium,
// or a second rate of a cover. Its covers have a price without it, so the import waits for the person. A cover with no price refers, and it needs no question.
// When a question of the build shows that a case has the charge, the case also refers by default.

const CHANGES: readonly GivenItem["basis"][] = ["loading", "minimum", "rate-per-1000", "percent-of-sum-insured", "flat-premium"];
const nameKey = (name: string) => name.trim().toLowerCase();

// The covers with a price that the item changes. With no name of a cover, it is for each one.
export function changedCovers({ basis, cover, covers }: GivenItem, priced: ReadonlySet<string>): string[] {
  if (!CHANGES.includes(basis)) return [];
  const named = [...(cover === null ? [] : [cover]), ...(covers ?? [])].map(nameKey);
  return [...priced].filter((name) => named.length === 0 || named.includes(nameKey(name)));
}

const oneLine = (text: string) => text.split("\n").map((line) => line.replace(/^\s*[-*•]\s+/, "").trim()).filter((line) => line !== "").join("; ");

const isAny = ({ answers, from, to }: GivenMatch) => answers === null && from === null && to === null;

// One smallest premium for one cover, with no condition. SchemeServe gives the premium of a cover for the policy, and not for each property.
function smallestOf({ target, cover, cells, factors, appliesTo }: GivenItem): NotBuilt["shownBy"] {
  const [cell, ...others] = cells;
  const amount = Number(cell?.value ?? NaN);
  if (target !== "cover" || cover === null || appliesTo === "adjustment" || factors.length > 0 || cell === undefined || others.length > 0 || cell.result !== "number" || !(amount > 0)) return undefined;
  return { chosenBy: [], minimum: { cover, amount: String(amount) } };
}

const NUMBERS: Readonly<Record<string, string>> = { one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9", ten: "10", twelve: "12" };
const PERIOD = new RegExp(`\\b(?:less|fewer) than (?:the )?(\\d{1,2}|${Object.keys(NUMBERS).join("|")}) (?:full |complete )?(years?|months?)\\b`, "gi");
// A second condition, a word that turns the text round, or another limit. The rule could then refer other cases than the text.
const NOT_PLAIN = /\b(?:and|or|nor|but|if|unless|except|no|not|never|none|without|cannot|more|over|least|most|between)\b|n't\b|[,;]/i;
// A row for the other cases, such as "three years or more".
const OTHER_ROW = /\b(?:no|not|more|over|least|above|longer|older)\b/i;
// The date at which a thing starts. A date of birth, or the date of the last survey, is no such date.
const STARTS = /\b(?:start(?:s|ed|ing)?|beg[aiu]n|commenced?|commencement|established|founded|incorporated|opened)\b/i;
const NO_START = /\b(?:birth|born|dob|last|latest|next|end(?:s|ed)?|expir\w*|finish\w*)\b/i;
// Words that say nothing about which date it is.
const PLAIN = new Set(["date", "dates", "firm", "firms", "company", "companies", "business", "businesses", "proposer", "proposers", "proprietor", "proprietors", "applicant", "insured", "policyholder", "client", "clients", "owner", "owners", "director", "directors", "person", "people", "policy", "cover", "covers", "start", "starts", "started", "starting", "began", "begin", "year", "years", "month", "months", "less", "fewer", "than", "whether", "been", "does", "have", "with", "from", "when", "what", "which", "that", "this", "your", "first"]);
const stemsOf = (text: string) => new Set((text.toLowerCase().match(/[a-z]{4,}/g) ?? []).filter((word) => !PLAIN.has(word)).map((word) => word.replace(/(?:ing|ed|es|s)$/, "")));

// A charge for a time from a date, such as "trading for less than three years". The rating of Assist cannot use a date, and a rule can. The
// date question is the one that the model names, or the only start date that shares the most words with the text. A doubt gives no rule.
function periodOf({ factors, cells }: GivenItem, set: QuestionSet): ChargePeriod | undefined {
  const [factor, ...others] = factors;
  const [cell, ...moreCells] = cells;
  if (factor === undefined || others.length > 0 || cell?.result !== "number" || cell.isDiscount || moreCells.length > 0 || OTHER_ROW.test(cell.label)) return undefined;
  const found = [...factor.fact.matchAll(PERIOD)];
  if (found.length !== 1 || NOT_PLAIN.test(factor.fact)) return undefined;
  const dates = set.questionPages.flatMap(({ questions }) => questions).flatMap(({ formName, controlType, text }) => {
    const type = parseControlType(controlType);
    const words = `${wordsOfName(formName ?? "")} ${text ?? ""}`;
    return formName !== null && isDateType(type) && type !== "InceptionDate" ? [{ name: formName, text: text?.trim() || wordsOfName(formName), words: stemsOf(words), isStart: STARTS.test(words) && !NO_START.test(words) }] : [];
  });
  const fact = stemsOf(factor.fact);
  const scores = dates.filter(({ isStart }) => isStart).map((date) => ({ date, score: [...fact].filter((word) => date.words.has(word)).length }));
  const best = Math.max(0, ...scores.map(({ score }) => score));
  const near = scores.filter(({ score }) => score > 0 && score === best);
  const date = factor.question === null ? (near.length === 1 ? near[0]!.date : undefined) : dates.find(({ name }) => name === factor.question);
  if (date === undefined) return undefined;
  const [, count, unit] = found[0]!;
  return { question: date.name, text: date.text, measure: /^year/i.test(unit!) ? "years-since" : "months-since", count: NUMBERS[count!.toLowerCase()] ?? count!, measuredAt: /\btoday\b|\bday of the quote\b/i.test(factor.fact) ? "today" : "start" };
}

// What shows that a case has the charge: the answers of its rows with a number or a referral, or its amount question. bases: the questions that
// choose a priced cover or give its amount. They say nothing about the charge. Undefined: no question of the build shows it.
export function shownBy(given: GivenItem, set: QuestionSet, bases: ReadonlySet<string>): NotBuilt["shownBy"] {
  const questions = ratedQuestions(set);
  const cells = given.cells.filter(({ result }) => result === "number");
  const refers = given.cells.filter(({ result }) => result === "refer");
  if (given.basis === "minimum") return smallestOf(given);
  if (cells.length === 0) return undefined;
  const period = periodOf(given, set);
  if (period !== undefined) return { chosenBy: [], period };
  const factors = given.factors.flatMap(({ question }, index) => {
    const asked = question === null || bases.has(question) ? undefined : questions.get(question);
    return asked === undefined ? [] : [{ asked, index, own: cells.flatMap(({ when }) => when[index] ?? []) }];
  });
  // The rows that refer in the specification and not with this rule.
  const unseen = (isSeen: (when: GivenMatch[]) => boolean) => {
    const labels = refers.flatMap(({ label, when }) => (isSeen(when) ? [] : [label]));
    return labels.length === 0 ? {} : { unseen: [...new Set(labels)] };
  };
  for (const { asked, index, own } of factors) {
    const chosen = own.flatMap(({ answers }) => answers ?? []);
    // A question whose answers all have a number shows nothing.
    if (own.every(({ answers }) => answers !== null) && chosen.length > 0 && asked.answers.some((answer) => !chosen.includes(answer))) {
      const all = [...new Set([...chosen, ...refers.flatMap(({ when }) => when[index]?.answers ?? [])])];
      return { chosenBy: all.map((answer) => ({ question: asked.name, answer })), ...unseen((when) => (when[index]?.answers ?? null) !== null) };
    }
  }
  const amount = factors.find(({ asked, own }) => (asked.controlType === "Money" || asked.controlType === "Number") && asked.rowsOf === undefined && own.every(isAny));
  if (amount === undefined) return undefined;
  // The rule refers each amount above 0.
  return { chosenBy: [], amount: amount.asked.name, ...unseen((when) => Number(when[amount.index]?.from ?? 0) > 0) };
}

const isAbsent = ({ covers }: RatingSpec, { changes = [], isOtherType }: NotBuilt) => (isOtherType ? [] : covers.filter(({ name, partOf }) => changes.includes(name) || (partOf !== undefined && changes.includes(partOf))));

// The name of each charge that is not in the rating, for its rule, its switch, and its question. Two charges can have one label, or a charge can
// have the name of a cover, and each one has its own switch. known: the names that refer already, and the covers of the rating.
export function chargeNames(spec: RatingSpec, known: readonly string[]): Map<NotBuilt, string> {
  const names = new Map<NotBuilt, string>();
  for (const one of spec.notBuilt ?? []) {
    if (isAbsent(spec, one).length === 0) continue;
    const same = one.shownBy && [...names].find(([other]) => other.label === one.label && JSON.stringify(other.shownBy) === JSON.stringify(one.shownBy));
    const taken = new Set([...names.values(), ...(one.shownBy === undefined ? [] : known)].map(nameKey));
    let name = same?.[1] ?? one.label;
    if (!same) for (let count = 2; taken.has(nameKey(name)); count += 1) name = `${one.label} (${count})`;
    names.set(one, name);
  }
  return names;
}

// The charges that refer the case that has them (Nic, 2026-12-31). The person can price a case without the charge, as for a cover with no price.
// groups: the risk groups of the covers in the prepared set. A smallest premium needs the group of its cover.
export function chargesThatRefer(names: ReadonlyMap<NotBuilt, string>, { covers, notBuilt = [] }: Pick<RatingSpec, "covers" | "notBuilt"> = { covers: [] }, groups: readonly Pick<PreparedGroup, "cover" | "id">[] = []): UnpricedCover[] {
  const found = new Map<string, UnpricedCover>();
  for (const [{ shownBy: shown }, name] of names) {
    if (shown === undefined) continue;
    const { unseen: _unseen, ...own } = shown;
    const { minimum } = own;
    if (minimum === undefined) {
      found.set(name, { name, ...own });
      continue;
    }
    // A cover with parts has its premium in them.
    const inCover = covers.filter((one) => nameKey(one.partOf ?? one.name) === nameKey(minimum.cover)).map((one) => one.name);
    const its = groups.filter(({ cover }) => inCover.includes(cover)).map(({ cover, id }) => ({ cover, id }));
    if (its.length > 0 && its.length === inCover.length) {
      // A renewal can have its own amount. The item for it is no charge of a new policy.
      const atRenewal = notBuilt.find(({ isOtherType, shownBy: other }) => isOtherType && other?.minimum !== undefined && nameKey(other.minimum.cover) === nameKey(minimum.cover))?.shownBy?.minimum?.amount;
      found.set(name, { name, ...own, minimum: { ...minimum, groups: its, ...(atRenewal === undefined ? {} : { renewalAmount: atRenewal }) } });
    }
  }
  return [...found.values()];
}

const REFERS_MINIMUM = {
  refers: "A case with a lower premium for this cover refers to an underwriter.",
  without: "You chose to give a lower premium with no referral.",
  "no-rule": "No rule refers a case with a lower premium.",
} as const;
const REFERS = {
  refers: "A case with it refers to an underwriter.",
  without: "You chose to price a case with it, with no referral.",
  "no-rule": "No rule refers a case with it.",
  none: "Assist cannot see which cases have it, so none refers for it.",
} as const;

const unseenText = (rows: readonly string[]) => ` The specification also refers ${new Intl.ListFormat("en-GB").format(rows.map((row) => `"${row}"`))}, and this rule does not.`;

export function absentCharges(spec: RatingSpec, names: ReadonlyMap<NotBuilt, string> = new Map(), views: readonly NoPriceView[] = []): OpenDecision[] {
  return (spec.notBuilt ?? []).flatMap((one): OpenDecision[] => {
    const { reason, source = "", shownBy: shown } = one;
    const label = names.get(one) ?? one.label;
    const own = isAbsent(spec, one);
    if (own.length === 0) return [];
    const quote = source.trim() === "" ? "" : ` The specification says: "${oneLine(source)}".`;
    const text = `Assist cannot put it in the rating. ${reason}${/[.?!"]$/.test(reason) ? "" : "."}${quote} The price of ${coverNames(own)} does not have it.`;
    const view = shown === undefined ? undefined : views.find(({ cover }) => cover === label);
    const state = view?.state;
    const also = shown?.unseen === undefined ? "" : unseenText(shown.unseen);
    const base = shown?.minimum === undefined ? REFERS : { ...REFERS, ...REFERS_MINIMUM };
    const words = view?.about === undefined ? base : { ...base, refers: `${base.refers} ${view.about}` };
    const refers = words[state === undefined ? "none" : state === "without" || state === "no-rule" ? state : "refers"] + (state === "without" || state === "no-rule" ? "" : also);
    // The person made the choice of "without", so it opens no question again. The other changes do.
    const agreed = state === undefined ? text : `${text} ${state === "no-rule" ? words["no-rule"] : `${words.refers}${also}`}`;
    return [{ item: `absent ${label}`, label, reason: one.isMinimum && state === undefined ? text : `${text} ${refers}`, agreeTo: agreed, does: "Use the price without it", blocks: true }];
  });
}
