import { newSchemeSet } from "../src/domain/build/new-scheme-set";
import type { Cell, Match, RatingItem, RatingSpec } from "../src/domain/build/ratings/items";
import type { QuestionSet, TableColumn } from "../src/domain/question-set/types";
import { column, question } from "./question-set-builder";

// A made-up specification of a kennel scheme with prices, for the rating editor of slice 12 Task 20b and its design state. Each
// name and each number is made up. Nothing comes from inputs/.

const TEXTS: Record<string, string> = {
  BuildingsCover: "Do you want cover for the buildings?",
  ContentsCover: "Do you want cover for the contents?",
  BuildingsSI: "Buildings sum insured",
  ContentsSI: "Contents sum insured",
  KennelType: "Type of kennel",
  KennelUse: "Use of the kennel",
  NumberOfDogs: "Number of dogs",
  Alarm: "Alarm",
};
const field = (formName: string, controlType: string): TableColumn => ({ ...column(formName, controlType), text: TEXTS[formName] });
const choice = (formName: string, ...values: string[]): TableColumn => ({ ...column(formName, "DropDown"), text: TEXTS[formName], options: values.map((value) => ({ key: value, value })) });

export function kennelSet(): QuestionSet {
  const set = newSchemeSet();
  const sites = question("MP", "MultiPage", [
    choice("BuildingsCover", "Yes", "No"),
    choice("ContentsCover", "Yes", "No"),
    field("BuildingsSI", "Money"),
    field("ContentsSI", "Money"),
    { ...choice("KennelType", "Brick", "Timber", "Brick and timber", "Other"), key: true },
    choice("KennelUse", "Boarding", "Breeding", "Rescue"),
    field("NumberOfDogs", "Number"),
    choice("Alarm", "None", "Monitored"),
  ]);
  const [first, ...rest] = set.questionPages;
  return { ...set, questionPages: [{ ...first!, questions: [{ ...sites, charges: [], modifiers: [] }] }, ...rest] };
}

const is = (...answers: string[]): Match => ({ kind: "answers", answers });
const range = (from?: string, to?: string): Match => ({ kind: "range", ...(from === undefined ? {} : { from }), ...(to === undefined ? {} : { to }) });
const built = (label: string, when: Match[], value: string, source: string, more: { discount?: true; alsoRefers?: true } = {}): Cell => ({ label, when, source, state: "built", value, ...more });
const textOf = (cells: readonly Cell[]) => cells.flatMap(({ source }) => source ?? []).join("\n");

const item = (id: string, label: string, basis: RatingItem["basis"], section: string, factors: RatingItem["factors"], cells: Cell[], more: Partial<RatingItem> = {}, context = ""): RatingItem => ({
  id,
  label,
  basis,
  target: { kind: "policy" },
  factors,
  cells,
  source: { section, text: textOf(cells), ...(context === "" ? {} : { context }) },
  ...more,
});

const PER_1000 = "Rate for each £1,000 of the sum insured";

export const kennelSpec = (): RatingSpec =>
  structuredClone({
    covers: [
      { name: "Buildings", sumInsured: "MP_BuildingsSI", selectedBy: { question: "MP_BuildingsCover", answer: "Yes" } },
      { name: "Contents", sumInsured: "MP_ContentsSI", selectedBy: { question: "MP_ContentsCover", answer: "Yes" } },
    ],
    items: [
      item(
        "kennel-buildings",
        "Kennel buildings",
        "per-1000",
        "4.1 Buildings",
        [{ question: "MP_KennelType", kind: "answers" }],
        [
          built("Brick", [is("Brick")], "1.20", "Brick | £1.20"),
          built("Timber", [is("Timber")], "2.40", "Timber | £2.40"),
          built("Brick and timber", [is("Brick and timber")], "1.80", "Brick and timber | £1.80"),
          { label: "Other", when: [is("Other")], source: "Other | Refer", state: "refer" },
        ],
        { target: { kind: "cover", cover: "Buildings" } },
        PER_1000,
      ),
      item(
        "kennel-contents",
        "Kennel contents",
        "per-1000",
        "4.2 Contents",
        [{ question: "MP_KennelUse", kind: "answers" }],
        [
          built("Boarding", [is("Boarding")], "2.50", "Boarding | £2.50"),
          built("Breeding", [is("Breeding")], "3.10", "Breeding | £3.10"),
          { label: "Rescue", when: [is("Rescue")], source: "Rescue | to be agreed", state: "decision", reason: "The table gives no rate for Rescue." },
        ],
        { target: { kind: "cover", cover: "Contents" } },
        PER_1000,
      ),
      item(
        "dogs",
        "Number of dogs",
        "loading",
        "4.3 Loadings and discounts",
        [{ question: "MP_NumberOfDogs", kind: "range" }],
        [
          built("21 to 50 dogs", [range("21", "50")], "15", "21 to 50 dogs: 15% loading"),
          built("51 to 100 dogs", [range("51", "100")], "30", "51 to 100 dogs: 30% loading and referral", { alsoRefers: true }),
          { label: "Over 100 dogs", when: [range("101")], source: "Over 100 dogs: Refer", state: "refer" },
        ],
      ),
      item(
        "alarm",
        "Alarm",
        "loading",
        "4.3 Loadings and discounts",
        [{ question: "MP_Alarm", kind: "answers" }],
        [
          built("Monitored alarm", [is("Monitored")], "5", "Monitored alarm: 5% discount on theft-exposed covers", { discount: true }),
          { label: "No alarm", when: [is("None")], state: "not-built", reason: "The specification gives no loading for this answer." },
        ],
        { theftExposedOnly: true },
      ),
      item("smallest-premium", "Smallest premium", "minimum", "4.4 Policy", [], [built("Smallest premium", [], "200", "The smallest premium of a policy is £200")]),
      item("policy-fee", "Policy fee", "fee", "4.4 Policy", [], [built("Policy fee", [], "35", "A new policy has a fee of £35")]),
      item("commission", "Commission", "commission", "4.4 Policy", [], [built("Commission", [], "22.5", "Commission is 22.5% of the premium")]),
    ],
    notBuilt: [{ label: "Smallest premium of a site", reason: "SchemeServe has no action for a minimum for each property." }],
  } satisfies RatingSpec);

// The same specification with the values that only an adjustment or a renewal uses (Task 26). The uplift names no cover, so the read gives
// it each cover.
export function kennelSpecOthers(): RatingSpec {
  const spec = kennelSpec();
  spec.items.push(
    item("adjustment-fee", "Adjustment fee", "fee", "4.5 Changes and renewal", [], [built("Adjustment fee", [], "25", "A change has a fee of £25")], { appliesTo: "adjustment" }),
    item("renewal-fee", "Renewal fee", "fee", "4.5 Changes and renewal", [], [built("Renewal fee", [], "50", "A renewal has a fee of £50")], { appliesTo: "renewal" }),
    item("renewal-uplift", "Renewal uplift", "loading", "4.5 Changes and renewal", [], [built("Renewal uplift", [], "5", "A renewal has an uplift of 5%")], { appliesTo: "renewal", covers: ["Buildings", "Contents"] }),
  );
  return spec;
}
