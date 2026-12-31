import { describe, expect, it } from "vitest";
import { deepFreeze } from "../../../../test/deep-freeze";
import { rule, show } from "../../../../test/property-owners-set";
import { column, question, setWithPages } from "../../../../test/question-set-builder";
import { ruleResult, test } from "../../../../test/rule-result";
import type { QuestionSet, QuestionTrigger } from "../../question-set/types";
import { compareUnits, type CompareOptions } from "./compare";
import type { GivenResult } from "./match-reply";
import { ruleItems } from "./record";
import { checkResult } from "./result";
import { specUnits } from "./units";

// The compare of the units of a specification (slice 18 Task 7). All values are synthetic.

const options = (...values: string[]) => values.map((value) => ({ key: value, value }));

function kennelSet(...questionTriggers: QuestionTrigger[]): QuestionSet {
  const set = setWithPages([
    { ...question("Region", "DropDown"), options: options("North", "South", "East") },
    question("LicenceYN", "YesNo"),
    question("Dogs", "Number"),
    question("Kennels", "MultiPage", [
      { ...column("Name"), key: true },
      { ...column("Country", "DropDown"), options: options("England", "Wales", "Scotland", "Northern Ireland", "Other") },
      { ...column("FlatRoof", "Percentage") },
      { ...column("EmptyYN", "YesNo") },
      { ...column("DaysEmpty", "Number") },
      { ...column("Inspected", "CheckBox") },
    ]),
  ]);
  return { ...set, questionPages: set.questionPages.map((page) => ({ ...page, questionTriggers })), pageTriggers: [] };
}
const SET = kennelSet();

type Fields = Partial<Omit<GivenResult, "quote">>;
type Row = [text: string, ...results: ReturnType<typeof ruleResult>[]];
const refer = (anyOf: Parameters<typeof ruleResult>[0], fields: Fields = {}) => ruleResult(anyOf, fields);
const decline = (anyOf: Parameters<typeof ruleResult>[0], fields: Fields = {}) => ruleResult(anyOf, { kind: "decline", authorityLevel: null, ...fields });
const adds = (anyOf: Parameters<typeof ruleResult>[0], fields: Fields = {}) => ruleResult(anyOf, { kind: "endorsement-trigger", endorsement: "K-01", reason: null, authorityLevel: null, ...fields });
const warns = (anyOf: Parameters<typeof ruleResult>[0], fields: Fields = {}) => ruleResult(anyOf, { kind: "warning", authorityLevel: null, ...fields });

const resultsOf = ([, ...results]: Row) => results;

// Each row is one unit, such as "R8 | Flat roof over 50%".
function matched(rows: Row[], set = SET) {
  const text = `Rules\n\n| Ref | Rule |\n| --- | --- |\n${rows.map(([row]) => `| ${row} |\n`).join("")}`;
  const { units } = specUnits([{ id: "section-1", title: "Rules", start: 0, end: text.length, text }]);
  expect(units).toHaveLength(rows.length);
  return units.map((unit, index) => ({
    unit,
    results: resultsOf(rows[index]!).map((item, place) => {
      const checked = checkResult({ ...item, unitId: unit.id }, { set, endorsements: ["K-01", "K-02"] });
      if (!checked.ok) throw new Error(JSON.stringify(checked.faults));
      return { result: checked.result, quote: { start: place, end: unit.text.length } };
    }),
  }));
}

// The result in the references of the rows, such as "R8+P8".
function compare(rows: Row[], more: Partial<CompareOptions> = {}) {
  const set = more.set ?? SET;
  const units = matched(rows, set);
  const found = compareUnits(units, { set, ...more });
  const referenceBy = new Map(units.map(({ unit }) => [unit.id, unit.cells[0]!]));
  const name = (id: string) => found.items.find((item) => item.id === id)!.sources.map(({ unitId }) => referenceBy.get(unitId)).join("+");
  return {
    ...found,
    set,
    names: found.items.map(({ id }) => name(id)),
    open: found.items.filter(({ needsDecision }) => needsDecision).map(({ id }) => name(id)),
    links: found.pairs.map(({ kind, itemIds }) => `${kind}: ${itemIds.map(name).join(" / ")}`),
  };
}
const reasonsOf = ({ items, set }: ReturnType<typeof compare>) =>
  ruleItems(items, { set, authorityLevel: 10 }).flatMap(({ rules }) => rules.flatMap(({ rule: { actions } }) => actions[0]!.parameters.filter(({ name }) => name === "Reason").map(({ value }) => value)));

const FLAT_50 = [[test("Kennels_FlatRoof", "more-than", "50")]];
const FLAT_75 = [[test("Kennels_FlatRoof", "more-than", "75")]];
const EMPTY = test("Kennels_EmptyYN", "is", "Yes");
const DAYS_30 = test("Kennels_DaysEmpty", "more-than", "30");

