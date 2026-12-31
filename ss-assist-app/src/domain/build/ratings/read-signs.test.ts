import { describe, expect, it } from "vitest";
import { answers, anyAnswer, BUILDINGS, givenCell, givenItem } from "../../../../test/rating-read";
import { specSet, STANDARD } from "../../../../test/rating-items";
import { specSections } from "../spec-sections";
import { checkItems } from "./check-items";
import { ratingSpecOf, readUnits, recordRead, startRead } from "./read";
import type { GivenCover, GivenItem, GivenMatch } from "./reply";

// Slice 12 Task 19, the review of the read: a wrong entry of the model must give a fault, or a question for the person. The text is made up.

const CONTENTS: GivenCover = { name: "Contents", sumInsured: "MP_ContentsSI", chosenBy: { question: "MP_ContentsCover", answer: "Yes" } };
const set = specSet();
const range = (from: string | null, to: string | null): GivenMatch => ({ answers: null, from, to });

type Id = (start: string) => string;
type Told = { faults: string[]; asked: string[]; covers: (string[] | undefined)[]; theft: (true | undefined)[]; open: string[] };

// Reads one made-up text with the items of a model.
function tell(text: string, make: (id: Id) => GivenItem[], covers: GivenCover[] = [BUILDINGS, CONTENTS], noRate: (id: Id) => string[] = () => []): Told {
  const start = startRead(specSections(`# Sheds\n\n## 1. The rating guide\n\nUse it before live use, and not above the limits of the office.\n\n${text}\n`));
  const units = [...start.units.values()].map(({ unit }) => unit);
  const id: Id = (words) => units.find((unit) => unit.text.startsWith(words))!.id;
  const reply = { covers, items: make(id), noRate: noRate(id).map((unitId) => ({ unitId, reason: "summary" as const })) };
  const read = start.groups.reduce((state, group) => recordRead(state, group.id, { reply }, set), start);
  const { spec, wrong } = ratingSpecOf(read, set);
  return { faults: wrong.flatMap(({ faults }) => faults), asked: checkItems(spec, set).decisions.map(({ reason }) => reason), covers: spec.items.map((item) => item.covers), theft: spec.items.map(({ theftExposedOnly }) => theftExposedOnly), open: readUnits(read, set).flatMap(({ openAmounts }) => openAmounts) };
}

const EMPTY = "### 1.2 Loadings\n\n| Fact | Rate |\n| --- | --- |\n| Empty for 31 to 90 days | 25% loading |\n| Empty for 91 to 180 days | 50% loading |";
const empty = (first: GivenMatch, second: GivenMatch, yes = answers("Yes")) => (id: Id) => [
  givenItem("Empty", "loading", [givenCell(id("| Empty for 31"), "31 to 90", "25", [yes, first]), givenCell(id("| Empty for 91"), "91 to 180", "50", [answers("Yes"), second]), givenCell(id("| Empty for 31"), "In use", null, [answers("No"), anyAnswer], { result: "no-change" })], { factors: [{ question: "MP_Empty", fact: "Empty" }, { question: "MP_EmptyDays", fact: "Days" }] }),
];
const grade = (value: string, more: Partial<GivenItem["cells"][number]> = {}, item: Partial<GivenItem> = {}) => (id: Id) => [
  givenItem("Grade", "loading", [givenCell(id("- Grade II"), "Grade II", value, [answers("Grade II")], more), givenCell(id("- Grade II"), "Each other grade", null, [answers("Not listed", "Grade II*", "Grade I")], { result: "no-change" })], { factors: [{ question: "MP_Listed", fact: "Grade" }], ...item }),
];
const list = (line: string) => `### 1.2 Loadings\n\n- ${line}`;

