import { describe, expect, it } from "vitest";
import { col, page, q, setOf, yesNo } from "../../../test/property-owners-set";
import { proposalOf, statusText } from "../../jobs/submission/decision-words";
import { checkMapping } from "./check-mapping";
import { NO_FULL_DATE, proposedDate } from "./derived";
import type { Disposition, Fact } from "./facts";
import { acceptDerived, resolveDecisions } from "./resolve";

// The date that code offers when the submission gives a part of the date only (Nic, 2026-12-31). Synthetic data only.
const reference = { date: "2026-12-31", source: "today" } as const;
const offer = (quote: string, value = "Yes") => {
  const result = proposedDate({ value, quote, reference });
  return result?.value ?? null;
};

describe("proposedDate", () => {
  it.each([
    ["Last inspected? | November 2021", "2021-11-01"],
    ["Last inspected: Sept 2020", "2020-09-01"],
    ["Last inspected: 11/2021", "2021-11-01"],
    ["Last inspected - November 2021", "2021-11-01"],
    ["Last inspected? | **November 2021** |", "2021-11-01"],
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
  ])("offers nothing for %s", (_why, quote, value) => expect(offer(quote, value)).toBeNull());

  it.each([
    ["a No in the last cell", "Inspected since November 2021? | No", "November 2021"],
    ["a denial of the month", "Not inspected since November 2021", "November 2021"],
    ["a limit", "Inspected before May 2022", "before May 2022"],
    ["a range", "Inspected between March and May 2022", "between March and May 2022"],
    ["a limit in bold", "Inspected before **May 2022**", "May 2022"],
    ["a range in bold", "Between March and **May 2022**", "May 2022"],
    ["the start of a range", "November 2021 to 2023", "November 2021"],
    ["a limit after the month", "November 2021 or earlier", "November 2021"],
    ["a range with a dash", "March - May 2022", "May 2022"],
    ["an amount after a month", "Rent from May 1200 per month", "May 1200"],
    ["a year of long ago", "Built May 1200", "May 1200"],
    ["a month after the reference date", "Due May 2027", "May 2027"],
    ["a full date beside the period", "Tested within the last 5 years: Yes, on 14/11/2021", "Yes"],
    ["a year beside the period", "Tested within the last 5 years: Yes, 2023", "Yes"],
    ["an early denial of the period", "Not been inspected or tested within the last 5 years | Yes", "Yes"],
  ])("offers nothing for %s", (_why, quote, value) => expect(offer(quote, value)).toBeNull());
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

  it("gives an accepted offer the source of the person, because code did not prove the day", () => {
    const [decision] = decide("Wiring tested in November 2021", "November 2021");
    expect(acceptDerived(new Map(), decision!)).toEqual({ ok: true, draft: new Map([["Tested", { value: "2021-11-01", source: "person" }]]) });
  });

  it("keeps the date of another fact, and leaves the part of a date as a fact with a question", () => {
    const part: Fact = { id: "f1", topic: "risk", label: "Report", value: "Yes", source: "submission", quote: "Wiring tested within the last 5 years: Yes" };
    const full: Fact = { id: "f2", topic: "risk", label: "Test date", value: "14/03/2021", source: "submission", quote: "Wiring test date: 14/03/2021" };
    const destination = { kind: "question", name: "Tested" } as const;
    const checked = checkMapping(
      { facts: [part, full], dispositions: [{ factId: "f1", state: "needs clarification", question: "When?", destination }, { factId: "f2", state: "mapped", destination, value: "2021-03-14", conversion: "The date in another form." }] },
      `${part.quote}\n${full.quote}`, set, "FirstPremium", { now: new Date("2026-12-31T12:00:00Z") },
    );
    expect(checked.answers).toMatchObject([{ name: "Tested", value: "2021-03-14" }]);
    expect(checked.issues).toMatchObject([{ kind: "unresolved", factId: "f1", blocking: true }]);
    expect(resolveDecisions(checked, set, "FirstPremium", { today: "2026-12-31" })).toEqual([]);
  });

  it("offers nothing when two facts ask for one date", () => {
    const facts: Fact[] = ["May 2020", "November 2021"].map((value, index) => ({ id: `f${index}`, topic: "risk", label: "Test", value, source: "submission", quote: `Tested ${value}` }));
    const dispositions: Disposition[] = facts.map(({ id }) => ({ factId: id, state: "needs clarification", question: "When?", destination: { kind: "question", name: "Tested" } }));
    const checked = checkMapping({ facts, dispositions }, "Tested May 2020\nTested November 2021", set, "FirstPremium", { now: new Date("2026-12-31T12:00:00Z") });
    expect(resolveDecisions(checked, set, "FirstPremium", { today: "2026-12-31" })).toMatchObject([{ kind: "derive", factIds: ["f0", "f1"], derived: null }]);
  });

  it("opens the decision with no offer when the submission proves no date, so the default does not stand unseen", () => {
    expect(decide("A wiring report is available: Yes", "Yes")).toMatchObject([{ kind: "derive", name: "Tested", closed: null, derived: null, message: NO_FULL_DATE }]);
  });

  it("says that Assist offers the date, and not that the model read a tick box", () => {
    const [decision] = decide("Wiring tested in November 2021", "November 2021");
    expect(statusText({ status: "derived-chose", kind: "derive", derived: decision!.derived })).toBe("The submission gives no full date. Assist offers one. Not accepted yet.");
    expect(proposalOf(decision!)).toMatchObject({ option: "2021-11-01", mark: "Offer" });
  });

  it("opens the decision for the first answer of a later row", () => {
    const rows = setOf([page("Risk", [q("Units", "MultiPage", { text: "Units", columns: [col("Tested", "DatePicker", { text: "Last tested" })] })])]);
    const quote = "Unit 2 tested November 2021";
    const checked = checkMapping(
      { facts: [{ id: "f1", topic: "risk", label: "Unit 2", value: "November 2021", source: "submission", quote }], dispositions: [{ factId: "f1", state: "needs clarification", question: "When?", destination: { kind: "cell", table: "Units", column: "Tested", row: 1 } }] },
      quote, rows, "FirstPremium", { now: new Date("2026-12-31T12:00:00Z") },
    );
    expect(resolveDecisions(checked, rows, "FirstPremium", { today: "2026-12-31" })).toMatchObject([{ kind: "derive", derived: { value: "2021-11-01" } }]);
  });
});

