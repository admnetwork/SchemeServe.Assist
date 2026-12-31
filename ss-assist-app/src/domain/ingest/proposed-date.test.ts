import { describe, expect, it } from "vitest";
import { page, q, setOf } from "../../../test/property-owners-set";
import { checkMapping } from "./check-mapping";
import { proposedDate } from "./derived";
import type { Disposition, Fact } from "./facts";
import { resolveDecisions } from "./resolve";

// The date that code offers when the submission gives a part of the date only (Nic, 2026-12-31). Synthetic data only.
const reference = { date: "2026-12-31", source: "today" } as const;
const offer = (quote: string, value = "Yes") => {
  const result = proposedDate({ value, quote, reference });
  return result.ok ? result.value : result.reason;
};

describe("proposedDate", () => {
  it.each([
    ["Last inspected? | November 2021", "2021-11-01"],
    ["Last inspected: Sept 2020", "2020-09-01"],
    ["Last inspected: 11/2021", "2021-11-01"],
  ])("offers the first day of the month for %s", (quote, wanted) => expect(offer(quote, "November 2021")).toBe(wanted));

  it("offers the middle of a time that a Yes names", () => {
    expect(offer("Is there a report? (carried out within the last 5 years) | Yes")).toBe("2024-06-30");
    expect(offer("Is there a report, with no outstanding work? (carried out within the last 5 years) | Yes")).toBe("2024-06-30");
    expect(offer("Tested in the past 2 years: Yes")).toBe("2025-12-31");
    expect(proposedDate({ value: "Yes", quote: "Tested within the last 5 years: Yes", reference })).toMatchObject({ note: expect.stringContaining("counted back from 2026-12-31") });
  });

  it.each([
    ["a No", "Tested within the last 5 years: No", "No"],
    ["a denial", "Not tested in the last 5 years, yes", "Yes"],
    ["a full date", "Inspected on 14 November 2021", "14 November 2021"],
    ["a full date in digits", "Inspected 14/11/2021", "14/11/2021"],
    ["two months", "Inspected November 2021 and May 2022", "November 2021"],
    ["two periods", "Tested within the last 5 years, or in the last 10 years: Yes", "Yes"],
    ["no date", "A report is available: Yes", "Yes"],
    ["a word that is not a month", "Built 2021", "2021"],
  ])("offers nothing for %s", (_why, quote, value) => expect(offer(quote, value)).toBe("value-unparsed"));

  it("offers no month after the reference date", () => expect(offer("Due May 2027", "May 2027")).toBe("after-reference"));
});

describe("a question of the model about a date question", () => {
  const set = setOf([page("Risk", [q("Tested", "DatePicker", { text: "When was the wiring last tested?" })])]);
  const decide = (quote: string, value: string) => {
    const fact: Fact = { id: "f1", topic: "risk", label: "Wiring", value, source: "submission", quote };
    const ask: Disposition = { factId: "f1", state: "needs clarification", question: "When?", destination: { kind: "question", name: "Tested" } };
    const checked = checkMapping({ facts: [fact], dispositions: [ask] }, quote, set, "FirstPremium", { now: new Date("2026-12-31T12:00:00Z"), defaults: { Tested: "2026-12-31" } });
    return resolveDecisions(checked, set, "FirstPremium", { today: "2026-12-31" });
  };

  it("opens a decision that offers the date, and waits for the person", () => {
    const [decision, ...more] = decide("Wiring tested within the last 5 years: Yes", "Yes");
    expect(more).toEqual([]);
    expect(decision).toMatchObject({ kind: "derive", name: "Tested", closed: null, control: { kind: "date" }, derived: { value: "2024-06-30", by: "model" } });
  });

  it("opens the decision with no offer when the submission proves no date, so the default does not stand unseen", () => {
    expect(decide("A wiring report is available: Yes", "Yes")).toMatchObject([{ kind: "derive", name: "Tested", closed: null, derived: null }]);
  });
});
