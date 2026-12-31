import { newSchemeSet } from "../src/domain/build/new-scheme-set";
import { ratingSpecOf, recordRead, startRead, type RatingsRead } from "../src/domain/build/ratings/read";
import type { GivenCover, GivenItem, NoRate } from "../src/domain/build/ratings/reply";
import { specSections } from "../src/domain/build/spec-sections";
import type { Question, QuestionSet } from "../src/domain/question-set/types";
import { column, question } from "./question-set-builder";
import { answers, anyAnswer, givenCell, givenItem, unitIdIn, unitsIn, type UnitId } from "./rating-read";

// Two made-up schemes with covers that have a fixed price for the policy (slice 12 Part B Task 24): a garage and a guest house. Each name,
// limit, and amount is made up. The schemes have other covers and other words on purpose, so that no code can know them.

export const list = (formName: string, ...values: string[]): Question => ({ ...question(formName, "DropDown"), text: formName, options: values.map((value) => ({ key: value, value })) });
export const yesNo = (formName: string, text = formName): Question => ({ ...question(formName, "YesNo"), text, options: [] });

function setOf(sum: string, ...own: Question[]): QuestionSet {
  const set = newSchemeSet();
  const [first, ...rest] = set.questionPages;
  const places = question("MP", "MultiPage", [{ ...column(sum, "Money"), text: sum }, { ...column("Alarm", "DropDown"), text: "Alarm", options: ["None", "Fitted"].map((value) => ({ key: value, value })) }]);
  return { ...set, questionPages: [{ ...first!, questions: [{ ...places, charges: [], modifiers: [] }, ...own] }, ...rest] };
}

const given = (name: string, sumInsured: string | null, by: string | null): GivenCover => ({ name, sumInsured, chosenBy: by === null ? null : { question: by, answer: "Yes" } });
const flat = (cover: string, cells: GivenItem["cells"], more: Partial<GivenItem> = {}) => givenItem(cover, "flat-premium", cells, { target: "cover", cover, ...more });

type Reply = { covers: GivenCover[]; items: GivenItem[]; noRate?: NoRate[] };
export function readOf(text: string, set: QuestionSet, reply: (id: UnitId) => Reply): RatingsRead {
  const start = startRead(specSections(text));
  const { items, covers, noRate = [] } = reply(unitIdIn(unitsIn(start)));
  const read = start.groups.reduce((now, group) => {
    const own = items.filter((item) => item.cells.every(({ unitId }) => group.unitIds.includes(unitId)));
    return recordRead(now, group.id, { reply: { covers, items: own, noRate: noRate.filter(({ unitId }) => group.unitIds.includes(unitId)) } }, set);
  }, start);
  return ratingSpecOf(read, set);
}

// The garage: the limit has a default in the text, and no question asks it.
export const GARAGE_TEXT = [
  "# Garage Scheme",
  "",
  "## 1. Stock",
  "",
  "- The premium for the stock is £4.00 for each £1,000 of its value",
  "",
  "## 2. Road liability",
  "",
  "The choice of limit is £1 million, £2 million or £5 million.",
  "",
  "| Limit | Premium |",
  "| --- | --- |",
  "| £1 million | Included |",
  "| £2 million | £85 |",
  "| £5 million | Refer |",
  "",
  "The standard limit is £2m.",
  "",
  "## 3. Premiums",
  "",
  "- Breakdown costs £48 for the policy",
  "- Key cover costs £12 for the policy",
  "- Windscreen cover: refer to us for the premium",
  "- Previous claims: 10% loading",
  "- The smallest premium of a policy is £100",
  "- A policy has a fee of £30",
  "- Commission is 20% of the premium",
  "- A renewal has an uplift of 5%",
  "",
].join("\n");

export const garageSet = (...more: Question[]) => setOf("StockSI", yesNo("LiabilityYN"), yesNo("BreakdownYN"), yesNo("KeysYN"), yesNo("WindscreenYN"), yesNo("ClaimsYN", "Previous claims"), ...more);
export const limitQuestion = () => list("RoadLimit", "1m", "2m", "5m");

