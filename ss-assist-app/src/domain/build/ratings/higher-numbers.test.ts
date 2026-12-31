import { describe, expect, it } from "vitest";
import { question } from "../../../../test/question-set-builder";
import { answers, givenCell, givenItem, type UnitId } from "../../../../test/rating-read";
import { caseOf, netsOf, school, set as schoolSet } from "../../../../test/rating-school";
import type { QuestionSet } from "../../question-set/types";
import { changeResult } from "./edits";
import type { GivenCell, GivenMatch } from "./reply";
import { reviewRating, withTax } from "./review";
import { RATING_SETTINGS } from "./settings";

// The numbers above the last band of a loading (slice 12 Part B Task 24). The direction of the bands says if a higher number is a higher
// risk. Each text is made up.

const set: QuestionSet = { ...schoolSet, questionPages: schoolSet.questionPages.map((page, index) => (index === 0 ? { ...page, questions: [...page.questions.map((one) => (one.formName === "Horses" ? { ...one, text: "Horses on the site" } : one)), { ...question("Falls", "TableControl"), text: "Each fall of a rider" }, { ...question("Grass", "Percentage"), text: "Share of the land that is grass" }] } : page)) };
const band = (from: string | null, to: string | null = from): GivenMatch => ({ answers: null, from, to });
type Band = [when: GivenMatch, value: string | null, isDiscount?: boolean];
const given = ([when, value, isDiscount = false]: Band, unit: string, index: number, more: GivenMatch[] = []): GivenCell =>
  givenCell(unit, `Band ${index + 1}`, value, [...more, when], value === null ? { result: "no-change" } : { isDiscount });
const factorOf = (asked: string) => (asked === "Falls" ? { question: null, fact: "The number of falls" } : { question: asked, fact: "The number" });
const read = (text: string, bands: Band[], asked = "Horses") =>
  school((items, id: UnitId) => [...items, givenItem("Extra", "loading", bands.map((one, index) => given(one, id("- Extra"), index)), { factors: [factorOf(asked)] })], `- Ticket income: £3.00 for each £1,000 of the ticket sales\n- Extra. ${text}`, undefined, set);
const cellsOf = (got: ReturnType<typeof read>) => {
  expect([got.aside, got.wrong]).toEqual([[], []]);
  return got.spec.items.find(({ label }) => label === "Extra")!.cells.filter(({ noRate }) => noRate !== undefined).map(({ label, state }) => [label, state]);
};
const review = (got: ReturnType<typeof read>, ...cases: Record<string, string>[]) =>
  reviewRating({ read: withTax(got.spec), set, edits: [], settings: RATING_SETTINGS, cases: cases.map((own, index) => ({ id: String(index), label: "", priced: caseOf({ SaddlesYN: "No", TicketsYN: "No", ...own }) })), rules: { levels: [7] } });
const group = (got: ReturnType<typeof read>) => review(got).open.filter(({ label }) => label === "Options with no rate").map(({ reason, does, blocks }) => [reason, does, blocks ?? false]);

const setWithFact = (text: string, controlType: string): QuestionSet => ({ ...schoolSet, questionPages: schoolSet.questionPages.map((page, index) => (index === 0 ? { ...page, questions: [...page.questions, { ...question("Fact", controlType), text }] } : page)) });
const countCells = (asked: string, source: string, bands: Band[], controlType = "Number") =>
  cellsOf(school((items, id: UnitId) => [...items, givenItem("Extra", "loading", bands.map((one, index) => given(one, id("- Extra"), index)), { factors: [{ question: "Fact", fact: "The fact" }] })], `- Ticket income: £3.00 for each £1,000 of the ticket sales\n- Extra. ${source}`, undefined, setWithFact(asked, controlType)));