describe("a referral and a decline for the same answer", () => {
  const OUTSIDE = refer([[test("Kennels_Country", "is-not", "England", "Wales", "Scotland")]]);
  const NORTHERN_IRELAND = decline([[test("Kennels_Country", "is", "Northern Ireland")]], { untested: "No earlier agreement" });

  it("needs a decision for R3 and DCL4, in each order", () => {
    const rows: Row[] = [["R3 | Outside England, Wales, or Scotland", OUTSIDE], ["DCL4 | In Northern Ireland with no agreement", NORTHERN_IRELAND]];
    expect(compare(rows)).toMatchObject({ names: ["R3", "DCL4"], open: ["R3", "DCL4"], links: ["conflict: R3 / DCL4"] });
    expect(compare([...rows].reverse())).toMatchObject({ open: ["DCL4", "R3"], links: ["conflict: DCL4 / R3"] });
  });

  it("needs a decision when the referral names the answers", () => {
    const named = refer([[test("Kennels_Country", "is", "Other", "Northern Ireland")]]);
    expect(compare([["R3 | Outside", named], ["DCL4 | Northern Ireland", decline([[test("Kennels_Country", "is", "Northern Ireland")]])]]).links).toEqual(["conflict: R3 / DCL4"]);
  });

  it("needs a decision for each one when the build has no question for the country", () => {
    const found = compare([["R3 | Outside", refer([], { untested: "The country of the property" })], ["DCL4 | Northern Ireland", decline([], { untested: "The country, and the agreement" })]]);
    expect(found).toMatchObject({ names: ["R3", "DCL4"], open: ["R3", "DCL4"], links: [] });
    expect(found.items.map(({ isCompared, untested }) => [isCompared, untested])).toEqual([[false, ["The country of the property"]], [false, ["The country, and the agreement"]]]);
  });

  it("is no conflict when the answers are different, or when the questions are different", () => {
    expect(compare([["R1 | East", refer([[test("Region", "is", "East")]])], ["D1 | North", decline([[test("Region", "is", "North")]])], ["D2 | No licence", decline([[test("LicenceYN", "is", "No")]])]])).toMatchObject({ open: [], links: [] });
  });

  it("is no conflict when each one also tests a question that the other one does not", () => {
    const [empty, inWales] = [EMPTY, test("Kennels_Country", "is", "Wales")].map((other) => [[test("Region", "is", "East"), other]]);
    expect(compare([["R1 | East, empty", refer(empty!)], ["D1 | East, in Wales", decline(inWales!)]]).links).toEqual([]);
  });

  it("is no conflict when the decline has a stricter limit", () => {
    expect(compare([["R1 | Over 50", refer(FLAT_50)], ["D1 | Over 75", decline(FLAT_75)]])).toMatchObject({ names: ["R1", "D1"], open: [], links: [] });
    const [before1900, before1850] = ["1900", "1850"].map((year) => [[test("Dogs", "less-than", year)]]);
    expect(compare([["R1 | Before 1900", refer(before1900!)], ["D1 | Before 1850", decline(before1850!)]]).links).toEqual([]);
    expect(compare([["R1 | East", refer([[test("Region", "is", "East")]])], ["D1 | East over 20", decline([[test("Region", "is", "East"), test("Dogs", "more-than", "20")]])]]).links).toEqual([]);
  });

  it("needs a decision when the limit is the same, or when the decline has the wider limit", () => {
    expect(compare([["R1 | Over 50", refer(FLAT_50)], ["D1 | Over 50", decline(FLAT_50)]]).links).toEqual(["conflict: R1 / D1"]);
    expect(compare([["R1 | Over 75", refer(FLAT_75)], ["D1 | Over 50", decline(FLAT_50)]]).links).toEqual(["conflict: R1 / D1"]);
  });

  it("needs a decision for over 5 and 6 or more, because whole numbers make them one limit", () => {
    const [over5, from6] = [[[test("Dogs", "more-than", "5")]], [[test("Dogs", "at-least", "6")]]];
    expect(compare([["R1 | Over 5", refer(over5)], ["D1 | 6 or more", decline(from6)]]).links).toEqual(["conflict: R1 / D1"]);
    expect(compare([["R1 | 6 or more", refer(from6)], ["D1 | Over 6", decline([[test("Dogs", "more-than", "6")]])]]).links).toEqual([]);
  });

  it("needs a decision when only one of them tests one more answer", () => {
    expect(compare([["R1 | East", refer([[test("Region", "is", "East")]])], ["D1 | East, no licence", decline([[test("Region", "is", "East"), test("LicenceYN", "is", "No")]])]]).links).toEqual(["conflict: R1 / D1"]);
  });

  it("looks at each rule of a unit, also in one unit", () => {
    const any = refer([[test("LicenceYN", "is", "No")], [test("Region", "is", "East")]]);
    expect(compare([["R1 | Any", any], ["D1 | East", decline([[test("Region", "is", "East")]])]]).links).toEqual(["conflict: R1 / D1"]);
    expect(compare([["P1 | Both", any, decline([[test("Region", "is", "East")]])]]).links).toEqual(["conflict: P1 / P1"]);
  });
});

