import { describe, expect, it } from "vitest";
import { col, page, q, setOf } from "../../../test/property-owners-set";
import { checkMapping } from "./check-mapping";
import { misreadValue } from "./conversions";
import type { Fact } from "./facts";
import { resolveDecisions } from "./resolve";

// A live run of 2026-12-31 quoted a sum insured of seven digits and gave a value of six. The answer was equal to the fact
// value, so no check read the quote, and the wrong amount went to the body as a fact. Synthetic data only.

const LINES = ["Rebuild cost | 3400000", "Cover starts: 1 Dec 2026", "Staff: 12 employees"];

type Given = { name: string; quote: string; value: string; conversion?: string; answer?: string };

function runAll(controls: [string, string][], given: Given[], cover = false) {
  const set = setOf([page("Page1", controls.map(([name, type]) => q(name, type)))]);
  const ids = new Map<string, string>();
  const facts: Fact[] = [];
  const dispositions = given.map(({ name, quote, value, conversion, answer }) => {
    const key = `${quote} ${value}`;
    const factId = ids.get(key) ?? `f${ids.size + 1}`;
    if (!ids.has(key)) facts.push({ id: factId, topic: "risk", label: "Fact", value, source: "submission", quote });
    ids.set(key, factId);
    const destination = cover ? { kind: "cover" as const, field: "inceptionDate" as const } : { kind: "question" as const, name };
    return { factId, state: "mapped" as const, destination, value: answer ?? value, ...(conversion === undefined ? {} : { conversion }) };
  });
  const checked = checkMapping({ facts, dispositions } as Parameters<typeof checkMapping>[0], [...new Set(given.map((item) => item.quote))].join("\n"), set, "FirstPremium", { now: new Date("2026-11-27T10:00:00Z") });
  return { checked, decisions: resolveDecisions(checked, set, "FirstPremium") };
}

function run(name: string, type: string, quote: string, value: string, more: Partial<Given> = {}) {
  const { checked, decisions } = runAll([[name, type]], [{ name, quote, value, ...more }]);
  return { checked, decision: decisions.find((item) => item.name === name) };
}

describe("a number or a date that the quote does not state", () => {
  it("does not send a sum insured with a lost digit, and offers the amount of the submission", () => {
    const { checked, decision } = run("Rebuild", "Money", "Rebuild cost | 3400000", "340000");
    expect(checked.answers).toEqual([]);
    expect(decision?.derived).toMatchObject({ value: "3400000", preselected: true });
    // The accept of all values that code worked out skips a value with by "model".
    expect(decision?.derived?.by).toBe("model");
    expect(decision?.closed ?? null).toBeNull();
    expect(decision?.message).toBe("The submission says 3400000, but the model read 340000. Accept the value of the submission, or enter another.");
  });

  it("offers the amount of the submission also when the model gave a conversion", () => {
    const { decision } = run("Rebuild", "Money", "Rebuild cost | 3400000", "£340,000", { answer: "340000", conversion: "Without the comma." });
    expect(decision?.derived?.value).toBe("3400000");
  });

  it("keeps a conversion of the model that is no slip", () => {
    const { decision } = run("Turnover", "Money", "Turnover (£000) 1,200", "1,200", { answer: "1200000", conversion: "The submission gives thousands." });
    expect(decision?.derived).toMatchObject({ value: "1200000", note: "The model's conversion: The submission gives thousands." });
  });

  it("gives a decision for the only cell of a table row", () => {
    const set = setOf([page("Page1", [q("MP", "MultiPage", { columns: [col("BuildingSI", "Money")] })])]);
    const quote = "Rebuild cost | 3400000";
    const fact: Fact = { id: "f", topic: "risk", label: "Fact", value: "340000", source: "submission", quote };
    const checked = checkMapping({ facts: [fact], dispositions: [{ factId: "f", state: "mapped", destination: { kind: "cell", table: "MP", column: "BuildingSI", row: 0 }, value: "340000" }] }, quote, set, "FirstPremium", { now: new Date("2026-11-27T10:00:00Z") });
    expect(checked.answers).toEqual([]);
    expect(resolveDecisions(checked, set, "FirstPremium").find((item) => item.name.includes("BuildingSI"))?.derived).toMatchObject({ value: "3400000" });
  });

  it("keeps the model's value, and says so, when no number of the quote looks like it", () => {
    const { checked, decision } = run("Stock", "Money", "Stock 20,000 and fittings 30,000", "50000");
    expect(checked.answers).toEqual([]);
    expect(decision?.derived).toMatchObject({ value: "50000", by: "model" });
    expect(decision?.message).toContain("code did not find it in the quote");
  });

  it("does not send a date that differs from the date of the quote", () => {
    const { checked, decision } = run("Start", "DatePicker", "Cover starts: 1 Dec 2026", "2026-12-11");
    expect(checked.answers).toEqual([]);
    expect(decision?.derived?.value).toBe("2026-12-01");
  });

  it("does not send a cover date that differs from the date of the quote", () => {
    const { checked } = runAll([["Staff", "Number"]], [{ name: "", quote: "Cover starts: 1 Dec 2026", value: "2026-12-11" }], true);
    expect(checked.cover).toEqual({});
    expect(checked.issues).toMatchObject([{ kind: "unproven-conversion", value: "2026-12-01", cover: "inceptionDate", misread: { value: "2026-12-11", offered: true } }]);
    expect(runAll([["Staff", "Number"]], [{ name: "", quote: "Cover starts: 1 Dec 2026", value: "2026-12-01" }], true).checked.cover).toMatchObject({ inceptionDate: { value: "2026-12-01" } });
  });

  it("does not send a start of the cover that is one year late", () => {
    for (const quote of ["Renewal date: 1 December 2026", "Renewal 1 December 2026, 12 months"])
      for (const value of ["2027-12-01", "2027-11-30"]) expect(runAll([["Staff", "Number"]], [{ name: "", quote, value }], true).checked.cover).toEqual({});
    expect(run("Start", "DatePicker", "Renewal date: 1 December 2026", "2027-12-01").checked.answers).toEqual([]);
  });

  it("shows no conflict when another fact gives the amount of the submission", () => {
    const { checked, decisions } = runAll([["Rebuild", "Money"]], [{ name: "Rebuild", quote: "Rebuild cost | 3400000", value: "340000" }, { name: "Rebuild", quote: "Buildings: £3,400,000", value: "3400000" }]);
    expect(decisions).toEqual([]);
    expect(checked.answers.every((answer) => answer.value === "3400000")).toBe(true);
  });

  it("shows a conflict when another fact gives another amount", () => {
    const { decisions } = runAll([["Rebuild", "Money"]], [{ name: "Rebuild", quote: "Rebuild cost | 3400000", value: "340000" }, { name: "Rebuild", quote: "Buildings: £900,000", value: "900000" }]);
    expect(decisions).toMatchObject([{ kind: "conflict" }]);
  });

  it("does not offer one value and send another when the fact has two answers", () => {
    const { checked } = runAll([["Rebuild", "Money"], ["Limit", "Money"]], [{ name: "Rebuild", quote: "Rebuild cost | 3400000", value: "340000" }, { name: "Limit", quote: "Rebuild cost | 3400000", value: "340000" }]);
    const picks = checked.issues.flatMap((issue) => (issue.kind === "many-dispositions" ? (issue.picks ?? []) : []));
    expect(picks).toHaveLength(2);
    for (const pick of picks) expect(pick).toMatchObject({ state: "choose", issue: expect.stringContaining("The submission says 3400000") });
  });

  it("sends the right values with no decision", () => {
    expect(run("Rebuild", "Money", "Rebuild cost | 3400000", "3400000").checked.answers).toMatchObject([{ value: "3400000" }]);
    expect(run("Start", "DatePicker", "Cover starts: 1 Dec 2026", "2026-12-01").checked.answers).toMatchObject([{ value: "2026-12-01" }]);
    expect(run("Staff", "Number", "Staff: 12 employees", "12").checked.answers).toMatchObject([{ value: "12" }]);
  });
});

