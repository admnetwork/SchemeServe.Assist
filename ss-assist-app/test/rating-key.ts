import type { PriceCase } from "../src/domain/build/ratings/case";
import type { RatingSettings } from "../src/domain/build/ratings/settings";
import { caseOf, house } from "./rating-case";

// DRAFT. Nobody approved these prices. An agent worked them out by hand from sections 6.2, 6.3, 6.7, and 6.8 of the
// invented specification (eval/e4/specification.txt). Question 11 of docs/specs/doing/slice-12-ratings.md asks who
// approves them. The specification gives no sum insured and no IPT rate, so each sum and the IPT rate of 12% are made up.

export const DRAFT_KEY_IPT = "12";

export type KeyCase = {
  ref: "T1" | "T2" | "T4" | "T8";
  priced: PriceCase;
  steps: string[];
  price: { net: string; ipt: string; fee: string; total: string };
  refers: boolean;
  // The total with another answer to an open question of the spec.
  otherAnswers: { question: 7 | 8 | 9; settings: Partial<RatingSettings>; total: string }[];
};

export const DRAFT_KEY: KeyCase[] = [
  {
    ref: "T1",
    // One standard residential let, buildings only, no claims.
    priced: caseOf([house()]),
    steps: [
      "Buildings 6.2, House, standard: 400,000 / 1,000 = 400. 400 x 0.85 = 340.00.",
      "No claims 6.7, 10% discount (question 7: it changes buildings): 340.00 x 0.10 = 34.00. 340.00 - 34.00 = 306.00.",
      "Minimum 6.8: 306.00 is more than 250. No change.",
      "IPT, made up 12%, not on the fee (question 9): 306.00 x 0.12 = 36.72.",
      "Fee 6.8: 50.00.",
      "Total: 306.00 + 36.72 + 50.00 = 392.72.",
    ],
    price: { net: "306.00", ipt: "36.72", fee: "50.00", total: "392.72" },
    refers: false,
    otherAnswers: [
      // The discount does not change buildings: 340.00 + 40.80 + 50.00.
      { question: 7, settings: { loadingCovers: ["Contents"] }, total: "430.80" },
      // IPT also on the fee: (306.00 + 50.00) x 0.12 = 42.72. 306.00 + 42.72 + 50.00.
      { question: 9, settings: { iptOnFee: true }, total: "398.72" },
    ],
  },
  {
    ref: "T2",
    // Two properties, buildings and contents, no claims.
    priced: caseOf([
      house({ ContentsCover: "Yes", ContentsSI: "20000" }),
      house({ PropertyType: "Flat", BuildingsSI: "200000", Occupancy: "Let commercial", ContentsCover: "Yes", ContentsSI: "10000" }),
    ]),
    steps: [
      "Property 1 buildings, House: 400 x 0.85 = 340.00. Contents, Residential let: 20 x 2.00 = 40.00.",
      "Property 2 buildings, Flat: 200 x 0.75 = 150.00. Contents, Commercial let: 10 x 2.50 = 25.00.",
      "Buildings: 340.00 + 150.00 = 490.00. Contents: 40.00 + 25.00 = 65.00.",
      "No claims, 10% discount on each cover (question 7): 490.00 - 49.00 = 441.00. 65.00 - 6.50 = 58.50.",
      "Property 1 after the discount: 306.00 + 36.00 = 342.00. Property 2: 135.00 + 22.50 = 157.50. Each one is more than the 75 for a property.",
      "Net: 441.00 + 58.50 = 499.50. It is more than 250. No change.",
      "IPT: 499.50 x 0.12 = 59.94 (question 9). Fee: 50.00.",
      "Total: 499.50 + 59.94 + 50.00 = 609.44.",
    ],
    price: { net: "499.50", ipt: "59.94", fee: "50.00", total: "609.44" },
    refers: false,
    otherAnswers: [
      // The discount does not change contents: 441.00 + 65.00 = 506.00. IPT 60.72. 506.00 + 60.72 + 50.00.
      { question: 7, settings: { loadingCovers: ["Buildings"] }, total: "616.72" },
      // (499.50 + 50.00) x 0.12 = 65.94. 499.50 + 65.94 + 50.00.
      { question: 9, settings: { iptOnFee: true }, total: "615.44" },
    ],
  },
  {
    ref: "T4",
    // A property that is unoccupied for 45 days. Buildings only, no claims.
    priced: caseOf([house({ Empty: "Yes", EmptyDays: "45" })]),
    steps: [
      "Buildings, House: 400 x 0.85 = 340.00.",
      "Unoccupied 31 to 90 days, 25% loading (question 7: it changes buildings): 340.00 x 0.25 = 85.00. 340.00 + 85.00 = 425.00.",
      "No claims, 10% discount on the result (question 8: multiply): 425.00 x 0.10 = 42.50. 425.00 - 42.50 = 382.50.",
      "Minimum: no change. IPT: 382.50 x 0.12 = 45.90 (question 9). Fee: 50.00.",
      "Total: 382.50 + 45.90 + 50.00 = 478.40. The case also refers.",
    ],
    price: { net: "382.50", ipt: "45.90", fee: "50.00", total: "478.40" },
    refers: true,
    otherAnswers: [
      // Neither one changes buildings: 340.00 + 40.80 + 50.00.
      { question: 7, settings: { loadingCovers: ["Contents"] }, total: "430.80" },
      // Add: 25% - 10% = 15%. 340.00 x 1.15 = 391.00. IPT 46.92. 391.00 + 46.92 + 50.00.
      { question: 8, settings: { loadings: "add" }, total: "487.92" },
      // (382.50 + 50.00) x 0.12 = 51.90. 382.50 + 51.90 + 50.00.
      { question: 9, settings: { iptOnFee: true }, total: "484.40" },
    ],
  },
  {
    ref: "T8",
    // Two claims in the last 5 years, 8,000 in total. One flat, buildings only.
    priced: caseOf([house({ PropertyType: "Flat", BuildingsSI: "500000" })], { ClaimCount: "2", TotalClaims: "8000" }),
    steps: [
      "Buildings, Flat: 500,000 / 1,000 = 500. 500 x 0.75 = 375.00.",
      "Two claims, 15% loading (question 7: it changes buildings): 375.00 x 0.15 = 56.25. 375.00 + 56.25 = 431.25.",
      "Minimum: no change. IPT: 431.25 x 0.12 = 51.75 (question 9). Fee: 50.00.",
      "Total: 431.25 + 51.75 + 50.00 = 533.00. The case also refers.",
    ],
    price: { net: "431.25", ipt: "51.75", fee: "50.00", total: "533.00" },
    refers: true,
    otherAnswers: [
      // The loading does not change buildings: 375.00 + 45.00 + 50.00.
      { question: 7, settings: { loadingCovers: ["Contents"] }, total: "470.00" },
      // (431.25 + 50.00) x 0.12 = 57.75. 431.25 + 57.75 + 50.00.
      { question: 9, settings: { iptOnFee: true }, total: "539.00" },
    ],
  },
];

