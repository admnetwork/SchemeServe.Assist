// The choices of slice 12 Part B. Spec: docs/specs/doing/slice-12-ratings.md, "Open questions", 7 to 11. Nic accepted the
// defaults of 7 and 9 on 2026-12-31, and the person can switch each one that SchemeServe can do. Assist shows the effect of
// a default in pounds, and it does not stop. Question 11 is still open.

import type { Basis, ShareOn } from "./items";

// "all": each cover with a rate for its sum insured. A cover with a fixed price is in a list only, because no loading changes it by default.
export type CoverChoice = readonly string[] | "all";

export type RatingSettings = {
  // Question 7: the covers that a loading changes when the specification names none.
  loadingCovers: CoverChoice;
  // Question 7: the "theft-exposed covers".
  theftExposedCovers: CoverChoice;
  // Question 8: multiply: 25% and then 10% give 37.5%, which is what SchemeServe does with rates. add: they give 35%, and
  // the rating then sets each loading as an amount.
  loadings: "multiply" | "add";
  // True: the loadings of a section add when its text says so, and the other loadings multiply (added-loadings.ts). False: they all multiply.
  addAsText: boolean;
  // A cover with a percentage of the premium of other covers: the premium that the percentage is on.
  shareOn: ShareOn;
  // Question 9: true: IPT is also on the policy fee. The rating then sets IPT as an amount, so it needs the IPT rate.
  iptOnFee: boolean;
  // Question 10: the price that the renewal percentage changes. Assist offers only the current rates, because nobody proved that a rating can
  // read the expiring premium.
  renewalLoadingOn: "current-rates" | "expiring-premium";
  // The covers with no price that the person gives a price without. Each other one refers to an underwriter (Nic, 2026-12-31).
  pricedWithout: readonly string[];
  // The cells that refer and that need no referral rule, by the key of the cell (rules/refer-cells.ts).
  cellsWithoutRule: readonly string[];
  // The texts that change the price, as the person says, by their key (no-price-texts.ts). Each one then has a question of its own.
  textsWithPrice: readonly string[];
  // The authority level of these referrals. Undefined: the level that the person chose for the referrals of the specification.
  noPriceLevel: number | undefined;
  // Question 11: the person who approved the prices of the key. Undefined: nobody, so the key is a draft.
  keyApprovedBy: string | undefined;
};

// Above this number, the editor asks if the value is correct. A slip of a point or a comma makes a value of this size. A person can
// agree with it, because SchemeServe takes each number.
export const HIGH_VALUE: Record<Basis, number> = { "per-1000": 100, percent: 10, fixed: 100_000, loading: 100, minimum: 10_000, fee: 1_000, commission: 50, tax: 30 };

// Below this number, the editor asks too. A sum insured of £1,000,000 then gives no premium, or the amount is less than one penny. A
// percentage of a price has no such limit.
export const LOW_VALUE: Record<Basis, number> = { "per-1000": 0.000005, percent: 0.0000005, fixed: 0.01, loading: 0, minimum: 0.01, fee: 0.01, commission: 0, tax: 0 };

export const RATING_SETTINGS: RatingSettings = {
  loadingCovers: "all",
  theftExposedCovers: ["Contents"],
  loadings: "multiply",
  addAsText: true,
  shareOn: "loaded",
  iptOnFee: false,
  renewalLoadingOn: "current-rates",
  pricedWithout: [],
  cellsWithoutRule: [],
  textsWithPrice: [],
  noPriceLevel: undefined,
  keyApprovedBy: undefined,
};