export function garageReply(id: UnitId, limit: string | null = null): Reply {
  const when = (answer: string) => [limit === null ? anyAnswer : answers(answer)];
  return {
    covers: [given("Stock", "MP_StockSI", null), given("Road liability", null, "LiabilityYN"), given("Breakdown", null, "BreakdownYN"), given("Key cover", null, "KeysYN"), given("Windscreen", null, "WindscreenYN")],
    items: [
      givenItem("Stock", "rate-per-1000", [givenCell(id("- The premium for"), "Stock", "4.00")], { target: "cover", cover: "Stock" }),
      flat(
        "Road liability",
        [
          givenCell(id("| £1"), "£1 million", null, when("1m"), { result: "no-change" }),
          givenCell(id("| £2"), "£2 million", "85", when("2m")),
          givenCell(id("| £5"), "£5 million", null, when("5m")),
        ],
        { factors: [{ question: limit, fact: "The limit of the road liability" }], alsoFrom: [id("The choice")] },
      ),
      flat("Breakdown", [givenCell(id("- Breakdown"), "Breakdown", "48")]),
      flat("Key cover", [givenCell(id("- Key"), "Key cover", "12")]),
      flat("Windscreen", [givenCell(id("- Windscreen"), "Windscreen", null)]),
      givenItem("Previous claims", "loading", [givenCell(id("- Previous"), "Previous claims", "10", [answers("Yes")]), givenCell(id("- Previous"), "No claims", null, [answers("No")], { result: "no-change" })], { factors: [{ question: "ClaimsYN", fact: "Claims" }] }),
      givenItem("Smallest premium", "minimum", [givenCell(id("- The smallest"), "Smallest premium", "100")]),
      givenItem("Policy fee", "fee", [givenCell(id("- A policy"), "Policy fee", "30")]),
      givenItem("Commission", "commission", [givenCell(id("- Commission"), "Commission", "20")]),
      givenItem("Renewal uplift", "loading", [givenCell(id("- A renewal"), "Renewal uplift", "5")], { appliesTo: "renewal" }),
    ],
    noRate: [{ unitId: id("The standard"), reason: "open-point" }],
  };
}
// lines: other words for a line of the text, by the start of the line. A text with more lines adds units that the reply does not have.
const withLines = (text: string, lines: Record<string, string>) => text.split("\n").map((line) => Object.entries(lines).find(([start]) => line.startsWith(start))?.[1] ?? line).join("\n");
export const garage = (set = garageSet(), limit: string | null = null, lines: Record<string, string> = {}, change = (reply: Reply, _id: UnitId): Reply => reply) =>
  readOf(withLines(GARAGE_TEXT, lines), set, (id) => change(garageReply(id, limit), id));

// The guest house: the limit has no default in the text, and a row of the staff table can be lost.
export const GUEST_TEXT = [
  "# Guest House Scheme",
  "",
  "## 1. House",
  "",
  "- The premium for the house is £1.50 for each £1,000 of its value",
  "",
  "## 2. Guest injury",
  "",
  "| Amount | Premium |",
  "| --- | --- |",
  "| £500,000 | £18 |",
  "| £1.5 million | £31 |",
  "",
  "## 3. Staff injury",
  "",
  "| Staff | Premium |",
  "| --- | --- |",
  "| No staff | £0 |",
  "| Office staff | £64 |",
  "| Kitchen staff | Refer |",
  "",
  "## 4. Boiler repair",
  "",
  "- The premium for boiler repair is £27 for each boiler",
  "",
].join("\n");

export const guestSet = (...more: Question[]) => setOf("HouseSI", yesNo("GuestsYN"), yesNo("StaffYN"), yesNo("BoilerYN"), ...more);
export const staffQuestion = () => list("StaffKind", "Office", "Kitchen");