// The price check of Nic on dev (slice 12 Part B, "Checkpoint: The first price"). Each case can show that a fact of engine-facts.ts is
// wrong. The nets are hand calculations. The IPT rate is 12%, the claims are one claim of 500 unless the case says something else.
const CLAIM = { ClaimCount: "1", TotalClaims: "500" };
const withContents = (cover: string) => caseOf([house({ ContentsCover: cover, ContentsSI: "20000" })], CLAIM);
export const DEV_CHECK: { ref: string; priced: PriceCase; net: string; total: string }[] = [
  // 100 x 0.85 x 0.90 = 76.50, so the minimum of 250.00. 250.00 + 30.00 + 50.00.
  { ref: "D1", priced: caseOf([house({ BuildingsSI: "100000" })]), net: "250.00", total: "330.00" },
  // T2.
  { ref: "D2", priced: DRAFT_KEY[1].priced, net: "499.50", total: "609.44" },
  // 340.00 x 1.25 x 1.10 = 467.50, and 340.00 x 1.25 = 425.00. 892.50 + 107.10 + 50.00.
  { ref: "D3", priced: caseOf([house({ Empty: "Yes", EmptyDays: "31", Listed: "Grade II" }), house({ Empty: "Yes", EmptyDays: "90" })], CLAIM), net: "892.50", total: "1049.60" },
  // T8 with a total of 12,000: two rows match, and the loading is still 15%. 431.25 + 51.75 + 50.00.
  { ref: "D4", priced: { ...DRAFT_KEY[3].priced, answers: { ClaimCount: "2", TotalClaims: "12000" } }, net: "431.25", total: "533.00" },
  // 588.1 x 0.85 = 499.885. 499.89 + 59.99 + 50.00.
  { ref: "D5", priced: caseOf([house({ BuildingsSI: "588100" })], CLAIM), net: "499.89", total: "609.88" },
  // 340.00 + 20 x 2.00 = 380.00. Then the same case with no contents cover: 340.00.
  { ref: "D6, first quote", priced: withContents("Yes"), net: "380.00", total: "475.60" },
  { ref: "D6, second quote", priced: withContents("No"), net: "340.00", total: "430.80" },
];