describe("two units that are the same", () => {
  it("makes one item with two sources of the note of P8 and rule R8, and the decline stays", () => {
    const found = compare([
      ["P8 | Referral over 50%. Decline over 75%", refer(FLAT_50, { authorityLevel: null, reason: "Flat roof over 50%" }), decline(FLAT_75, { reason: "Flat roof over 75%" })],
      ["R8 | Flat roof over 50%", refer(FLAT_50, { reason: "Large flat roof" })],
    ]);
    expect(found).toMatchObject({ names: ["P8+R8", "P8"], open: [], links: [] });
    // R8 gives the authority level, so the item has its result and its reference. The reason of P8 stays after it.
    expect(found.items[0]).toMatchObject({ reference: "R8", result: { kind: "refer", authorityLevel: 9, reason: "Large flat roof; Flat roof over 50%" } });
    expect(found.items[0]!.sources.map(({ result }) => result.reason)).toEqual(["Flat roof over 50%", "Large flat roof"]);
    expect(reasonsOf(found)).toEqual(["Large flat roof; Flat roof over 50% (R8)", "Flat roof over 75%"]);
  });

  it("ignores the order of conditions, answers, and entries", () => {
    const [east, licence] = [test("Region", "is", "East", "North"), test("LicenceYN", "is", "No")];
    expect(compare([["A1 | a", refer([[east, licence]])], ["A2 | b", refer([[licence, test("Region", "is", "North", "East")]])]]).names).toEqual(["A1+A2"]);
    expect(compare([["A1 | a", refer([[east], [licence]])], ["A2 | b", refer([[licence], [test("Region", "is", "North")], [test("Region", "is", "East")]])]]).names).toEqual(["A1+A2"]);
  });

  it("knows that No is the same as not Yes, and that a tick box has two states", () => {
    expect(compare([["A1 | a", refer([[test("LicenceYN", "is", "No")]])], ["A2 | b", refer([[test("LicenceYN", "is-not", "Yes")]])]]).names).toEqual(["A1+A2"]);
    expect(compare([["A1 | a", refer([[test("Kennels_Inspected", "is", "ticked")]])], ["A2 | b", refer([[test("Kennels_Inspected", "is-not", "ticked")]])]])).toMatchObject({ names: ["A1", "A2"], links: [] });
  });

  it("keeps the action, the endorsement, and the insurer apart", () => {
    expect(compare([["A1 | a", adds(FLAT_50)], ["A2 | b", adds(FLAT_50)], ["A3 | c", adds(FLAT_50, { endorsement: "K-02" })], ["A4 | d", refer(FLAT_50)]])).toMatchObject({ names: ["A1+A2", "A3", "A4"], open: [] });
    const rows: Row[] = [["A1 | a", refer(FLAT_50)], ["A2 | b", refer(FLAT_50)], ["D1 | c", decline(FLAT_50)]];
    const ids = compare(rows).items.flatMap(({ sources }) => sources.map(({ id }) => id));
    const found = compare(rows, { insurers: new Map([[ids[0]!, 7], [ids[2]!, 8]]) });
    expect(found.items.map(({ insurerId }) => insurerId)).toEqual([7, 0, 8]);
    // No insurer means any insurer, so it overlaps with each one.
    expect(found).toMatchObject({ names: ["A1", "A2", "D1"], links: ["maybe-same: A1 / A2", "conflict: A2 / D1"] });
  });

  it("asks when the units give different authority levels", () => {
    const found = compare([["R1 | a", refer(FLAT_50)], ["R2 | b", refer(FLAT_50, { authorityLevel: 10 })], ["R3 | c", refer(FLAT_50, { authorityLevel: null })]]);
    expect(found).toMatchObject({ names: ["R1+R2+R3"], open: ["R1+R2+R3"] });
    expect(found.items[0]!.levels).toEqual([9, 10]);
  });

  it("asks when one unit has an exception, and keeps the words of each one", () => {
    const found = compare([["P8 | a", decline(FLAT_75, { untested: "Unless agreed" })], ["D1 | b", decline(FLAT_75)], ["D2 | c", decline(FLAT_75, { untested: "No earlier agreement" })]]);
    expect(found).toMatchObject({ names: ["P8+D1+D2"], open: ["P8+D1+D2"] });
    expect(found.items[0]!.untested).toEqual(["Unless agreed", "No earlier agreement"]);
  });

  it("does not join results with no condition, or warnings with different texts", () => {
    expect(compare([["A1 | a", refer([], { untested: "An agreement" })], ["A2 | b", refer([], { untested: "An agreement" })]]).names).toEqual(["A1", "A2"]);
    expect(compare([["W1 | a", warns(FLAT_50, { reason: "Check the roof." })], ["W2 | b", warns(FLAT_50, { reason: "check  the roof." })], ["W3 | c", warns(FLAT_50, { reason: "Call us." })]])).toMatchObject({ names: ["W1+W2", "W3"], links: ["maybe-same: W1+W2 / W3"] });
  });
});

