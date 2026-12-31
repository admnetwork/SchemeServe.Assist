import { describe, expect, it } from "vitest";
import { page, q, setOf } from "../../../test/property-owners-set";
import { checkMapping } from "./check-mapping";
import { misreadValue } from "./conversions";
import type { Fact } from "./facts";
import { resolveDecisions } from "./resolve";

// A live run of 2026-12-31 quoted a sum insured of seven digits and gave a value of six. The answer was equal to the fact
// value, so no check read the quote, and the wrong amount went to the body as a fact. Synthetic data only.

const LINES = ["Rebuild cost | 3400000", "Cover starts: 1 Dec 2026", "Staff: 12 employees"];

function run(name: string, type: string, quote: string, value: string) {
  const set = setOf([page("Page1", [q(name, type)])]);
  const fact: Fact = { id: "f", topic: "risk", label: "Fact", value, source: "submission", quote };
  const disposition = { factId: "f", state: "mapped" as const, destination: { kind: "question" as const, name }, value };
  const checked = checkMapping({ facts: [fact], dispositions: [disposition] }, LINES.join("\n"), set, "FirstPremium", { now: new Date("2026-11-27T10:00:00Z") });
  return { checked, decision: resolveDecisions(checked, set, "FirstPremium").find((item) => item.name === name) };
}

describe("a number or a date that the quote does not state", () => {
  it("does not send a sum insured with a lost digit, and offers the amount of the submission", () => {
    const { checked, decision } = run("Rebuild", "Money", LINES[0]!, "340000");
    expect(checked.answers).toEqual([]);
    expect(decision).toMatchObject({ derived: { value: "3400000", preselected: true, by: "model" } });
    expect(decision?.derived?.note).toBe("The submission says 3400000, but the model read 340000. Check the submission.");
  });

  it("does not send a date that differs from the date of the quote", () => {
    const { checked, decision } = run("Start", "DatePicker", LINES[1]!, "2026-12-11");
    expect(checked.answers).toEqual([]);
    expect(decision?.derived?.value).toBe("2026-12-01");
  });

  it("sends the right values with no decision", () => {
    expect(run("Rebuild", "Money", LINES[0]!, "3400000").checked.answers).toMatchObject([{ value: "3400000" }]);
    expect(run("Start", "DatePicker", LINES[1]!, "2026-12-01").checked.answers).toMatchObject([{ value: "2026-12-01" }]);
    expect(run("Staff", "Number", LINES[2]!, "12").checked.answers).toMatchObject([{ value: "12" }]);
  });
});

describe("misreadValue", () => {
  it.each([
    ["£1,200,000", "1200000"],
    ["£1.2 million", "1200000"],
    ["£1.2m", "1200000"],
    ["Stock 40 000", "40000"],
    ["Trading for 3yrs", "3"],
    ["No claims in the last 5 years", "0"],
    ["Two premises, at 14 High Street", "2"],
    ["Staff: twelve", "12"],
    ["Paid £309.50", "309.5"],
  ])("accepts %s as %s", (quote, value) => expect(misreadValue("number", [quote], value)).toBeNull());

  it.each([
    ["Rebuild cost | 3400000", "340000", "3400000"],
    ["Rebuild cost £3,400,000", "34000000", "3400000"],
    ["Paid £309.50", "30950", "309.5"],
    ["Stock 20,000 and fittings 30,000", "50000", null],
  ])("refuses %s as %s", (quote, value, stated) => expect(misreadValue("number", [quote], value)).toEqual({ stated }));

  it("says nothing about a date that code cannot read", () => expect(misreadValue("date", ["Start date: 01/12/26"], "2026-12-01")).toBeNull());
});
