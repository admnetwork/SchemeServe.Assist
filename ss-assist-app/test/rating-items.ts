import { newSchemeSet } from "../src/domain/build/new-scheme-set";
import type { Cell, RatingItem, RatingSpec } from "../src/domain/build/ratings/items";
import type { QuestionSet, TableColumn } from "../src/domain/question-set/types";
import { column, question } from "./question-set-builder";

// Slice 12 Tasks 15 to 18: the rating items of sections 6.2, 6.3, 6.7, and 6.8 of the invented specification of E4
// (eval/e4/specification.txt), written by hand, and a small question set that they use. Nothing comes from inputs/.

const choice = (formName: string, ...values: string[]): TableColumn => ({ ...column(formName, "DropDown"), options: values.map((value) => ({ key: value, value })) });

export const STANDARD = "Standard brick/stone/concrete with slate/tile roof";

export function specSet(): QuestionSet {
  const set = newSchemeSet();
  const properties = question("MP", "MultiPage", [
    choice("BuildingsCover", "Yes", "No"),
    choice("ContentsCover", "Yes", "No"),
    column("BuildingsSI", "Money"),
    column("ContentsSI", "Money"),
    choice("PropertyType", "House", "Flat", "Block of flats", "Mixed use", "Shop with flat", "Office", "Warehouse", "Other"),
    choice("Occupancy", "Owner occupied", "Let residential", "Let commercial", "Mixed occupancy", "HMO", "Unoccupied", "Other"),
    choice("Construction", STANDARD, "Timber frame", "Flat roof", "Non-standard", "Other"),
    column("FlatRoof", "Percentage"),
    choice("Listed", "Not listed", "Grade II", "Grade II*", "Grade I"),
    choice("Empty", "Yes", "No"),
    column("EmptyDays", "Number"),
    choice("Alarm", "Bells only", "Monitored", "Police response", "Not applicable"),
    choice("Security", "Yes", "No"),
  ]);
  const [first, ...rest] = set.questionPages;
  return { ...set, questionPages: [{ ...first, questions: [{ ...properties, charges: [], modifiers: [] }, question("TotalClaims", "Money"), question("ClaimCount", "Number")] }, ...rest] };
}

const is = (...answers: string[]) => ({ kind: "answers" as const, answers });
const range = (from?: string, to?: string) => ({ kind: "range" as const, ...(from === undefined ? {} : { from }), ...(to === undefined ? {} : { to }) });
const ANY = { kind: "any" } as const;
const NO_LOADING = "The specification gives no loading for this answer.";
const built = (label: string, when: Cell["when"], value: string, more: { discount?: true; alsoRefers?: true } = {}): Cell => ({ label, when, state: "built", value, ...more });
const refer = (label: string, when: Cell["when"]): Cell => ({ label, when, state: "refer" });
const none = (label: string, when: Cell["when"]): Cell => ({ label, when, state: "not-built", reason: NO_LOADING });

const NON_STANDARD = is("Timber frame", "Flat roof", "Non-standard", "Other");
const BUILDINGS: [string, string][] = [["House", "0.85"], ["Flat", "0.75"], ["Block of flats", "0.95"], ["Mixed use", "1.25"], ["Shop with flat", "1.40"], ["Office", "1.10"], ["Warehouse", "1.75"]];

const buildings: RatingItem = {
  id: "buildings-rate",
  label: "Buildings base rate",
  basis: "per-1000",
  target: { kind: "cover", cover: "Buildings" },
  factors: [{ question: "MP_PropertyType", kind: "answers" }, { question: "MP_Construction", kind: "answers" }],
  cells: [
    ...BUILDINGS.map(([type, rate]) => built(type, [is(type), is(STANDARD)], rate)),
    refer("Other property type", [is("Other"), ANY]),
    refer("Non-standard construction", [ANY, NON_STANDARD]),
  ],
  source: {
    section: "6.2",
    text: "Rate per GBP 1,000 buildings sum insured: House GBP 0.85, Flat GBP 0.75, Block of flats GBP 0.95, Mixed use GBP 1.25, Shop with flat GBP 1.40, Office GBP 1.10, Warehouse GBP 1.75, Other Refer. Non-standard construction: Refer",
  },
};

const contents: RatingItem = {
  id: "contents-rate",
  label: "Contents base rate",
  basis: "per-1000",
  target: { kind: "cover", cover: "Contents" },
  factors: [{ question: "MP_Occupancy", kind: "answers" }],
  cells: [
    built("Residential let", [is("Let residential")], "2.00"),
    built("Commercial let", [is("Let commercial")], "2.50"),
    built("Mixed occupancy", [is("Mixed occupancy")], "3.00"),
    built("HMO", [is("HMO")], "3.50"),
    refer("Unoccupied", [is("Unoccupied")]),
    refer("Other", [is("Other")]),
    { label: "Owner occupied", when: [is("Owner occupied")], state: "decision", reason: "The question has the option Owner occupied, but the table gives no rate for it." },
  ],
  source: { section: "6.3", text: "Rate per GBP 1,000 contents sum insured: Residential let GBP 2.00, Commercial let GBP 2.50, Mixed occupancy GBP 3.00, HMO GBP 3.50, Unoccupied Refer, Other Refer" },
};

const loading = (id: string, label: string, factors: RatingItem["factors"], cells: Cell[], text: string, more: Partial<RatingItem> = {}): RatingItem => ({
  id,
  label,
  basis: "loading",
  target: { kind: "policy" },
  factors,
  cells,
  source: { section: "6.7", text },
  ...more,
});

