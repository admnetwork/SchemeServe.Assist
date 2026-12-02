import { describe, expect, it } from "vitest";
import { page, q, setOf } from "../../../test/property-owners-set";
import { checkMapping, type CheckOptions } from "./check-mapping";
import type { Destination, Disposition, Fact } from "./facts";
import { acceptDerived, resolveDecisions } from "./resolve";
import { buildReview, issueText } from "./review";

// Task 9ai (Nic, 2026-12-02): the value of the model that failed a form check shows in the review. A Required or Invalid
// decision names the fact with an issue on its question. When code proves a value of the fact that passes the number or
// date check of a whole question, the question gets a Conversion decision with that value preselected. Nothing goes to
// the body before the person accepts it. Synthetic data only.

const SUBMISSION = `Year property built 1600
Start date: 01/02/2027
Contents: £40,000
Address: 1 Sample Road, AB1 2CD
Floors: about four
Proposer: Acme Ltd`;

const NOW = new Date("2026-11-27T10:00:00Z");

function testSet() {
  return setOf([
    page("Page1", [
      q("YearBuilt", "Number", { required: true, text: "Year property built" }),
      q("Start_Date", "DatePicker"),
      q("Contents_SI", "Money"),
      q("Client_Address", "Client.Address"),
      q("Floors", "Number"),
      q("Company", "Client.CompanyName"),
    ]),
  ]);
}

function fact(id: string, value: string, quote: string, label = `Fact ${id}`): Fact {
  return { id, topic: "risk", label, value, source: "submission", quote };
}

function mapped(f: Fact, destination: Destination, value: string, conversion?: string): Disposition {
  return conversion === undefined ? { factId: f.id, state: "mapped", destination, value } : { factId: f.id, state: "mapped", destination, value, conversion };
}

function question(name: string): Destination {
  return { kind: "question", name };
}

function check(facts: Fact[], dispositions: Disposition[], options: CheckOptions = {}) {
  return checkMapping({ facts, dispositions }, SUBMISSION, testSet(), "FirstPremium", { now: NOW, ...options });
}

const year = fact("f1", "1600", "Year property built 1600", "Year built");

describe("Task 9ai, goal 1: the value that failed a form check", () => {
  it("keeps the model's value on a number issue", () => {
    const floors = fact("f5", "about four", "Floors: about four");
    const result = check([floors], [mapped(floors, question("Floors"), "four", "Words.")]);
    expect(result.issues.filter((issue) => issue.factId !== null)).toEqual([expect.objectContaining({ kind: "bad-form", form: "number", name: "Floors", value: "four", message: "The question needs a plain number." })]);
    expect(result.answers).toEqual([]);
  });

  it("keeps the model's value on a postcode part, and the path stays the same", () => {
    const road = fact("f4", "Sample Road", "1 Sample Road, AB1 2CD");
    const result = check([road], [mapped(road, { kind: "part", name: "Client_Address", part: "Postcode" }, "Sample Road")]);
    expect(result.issues.filter((issue) => issue.factId !== null)).toEqual([expect.objectContaining({ kind: "bad-form", form: "postcode", name: "Client_Address_Postcode", value: "Sample Road" })]);
    expect(resolveDecisions(result, testSet(), "FirstPremium").map((decision) => decision.kind)).toEqual(["required"]);
  });

  it("shows the value before the issue text of the fact row and the copy", () => {
    const floors = fact("f5", "about four", "Floors: about four");
    const checked = check([floors], [mapped(floors, question("Floors"), "four", "Words.")]);
    const review = buildReview({ checked, set: testSet(), quoteType: "FirstPremium", submission: SUBMISSION, decisions: resolveDecisions(checked, testSet(), "FirstPremium") });
    expect(review.withIssue).toEqual([expect.objectContaining({ id: "f5", failedValue: "four", message: "The question needs a plain number." })]);
    expect(issueText(review.withIssue[0]!)).toBe("Value from the model: four. The question needs a plain number.");
  });

  it("shows the model's value of a join that code cannot prove", () => {
    const proposer = fact("f7", "Acme Ltd", "Proposer: Acme Ltd");
    const checked = check([proposer], [mapped(proposer, question("Company"), "Acme Ltd t/as Acme Shop", "Joined.")], { answers: { YearBuilt: "1600" } });
    expect(checked.issues).toEqual([expect.objectContaining({ kind: "join-value", factId: "f7", value: "Acme Ltd t/as Acme Shop" })]);
    const review = buildReview({ checked, set: testSet(), quoteType: "FirstPremium", submission: SUBMISSION, decisions: [] });
    expect(issueText(review.withIssue[0]!)).toBe("Value from the model: Acme Ltd t/as Acme Shop. The value joins two names with t/a or trading as. Code cannot prove the join from the facts.");
  });

  it("shows only the issue text for an issue with no failed value", () => {
    const floors = fact("f5", "about four", "Floors: about four");
    const checked = check([floors], [mapped(floors, question("Floors"), "five")]);
    const review = buildReview({ checked, set: testSet(), quoteType: "FirstPremium", submission: SUBMISSION, decisions: [] });
    expect(review.withIssue[0]).not.toHaveProperty("failedValue");
    expect(issueText(review.withIssue[0]!)).toBe(review.withIssue[0]!.message);
  });
});

