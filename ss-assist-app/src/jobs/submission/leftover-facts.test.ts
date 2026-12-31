// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { page, q, setOf, yesNo } from "../../../test/property-owners-set";
import { allQuestions } from "../../domain/ingest/all-questions";
import type { FactView, IssueFact } from "../../domain/ingest/review";
import { leftoverCount, leftoverFacts } from "./leftover-facts";
import { defaultsKept } from "./question-list";

// Facts that no question got, beside a kept default that looks like their match. Synthetic data only.

const options = (...values: string[]) => values.map((value) => ({ key: value, value }));
const set = setOf([
  page("Risk", [
    q("Period", "DropDown", { text: "Business Interruption Indemnity Period", options: options("12 months", "24 months") }),
    q("Employers", "Money", { text: "Employers Liability" }),
    q("Excess", "Money", { text: "Excess of Loss Liability Limit of Indemnity" }),
    q("Named", "Money", { text: "Specified Jewellery and watches" }),
    q("Unnamed", "Money", { text: "Unspecified Jewellery and watches" }),
    q("Flat", "DropDown", { text: "What percentage of flat roof does the property have?", options: options("0 - 25%", "26 - 50%") }),
    q("Build", "Money", { text: "Buildings" }),
    q("Fryer", "Radio", { text: "Is deep fat frying done?", options: yesNo() }),
    q("Abroad", "Percentage", { text: "What percentage of turnover is from work abroad?" }),
    q("Works", "Radio", { text: "Is the building undergoing construction work or renovation?", options: yesNo() }),
    q("Station", "Radio", { text: "Is the fire alarm connected to a monitoring station?", options: yesNo() }),
    q("Alarm", "Radio", { text: "<p>Are the premises protected by a <b>Fire&nbsp;Alarm</b>?</p>", options: yesNo() }),
    q("Inspected", "DatePicker", { text: "When was the thatched roof last inspected?" }),
  ]),
]);
const DEFAULTS = { Period: "12 months", Employers: "10000000", Excess: "0", Named: "0", Unnamed: "0", Flat: "0 - 25%", Build: "0", Fryer: "No", Abroad: "0", Works: "No", Station: "No", Alarm: "No", Inspected: "2026-12-31" };
// Questions with a length of time in the text.
const timeSet = setOf([page("Risk", [
    q("Rent", "Money", { text: "Loss of rent sum insured for the indemnity period" }),
    q("Empty", "Number", { text: "Number of days unoccupied" }),
    q("Hire", "Number", { text: "Plant hire period (months)" }),
])]);
const TIME_DEFAULTS = { Rent: "0", Empty: "0", Hire: "12" };

type Answers = Record<string, string>;
const questionsOf = (person: Answers = {}, from = set, defaults: Answers = DEFAULTS) =>
  allQuestions(
    from,
    Object.entries({ ...defaults, ...person }).map(([questionName, value]) => ({ questionName, value, source: questionName in person ? ("person" as const) : ("default" as const) })),
    new Map(Object.entries(person).map(([name, value]) => [name, { value, source: "person" as const }])),
    "FirstPremium",
  );

const fact = (label: string, value: string, excerpt: string) => ({ id: label, label, value, excerpt, quote: null, message: "", issueKey: "k" }) as IssueFact;
const gate = (label: string, excerpt: string) => ({ id: label, label, value: "Yes", excerpt, noAmountQuestion: true }) as unknown as FactView;
const factsOf = (notMapped: IssueFact[], gates: FactView[] = [], { notNeeded = false, person = {} as Answers, unplaced = [] as IssueFact[], time = false } = {}) => {
  const questions = time ? questionsOf(person, timeSet, TIME_DEFAULTS) : questionsOf(person);
  return leftoverFacts({ notMapped, unplaced, pages: [{ pageId: "Risk", title: "Risk", facts: gates }] }, questions, defaultsKept(questions, [], new Map()), () => notNeeded);
};
const found = (...given: Parameters<typeof factsOf>) => factsOf(...given).map((item) => [item.quote, item.matches.map(({ row, value }) => `${row.name}: ${value}`)]);