// A number question and the rows of a table work in the same way.
describe.each([["Horses", 'in "Horses on the site"'], ["Falls", 'rows of "Each fall of a rider"']])("A number above the last band of %s", (asked, words) => {
  const text = (from: string) => `The specification gives no loading for ${from} or more ${words}.`;

  it.each<[string, string, Band[], string]>([
    ["one band of a loading with two ends", "3 to 5 adds 10%", [[band("3", "5"), "10"]], "6"],
    ["one band up to a number", "Up to 4 adds 10%", [[band(null, "4"), "10"]], "5"],
    ["two loadings that rise", "One adds 10%. Two add 20%", [[band("1"), "10"], [band("2"), "20"]], "3"],
    ["no change at the low end", "One, no change. Two add 20%", [[band("1"), null], [band("2"), "20"]], "3"],
    ["a discount at the low end", "None gives 5% off. One to four, no change. Five to six add 10%", [[band("0"), "5", true], [band("1", "4"), null], [band("5", "6"), "10"]], "7"],
    ["one exact number", "One adds 10%", [[band("1"), "10"]], "2"],
  ])("refers for %s", (_, source, bands, from) => {
    const got = read(source, bands, asked);
    expect(cellsOf(got)).toEqual([[`${from} or more`, "refer"]]);
    expect(group(got)).toEqual([[`Extra: ${text(from)} These cases refer to an underwriter.`, "Refer these cases", false]]);
    expect(review(got).referCells.filter(({ itemLabel }) => itemLabel === "Extra")).toMatchObject([{ state: "refers", level: 7 }]);
    expect([review(got).faults, review(got).notEqual]).toEqual([[], []]);
  });

  it.each<[string, string, Band[], string]>([
    ["a loading that falls", "Up to 2 adds 20%. 3 to 5 adds 10%", [[band(null, "2"), "20"], [band("3", "5"), "10"]], "6"],
    ["discounts that grow", "3 to 5 gives 5% off. 6 to 9 gives 10% off", [[band("3", "5"), "5", true], [band("6", "9"), "10", true]], "10"],
    ["bands that rise and fall", "One adds 10%. Two add 20%. 3 to 4 add 5%", [[band("1"), "10"], [band("2"), "20"], [band("3", "4"), "5"]], "5"],
  ])("gives no loading for %s, and says so in the group that does not block", (_, source, bands, from) => {
    const got = read(source, bands, asked);
    expect(cellsOf(got)).toEqual([[`${from} or more`, "not-built"]]);
    expect(group(got)).toEqual([[`Extra: ${text(from)} These cases get no loading.`, "Give no loading", false]]);
    expect(review(got).referCells.filter(({ itemLabel }) => itemLabel === "Extra")).toEqual([]);
    expect([review(got).faults, review(got).notEqual]).toEqual([[], []]);
  });

  it.each<[string, string, Band[]]>([
    ["less than", "Less than three adds 10%", [[band(null, "2"), "10"]]],
    ["under", "Under 3 adds 10%", [[band("0", "2"), "10"]]],
    ["a last band with no end", "3 to 5 gives 5% off. 6 or more gives 10% off", [[band("3", "5"), "5", true], [band("6", null), "10", true]]],
    ["bands that rise with no end", "One adds 10%. Two or more add 20%", [[band("1"), "10"], [band("2", null), "20"]]],
    ["a discount for none", "None gives 5% off", [[band("0"), "5", true]]],
    ["no change only", "One, no change", [[band("1"), null]]],
  ])("asks nothing for %s", (_, source, bands) => {
    const got = read(source, bands, asked);
    expect(cellsOf(got)).toEqual([]);
    expect(group(got)).toEqual([]);
  });
});