describe("misreadValue", () => {
  it.each([
    ["£1,200,000", "1200000"],
    ["£1.2 million", "1200000"],
    ["£1.2m", "1200000"],
    ["£1.2mil", "1200000"],
    ["£2bn", "2000000000"],
    ["Turnover 1.200.000", "1200000"],
    ["Stock 40 000", "40000"],
    ["Unit 5 100 000", "100000"],
    ["03/02/2024,410.50,Leak", "410.50"],
    ["Trading for 3yrs", "3"],
    ["Claims free 5 years", "0"],
    ["Two flats and three shops, 14 High Street", "5"],
    ["Staff: fifteen, 2 sites", "15"],
    ["Trading since 2010", "16"],
    ["Paid £309.50", "309.5"],
    ["3 x £5000", "15000"],
    ["4 flats at £250,000 each", "1000000"],
    ["Trading for 120 months", "10"],
  ])("accepts %s as %s", (quote, value) => expect(misreadValue("number", [quote], value)).toBeNull());

  it.each([
    ["Rebuild cost | 3400000", "340000", "3400000"],
    ["Rebuild cost £3,400,000", "34000000", "3400000"],
    ["Rebuild cost £3,400,000 at 12 High Street", "4300000", "3400000"],
    ["Paid £309.50", "30950", "309.5"],
    ["Limit £10m", "10", "10000000"],
    ["Stock 20,000 and fittings 30,000", "50000", null],
  ])("refuses %s as %s", (quote, value, stated) => expect(misreadValue("number", [quote], value)).toEqual({ stated }));

  it("reads a start on the day after the old cover ends, and says nothing about a date that code cannot read", () => {
    expect(misreadValue("date", ["Current policy expires 30/11/2026"], "2026-12-01")).toBeNull();
    expect(misreadValue("date", ["Renewal 1 December 2026, 12 months"], "2027-12-01")).toBeNull();
    expect(misreadValue("date", ["Renewal 1 December 2026, 12 months"], "2027-11-30")).toBeNull();
    expect(misreadValue("date", ["Start date: 01/12/26"], "2026-12-01")).toBeNull();
    expect(misreadValue("date", ["Start date: 03/04/2026"], "2026-03-04")).toEqual({ stated: "2026-04-03" });
  });
});
