import { DISCOUNT, LOADING, valueText } from "../../domain/build/ratings/edit-words";
import type { Basis, CellState, Match, RatingItem } from "../../domain/build/ratings/items";
import type { OpenQuestion, PriceView, SettingEffect } from "../../domain/build/ratings/review";
import type { NoPriceView } from "../../domain/build/rules/no-price-rules";
import type { ReferCellView } from "../../domain/build/rules/refer-cells";
import { EXAMPLE_IPT_RATE } from "../../domain/build/ratings/review";

// The words of the rating editor (slice 12 Part B Task 20b).

export { editPlaceText, editValue, REFER_EACH, valueText } from "../../domain/build/ratings/edit-words";

export const RATING_TEXT = {
  onFull: "The full sum",
  onPart: "The part of the sum in the band",
  usePart: "Use the part in each band",
  sumOfTotal: "The total of all properties",
  referCover: (type: "adjustment" | "renewal" | undefined) => `Refer each ${type ?? "case"} with this cover`,
  lead: "These are the rates that Assist read. Change a value in its cell. Nothing goes to SchemeServe before Confirm.",
  goBack: "Go back to the specification",
  decisions: "Decisions",
  rowStates: { blocks: "Not resolved", open: "Needs a choice", answered: "Answered" },
  showTexts: "Show the texts",
  notBuilt: "Assist cannot build the rating with these values:",
  prices: "Example prices",
  calculated: "Calculated by Assist",
  pricesNote: "The cases are made up. The price of SchemeServe can differ until a person checks it in SchemeServe.",
  examplesIpt: `The example prices use ${EXAMPLE_IPT_RATE}%, the standard rate in the UK.`,
  useIpt: `Use ${EXAMPLE_IPT_RATE}%`,
  notEqual: "The two calculations of Assist do not agree for this case, so Assist does not know if the rating is correct. Change the value, or import with no ratings.",
  refused: "The rating did not take the text that you typed. Correct the text, or press Escape in the cell to keep the old value.",
  removeChange: "Remove the change",
  referrals: "Referrals of the rating",
  levelNote: "The rules have no level for these referrals, or more than one.",
  cells: "Cells that refer",
  cellsNote: "SchemeServe gives such a case a premium of zero, or a price that is too low, and it refers nothing by itself. Assist adds a rule for each marked cell.",
  cellsMore: "Clear the mark of a cell to have no rule for it.",
  cellsLevel: (level: number) => `The rules have the authority level ${level}.`,
  wider: "The rule also refers a property without this cover.",
  madeRule: "Assist adds a rule for this case.",
  noPrice: "Covers and charges with no price",
  noPriceNote: "The rating has no price for these covers and charges. SchemeServe gives a price without them, and it does not say so.",
  noPriceMore: "By default, Assist adds a rule that refers such a case. An underwriter can also take the rule out in SchemeServe later.",
  aboutRules: "About these rules",
  noPriceLevel: "Authority level of these referrals",
  noLevel: "Choose a level",
  refer: "Refer the case (default)",
  without: "Give a price without this cover or charge",
  switches: "Switches",
  noChange: "No change",
  noExample: "No example uses this.",
  noRow: "The specification no longer has this row.",
  shareOn: "Two such percentages of one premium add. One is not on the other.",
  multiply: "25% and then 10% give 37.5%.",
  add: "25% and 10% give 35%.",
  policy: "The policy",
  others: "Adjustment and renewal",
  othersNote: "These two ratings use the rates above and the values here. A change of a rate above changes the three ratings.",
  othersMore: "Assist gives these two ratings as files after the import, and a person uploads the files in SchemeServe.",
  othersPrices: "Example prices of an adjustment and a renewal",
  proRata: "For an adjustment, SchemeServe takes the difference of the premium for the days that remain. It can round by a penny in another way.",
  uplift: "On the current rates (default)",
  aboutOthers: "How these ratings go to SchemeServe",
  aboutUplift: "Why there is no other choice",
  upliftNote: "Assist does not offer an uplift on the expiring premium, because nobody proved that a rating can read that premium.",
  source: "In the specification",
  absent: "Not in the rating",
  absentNote: "A price without these can be wrong.",
  refers: "Refers",
  default: "The default of the specification:",
  noDefault: "No question asks this, and the specification gives no default.",
  leftTexts: "The rating does not use a part of each text. Read the list. One answer is for all of them.",
  noRating: "SchemeServe gives no price for this scheme before it has a rating. The specification has prices, and Assist built no rate from them. One answer is for all of them.",
  idleLead: (count: number) => (count === 1 ? "Assist thinks that this text changes no price. Is that correct?" : `Assist thinks that these ${count} texts change no price. Is that correct?`),
  hasPrice: "This changes the price",
  showAmounts: "Show the amounts",
  amount: "Amount",
  amountOf: (name: string) => `Amount of ${name}`,
  limits: "Limits of the rate",
  limitsOf: (name: string) => `Limits of the rate of ${name}`,
  useOnly: (text: string) => `Use only "${text}"`,
  addAgain: "Add the amounts again",
  backTo: (text: string) => `Go back to "${text}"`,
  plainTexts: "Other sentences of this section",
  noItemText: "The rating does not use this sentence.",
  noRate: "Options and numbers that the table does not give",
  noRateNote: "Each one has its default. You can use the rate of another row, or type a rate in the table.",
  referOnly: "Refer",
  noLoading: "No loading",
  isDefault: " (default)",
  above: (end: string, isDiscount: boolean) => ({ none: `${isDiscount ? "No discount" : "No loading"} above ${end}`, refer: `Refer above ${end}` }),
  noRule: "No rule refers this case.",
  stillBy: (tables: readonly string[]) => `${new Intl.ListFormat("en-GB").format(tables)} still ${tables.length === 1 ? "refers" : "refer"} this case.`,
  stillRefers: (references: readonly string[], part: string) =>
    `${references.length === 0 ? "A rule of the specification" : `The ${references.length === 1 ? "rule" : "rules"} ${references.join(" and ")}`} still ${references.length > 1 ? "refer" : "refers"} this case${part}. Your price does not stop the referral.`,
  loading: LOADING,
  discount: DISCOUNT,
} as const;