describe("a condition on a question that controls another one", () => {
  const shown = kennelSet(show("Kennels_DaysEmpty", rule("Kennels_EmptyYN", "EQUAL", "String", "Yes")));
  const rows: Row[] = [["P17 | Over 30 days", refer([[DAYS_30]])], ["R12 | Empty over 30 days", refer([[EMPTY, DAYS_30]])]];
  const asks = { names: ["P17", "R12"], open: ["P17", "R12"], links: ["maybe-same: P17 / R12"] };

  it("asks when only one unit has it, and keeps both rules", () => {
    const found = compare(rows, { set: shown });
    expect(found).toMatchObject(asks);
    expect(found.items.map(({ result }) => result.rules[0]!.map(({ column: name }) => name))).toEqual([["DaysEmpty"], ["EmptyYN", "DaysEmpty"]]);
  });

  it("asks when a row controls a policy question, because another row can match", () => {
    const set = kennelSet(show("Dogs", rule("Kennels_EmptyYN", "EQUAL", "String", "Yes")));
    const own = [...FLAT_50[0]!, test("Dogs", "more-than", "20")];
    expect(compare([["P17 | a", refer([own])], ["R12 | b", refer([[EMPTY, ...own]])]], { set })).toMatchObject(asks);
  });

  it("asks when a trigger controls a trigger", () => {
    const set = kennelSet(show("Kennels_DaysEmpty", rule("Dogs", "GREATER_THAN", "Decimal", "5")), show("Dogs", rule("Kennels_EmptyYN", "EQUAL", "String", "Yes")));
    expect(compare(rows, { set })).toMatchObject(asks);
  });

  it("asks for a count and a total with a low limit, because a hidden table also matches", () => {
    const set = kennelSet(show("Kennels", rule("LicenceYN", "EQUAL", "String", "Yes")));
    const few = { ...test("Kennels", "at-most", "2"), measure: "row-count" as const };
    const low = { ...test("Kennels_DaysEmpty", "less-than", "100"), measure: "total" as const };
    for (const own of [few, low]) expect(compare([["P17 | a", refer([[own]])], ["R12 | b", refer([[own, test("LicenceYN", "is", "Yes")]])]], { set })).toMatchObject(asks);
  });

  describe("when its trigger has two conditions", () => {
    const set = kennelSet(show("Kennels_Inspected", rule("Kennels_EmptyYN", "EQUAL", "String", "Yes"), rule("Kennels_DaysEmpty", "GREATER_THAN", "Decimal", "30")));
    const ticked = test("Kennels_Inspected", "is", "ticked");

    it("asks about two rules that each have another one of them, and does not join them", () => {
      expect(compare([["A1 | a", refer([[ticked, EMPTY]])], ["A2 | b", refer([[ticked, DAYS_30]])]], { set })).toMatchObject({ names: ["A1", "A2"], links: ["maybe-same: A1 / A2"] });
      expect(compare([["A1 | a", refer([[ticked, EMPTY]])], ["A2 | b", refer([[ticked, EMPTY, DAYS_30]])]], { set })).toMatchObject({ names: ["A1", "A2"], links: ["maybe-same: A1 / A2"] });
    });

    it("needs a decision when one of them refers and the other one declines", () => {
      expect(compare([["R1 | a", refer([[ticked, EMPTY]])], ["D1 | b", decline([[ticked, DAYS_30]])]], { set }).links).toEqual(["conflict: R1 / D1"]);
      expect(compare([["D1 | b", decline([[ticked, DAYS_30]])], ["R1 | a", refer([[ticked, EMPTY]])]], { set }).links).toEqual(["conflict: D1 / R1"]);
    });

    it("does not ask when no case can match both, or when the rules differ in more", () => {
      const [north, south] = [test("Region", "is", "North"), test("Region", "is", "South")];
      expect(compare([["R1 | a", refer([[ticked, EMPTY, north]])], ["D1 | b", decline([[ticked, DAYS_30, south]])], ["A2 | c", refer([[ticked, DAYS_30, south]])]], { set }).links).toEqual(["conflict: D1 / A2"]);
      expect(compare([["R1 | a", refer([[ticked, EMPTY]])], ["D1 | b", decline([[test("Kennels_Inspected", "is-not", "ticked"), EMPTY, DAYS_30]])]], { set }).links).toEqual([]);
    });
  });

  it("can be a trigger of the table or of the page, or one that code cannot read", () => {
    const licence: Row = ["R12 | With a licence", refer([[test("LicenceYN", "is", "Yes"), DAYS_30]])];
    const byTable = kennelSet(show("Kennels", rule("LicenceYN", "EQUAL", "String", "Yes")));
    const byPage = { ...SET, pageTriggers: [{ action: "Show" as const, pageName: "Page1", rules: [rule("LicenceYN", "EQUAL", "String", "Yes")] }] };
    for (const set of [byTable, byPage]) expect(compare([rows[0]!, licence], { set })).toMatchObject(asks);
    expect(compare(rows, { set: kennelSet(show("Kennels_DaysEmpty", rule("Kennels_EmptyYN", "REGEX", "String", "^(Yes|Y)$"))) })).toMatchObject(asks);
  });

  it("only makes the rule narrower when no trigger has it", () => {
    expect(compare(rows)).toMatchObject({ names: ["P17"], open: [], links: [], items: [{ covers: [{ reference: "R12" }] }] });
  });

  it("does not hide a conflict", () => {
    expect(compare([rows[0]!, ["D1 | Empty over 30", decline([[EMPTY, DAYS_30]])]], { set: shown }).links).toEqual(["conflict: P17 / D1"]);
    expect(compare([rows[1]!, ["D1 | Empty", decline([[EMPTY]])]], { set: shown }).links).toEqual(["conflict: R12 / D1"]);
  });

  it("is not a stricter limit of a decline, but another limit still is", () => {
    const set = kennelSet(show("Kennels_Inspected", rule("Kennels_DaysEmpty", "GREATER_THAN", "Decimal", "30")));
    const ticked = test("Kennels_Inspected", "is", "ticked");
    const over = (days: string) => [[ticked, test("Kennels_DaysEmpty", "more-than", days)]];
    expect(compare([["R1 | Inspected", refer([[ticked]])], ["D1 | Inspected, over 30", decline(over("30"))]], { set }).links).toEqual(["conflict: R1 / D1"]);
    expect(compare([["R1 | Over 30", refer(over("30"))], ["D1 | Over 180", decline(over("180"))]], { set }).links).toEqual([]);
  });
});