describe("an amount that does not answer a gate", () => {
  const setWith = (control: string, options = yesNo()) =>
    setOf([
      page("Contents", [
        q("AwayYN", control, { text: "Is cover required for jewellery away from the home?", options, defaultValue: "No" }),
        q("Total", "Money", { text: "Total jewellery sum insured" }),
      ]),
    ]);
  const read = (from: ReturnType<typeof setWith>, stated: string, amount: string) => {
    const quote = `Total sum insured for all jewellery | ${stated}`;
    const fact: Fact = { id: "f1", topic: "risk", label: "Jewellery", value: stated, source: "submission", quote };
    const dispositions: Disposition[] = [
      { factId: "f1", state: "mapped", destination: { kind: "question", name: "Total" }, value: amount, conversion: "The amount with no comma." },
      { factId: "f1", state: "needs clarification", question: "Is cover away from the home required?", destination: { kind: "question", name: "AwayYN" } },
    ];
    return checkMapping({ facts: [fact], dispositions }, quote, from, "FirstPremium", { now: new Date("2026-12-31T12:00:00Z"), defaults: { AwayYN: "No", Total: "0" } });
  };

  it.each([
    ["Radio", yesNo()],
    ["YesNo", yesNo()],
    ["YesNoDropDown", yesNo()],
    ["YesNo", []],
  ])("sends the amount, and asks the person for a %s gate with a default", (control, options) => {
    const from = setWith(control, options);
    const checked = read(from, "4,000", "4000");
    expect(checked.answers).toMatchObject([{ name: "Total", value: "4000" }]);
    expect(checked.issues.map(({ kind }) => kind)).toEqual(["misfit"]);
    const [decision, ...more] = resolveDecisions(checked, from, "FirstPremium", { today: "2026-12-31" });
    expect(more).toEqual([]);
    expect(decision).toMatchObject({ kind: "misfit", name: "AwayYN", closed: null, control: { kind: "options", options: ["Yes", "No"] } });
  });

  it("keeps the issue of a fact with two amounts", () => {
    expect(read(setWith("Radio"), "40,000 of which watches 12,000", "40000").issues.map(({ kind }) => kind)).toContain("many-dispositions");
  });
});