describe("The end of a band", () => {
  it("is right when the row gives it", () => {
    expect(tell(EMPTY, empty(range("31", "90"), range("91", "180")))).toMatchObject({ faults: [], asked: [] });
  });

  it("is wrong when only a far text has a word such as before or above", () => {
    expect(tell(EMPTY, empty(range("31", "90"), range("91", "179"))).faults).toEqual(["The source text does not give 179."]);
  });

  it("can come from the header of its own column, and not from another column", () => {
    const table = (header: string) => `### 1.2 Loadings\n\n| ${header} |\n| --- | --- |\n| 50 | 10% loading |`;
    const roof = (id: Id) => [givenItem("Roof", "loading", [givenCell(id("| 50"), "Roof", "10", [range("50.01", null)])], { factors: [{ question: "MP_FlatRoof", fact: "Roof" }] })];
    expect(tell(table("Percentage over | Loading"), roof).faults).toEqual([]);
    expect(tell(table("Percentage | Loading over the basic price"), roof).faults).toEqual(["The source text does not give 50.01."]);
  });

  it("gives a question when an end of the row is not in the cell", () => {
    expect(tell(EMPTY, empty(range("31", "90"), range("91", null))).asked).toEqual(["The text of 91 to 180 gives 91 to 180, and no cell of it has the two numbers."]);
  });
});

describe("The direction of a loading", () => {
  it("is wrong when the text says discount or loading, and the cell has the other one", () => {
    expect(tell(list("Grade II: 10% discount"), grade("10")).faults).toEqual(["The text gives 10 as a discount, and the cell Grade II does not."]);
    expect(tell(list("Grade II: a loading of 10%"), grade("10", { isDiscount: true })).faults).toEqual(["The text gives 10 as a loading, and the cell Grade II is a discount."]);
    expect(tell(list("Grade II costs 10% less"), grade("10")).faults).toHaveLength(1);
    expect(tell(list("Grade II costs 10% more"), grade("10"))).toMatchObject({ faults: [], asked: [] });
    // "less than" is not a direction. The 5 is a condition that the rating does not use.
    expect(tell(list("Grade II with less than 5 rooms: 10% loading"), grade("10"))).toMatchObject({ faults: [], asked: [expect.stringContaining('does not use "5"')] });
  });

  it("comes from the header or the title when the row has no word, and else it is a question", () => {
    const table = (title: string, header: string) => `### 1.2 ${title}\n\n- Grade II: 10%\n\n#### 1.2.1 ${header}`;
    expect(tell(table("Discounts", "Notes"), grade("10")).faults).toEqual(["The text gives 10 as a discount, and the cell Grade II does not."]);
    expect(tell(table("Loadings and discounts", "Notes"), grade("10"))).toMatchObject({ faults: [], asked: ["The text does not say if 10 for Grade II makes the premium higher or lower."] });
  });

  it("looks at the words beside the number of the cell", () => {
    expect(tell(list("Grade II: 10% loading. A new roof: 5% discount"), grade("10"))).toMatchObject({ faults: [], asked: [expect.stringContaining('does not use "5%"')] });
  });
});

describe("The referral of a cell with a number", () => {
  it("is wrong when the text beside the number refers and the cell does not", () => {
    expect(tell(list("Grade II: 10% loading and referral"), grade("10")).faults).toEqual(["The text beside 10 refers the case, and the cell Grade II does not."]);
    expect(tell(list("Grade II: 10% loading and referral"), grade("10", { alsoRefers: true })).faults).toEqual([]);
    expect(tell(list("Grade II: 10% loading without referral"), grade("10")).faults).toEqual([]);
  });

  it("is a question when the text has no word for it", () => {
    expect(tell(list("Grade II: 10% loading"), grade("10", { alsoRefers: true })).asked).toEqual(["The text of Grade II does not say that an underwriter looks at the case."]);
    expect(tell(list("Grade II: 10% loading, and we look at the case"), grade("10", { alsoRefers: true })).asked).toEqual([]);
  });

  it("is not wrong for a referral in another column of the row, and a cell that drops a number gives a question", () => {
    const rows = "### 1.2 Prices\n\nRate for each £1,000:\n\n| Kind | Brick | Timber frame |\n| --- | --- | --- |\n| House | £0.85 | Refer |";
    const others = answers("Flat", "Block of flats", "Mixed use", "Shop with flat", "Office", "Warehouse", "Other");
    const wood = answers("Timber frame", "Flat roof", "Non-standard", "Other");
    const rate = (id: Id) => [givenItem("Rate", "rate-per-1000", [givenCell(id("| House"), "House", "0.85", [answers("House"), answers(STANDARD)]), givenCell(id("| House"), "Wood", null, [answers("House"), wood]), givenCell(id("| House"), "Rest", null, [others, anyAnswer], { result: "not-decided", reason: "Not in the text." })], { target: "cover", cover: "Buildings", factors: [{ question: "MP_PropertyType", fact: "Kind" }, { question: "MP_Construction", fact: "Walls" }], alsoFrom: [id("Rate for")] })];
    expect(tell(rows, rate)).toMatchObject({ faults: [], asked: [] });
    const lost = "### 1.2 Loadings\n\n| Fact | Rate |\n| --- | --- |\n| Grade II | 10% loading and referral |";
    expect(tell(lost, (id) => [givenItem("Grade", "loading", [givenCell(id("| Grade II"), "Grade II", null, [answers("Grade II")]), givenCell(id("| Grade II"), "Rest", null, [answers("Not listed", "Grade II*", "Grade I")], { result: "no-change" })], { factors: [{ question: "MP_Listed", fact: "Grade" }] })]).asked).toEqual(["The text of Grade II gives a number and refers, and the cell has no number."]);
  });
});