describe("two limits for the same action", () => {
  it("asks about over 30 and 31 or more, because an answer can have decimals", () => {
    const from31 = adds([[test("Kennels_DaysEmpty", "at-least", "31")]]);
    expect(compare([["K-01 | Over 30", adds([[DAYS_30]])], ["T1 | 31 or more", from31]])).toMatchObject({ names: ["K-01", "T1"], links: ["maybe-same: K-01 / T1"] });
    const rows = (name: "more-than" | "at-least", value: string) => refer([[{ ...test("Kennels", name, value), measure: "row-count" as const }]]);
    expect(compare([["R4 | Over 10", rows("more-than", "10")], ["P1 | 11 or more", rows("at-least", "11")]]).names).toEqual(["R4+P1"]);
    expect(compare([["R4 | Over 10", rows("more-than", "10")], ["P1 | Over 12", rows("more-than", "12")]])).toMatchObject({ names: ["R4", "P1"], links: ["limits: R4 / P1"] });
  });

  it("asks when two units give another limit with the same level or with none", () => {
    expect(compare([["P1 | Over 50", refer(FLAT_50, { authorityLevel: null })], ["R1 | Over 75", refer(FLAT_75)]])).toMatchObject({ names: ["P1", "R1"], links: ["limits: P1 / R1"] });
  });

  it("asks when the level goes down while the limit gets stricter, in each order", () => {
    const rows: Row[] = [["R12 | Over 50", refer(FLAT_50, { authorityLevel: 10 })], ["R13 | Over 75", refer(FLAT_75, { authorityLevel: 2 })]];
    expect(compare(rows).links).toEqual(["limits: R12 / R13"]);
    expect(compare([...rows].reverse()).links).toEqual(["limits: R13 / R12"]);
  });

  it("does not ask when the level goes up with the limit, or when one unit gives both", () => {
    expect(compare([["R12 | Over 50", refer(FLAT_50)], ["R13 | Over 75", refer(FLAT_75, { authorityLevel: 10 })]])).toMatchObject({ open: [], links: [] });
    expect(compare([["P1 | Both", refer(FLAT_50), refer(FLAT_75)]]).links).toEqual([]);
  });
});

describe("a wide and a narrow rule for the same endorsement", () => {
  const LICENCE = test("LicenceYN", "is", "No");
  const wide: Row = ["P16 | Empty", adds([[EMPTY]])];
  const narrow: Row = ["K-01 | Empty over 30 days", adds([[EMPTY, DAYS_30]])];

  it("asks which one to keep, in each order, because the wide one makes the narrow one useless", () => {
    expect(compare([wide, narrow])).toMatchObject({ names: ["P16", "K-01"], open: ["P16", "K-01"], links: ["wider: P16 / K-01"] });
    expect(compare([narrow, wide]).links).toEqual(["wider: K-01 / P16"]);
  });

  it("asks one time when another rule is inside the wide one or the narrow one", () => {
    const either: Row = ["S3 | Empty, or no licence", adds([[EMPTY], [LICENCE]])];
    expect(compare([either, narrow, wide])).toMatchObject({ names: ["S3", "K-01"], links: ["wider: S3 / K-01"] });
    const country = (...names: string[]) => adds([[test("Kennels_Country", "is", ...names), EMPTY]]);
    expect(compare([wide, ["T1 | Two countries", country("Wales", "Other")], ["T2 | One country", country("Wales")]])).toMatchObject({ names: ["P16", "T1"], links: ["wider: P16 / T1"] });
  });

  it("does not ask for a rule that differs only in the number of its options, for another endorsement or insurer, or in one text", () => {
    const country = (...names: string[]) => adds([[test("Kennels_Country", "is", ...names)]]);
    expect(compare([["T1 | Two", country("Wales", "Other")], ["T2 | One", country("Wales")]])).toMatchObject({ names: ["T1"], links: [] });
    expect(compare([wide, ["K-02 | Other", adds([[EMPTY, DAYS_30]], { endorsement: "K-02" })]]).links).toEqual([]);
    expect(compare([["P16 | Both", adds([[EMPTY]]), adds([[EMPTY, DAYS_30]])]]).links).toEqual([]);
  });
});

describe("a wide referral with no level beside a narrower one with a level", () => {
  const wide: Row = ["S3 | Empty", refer([[EMPTY]], { authorityLevel: null })];
  const narrow: Row = ["R12 | Empty over 30 days", refer([[EMPTY, DAYS_30]], { authorityLevel: 9 })];

  it("is no pair, and the wide one names the narrower one", () => {
    const found = compare([wide, narrow, ["R9 | No licence", refer([[test("LicenceYN", "is", "No")]])]]);
    expect(found).toMatchObject({ names: ["S3", "R12", "R9"], links: [] });
    expect([...found.narrower]).toEqual([[found.items[0]!.id, [found.items[1]!.id]]]);
  });

  it("names none when the wide one has a level, or when the narrower one has none", () => {
    expect(compare([["S3 | Empty", refer([[EMPTY]], { authorityLevel: 2 })], narrow]).narrower.size).toBe(0);
    expect(compare([wide, ["P18 | Empty, no licence", refer([[EMPTY, test("LicenceYN", "is", "No")]], { authorityLevel: null, reason: "Other" })]]).narrower.size).toBe(0);
  });
});