const LOADINGS: RatingItem[] = [
  loading(
    "alarm",
    "Alarm discount",
    [{ question: "MP_Alarm", kind: "answers" }],
    [built("Monitored alarm", [is("Monitored")], "5", { discount: true }), built("Police response alarm", [is("Police response")], "7.5", { discount: true }), none("Other alarm", [is("Bells only", "Not applicable")])],
    "Monitored alarm: 5% discount on theft-exposed covers. Police response alarm: 7.5% discount on theft-exposed covers",
    { theftExposedOnly: true },
  ),
  loading("security", "No minimum security", [{ question: "MP_Security", kind: "answers" }], [built("No minimum security protections", [is("No")], "10", { alsoRefers: true }), none("Security in place", [is("Yes")])], "No minimum security protections: 10% loading, referral, and endorsement"),
  loading(
    "unoccupied",
    "Unoccupied property",
    [{ question: "MP_Empty", kind: "answers" }, { question: "MP_EmptyDays", kind: "range" }],
    [
      none("Occupied", [is("No"), ANY]),
      built("Unoccupied 31 to 90 days", [is("Yes"), range("31", "90")], "25", { alsoRefers: true }),
      built("Unoccupied 91 to 180 days", [is("Yes"), range("91", "180")], "50", { alsoRefers: true }),
    ],
    "Property unoccupied 31 to 90 days: 25% loading, referral, and endorsement. Property unoccupied 91 to 180 days: 50% loading, referral, and endorsement",
  ),
  loading("flat-roof", "Flat roof", [{ question: "MP_FlatRoof", kind: "range" }], [built("Flat roof between 25% and 50%", [range("25", "50")], "10"), refer("Flat roof over 50%", [range("50.01")])], "Flat roof between 25% and 50%: 10% loading. Flat roof over 50%: Referral"),
  loading(
    "listed",
    "Listed building",
    [{ question: "MP_Listed", kind: "answers" }],
    [none("Not listed", [is("Not listed")]), built("Grade II", [is("Grade II")], "10", { alsoRefers: true }), refer("Grade II* or Grade I", [is("Grade II*", "Grade I")])],
    "Listed Grade II: 10% loading and referral. Listed Grade II* or Grade I: Referral",
  ),
  loading(
    "claims",
    "Claims history",
    [{ question: "ClaimCount", kind: "range" }, { question: "TotalClaims", kind: "range" }],
    [
      built("No claims in last 5 years", [range("0", "0"), ANY], "10", { discount: true }),
      { ...none("One claim under GBP 10,000", [range("1", "1"), range("0", "9999.99")]), reason: "The specification says: No loading." } as Cell,
      built("Two claims", [range("2", "2"), ANY], "15", { alsoRefers: true }),
      built("Total claims GBP 10,000 to GBP 25,000", [range("1", "2"), range("10000", "25000")], "15", { alsoRefers: true }),
      refer("Three or more claims", [range("3"), ANY]),
      refer("Total claims over GBP 25,000", [range("1"), range("25000.01")]),
    ],
    "No claims in last 5 years: 10% discount. One claim under GBP 10,000 in last 5 years: No loading. Two claims or total claims GBP 10,000 to GBP 25,000: 15% loading and referral. Three or more claims or total claims over GBP 25,000: Referral",
  ),
];

const policy = (id: string, label: string, basis: RatingItem["basis"], cell: Cell, text: string): RatingItem => ({ id, label, basis, target: { kind: "policy" }, factors: [], cells: [cell], source: { section: "6.8", text } });

const POLICY: RatingItem[] = [
  policy("policy-minimum", "Minimum policy premium", "minimum", built("Minimum policy premium", [], "250"), "Minimum policy premium: GBP 250 before IPT and policy fee"),
  policy("property-minimum", "Minimum property premium", "minimum", { label: "Minimum property premium", when: [], state: "not-built", reason: "SchemeServe has no action for a minimum for each property." }, "Minimum property premium: GBP 75 per property before IPT and policy fee"),
  policy("fee", "New business policy fee", "fee", built("New business policy fee", [], "50"), "New business policy fee: GBP 50"),
  policy("tax", "IPT", "tax", { label: "IPT", when: [], state: "decision", reason: "The specification gives no IPT rate." }, "IPT: Apply to taxable premium and taxable fees"),
  policy("commission", "Commission", "commission", built("Commission", [], "25"), "Commission: 25% of insurer premium unless broker-specific agreement applies"),
];

const COVERS: RatingSpec["covers"] = [
  { name: "Buildings", sumInsured: "MP_BuildingsSI", selectedBy: { question: "MP_BuildingsCover", answer: "Yes" } },
  { name: "Contents", sumInsured: "MP_ContentsSI", selectedBy: { question: "MP_ContentsCover", answer: "Yes" } },
];

// Each call gives a new copy, so that a test can change it.
export const specItems = (): RatingSpec => structuredClone({ covers: COVERS, items: [buildings, contents, ...LOADINGS, ...POLICY] });
// The same with no loading: the first path of the spec.
export const baseItems = (): RatingSpec => {
  const spec = specItems();
  return { ...spec, items: spec.items.filter(({ basis }) => basis !== "loading") };
};
export const itemOf = (spec: RatingSpec, id: string): RatingItem => {
  const found = spec.items.find((item) => item.id === id);
  if (!found) throw new Error(`no item ${id}`);
  return found;
};