describe("the facts that no question got", () => {
  it("shows a fact beside the question that kept another value", () => {
    expect(found([fact("Indemnity period", "24", "Indemnity period (months)     24")])).toEqual([["Indemnity period (months) 24", ["Period: 12 months"]]]);
    expect(found([fact("Deep fat frying", "Yes", "Deep fat frying: Yes")])).toEqual([["Deep fat frying: Yes", ["Fryer: No"]]]);
  });

  it("shows the amount that a Yes left behind, beside each question that can take it", () => {
    expect(found([], [gate("Jewellery sum insured", "Total sum insured for all Jewellery | **10000**")])).toEqual([["Total sum insured for all Jewellery 10000", ["Named: 0", "Unnamed: 0"]]]);
  });

  it.each([
    ["the default holds the value", "Employers liability limit", "10,000,000", "Employers Liability Indemnity limit (£) 10,000,000"],
    ["the option holds the value", "Indemnity period", "12", "Indemnity period (months) 12"],
    ["a Yes or No does not fit a date", "Roof replaced", "No", "Has the thatched roof been replaced in the last 10 years? No"],
    ["a number does not fit a range", "Flat roof", "60%", "Percentage of flat roof 60%"],
    ["one word of three agrees", "Building wall percentage", "100", "Building wall material 100"],
    ["an amount does not fit a percentage", "Turnover", "1,000,000", "Turnover 1,000,000"],
    ["a Yes shares few words of the question", "Standard construction", "Yes", "Is the building of standard construction? Yes"],
    ["only a common word agrees", "Roof cover", "No", "Is any other cover required? No"],
  ])("shows nothing when %s", (_why, label, value, excerpt) => expect(found([fact(label, value, excerpt)])).toEqual([]));

  it("leaves out a fact that the person marked as not needed", () => {
    expect(found([fact("Indemnity period", "24", "Indemnity period (months) 24")], [], { notNeeded: true })).toEqual([]);
  });

  it.each(["24 months", "24"])("reads %s", (value) => expect(found([fact("Indemnity period", value, `Indemnity period ${value}`)])).toHaveLength(1));

  it("reads a short amount, and an amount before a comma", () => {
    expect(found([fact("Buildings", "£2m", "Buildings £2m")])).toEqual([["Buildings £2m", ["Build: 0"]]]);
    expect(found([], [gate("Jewellery", "Jewellery £2 million")])).toHaveLength(1);
    expect(found([], [gate("Jewellery", "Jewellery 10,000, to be included")])).toEqual([["Jewellery 10,000, to be included", ["Named: 0", "Unnamed: 0"]]]);
  });

  it("reads a sum for a period, a count of days, and years for a question in months", () => {
    expect(found([fact("Loss of rent", "50,000", "Loss of rent sum insured 50,000")], [], { time: true })).toEqual([["Loss of rent sum insured 50,000", ["Rent: 0"]]]);
    expect(found([fact("Days unoccupied", "180", "Days unoccupied 180")], [], { time: true })).toEqual([["Days unoccupied 180", ["Empty: 0"]]]);
    expect(found([fact("Plant hire", "2 years", "Plant hire 2 years")], [], { time: true })).toEqual([["Plant hire 2 years", ["Hire: 12"]]]);
    expect(found([fact("Plant hire", "1 year", "Plant hire 1 year")], [], { time: true })).toEqual([]);
    expect(found([fact("Plant hire", "£5,000,000", "Plant hire £5,000,000")], [], { time: true })).toEqual([]);
  });

  it("shows only the closest question for a Yes, with HTML in its text", () => {
    expect(found([fact("Fire alarm", "Yes", "Is there a fire alarm? Yes")])).toEqual([["Is there a fire alarm? Yes", ["Alarm: No"]]]);
  });

  it("goes when the person answers one of the questions, and leaves no hint on the other", () => {
    const jewellery = [gate("Jewellery sum insured", "Total sum insured for all Jewellery 10000")];
    expect(found([], jewellery, { person: { Named: "10000" } })).toEqual([]);
    expect(found([], jewellery, { person: { Named: "4000" } })).toEqual([]);
  });

  it("uses a fact of a failed unit, and counts each question once", () => {
    const period = (id: string) => fact(id, "24", "Indemnity period (months) 24");
    const both = factsOf([period("Indemnity period")], [], { unplaced: [period("Period of indemnity")] });
    expect(both).toHaveLength(2);
    expect(leftoverCount(both)).toBe(1);
  });
});