export const VALUE_HEAD: Record<Basis, string> = {
  "per-1000": "Rate for each £1,000",
  percent: "Percentage of the sum insured",
  fixed: "Premium in pounds",
  loading: "Percentage",
  minimum: "Amount in pounds",
  fee: "Amount in pounds",
  commission: "Percentage",
  tax: "Percentage",
};
export const valueHead = ({ basis, each }: Pick<RatingItem, "basis" | "each">): string => (each === undefined ? VALUE_HEAD[basis] : `${VALUE_HEAD[basis]} for each one`);
const UNIT_NOTE: Partial<Record<Basis, string>> = { loading: "% on the premium", minimum: "pounds", fee: "pounds", commission: "% of the premium", tax: "%" };
export const unitNote = (basis: Basis): string | undefined => UNIT_NOTE[basis];

const withCommas = (amount: string) => amount.replace(/\B(?=(\d{3})+(?!\d)(?=\.|$))/g, ",");
export const pounds = (amount: string): string => `£${withCommas(amount)}`;
export const signedPounds = (change: string): string => (Number(change) === 0 ? RATING_TEXT.noChange : change.startsWith("-") ? `-${pounds(change.slice(1))}` : `+${pounds(change)}`);
export const effectText = (effect: SettingEffect): string | undefined => (effect === null ? undefined : Number(effect.change) === 0 ? RATING_TEXT.noExample : `The other choice: ${signedPounds(effect.change)} (${effect.example})`);
export const absentText = (count: number): string => `${count} ${count === 1 ? "part" : "parts"} of the specification ${count === 1 ? "is" : "are"} not in these prices. See "${RATING_TEXT.absent}".`;

// The button of a question of the checks. It says what the rating then does.
export const agreeText = ({ does }: Pick<OpenQuestion, "does">, basis: Basis | undefined): string => does ?? (basis === "loading" ? "Use the percentage" : basis === undefined ? "Use it" : basis === "per-1000" || basis === "percent" || basis === "fixed" ? "Use the rate" : "Use the value");