describe("The numbers above the last band", () => {
  // The model can give the last count no end, and the text then has a word for it.
  it.each<[string, [string, string][]]>([
    ["None gives 5% off. One, no change. Two adds 20%", [["3 or more", "refer"]]],
    ["None at all gives 5% off. One, no change. Two adds 20%. This is for any barn", [["3 or more", "refer"]]],
    ["None gives 5% off. One, no change. Two or more adds 20%", []],
    ["None gives 5% off. One, no change. 2+ adds 20%", []],
    ["None gives 5% off. One, no change. At least two adds 20%", []],
  ])("closes the last count when the text gives it no open end: %s", (source, cells) => {
    expect(cellsOf(read(source, [[band("0"), "5", true], [band("1"), null], [band("2", null), "20"]], "Falls"))).toEqual(cells);
  });

  // Ten years give 10% off. A firm with eleven years can expect the discount too, so a price with no discount needs an underwriter.
  it.each<[string, Band[], string]>([
    ["Ten years give 10% off", [[band("10", null), "10", true]], "11"],
    ["Ten years give 10% off", [[band("10"), "10", true]], "11"],
    ["3 to 4 years give 5% off. 5 years give 10% off", [[band("3", "4"), "5", true], [band("5", null), "10", true]], "6"],
    ["One year adds 20%. Two years add 10%", [[band("1"), "20"], [band("2", null), "10"]], "3"],
  ])("refers above a last count that stands for itself, also for a discount: %s", (source, bands, from) => {
    expect(countCells("Years in the trade", source, bands)).toEqual([[`${from} or more`, "refer"]]);
  });

  it("gives no loading above a last count that has no loading itself", () => {
    expect(countCells("Years in the trade", "Less than three years adds 20%. Three years, no change", [[band(null, "2"), "20"], [band("3", null), null]])).toEqual([["4 or more", "not-built"]]);
  });

  it("asks nothing above a discount with an open end", () => {
    expect(countCells("Years in the trade", "Ten years or more give 10% off", [[band("10", null), "10", true]])).toEqual([]);
  });

  it("lets the person choose no loading above the last band, and the note says it", () => {
    const got = read("One adds 10%. Two add 20%", [[band("1"), "10"], [band("2"), "20"]]);
    const extra = got.spec.items.find(({ label }) => label === "Extra")!;
    const at = extra.cells.findIndex(({ above }) => above === "2");
    const edits = changeResult(got.spec, [], extra.id, at, { state: "not-built", reason: extra.cells[at]!.noRate! });
    const found = reviewRating({ read: withTax(got.spec), set, edits, settings: RATING_SETTINGS, cases: [{ id: "0", label: "", priced: caseOf({ SaddlesYN: "No", TicketsYN: "No", Horses: "4" }) }], rules: { levels: [7] } });
    expect(netsOf(found)).toEqual(["400.00"]);
    expect(found.notEqual).toEqual([]);
    expect(found.referCells.filter(({ itemLabel }) => itemLabel === "Extra")).toEqual([]);
    expect(found.open.filter(({ label }) => label === "Options with no rate")).toMatchObject([{ reason: 'Extra: The specification gives no loading for 3 or more in "Horses on the site". These cases get no loading.' }]);
  });

  // The type of the question and whole numbers say that it is a count. A word for a time in its text says nothing.
  it.each(["How many ponies in any week of the season", "Number of falls when the site was last inspected", "Ponies on the day of the show", "Ponies aged over ten", "Months in the sun"])("closes the last count of each number question: %s", (text) => {
    expect(countCells(text, "None gives 5% off. One, no change. Two adds 20%", [[band("0"), "5", true], [band("1"), null], [band("2", null), "20"]])).toEqual([["3 or more", "refer"]]);
    expect(countCells(text, "One, no change. Two or more adds 20%", [[band("1"), null], [band("2", null), "20"]])).toEqual([]);
  });

  it.each<[string, string, Band[], string]>([
    ["Year that the barn went up", "Before 1950, no change. 1950 or later adds 20%", [[band(null, "1949"), null], [band("1950", null), "20"]], "Number"],
    ["Year that the barn went up", "Before 1950, no change. A barn built since 1950 adds 20%", [[band(null, "1949"), null], [band("1950", null), "20"]], "Number"],
    ["Age of the groom", "Under 60, no change. 60 and older adds 20%", [[band(null, "59"), null], [band("60", null), "20"]], "Number"],
    ["Ticket sales", "Under £500, no change. £500 adds 20%", [[band(null, "499.99"), null], [band("500", null), "20"]], "Money"],
    ["Hours of teaching", "Up to 1.5, no change. 1.51 adds 20%", [[band(null, "1.5"), null], [band("1.51", null), "20"]], "Number"],
  ])("does not close a band with an open end, an amount, or a part of a number: %s, %s", (text, source, bands, type) => {
    expect(countCells(text, source, bands, type)).toEqual([]);
  });

  it.each([["Number of claims at any time of year", [["3 or more", "refer"]]], ["Claims when last insured", [["3 or more", "refer"]]], ["Years since the last claim", []]])("knows a count of losses by what it counts: %s", (text, cells) => {
    expect(countCells(text, "Less than three adds 10%", [[band(null, "2"), "10"]])).toEqual(cells);
  });

  it("prices the established firm with no loading, and refers the one with more claims", () => {
    expect(netsOf(review(read("Less than three adds 10%", [[band(null, "2"), "10"]]), { Horses: "2" }, { Horses: "30" }))).toEqual(["440.00", "400.00"]);
    const found = review(read("One adds 10%. Two add 20%", [[band("1"), "10"], [band("2"), "20"]]), { Horses: "2" }, { Horses: "4" });
    expect(found.examples.map(({ now }) => now.text)).toEqual([null, "Refers."]);
  });

  it("does not take a limit of another number as the limit of the band", () => {
    expect(cellsOf(read("One adds 10%. We cover up to 40 on one site", [[band("1"), "10"]]))).toEqual([["2 or more", "refer"]]);
  });

  it("stops at 100%", () => {
    expect(cellsOf(read("1% to 50% adds 10%. 50.01% to 100% adds 20%", [[band("1", "50"), "10"], [band("50.01", "100"), "20"]], "Grass"))).toEqual([]);
    expect(cellsOf(read("1% to 25% adds 10%. 25.01% to 50% adds 20%", [[band("1", "25"), "10"], [band("25.01", "50"), "20"]], "Grass"))).toEqual([["50.01 or more", "refer"]]);
  });

  it("looks at each other answer by itself, and uses one question for the group", () => {
    const got = school((items, id) => [...items, givenItem("Extra", "loading", [
      given([band("1"), "10"], id("- Extra"), 0, [answers("Dressage")]), given([band("2"), "20"], id("- Extra"), 1, [answers("Dressage")]),
      given([band("3", "5"), "5", true], id("- Extra"), 2, [answers("Jumping")]), given([band("6", "9"), "10", true], id("- Extra"), 3, [answers("Jumping")]),
    ], { factors: [{ question: "Discipline", fact: "The kind" }, { question: "Horses", fact: "The number" }] })], "- Ticket income: £3.00 for each £1,000 of the ticket sales\n- Extra. Dressage: one adds 10%. Two add 20%. Jumping: 3 to 5 gives 5% off. 6 to 9 gives 10% off", undefined, set);
    expect(cellsOf(got)).toEqual([["Dressage, 3 or more", "refer"], ["Jumping, 10 or more", "not-built"]]);
    const [entry, ...others] = group(got);
    expect(others).toEqual([]);
    expect(entry![0]).toMatch(/with Dressage\. These cases refer to an underwriter\. Extra: .* with Jumping\. These cases get no loading\.$/);
    expect(entry![1]).toBe("Refer the first cases, and give no loading for the others");
  });

  it("knows that a wider band of another number covers the higher numbers", () => {
    const got = school((items, id) => [...items, givenItem("Extra", "loading", [
      given([band("1", "20"), "10"], id("- Extra"), 0, [band("1", "2")]), given([band("21", null), "20"], id("- Extra"), 1, [band("1", null)]), given([band("1", "20"), "15"], id("- Extra"), 2, [band("3", null)]),
    ], { factors: [{ question: "Horses", fact: "The number" }, { question: "Grass", fact: "The share" }] })], "- Ticket income: £3.00 for each £1,000 of the ticket sales\n- Extra. 1 to 2 with 1% to 20% adds 10%. 1 or more with 21% or more adds 20%. 3 or more with 1% to 20% adds 15%", undefined, set);
    expect(cellsOf(got)).toEqual([]);
  });
});

