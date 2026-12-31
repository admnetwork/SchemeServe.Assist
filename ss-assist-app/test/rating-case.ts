import type { PriceCase } from "../src/domain/build/ratings/case";
import { STANDARD } from "./rating-items";

// Made-up cases for the prices of slice 12 Part B. The specification gives no sums insured, so each sum is made up.

export type Property = Record<string, string>;

// A standard house with buildings cover only.
export const house = (changes: Property = {}): Property => {
  const base: Property = {
    BuildingsCover: "Yes",
    ContentsCover: "No",
    BuildingsSI: "400000",
    ContentsSI: "",
    PropertyType: "House",
    Occupancy: "Let residential",
    Construction: STANDARD,
    FlatRoof: "0",
    Listed: "Not listed",
    Empty: "No",
    EmptyDays: "",
    Alarm: "Bells only",
    Security: "Yes",
    ...changes,
  };
  return Object.fromEntries(Object.entries(base).map(([name, value]) => [`MP_${name}`, value]));
};

export const caseOf = (properties: Property[], answers: Partial<Record<"ClaimCount" | "TotalClaims", string>> = {}): PriceCase => ({
  answers: { ClaimCount: "0", TotalClaims: "0", ...answers },
  properties,
});