describe("Task 9ai, goal 2: a Required or Invalid decision with a fact that has an issue", () => {
  it("names the fact with an issue on the question of a Required decision", () => {
    const other = fact("f6", "1700", "Year property built 1600", "Year built");
    const checked = check([other], [mapped(other, question("YearBuilt"), "17th century", "The century.")]);
    expect(checked.issues).toEqual(expect.arrayContaining([expect.objectContaining({ kind: "bad-form", value: "17th century" })]));
    const decisions = resolveDecisions(checked, testSet(), "FirstPremium");
    expect(decisions.map((decision) => decision.kind)).toEqual(["required"]);
    expect(decisions[0]!.issueFacts).toEqual(["f6"]);
  });

  it("names the fact with an issue on the question of an Invalid decision", () => {
    const floors = fact("f5", "about four", "Floors: about four");
    const checked = check([floors], [mapped(floors, question("Floors"), "four", "Words.")], { answers: { YearBuilt: "1600" } });
    const decisions = resolveDecisions(checked, testSet(), "FirstPremium", { dryRun: { status: "Invalid", questions: [{ name: "Floors", message: "Not valid." }], pages: [] } });
    expect(decisions.map((decision) => decision.kind)).toEqual(["invalid"]);
    expect(decisions[0]!.issueFacts).toEqual(["f5"]);
  });

  it("names no fact when no fact of the question has an issue", () => {
    const decisions = resolveDecisions(check([], []), testSet(), "FirstPremium");
    expect(decisions.map((decision) => decision.kind)).toEqual(["required"]);
    expect(decisions[0]!.issueFacts).toBeUndefined();
  });
});

describe("Task 9ai, goal 3: code offers the value of the fact", () => {
  it("offers the fact value of a year when the model's value is not a plain number", () => {
    const checked = check([year], [mapped(year, question("YearBuilt"), "1600s", "The century.")]);
    expect(checked.answers).toEqual([]);
    expect(checked.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: "unproven-conversion", factId: "f1", name: "YearBuilt", value: "1600", formFailed: expect.objectContaining({ value: "1600s", form: "number" }) }),
      ]),
    );
    expect(checked.issues.some((issue) => issue.kind === "bad-form")).toBe(false);
  });

  it("gives a Conversion decision with the value preselected and the note, and sends nothing before the accept", () => {
    const checked = check([year], [mapped(year, question("YearBuilt"), "1600s", "The century.")]);
    for (const derivedNeedsAccept of [true, false]) {
      const decisions = resolveDecisions(checked, testSet(), "FirstPremium", { derivedNeedsAccept });
      expect(decisions.map((decision) => decision.kind)).toEqual(["conversion"]);
      const [decision] = decisions as [(typeof decisions)[number]];
      expect(decision.closed).toBeNull();
      expect(decision.message).toBe("The value of the model does not have the form that the question needs. Accept the value of the fact, or enter another.");
      expect(decision.derived).toEqual({ value: "1600", computed: null, note: "The model's value 1600s is not a plain number. Code offers the value of the fact.", preselected: true });
    }
    const decision = resolveDecisions(checked, testSet(), "FirstPremium")[0]!;
    const accepted = acceptDerived(new Map(), decision);
    expect(accepted).toEqual({ ok: true, draft: new Map([["YearBuilt", { value: "1600", source: "derived" }]]) });
  });

  it("offers a date that code reads from the fact", () => {
    const start = fact("f2", "01/02/2027", "Start date: 01/02/2027");
    const checked = check([start], [mapped(start, question("Start_Date"), "1 Feb 2027", "Day first.")], { answers: { YearBuilt: "1600" } });
    expect(checked.answers).toEqual([]);
    const decision = resolveDecisions(checked, testSet(), "FirstPremium")[0]!;
    expect(decision.kind).toBe("conversion");
    expect(decision.derived).toEqual({
      value: "2027-02-01",
      computed: null,
      note: "The model's value 1 Feb 2027 is not a date as yyyy-MM-dd. Code offers the value of the fact. Code read the date 01/02/2027 as 2027-02-01.",
      preselected: true,
    });
  });

  it("offers an amount that code reads from the fact", () => {
    const contents = fact("f3", "£40,000", "Contents: £40,000");
    const checked = check([contents], [mapped(contents, question("Contents_SI"), "40,000", "Sign removed.")], { answers: { YearBuilt: "1600" } });
    const decision = resolveDecisions(checked, testSet(), "FirstPremium")[0]!;
    expect(decision.derived?.value).toBe("40000");
    expect(decision.derived?.note).toBe("The model's value 40,000 is not a plain number. Code offers the value of the fact. Code read the amount £40,000 as 40000.");
  });

  it("keeps the issue when the fact value is not in the quote", () => {
    const other = fact("f6", "1700", "Year property built 1600");
    const checked = check([other], [mapped(other, question("YearBuilt"), "17th century", "The century.")]);
    expect(checked.issues).toEqual(expect.arrayContaining([expect.objectContaining({ kind: "bad-form", form: "number", value: "17th century" })]));
    expect(checked.issues.some((issue) => issue.kind === "unproven-conversion")).toBe(false);
  });

  it("keeps the issue when the fact value is not a number that code can read", () => {
    const floors = fact("f5", "about four", "Floors: about four");
    const checked = check([floors], [mapped(floors, question("Floors"), "four", "Words.")]);
    expect(checked.issues.filter((issue) => issue.factId === "f5").map((issue) => issue.kind)).toEqual(["bad-form"]);
  });
});
