import { clashOf } from "./item-clash";
import type { RatingItem, RatingSpec } from "./items";

// The types of quote with a rating of their own (slice 12 Part B Task 26). Each type uses the rates of a new policy, and an item for one
// type replaces the item of a new policy that gives the same thing. A loading of a type comes on top of the other loadings.

export type QuoteType = "new-business" | "adjustment" | "renewal";
export const OTHER_TYPES = ["adjustment", "renewal"] as const;
export const QUOTE_TYPE_LIST: readonly QuoteType[] = ["new-business", ...OTHER_TYPES];

// SchemeServe.RatingsApi/Models/RatingScheme.cs:12-18.
export const RECORD_TYPE = { "new-business": "First Premium", adjustment: "Adjustment", renewal: "Renewal" } as const;

// A percentage on the whole premium at a renewal. An item with a question is a loading like the others.
export const isUplift = ({ basis, appliesTo, factors }: RatingItem): boolean => basis === "loading" && appliesTo === "renewal" && factors.length === 0;

function replaces(own: RatingItem, item: RatingItem): boolean {
  if (own.basis === "loading") return item.basis === "loading" && own.factors.length > 0 && clashOf(own, item) === "same";
  // Two rates of one cover, also with another unit.
  if (own.target.kind === "cover") return item.target.kind === "cover" && item.target.cover === own.target.cover;
  return own.basis === item.basis;
}

// The items of the rating of one type. Each one comes with no type, so the build knows one list of items.
export function itemsFor(spec: RatingSpec, type: QuoteType): RatingSpec {
  const own = spec.items.flatMap((item) => {
    const { appliesTo, ...rest } = item;
    return appliesTo !== undefined && appliesTo === type ? [rest] : [];
  });
  const base = spec.items.filter((item) => item.appliesTo === undefined && !own.some((one) => replaces(one, item)));
  return { ...spec, items: [...base, ...own] };
}
