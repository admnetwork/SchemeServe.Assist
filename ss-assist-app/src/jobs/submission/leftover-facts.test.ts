// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { page, q, setOf, yesNo } from "../../../test/property-owners-set";
import { allQuestions } from "../../domain/ingest/all-questions";
import type { FactView, IssueFact } from "../../domain/ingest/review";
import { leftoverFacts } from "./leftover-facts";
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
    q("Inspected", "DatePicker", { text: "When was the thatched roof last inspected?" }),
  ]),
]);
const DEFAULTS = { Period: "12 months", Employers: "10000000", Excess: "0", Named: "0", Unnamed: "0", Flat: "0 - 25%", Build: "0", Fryer: "No", Inspected: "2026-12-31" };
const kept = defaultsKept(allQuestions(set, Object.entries(DEFAULTS).map(([questionName, value]) => ({ questionName, value, source: "default" as const })), new Map(), "FirstPremium"), [], new Map());

const fact = (label: string, value: string, excerpt: string) => ({ id: label, label, value, excerpt, quote: null, message: "", issueKey: "k" }) as IssueFact;
const gate = (label: string, excerpt: string) => ({ id: label, label, value: "Yes", excerpt, noAmountQuestion: true }) as unknown as FactView;
const found = (notMapped: IssueFact[], gates: FactView[] = [], notNeeded = false) =>
  leftoverFacts({ notMapped, pages: [{ pageId: "Risk", title: "Risk", facts: gates }] }, kept, () => notNeeded).map((item) => [item.quote, item.matches.map(({ row, value }) => `${row.name}: ${value}`)]);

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
    ["only a common word agrees", "Roof cover", "No", "Is any other cover required? No"],
  ])("shows nothing when %s", (_why, label, value, excerpt) => expect(found([fact(label, value, excerpt)])).toEqual([]));

  it("leaves out a fact that the person marked as not needed", () => {
    expect(found([fact("Indemnity period", "24", "Indemnity period (months) 24")], [], true)).toEqual([]);
  });
});
