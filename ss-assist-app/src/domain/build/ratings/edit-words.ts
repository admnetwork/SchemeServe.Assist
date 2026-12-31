import type { RatingEdit } from "./edits";
import type { CellState, RatingItem } from "./items";

// The words for a value and for a change of a rating. The editor and the hand over use the same words.

export const DISCOUNT = "Discount";
export const REFER_EACH = "Refer each case";
export const LOADING = "Loading";

export const BANDS_TEXT = { full: "Each rate is on the full sum", slices: "Each rate is on the part of the sum in its band" } as const;
export const SUM_TEXT = { each: "The limits are for each property", total: "The limits are for the total of all properties" } as const;
export const valueText = (state: CellState): string => (state.state === "built" ? state.value : state.state === "refer" ? "Refer" : state.state === "decision" ? "Not decided" : "No change");

// textOf: the text of a question. An amount has the name of its question.
export function editValue(edit: RatingEdit, value: CellState | string | string[] | null, textOf: (question: string) => string = (name) => name): string {
  if (edit.kind === "amount" && edit.limitsStay && value === edit.to) return `"${textOf(edit.to)}", with the limits of the rate on "${textOf(edit.was)}"`;
  if (typeof value === "string" && (edit.kind === "amount" || edit.kind === "count")) return `"${textOf(value)}"`;
  if (value === null && edit.kind === "choice") return REFER_EACH;
  if (value === null && edit.kind === "one-part") return "Each amount";
  if (edit.kind === "bands") return value === null ? "Not decided" : BANDS_TEXT[value === "slices" ? "slices" : "full"];
  if (edit.kind === "sum-of") return value === null ? "Not decided" : SUM_TEXT[value === "total" ? "total" : "each"];
  if (value === null) return edit.kind === "covers" ? "the default covers" : "no end";
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.length === 0 ? "no cover" : value.join(" and ");
  const text = valueText(value);
  // Only a loading has a direction, and a rate never has the mark of a discount.
  return value.state === "built" && value.discount ? `${text}, ${DISCOUNT}` : text;
}

export const editPlaceText = (edit: RatingEdit, item: RatingItem | undefined): string => `${item?.label ?? edit.itemLabel ?? edit.item}${"cell" in edit ? `, ${edit.cell.label}` : ""}`;