// The text of the box when a cell opens. A cell with no value starts empty.
export const startText = (state: CellState): string => (state.state === "built" ? state.value : state.state === "refer" ? "Refer" : "");
export const directionText = (state: CellState): string => (state.state !== "built" ? "" : state.discount ? RATING_TEXT.discount : RATING_TEXT.loading);

export const matchText = (match: Match | undefined): string => (match?.kind === "answers" ? match.answers.join(" or ") : "Any answer");
// The answers of a row in one text.
export const whenText = (when: readonly Match[]): string =>
  when.map((match) => (match.kind !== "range" ? matchText(match) : match.from === undefined ? `up to ${match.to}` : match.to === undefined ? `${match.from} or more` : `${match.from} to ${match.to}`)).join(", ") || matchText(undefined);
export const bandText = (match: Match | undefined, end: "from" | "to"): string => (match?.kind === "range" ? (match[end] ?? "") : "");
// The row of the specification with no "|" at its ends.
export const sourceText = (source: string | undefined): string => (source ?? "").trim().replace(/^\|\s*|\s*\|$/g, "");

// The parts of a text, so that the page can mark the words that the rating does not use.
export function markedParts(text: string, words: readonly string[]): { text: string; isMarked: boolean }[] {
  if (words.length === 0) return [{ text, isMarked: false }];
  const any = [...words].sort((a, b) => b.length - a.length).map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  return text.split(new RegExp(`(?<![a-z0-9])(${any})(?![a-z0-9])`, "gi")).flatMap((part, index) => (part === "" ? [] : [{ text: part, isMarked: index % 2 === 1 }]));
}

// The prices that the rating uses at an entry of the list.
export function usesText(item: RatingItem | undefined, cells: readonly number[]): string {
  const own = cells.flatMap((index) => item?.cells[index] ?? []);
  if (item === undefined || own.length === 0) return "";
  const priceOf = (cell: CellState) => (cell.state !== "built" ? valueText(cell) : ["loading", "commission", "tax", "percent"].includes(item.basis) ? `${cell.value}%` : `${pounds(cell.value)}${item.basis === "per-1000" ? " for each £1,000" : ""}`);
  return `The rating uses ${own.length === 1 ? priceOf(own[0]!) : own.map((cell) => `${cell.label}: ${priceOf(cell)}`).join(", ")}.`;
}

export const noPriceLine = (view: NoPriceView): string => {
  if (view.isMinimum && view.state === "refers") return `A new policy or a renewal with a lower premium for this cover refers to an underwriter with the authority level ${view.level}.`;
  if (view.isMinimum && view.state === "without") return "A case can get a lower premium for this cover, and no rule refers it.";
  switch (view.state) {
    case "refers":
      return `${view.always ? "Each case of this scheme" : "A case with this cover or charge"} refers to an underwriter with the authority level ${view.level}.${view.about === undefined ? "" : ` ${view.about}`}`;
    case "refers-already":
      return `A rule of the specification${view.references.length === 0 ? "" : ` (${view.references.join(", ")})`} already refers a case with this cover or charge.`;
    case "without":
      return `${view.always ? "Each case of this scheme" : "A case with this cover or charge"} gets a price that is too low, and no rule refers it.`;
    case "needs-level":
      return "Give the authority level first. The rules have no level for this, or more than one.";
    case "no-rule":
      return view.reason;
  }
};

// A cell with no switch.
export const cellLine = (view: ReferCellView): string => `${view.label}: ${view.isPriced && view.state === "refers-already" ? RATING_TEXT.stillRefers(view.references, "") : view.state === "refers-already" ? `a rule of the specification${view.references.length === 0 ? "" : ` (${view.references.join(", ")})`} already refers this case.` : view.state === "no-rule" ? view.reason : ""}`;

export const changesText = (count: number): string => `${count} ${count === 1 ? "change" : "changes"}`;

export const priceText = (price: PriceView): string => ("amounts" in price ? pounds(price.amounts.total) : price.text);