describe("The covers of a loading", () => {
  it("are the default when the text does not name them", () => {
    expect(tell(list("Grade II: 10% loading"), grade("10", {}, { covers: ["Buildings"] }))).toMatchObject({ faults: [], covers: [undefined] });
    expect(tell(list("Grade II: 10% loading"), grade("10", {}, { target: "cover", cover: "Contents" }))).toMatchObject({ faults: [], covers: [undefined] });
    // The text names it. Buildings has no rate here, so no cover is left.
    expect(tell(list("Grade II: 10% loading on buildings"), grade("10", {}, { covers: ["Buildings"] })).covers).toEqual([[]]);
  });

  it("come from the words of the text when the model leaves them out", () => {
    expect(tell(list("Grade II: 10% discount on theft-exposed covers"), grade("10", { isDiscount: true })).theft).toEqual([true]);
    expect(tell(list("Grade II: 10% loading on wood-frame covers"), grade("10")).asked).toEqual(['The text says "wood-frame covers". Say which covers Grade changes.']);
    expect(tell(list("Grade II: 10% loading on all covers"), grade("10")).asked).toEqual([]);
  });
});

describe("The questions of the covers", () => {
  const rates = (id: Id) => ["Buildings", "Contents"].map((cover) => givenItem(`${cover} rate`, "rate-per-1000", [givenCell(id(`${cover}:`), cover, "2.10")], { target: "cover", cover }));
  const TEXT = "### 1.2 Prices\n\nBuildings: a rate of £2.10 for each £1,000\n\nContents: a rate of £2.10 for each £1,000";
  const asked = (buildings: Partial<GivenCover>, contents: Partial<GivenCover>) => tell(TEXT, rates, [{ ...BUILDINGS, ...buildings }, { ...CONTENTS, ...contents }]).asked;

  it("give no question when each cover has its own", () => {
    expect(asked({}, {})).toEqual([]);
  });

  it("give a question when two covers use the same one", () => {
    expect(asked({}, { sumInsured: "MP_BuildingsSI" })).toContain("Buildings and Contents have the same sum insured, MP_BuildingsSI. Say if this is correct.");
    expect(asked({ chosenBy: CONTENTS.chosenBy }, {})).toContain("Buildings and Contents have the same choice, MP_ContentsCover. Say if this is correct.");
  });

  it("give a question when a cover uses the one of another cover, no choice, or the answer No", () => {
    expect(asked({ sumInsured: "MP_ContentsSI" }, { sumInsured: "MP_BuildingsSI" })).toEqual(["MP_ContentsSI looks like a question of Contents, and Buildings uses it.", "MP_BuildingsSI looks like a question of Buildings, and Contents uses it."]);
    expect(asked({}, { chosenBy: null })).toEqual(["No question says that the client wants Contents, so each case pays for it."]);
    expect(asked({}, { chosenBy: { question: "MP_ContentsCover", answer: "No" } })).toEqual(["The answer No of MP_ContentsCover selects Contents."]);
  });
});