// staff is the question for the kind of staff. isLost: the model gives the row that refers as a rule, and not as a cell.
export function guestReply(id: UnitId, { staff = null, isLost = false }: { staff?: string | null; isLost?: boolean } = {}): Reply {
  const kind = (answer: string) => (isLost ? [] : [staff === null ? anyAnswer : answers(answer)]);
  return {
    covers: [given("House", "MP_HouseSI", null), given("Guest injury", null, "GuestsYN"), given("Staff injury", null, "StaffYN"), given("Boiler repair", null, "BoilerYN")],
    items: [
      givenItem("House", "rate-per-1000", [givenCell(id("- The premium for"), "House", "1.50")], { target: "cover", cover: "House" }),
      flat("Guest injury", [givenCell(id("| £500"), "£500,000", "18", [anyAnswer]), givenCell(id("| £1.5"), "£1.5 million", "31", [anyAnswer])], { factors: [{ question: null, fact: "The amount of the cover" }] }),
      flat(
        "Staff injury",
        [
          givenCell(id("| No staff"), "No staff", "0", [answers("No"), ...(isLost ? [] : [anyAnswer])]),
          givenCell(id("| Office"), "Office staff", "64", [answers("Yes"), ...kind("Office")]),
          ...(isLost ? [] : [givenCell(id("| Kitchen"), "Kitchen staff", null, [answers("Yes"), ...kind("Kitchen")])]),
        ],
        { factors: [{ question: "StaffYN", fact: "Staff" }, ...(isLost ? [] : [{ question: staff, fact: "The kind of staff" }])] },
      ),
      flat("Boiler repair", [givenCell(id("- The premium for boiler"), "Boiler repair", "27")]),
    ],
    noRate: isLost ? [{ unitId: id("| Kitchen"), reason: "rule" }] : [],
  };
}
// lines: other words for a line, by the start that guestReply uses.
export const guestHouse = ({ lines = {}, ...options }: { staff?: string | null; isLost?: boolean; lines?: Record<string, string> } = {}, set = guestSet()) =>
  readOf(withLines(GUEST_TEXT, lines), set, (id) => guestReply((start) => id(lines[start] ?? start), options));

// The workshop: glass is a percentage of the premium of two other covers, for each property. order: words of the specification for the
// place of the percentage among the loadings.
// transit: other words for the premium of the goods in transit, which has a minimum of its own.
const TRANSIT = { text: "- Goods in transit costs 8% of the tools premium, subject to a minimum of £40", value: "8" };
export const workshopText = (order = "", transit = TRANSIT) =>
  [
    "# Workshop Scheme",
    "",
    "## 1. Premiums",
    "",
    "- The rate for the building is £2.00 for each £1,000 of its value",
    "- The rate for the tools is £4.00 for each £1,000 of their value",
    `- Glass cover costs 20% of the building and tools premium${order}`,
    transit.text,
    "",
    "## 2. Loadings and discounts",
    "",
    "- Previous claims: 10% loading",
    "- Fitted alarm: 5% discount",
    "",
  ].join("\n");

export function workshopSet(): QuestionSet {
  const set = setOf("BuildingSI", yesNo("ClaimsYN", "Previous claims"));
  const choices = ["Yes", "No"].map((value) => ({ key: value, value }));
  const [first, ...rest] = set.questionPages;
  const [places, ...others] = first!.questions;
  const more = [{ ...column("ToolsSI", "Money"), text: "ToolsSI" }, ...["GlassYN", "TransitYN"].map((name) => ({ ...column(name, "DropDown"), text: name, options: choices }))];
  return { ...set, questionPages: [{ ...first!, questions: [{ ...places!, columns: [...places!.columns, ...more] }, ...others] }, ...rest] };
}

