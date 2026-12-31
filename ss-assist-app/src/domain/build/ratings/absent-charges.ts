import type { QuestionSet } from "../../question-set/types";
import type { NoPriceView } from "../rules/no-price-rules";
import type { OpenDecision } from "./check-items";
import { coverNames } from "./cover-parts";
import type { NotBuilt, RatingSpec } from "./items";
import { ratedQuestions } from "./questions";
import type { GivenItem, GivenMatch } from "./reply";
import type { UnpricedCover } from "./unpriced";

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

// What shows that a case has the charge: the answers of its rows with a number, or its amount question. bases: the questions that choose a priced
// cover or give its amount. They say nothing about the charge. Undefined: no question of the build shows it.
export function shownBy(given: GivenItem, set: QuestionSet, bases: ReadonlySet<string>): NotBuilt["shownBy"] {
  const questions = ratedQuestions(set);
  const cells = given.cells.filter(({ result }) => result === "number");
  if (cells.length === 0 || given.basis === "minimum") return undefined;
  const factors = given.factors.flatMap(({ question }, index) => {
    const asked = question === null || bases.has(question) ? undefined : questions.get(question);
    return asked === undefined ? [] : [{ asked, own: cells.flatMap(({ when }) => when[index] ?? []) }];
  });
  for (const { asked, own } of factors) {
    const chosen = [...new Set(own.flatMap(({ answers }) => answers ?? []))];
    // A question whose answers all have a number shows nothing.
    if (own.every(({ answers }) => answers !== null) && chosen.length > 0 && asked.answers.some((answer) => !chosen.includes(answer))) return { chosenBy: chosen.map((answer) => ({ question: asked.name, answer })) };
  }
  const amount = factors.find(({ asked, own }) => (asked.controlType === "Money" || asked.controlType === "Number") && asked.rowsOf === undefined && own.every(isAny));
  return amount === undefined ? undefined : { chosenBy: [], amount: amount.asked.name };
}

const isAbsent = ({ covers }: RatingSpec, { changes = [], isOtherType }: NotBuilt) => (isOtherType ? [] : covers.filter(({ name, partOf }) => changes.includes(name) || (partOf !== undefined && changes.includes(partOf))));

// The charges that refer the case that has them (Nic, 2026-12-31). The person can price a case without the charge, as for a cover with no price.
// known: the names that refer already.
export function chargesThatRefer(spec: RatingSpec, known: readonly string[]): UnpricedCover[] {
  const found = new Map<string, UnpricedCover>();
  for (const one of spec.notBuilt ?? []) {
    if (one.shownBy === undefined || known.includes(one.label) || isAbsent(spec, one).length === 0) continue;
    const same = [...found.values()].some((other) => other.chosenBy.length === one.shownBy!.chosenBy.length && JSON.stringify([other.chosenBy, other.amount]) === JSON.stringify([one.shownBy!.chosenBy, one.shownBy!.amount]) && other.name === one.label);
    if (same) continue;
    // Two charges can have one name, and each one has its own switch.
    let name = one.label;
    for (let count = 2; found.has(name); count += 1) name = `${one.label} (${count})`;
    found.set(name, { name, ...one.shownBy });
  }
  return [...found.values()];
}

const REFERS = {
  refers: "A case with it refers to an underwriter.",
  without: "You chose to price a case with it, with no referral.",
  "no-rule": "No rule refers a case with it.",
  none: "Assist cannot see which cases have it, so none refers for it.",
} as const;

export function absentCharges(spec: RatingSpec, views: readonly NoPriceView[] = []): OpenDecision[] {
  return (spec.notBuilt ?? []).flatMap((one): OpenDecision[] => {
    const { label, reason, source = "" } = one;
    const own = isAbsent(spec, one);
    if (own.length === 0) return [];
    const quote = source.trim() === "" ? "" : ` The specification says: "${oneLine(source)}".`;
    const text = `Assist cannot put it in the rating. ${reason}${/[.?!"]$/.test(reason) ? "" : "."}${quote} The price of ${coverNames(own)} does not have it.`;
    const state = views.find(({ cover }) => cover === label)?.state;
    const refers = REFERS[state === undefined ? "none" : state === "without" || state === "no-rule" ? state : "refers"];
    // The person made the choice of "without", so it opens no question again. The other changes do.
    const agreed = state === undefined ? text : `${text} ${state === "no-rule" ? REFERS["no-rule"] : REFERS.refers}`;
    return [{ item: `absent ${label}`, label, reason: one.isMinimum ? text : `${text} ${refers}`, agreeTo: agreed, does: "Use the price without it", blocks: true }];
  });
}