describe("Two loadings from one unit", () => {
  const TEXT = list("Two claims or a total of £10,000 to £25,000: 15% loading");
  const claim = (question: string, when: GivenMatch, label: string) => (id: Id) => givenItem(label, "loading", [givenCell(id("- Two"), label, "15", [when])], { factors: [{ question, fact: label }] });

  it("give a question, because both can count", () => {
    const told = tell(TEXT, (id) => [claim("ClaimCount", range("2", "2"), "Two claims")(id), claim("TotalClaims", range("10000", "25000"), "Total claims")(id)]);
    expect(told.faults).toEqual([]);
    expect(told.asked).toContain("Some of these can apply together: Two claims and Total claims. If two of them never do, leave one of them out.");
  });
});

describe("The first cell of a row", () => {
  const TABLE = "### 1.2 Prices\n\nRate for each £1,000:\n\n| Use | Rate |\n| --- | --- |\n| Residential let | £2.00 |\n| Commercial let | £2.50 |\n| Mixed occupancy | £3.00 |\n| HMO | £3.50 |\n| Other | Refer |";
  const OPTIONS = ["Let residential", "Let commercial", "Mixed occupancy", "HMO", "Other"];
  const use = (options: string[], first: string[] = []) => (id: Id) => [
    givenItem("Use", "rate-per-1000", [...["Residential", "Commercial", "Mixed", "HMO", "Other"].map((row, index) => givenCell(id(`| ${row}`), row, ["2.00", "2.50", "3.00", "3.50", null][index]!, [answers(options[index]!, ...(index === 0 ? first : []))])), givenCell(id("| Other"), "Not named", null, [answers(...["Owner occupied", "Unoccupied"].filter((one) => !first.includes(one)))], { result: "not-decided", reason: "Not in the text." })], { target: "cover", cover: "Contents", factors: [{ question: "MP_Occupancy", fact: "Use" }], alsoFrom: [id("Rate for")] }),
  ];

  it("selects its own option", () => {
    expect(tell(TABLE, use(OPTIONS))).toMatchObject({ faults: [], asked: [] });
  });

  it("finds two swapped rates, and a rate in the row that refers", () => {
    expect(tell(TABLE, use(["Let commercial", "Let residential", ...OPTIONS.slice(2)])).faults).toEqual(["The row of the cell Residential names Let residential, and the cell does not select it.", "The row of the cell Commercial names Let commercial, and the cell does not select it."]);
    expect(tell(TABLE, use([...OPTIONS.slice(0, 3), "Other", "HMO"])).faults).toHaveLength(2);
  });

  // The first model run has this form: two questions with the option Other, and a row with the name Other.
  it("names an option of one question only, when two questions have an option with that name", () => {
    const rows = "### 1.2 Prices\n\nRate for each £1,000:\n\n| Kind | Brick | Timber frame |\n| --- | --- | --- |\n| House | £0.85 | Refer |\n| Other | Refer | Refer |";
    const wood = answers("Timber frame", "Flat roof", "Non-standard", "Other");
    const rate = (id: Id) => [givenItem("Rate", "rate-per-1000", [givenCell(id("| House"), "House", "0.85", [answers("House"), answers(STANDARD)]), givenCell(id("| House"), "House, wood", null, [answers("House"), wood]), givenCell(id("| Other"), "Other", null, [answers("Other"), answers(STANDARD)]), givenCell(id("| Other"), "Other, wood", null, [answers("Other"), wood]), givenCell(id("| Other"), "Rest", null, [answers("Flat", "Block of flats", "Mixed use", "Shop with flat", "Office", "Warehouse"), anyAnswer], { result: "not-decided", reason: "Not in the text." })], { target: "cover", cover: "Buildings", factors: [{ question: "MP_PropertyType", fact: "Kind" }, { question: "MP_Construction", fact: "Walls" }], alsoFrom: [id("Rate for")] })];
    expect(tell(rows, rate)).toMatchObject({ faults: [], asked: [] });
  });

  it("gives a question for an option that the row does not name", () => {
    expect(tell(TABLE, use(OPTIONS, ["Owner occupied"])).asked).toContain("The row of the cell Residential names Let residential, and the cell also selects Owner occupied.");
  });

  it("finds a loading in another row, by its answer or by its numbers", () => {
    const alarms = "### 1.2 Discounts\n\n| Fact | Rate |\n| --- | --- |\n| Monitored alarm | 5% discount |\n| Police response alarm | 7.5% discount |";
    const alarm = (first: string, second: string) => (id: Id) => [givenItem("Alarm", "loading", [givenCell(id("| Monitored"), "Monitored", "5", [answers(first)], { isDiscount: true }), givenCell(id("| Police"), "Police", "7.5", [answers(second)], { isDiscount: true }), givenCell(id("| Police"), "Rest", null, [answers("Bells only", "Not applicable")], { result: "no-change" })], { factors: [{ question: "MP_Alarm", fact: "Alarm" }] })];
    expect(tell(alarms, alarm("Monitored", "Police response")).faults).toEqual([]);
    // A part of the first cell can mean another thing, so this is a question.
    expect(tell(alarms, alarm("Police response", "Monitored")).asked).toHaveLength(2);
    expect(tell(EMPTY, empty(range("91", "180"), range("31", "90"))).asked).toContain("The text of 31 to 90 gives 31 to 90, and no cell of it has the two numbers.");
  });

  it("gives a question when the loading of a band is on the cell with no loading", () => {
    const swapped = (id: Id) => [
      givenItem("Empty", "loading", [givenCell(id("| Empty for 31"), "31 to 90", "25", [answers("No"), anyAnswer]), givenCell(id("| Empty for 91"), "91 to 180", "50", [answers("Yes"), range("91", "180")]), givenCell(id("| Empty for 31"), "In use", null, [answers("Yes"), range("31", "90")], { result: "no-change" })], { factors: [{ question: "MP_Empty", fact: "Empty" }, { question: "MP_EmptyDays", fact: "Days" }] }),
    ];
    expect(tell(EMPTY, swapped).asked).toEqual(["The text of 31 to 90 gives 31 to 90, and no cell of it has the two numbers."]);
  });

  it("gives a question when a rate and a referral match the same answers", () => {
    const rows = "### 1.2 Prices\n\nRate for each £1,000:\n\n| Kind | Brick | Timber frame |\n| --- | --- | --- |\n| HMO | £0.85 | Refer |";
    const rate = (id: Id) => [givenItem("Rate", "rate-per-1000", [givenCell(id("| HMO"), "HMO", "0.85", [answers("HMO"), anyAnswer]), givenCell(id("| HMO"), "HMO, wood", null, [answers("HMO"), answers("Timber frame")]), givenCell(id("| HMO"), "Rest", null, [answers("Owner occupied", "Let residential", "Let commercial", "Mixed occupancy", "Unoccupied", "Other"), anyAnswer], { result: "not-decided", reason: "Not in the text." })], { target: "cover", cover: "Contents", factors: [{ question: "MP_Occupancy", fact: "Use" }, { question: "MP_Construction", fact: "Walls" }], alsoFrom: [id("Rate for")] })];
    expect(tell(rows, rate).asked).toContain("HMO gives a rate and HMO, wood refers for the same answers. Say which one applies.");
  });
});

describe("Other wrong entries", () => {
  it("refuses a commission as a loading", () => {
    expect(tell(list("Commission: 25% of the premium"), (id) => [givenItem("Commission", "loading", [givenCell(id("- Commission"), "Commission", "25")])]).faults).toEqual(["The text gives 25 as a commission, and the basis of the item is loading."]);
  });

  it("asks about a rate of 0", () => {
    const text = "### 1.2 Prices\n\nBuildings: a rate of £0 for each £1,000";
    expect(tell(text, (id) => [givenItem("Rate", "rate-per-1000", [givenCell(id("Buildings:"), "Rate", "0")], { target: "cover", cover: "Buildings" })], [BUILDINGS]).asked).toEqual(["The number for Rate is 0. Say if this is correct."]);
  });

  it("shows the amounts of a unit that the model gives no rate", () => {
    expect(tell(list("Grade II: 10% loading"), () => [], [], (id) => [id("- Grade II")]).open).toEqual(["10%"]);
  });
});