// One open limit, such as "before 1950", says that a higher number is another case. A band that stops says nothing about a higher number.
describe("A loading with one condition on a year, a period, or an amount", () => {
  const YEAR = "Year that the barn went up";
  const setOf = (text: string, controlType: string): QuestionSet => ({ ...schoolSet, questionPages: schoolSet.questionPages.map((page, index) => (index === 0 ? { ...page, questions: [...page.questions, { ...question("Fact", controlType), text }] } : page)) });
  const cells = (asked: string, source: string, bands: Band[], controlType = "Number") =>
    cellsOf(school((items, id: UnitId) => [...items, givenItem("Extra", "loading", bands.map((one, index) => given(one, id("- Extra"), index)), { factors: [{ question: "Fact", fact: "The fact" }] })], `- Ticket income: £3.00 for each £1,000 of the ticket sales\n- Extra. ${source}`, undefined, setOf(asked, controlType)));

  it.each<[string, string, Band[], string?]>([
    [YEAR, "A barn from before 1950 adds 10%", [[band(null, "1949"), "10"]]],
    ["Age of the groom", "Under 25 adds 10%", [[band(null, "24"), "10"]]],
    ["Ticket sales of last year", "Sales below £5,000 add 10%", [[band(null, "4999.99"), "10"]], "Money"],
  ])("asks nothing for one open limit: %s, %s", (asked, source, bands, type) => {
    expect(cells(asked, source, bands, type)).toEqual([]);
  });

  it.each<[string, string, Band[], string, string?]>([
    [YEAR, "A barn from 1950 to 1960 adds 10%", [[band("1950", "1960"), "10"]], "1961"],
    ["Years in business", "One year adds 10%", [[band("1"), "10"]], "2"],
    [YEAR, "A barn from 1950 and before 1960 adds 10%", [[band("1950", "1959"), "10"]], "1960"],
    ["Ticket sales of last year", "Sales up to £5,000 add 10%", [[band(null, "5000"), "10"]], "5000.01", "Money"],
    ["Total of the claims", "Claims of £3,000 to £9,000 add 20%", [[band("3000", "9000"), "20"]], "9000.01", "Money"],
    ["Total of the claims", "Claims under £9,000 add 20%", [[band(null, "8999.99"), "20"]], "9000", "Money"],
    ["The share of the grass", "10% to 30% adds 20%", [[band("10", "30"), "20"]], "30.01", "Percentage"],
  ])("refers above a band that stops: %s, %s", (asked, source, bands, from, type) => {
    expect(cells(asked, source, bands, type)).toEqual([[`${from} or more`, "refer"]]);
  });

  it.each<[string, string, Band[], string]>([
    [YEAR, "A barn from before 1950 adds 5%. 1950 to 1960 adds 10%", [[band(null, "1949"), "5"], [band("1950", "1960"), "10"]], "1961"],
    ["Claims in the last three years", "1 to 2 claims add 10%", [[band("1", "2"), "10"]], "3"],
    ["Shows in each year", "1 to 2 shows add 10%", [[band("1", "2"), "10"]], "3"],
    ["Claims in the last three years", "None, no change. One adds 10%. Two add 20%", [[band("0"), null], [band("1"), "10"], [band("2"), "20"]], "3"],
  ])("still refers for a scale or a count of losses: %s, %s", (asked, source, bands, from) => {
    expect(cells(asked, source, bands)).toEqual([[`${from} or more`, "refer"]]);
  });
});