describe("two wordings of one endorsement", () => {
  it("asks, and does not compare them with a trigger", () => {
    const wording = (endorsement: string) => ruleResult([], { kind: "endorsement", endorsement, reason: null, authorityLevel: null });
    expect(compare([["K-01 | Wording", wording("K-01")], ["K-01b | Wording", wording("K-01")], ["K-02 | Wording", wording("K-02")], ["T1 | Trigger", adds(FLAT_50)]]).links).toEqual(["maybe-same: K-01 / K-01b"]);
  });
});

describe("a rule that is fully inside a wider rule", () => {
  const OUTSIDE = test("Kennels_Country", "is", "Other", "Northern Ireland");
  const LICENCE = test("LicenceYN", "is", "No");
  const ROWS = { ...test("Kennels", "more-than", "3"), measure: "row-count" as const };
  const wide: Row = ["R7 | Outside", refer([[OUTSIDE]], { authorityLevel: 10 })];
  const row = (name: string, anyOf: Parameters<typeof ruleResult>[0], fields: Fields = {}): Row => [`${name} | Narrow`, refer(anyOf, { authorityLevel: null, ...fields })];
  const small = row("T1", [[test("Kennels_Country", "is", "Other"), EMPTY]]);
  const covers = (rows: Row[], more: Partial<CompareOptions> = {}) => {
    const { items, names } = compare(rows, more);
    const units = matched(rows, more.set);
    const nameOf = (id: string) => units.find(({ unit }) => unit.id === id)!.unit.cells[0]!;
    return items.map((item, index) => [names[index], item.covers.map(({ unitId }) => nameOf(unitId)).join("+")]);
  };

  it("is no item of its own, and the wider item shows it, in each order", () => {
    expect(covers([wide, small])).toEqual([["R7", "T1"]]);
    expect(covers([small, wide])).toEqual([["R7", "T1"]]);
    const { items, units } = compare([small, wide]);
    expect(units.map(({ itemIds }) => itemIds)).toEqual([[items[0]!.id], [items[0]!.id]]);
    expect(items[0]).toMatchObject({ needsDecision: false, levels: [10], result: { authorityLevel: 10 } });
    expect(ruleItems(items, { set: SET, authorityLevel: 1 }).flatMap(({ rules }) => rules)).toHaveLength(2);
  });

  it("can have more than one rule, each inside a rule of one wider item", () => {
    const two = row("T1", [[test("Kennels_Country", "is", "Other"), EMPTY], [test("Kennels_Country", "is", "Northern Ireland")]]);
    expect(covers([wide, two])).toEqual([["R7", "T1"]]);
    expect(covers([wide, row("T1", [[OUTSIDE, EMPTY], [EMPTY]])])).toEqual([["R7", ""], ["T1", ""]]);
  });

  it("goes under the wider rule when a text is only about an option that could mean the same, and the wider item has each text", () => {
    const option = (untested: string): Fields => ({ untested, untestedKinds: ["other-option"] });
    const own = row("T1", [[OUTSIDE, EMPTY]], option("Abroad is an option"));
    for (const other of [wide, ["R7 | Outside", refer([[OUTSIDE]], { authorityLevel: 10, ...option("Other") })] as Row]) expect(covers([other, own])).toEqual([["R7", "T1"]]);
    expect(compare([wide, own]).items[0]).toMatchObject({ needsDecision: true, untested: ["Abroad is an option"], sources: [{}], covers: [{}] });
    // Another kind beside it, or no kind.
    for (const untestedKinds of [["other-option", "exception"], []] as Fields["untestedKinds"][]) expect(covers([wide, row("T1", [[OUTSIDE, EMPTY]], { untested: "A text", untestedKinds: untestedKinds! })])).toHaveLength(2);
  });

  it("goes under a wider rule with no level when the reasons are the same", () => {
    expect(covers([row("R7", [[OUTSIDE]]), row("T1", [[OUTSIDE, EMPTY]])])).toEqual([["R7", "T1"]]);
  });

  it("goes under a wider rule on the same place", () => {
    expect(covers([["R7 | Policy", refer([[LICENCE]], { authorityLevel: 10 })], row("T1", [[LICENCE, { ...ROWS }]])])).toEqual([["R7", "T1"]]);
    expect(covers([["R7 | Rows", refer([[LICENCE], [OUTSIDE]], { authorityLevel: 10 })], row("T1", [[LICENCE, OUTSIDE]])])).toEqual([["R7", "T1"]]);
  });

  it("goes to the widest item of a chain, and no rule is lost", () => {
    const middle = row("T2", [[OUTSIDE, EMPTY]]);
    expect(covers([small, middle, wide])).toEqual([["R7", "T1+T2"]]);
    // The same answers in two forms, so each one is inside the other one.
    const halves = (one: string, two: string) => [[test("Kennels_Country", "is", one), EMPTY], [test("Kennels_Country", "is", two), EMPTY]];
    expect(covers([row("T1", halves("Other", "Wales")), row("T2", [[test("Kennels_Country", "is", "Other", "Wales"), EMPTY]])])).toHaveLength(1);
  });

  it.each<[string, Row[]]>([
    ["has an answer that the wider rule does not have", [wide, row("T1", [[test("Kennels_Country", "is-not", "England"), EMPTY]])]],
    ["has a higher authority level", [["R7 | Outside", refer([[OUTSIDE]])], row("T1", [[OUTSIDE, EMPTY]], { authorityLevel: 10 })]],
    ["has a lower authority level", [wide, row("T1", [[OUTSIDE, EMPTY]], { authorityLevel: 9 })]],
    ["has a level, and the wider rule has none", [row("R7", [[OUTSIDE]]), row("T1", [[OUTSIDE, EMPTY]], { authorityLevel: 9 })]],
    ["has a text that no condition tests", [wide, row("T1", [[OUTSIDE, EMPTY]], { untested: "The use" })]],
    ["is a referral with its own reason, and the wider rule has no level", [row("R7", [[OUTSIDE]]), row("T1", [[OUTSIDE, EMPTY]], { reason: "Empty and abroad" })]],
    ["tests a column, and the wider referral tests only the policy", [["R7 | Policy", refer([[LICENCE]], { authorityLevel: 10 })], row("T1", [[LICENCE, OUTSIDE]])]],
    ["tests a column, and the wider trigger tests only the policy", [["R7 | Policy", adds([[LICENCE]])], ["T1 | Narrow", adds([[LICENCE, OUTSIDE]])]]],
    ["tests a column, and the wider rule tests only the number of rows", [["R7 | Rows", refer([[ROWS]], { authorityLevel: 10 })], row("T1", [[ROWS, OUTSIDE]])]],
    ["is inside a rule with an exception", [["R7 | Outside", refer([[OUTSIDE]], { authorityLevel: 10, untested: "An agreement" })], small]],
    ["has another action", [wide, ["T1 | Narrow", decline([[OUTSIDE, EMPTY]])]]],
    ["is a warning, because the person reads its text", [["R7 | Outside", warns([[OUTSIDE]])], ["T1 | Narrow", warns([[OUTSIDE, EMPTY]])]]],
    ["is a decline with another limit of a number", [["R8 | Over 50", decline(FLAT_50)], ["T1 | Narrow", decline([[test("Kennels_FlatRoof", "more-than", "75"), EMPTY]])]]],
    ["adds another endorsement", [["R7 | Outside", adds([[OUTSIDE]])], ["T1 | Narrow", adds([[OUTSIDE, EMPTY]], { endorsement: "K-02" })]]],
  ])("stays an item when it %s", (_name, rows) => {
    expect(covers(rows)).toEqual(rows.map(([text]) => [text.split(" ")[0], ""]));
  });

  // An example is "Three or more claims, or claims over 25,000: refer" in a table of rates, when two referral rules with levels have these cases.
  it("goes under the rules with a level that refer each of its cases, also with other limits and in two rules", () => {
    const [count, days] = [["R18 | Two dogs", refer([[test("Dogs", "at-least", "2")]], { authorityLevel: 10 })] as Row, ["R19 | Long", refer([[DAYS_30]], { authorityLevel: 9 })] as Row];
    const both = row("T1", [[test("Dogs", "at-least", "3")], [DAYS_30]], { reason: "Many dogs or a long time" });
    for (const rows of [[both, count, days], [count, days, both]]) {
      expect(covers(rows)).toEqual([["R18", "T1"], ["R19", ""]]);
      expect(compare(rows)).toMatchObject({ links: [], open: [] });
    }
    expect(covers([count, row("T1", [[test("Dogs", "at-least", "3"), LICENCE]])])).toEqual([["R18", "T1"]]);
  });

  it("stays an item when one of its cases has no rule with a level, or when the caller took a rule away", () => {
    const [count, days] = [["R18 | Two dogs", refer([[test("Dogs", "at-least", "2")]], { authorityLevel: 10 })] as Row, ["R19 | Long", refer([[DAYS_30]], { authorityLevel: 9 })] as Row];
    const both = row("T1", [[test("Dogs", "at-least", "3")], [DAYS_30]]);
    expect(covers([count, both])).toEqual([["R18", ""], ["T1", ""]]);
    const { items } = compare([count, days, both]);
    const [first] = items[0]!.sources;
    expect(covers([count, days, both], { notWide: new Set([first!.id]) })).toHaveLength(3);
    expect(covers([count, days, both], { notCovered: new Set([items[0]!.covers[0]!.id]) })).toHaveLength(3);
    // A lower limit refers more cases than the rule with the level.
    expect(covers([count, row("T1", [[test("Dogs", "at-least", "1")]])])).toHaveLength(2);
    expect(covers([["R18 | Two dogs", refer([[test("Dogs", "at-least", "2")]], { authorityLevel: 10, untested: "An agreement", untestedKinds: ["exception"] })], row("T1", [[test("Dogs", "at-least", "3")]])])).toHaveLength(2);
  });

  it("stays an item when it has a conflict with a decline, and asks nothing about its limits", () => {
    const over = (limit: string) => [[test("Dogs", "more-than", limit)]];
    const [none, level]: Row[] = [row("T", over("30")), ["R | Over 20", refer(over("20"), { authorityLevel: 9 })]];
    for (const limit of ["30", "25"]) {
      const { names, links } = compare([none!, level!, ["X | Decline", decline(over(limit))]]);
      expect([names, links]).toEqual([["T", "R", "X"], ["conflict: T / X"]]);
    }
    const north = test("Region", "is", "North");
    const { names, links } = compare([row("T", [[LICENCE, north]]), ["R | North", refer([[north]], { authorityLevel: 9 })], ["X | Decline", decline([[LICENCE]])]]);
    expect([names, links]).toEqual([["T", "R", "X"], ["conflict: T / X"]]);
  });

  it("asks about a referral with no level when an answer with decimals is outside the rule with the level", () => {
    const rows: Row[] = [row("T", [[test("Dogs", "more-than", "5")]]), ["R | Six", refer([[test("Dogs", "at-least", "6")]], { authorityLevel: 9 })]];
    expect(compare(rows)).toMatchObject({ names: ["T", "R"], links: ["maybe-same: T / R"] });
    // The number of rows is always a whole number.
    const count = (name: "more-than" | "at-least", limit: string) => [[{ ...test("Kennels", name, limit), measure: "row-count" as const }]];
    expect(covers([row("T", count("more-than", "5")), ["R | Six", refer(count("at-least", "6"), { authorityLevel: 9 })]])).toHaveLength(1);
  });

  it("goes under the rule with the nearest limit, in each order", () => {
    const over = (name: string, limit: string, authorityLevel: number): Row => [`${name} | Over ${limit}`, refer([[test("Dogs", "more-than", limit)]], { authorityLevel })];
    const [far, near, own] = [over("R1", "10", 8), over("R2", "20", 9), row("T", [[test("Dogs", "more-than", "30")]])];
    for (const rows of [[far, near, own], [near, own, far]]) expect(Object.fromEntries(covers(rows))).toEqual({ R1: "", R2: "T" });
  });

  it("stays an item when a pair asks about it", () => {
    expect(covers([["R12 | Over 30", refer([[DAYS_30]])], ["P17 | Empty over 30", refer([[EMPTY, DAYS_30]])]], { set: kennelSet(show("Kennels_DaysEmpty", rule("Kennels_EmptyYN", "EQUAL", "String", "Yes"))) })).toHaveLength(2);
  });

  it("stays an item for another insurer, and when the caller says so", () => {
    const [one, two] = compare([wide, small]).items[0]!.sources.concat(compare([wide, small]).items[0]!.covers).map(({ id }) => id) as [string, string];
    for (const more of [{ insurers: new Map([[one, 5]]) }, { insurers: new Map([[two, 5]]) }, { notWide: new Set([one]) }, { notCovered: new Set([two]) }]) expect(covers([wide, small], more)).toHaveLength(2);
    expect(covers([wide, small], { insurers: new Map([[one, 5], [two, 5]]) })).toEqual([["R7", "T1"]]);
  });
});

