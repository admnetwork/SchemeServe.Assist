import type { SpecUnit } from "../src/domain/build/rules/units";
import type { GivenCell, GivenItem, GivenMatch, RatingsReply } from "../src/domain/build/ratings/reply";
import type { RatingRead } from "../src/domain/build/ratings/read";
import { specSections } from "../src/domain/build/spec-sections";

// A made-up specification with prices for the read of slice 12 Task 19, for the set of rating-items.ts.

export const SHED_SPEC = [
  "# Shed Scheme",
  "",
  "## 1. About",
  "",
  "This scheme insures sheds.",
  "",
  "## 2. Prices",
  "",
  "The rate for each £1,000 of the building:",
  "",
  "| Kind | Rate |",
  "| --- | --- |",
  "| House | £0.85 |",
  "| Flat | £0.75 |",
  "| Each other kind | £1.25 |",
  "| Other | Ask us |",
  "",
  "## 3. Changes to the price",
  "",
  "- Grade II costs 10% more, and we look at the case",
  "- The smallest premium of a policy is £250",
  "- A new policy has a fee of £50",
  "- A renewal has a fee of £30",
  "- Print the name on the certificate",
  "",
].join("\n");

export const shedSections = () => specSections(SHED_SPEC);

const ANY: GivenMatch = { answers: null, from: null, to: null };
export const answers = (...list: string[]): GivenMatch => ({ answers: list, from: null, to: null });
export const givenCell = (unitId: string, label: string, value: string | null, when: GivenMatch[] = [], more: Partial<GivenCell> = {}): GivenCell => ({ unitId, label, when, result: value === null ? "refer" : "number", value, isDiscount: false, alsoRefers: false, reason: null, ...more });
export const givenItem = (label: string, basis: GivenItem["basis"], cells: GivenCell[], more: Partial<GivenItem> = {}): GivenItem => ({ label, basis, appliesTo: "new-business", target: "policy", cover: null, covers: null, coverWords: null, factors: [], cells, alsoFrom: [], ...more });

export type UnitId = (start: string) => string;
export const unitIdIn = (units: readonly { id: string; text: string }[]): UnitId => (start) => units.find(({ text }) => text.startsWith(start))!.id;
export const unitsIn = ({ units }: RatingRead): SpecUnit[] => [...units.values()].map(({ unit }) => unit);

export const BUILDINGS = { name: "Buildings", sumInsured: "MP_BuildingsSI", chosenBy: { question: "MP_BuildingsCover", answer: "Yes" } };

export const rateItem = (id: UnitId): GivenItem =>
  givenItem(
    "Buildings rate",
    "rate-per-1000",
    [
      givenCell(id("| House"), "House", "0.85", [answers("House")]),
      givenCell(id("| Flat"), "Flat", "0.75", [answers("Flat")]),
      givenCell(id("| Each"), "Each other kind", "1.25", [answers("Block of flats", "Mixed use", "Shop with flat", "Office", "Warehouse")]),
      givenCell(id("| Other"), "Other", null, [answers("Other")]),
    ],
    { target: "cover", cover: "Buildings", factors: [{ question: "MP_PropertyType", fact: "The kind of building" }], alsoFrom: [id("The rate")] },
  );

export const gradeItem = (id: UnitId): GivenItem =>
  givenItem(
    "Listed building",
    "loading",
    [
      givenCell(id("- Grade II"), "Grade II", "10", [answers("Grade II")], { alsoRefers: true }),
      givenCell(id("- Grade II"), "Each other grade", null, [answers("Not listed", "Grade II*", "Grade I")], { result: "no-change" }),
    ],
    { factors: [{ question: "MP_Listed", fact: "The grade" }] },
  );

// A good reply for each unit of the specification.
export const goodReply = (id: UnitId): RatingsReply => ({
  covers: [BUILDINGS],
  items: [
    rateItem(id),
    gradeItem(id),
    givenItem("Smallest premium", "minimum", [givenCell(id("- The smallest"), "Smallest premium", "250")]),
    givenItem("Policy fee", "fee", [givenCell(id("- A new"), "Policy fee", "50")]),
    givenItem("Renewal fee", "fee", [givenCell(id("- A renewal"), "Renewal fee", "30")], { appliesTo: "renewal" }),
  ],
  noRate: [{ unitId: id("- Print"), reason: "document" }],
});
export { ANY as anyAnswer };
