import { DISCOUNT, LOADING } from "../../domain/build/ratings/edit-words";
import type { Basis, CellState, Match } from "../../domain/build/ratings/items";
import type { PriceView, SettingEffect } from "../../domain/build/ratings/review";
import { EXAMPLE_IPT_RATE } from "../../domain/build/ratings/review";

// The words of the rating editor (slice 12 Part B Task 20b).

export { editPlaceText, editValue, valueText } from "../../domain/build/ratings/edit-words";

export const RATING_TEXT = {
  title: "Rating",
  lead: "These are the rates that Assist read. Change a value in its cell. Nothing goes to SchemeServe before Confirm.",
  goBack: "Go back to the specification",
  decisions: "Decisions",
  notBuilt: "Assist cannot build the rating with these values:",
  prices: "Example prices",
  calculated: "Calculated by Assist",
  pricesNote: "The cases are made up. The price of SchemeServe can differ until a person checks it on dev.",
  examplesIpt: `The example prices use ${EXAMPLE_IPT_RATE}%, the standard rate in the UK.`,
  useIpt: `Use ${EXAMPLE_IPT_RATE}%`,
  agree: "Agree",
  removeChange: "Remove the change",
  switches: "Switches",
  noChange: "No change",
  policy: "The policy",
  source: "In the specification",
  absent: "Not in the rating",
  absentNote: "A price without these can be too low.",
  refers: "Refers",
  noRule: "No rule refers this case.",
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
const UNIT_NOTE: Partial<Record<Basis, string>> = { minimum: "pounds", fee: "pounds", commission: "% of the premium", tax: "%" };
export const unitNote = (basis: Basis): string | undefined => UNIT_NOTE[basis];

const withCommas = (amount: string) => amount.replace(/\B(?=(\d{3})+(?!\d)(?=\.|$))/g, ",");
export const pounds = (amount: string): string => `£${withCommas(amount)}`;
export const signedPounds = (change: string): string => (Number(change) === 0 ? RATING_TEXT.noChange : change.startsWith("-") ? `-${pounds(change.slice(1))}` : `+${pounds(change)}`);
export const effectText = (effect: SettingEffect): string | undefined => (effect === null ? undefined : `The other choice: ${signedPounds(effect.change)} (${effect.example})`);

// The text of the box when a cell opens. A cell with no value starts empty.
export const startText = (state: CellState): string => (state.state === "built" ? state.value : state.state === "refer" ? "Refer" : "");
export const directionText = (state: CellState): string => (state.state !== "built" ? "" : state.discount ? RATING_TEXT.discount : RATING_TEXT.loading);

export const matchText = (match: Match | undefined): string => (match?.kind === "answers" ? match.answers.join(" or ") : "Any answer");
export const bandText = (match: Match | undefined, end: "from" | "to"): string => (match?.kind === "range" ? (match[end] ?? "") : "");
// "MP_NumberOfDogs" gives "Number of dogs". The item holds the name of the question, and not its text.
export function questionText(name: string): string {
  const words = name.slice(name.indexOf("_") + 1).replace(/([a-z0-9])([A-Z])/g, "$1 $2").split(/[\s_]+/);
  return words.map((word, index) => (index === 0 || /^[A-Z]{2,}$/.test(word) ? word : word.toLowerCase())).join(" ");
}

// The row of the specification with no "|" at its ends.
export const sourceText = (source: string | undefined): string => (source ?? "").trim().replace(/^\|\s*|\s*\|$/g, "");

export const changesText = (count: number): string => `${count} ${count === 1 ? "change" : "changes"}`;

export const priceText = (price: PriceView): string => ("amounts" in price ? pounds(price.amounts.total) : price.text);