describe("more than one result of one text", () => {
  // The results of one unit, with the same quote.
  const joined = (...results: ReturnType<typeof ruleResult>[]) => {
    const [one] = matched([["T1 | Any No", ...results]]);
    const quote = { start: 0, end: 5 };
    return compareUnits([{ unit: one!.unit, results: one!.results.map(({ result }) => ({ result, quote })) }], { set: SET }).items;
  };
  const no = (name: string, fields: Fields = {}) => refer([[test(name, "is", "No")]], fields);

  it("are one source when only the conditions differ, and no condition is lost", () => {
    const items = joined(no("LicenceYN"), no("Kennels_EmptyYN"));
    expect(items).toMatchObject([{ sources: [{}] }]);
    expect(items[0]!.result.rules).toHaveLength(2);
  });

  it.each<[string, Fields]>([
    ["reason", { reason: "Another reason" }],
    ["level", { authorityLevel: 3 }],
    ["untested text", { untested: "An agreement", untestedKinds: ["exception"] }],
    ["action", { kind: "decline", authorityLevel: null }],
  ])("stay apart with another %s", (_name, fields) => {
    expect(joined(no("LicenceYN"), no("Kennels_EmptyYN", fields))).toHaveLength(2);
  });

  it("stay apart when one of them has no condition", () => {
    expect(joined(no("LicenceYN"), refer([], { untested: "A fact" }), refer([], { untested: "A fact" }))).toHaveLength(3);
  });
});