export const workshop = (order?: string, transit = TRANSIT) =>
  readOf(workshopText(order, transit), workshopSet(), (id) => {
    const rate = (cover: string, start: string, value: string) => givenItem(cover, "rate-per-1000", [givenCell(id(start), cover, value)], { target: "cover", cover });
    const part = (cover: string, start: string, value: string) => givenItem(cover, "percent-of-premium", [givenCell(id(start), cover, value)], { target: "cover", cover });
    const loading = (label: string, start: string, value: string, question: string, answer: string, other: string, isDiscount: boolean) =>
      givenItem(label, "loading", [givenCell(id(start), label, value, [answers(answer)], { isDiscount }), givenCell(id(start), `No ${label}`, null, [answers(other)], { result: "no-change" })], { factors: [{ question, fact: label }] });
    return {
      covers: [given("Building", "MP_BuildingSI", null), given("Tools", "MP_ToolsSI", null), given("Glass", null, "MP_GlassYN"), given("Goods in transit", null, "MP_TransitYN")],
      items: [
        rate("Building", "- The rate for the b", "2.00"),
        rate("Tools", "- The rate for the t", "4.00"),
        part("Glass", "- Glass", "20"),
        part("Goods in transit", "- Goods", transit.value),
        loading("Previous claims", "- Previous", "10", "ClaimsYN", "Yes", "No", false),
        loading("Fitted alarm", "- Fitted", "5", "MP_Alarm", "Fitted", "None", true),
      ],
    };
  });

// The boat yard: a rate for each type of boat and each hull. The questions have two options that the table does not name, and one cell of
// the table has no rate yet.
export const BOAT_TEXT = [
  "# Boat Yard Scheme",
  "",
  "## 1. Boats",
  "",
  "The rate for each £1,000 of the value of the boat:",
  "",
  "| Boat | Wood hull | Steel hull |",
  "| --- | --- | --- |",
  "| Sail | £2.00 | £1.00 |",
  "| Motor | £3.00 | £1.50 |",
  "| Barge | to be agreed | £1.20 |",
  "",
].join("\n");

export function boatSet(): QuestionSet {
  const set = setOf("BoatSI");
  const [first, ...rest] = set.questionPages;
  const [places] = first!.questions;
  const choice = (name: string, text: string, ...values: string[]) => ({ ...column(name, "DropDown"), text, options: values.map((value) => ({ key: value, value })) });
  const more = [choice("Kind", "Boat type", "Sail", "Motor", "Barge", "Houseboat"), choice("Hull", "Hull material", "Wood", "Steel", "Other")];
  return { ...set, questionPages: [{ ...first!, questions: [{ ...places!, columns: [...places!.columns.map((one, index) => ({ ...one, key: index === 0 })), ...more] }] }, ...rest] };
}

// reason: the words of the model for a cell with no rate.
export const boats = (reason = "The table does not name it.", change = (text: string) => text) =>
  readOf(change(BOAT_TEXT), boatSet(), (id) => {
    const cell = (start: string, label: string, value: string | null, kinds: string[] | null, hulls: string[] | null) =>
      givenCell(id(start), label, value, [kinds === null ? anyAnswer : answers(...kinds), hulls === null ? anyAnswer : answers(...hulls)], value === null ? { result: "not-decided", reason } : {});
    return {
      covers: [given("Boat", "MP_BoatSI", null)],
      items: [
        givenItem(
          "Boat rate",
          "rate-per-1000",
          [
            cell("| Sail", "Sail, wood", "2.00", ["Sail"], ["Wood"]),
            cell("| Sail", "Sail, steel", "1.00", ["Sail"], ["Steel"]),
            cell("| Motor", "Motor, wood", "3.00", ["Motor"], ["Wood"]),
            cell("| Motor", "Motor, steel", "1.50", ["Motor"], ["Steel"]),
            cell("| Barge", "Barge, wood", null, ["Barge"], ["Wood"]),
            cell("| Barge", "Barge, steel", "1.20", ["Barge"], ["Steel"]),
            cell("| Sail", "Other hull", null, null, ["Other"]),
            cell("| Sail", "Houseboat", null, ["Houseboat"], ["Wood", "Steel"]),
          ],
          { target: "cover", cover: "Boat", factors: [{ question: "MP_Kind", fact: "Type" }, { question: "MP_Hull", fact: "Hull" }] },
        ),
      ],
    };
  });