describe("the result of the compare", () => {
  const rows: Row[] = [
    ["P8 | Both", refer(FLAT_50, { authorityLevel: null }), decline(FLAT_75)],
    ["N1 | No rule"],
    ["R8 | Flat roof", refer(FLAT_50)],
    ["R9 | East", refer([[test("Region", "is", "East")]])],
    ["R9 | No licence", refer([[test("LicenceYN", "is", "No")]])],
  ];

  it("keeps each unit and each result one time", () => {
    const units = matched(rows);
    const { items, units: kept } = compareUnits(units, { set: SET });
    expect(kept.map(({ unitId, itemIds }) => [unitId, itemIds.length])).toEqual(units.map(({ unit, results }) => [unit.id, results.length]));
    expect(kept.flatMap(({ itemIds }) => itemIds).every((id) => items.some((item) => item.id === id))).toBe(true);
    const sources = items.flatMap((item) => item.sources.map(({ id }) => id));
    expect(new Set(sources).size).toBe(units.flatMap(({ results }) => results).length);
    expect(sources).toHaveLength(new Set(sources).size);
  });

  it("gives no two referrals the same reason after two units become one item", () => {
    const reasons = reasonsOf(compare(rows));
    expect(reasons).toEqual(["The kennel needs a review (R8)", "The kennel needs a review", "The kennel needs a review (R9)", "The kennel needs a review (R9) (2)"]);
  });

  it("does not change its input", () => {
    const units = deepFreeze(matched(rows));
    expect(() => compareUnits(units, { set: deepFreeze(kennelSet()) })).not.toThrow();
  });
});
