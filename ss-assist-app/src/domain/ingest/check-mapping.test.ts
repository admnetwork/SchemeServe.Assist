import { describe, expect, it } from "vitest";
import { col, hide, page, q, rule, setOf, show, yesNo } from "../../../test/property-owners-set";
import { checkMapping, isTickMarks, JOIN_CONVERSION, type CheckOptions, type MappingIssue } from "./check-mapping";
import { subLimitOf } from "./conversions";
import type { Destination, Disposition, Fact, Mapping } from "./facts";

// A synthetic submission and a synthetic set. No value comes from inputs/.

const SUBMISSION = `Proposer: Mr Alan Example
Correspondence address: 1 Sample Road, Testville, Exampleshire, AB1 2CD
Email: alan@example.test
Cover to start on 2026-12-01.
The client is an
  individual.
Business type: sole trader
Buildings sum insured: 250000
Staff: 12 employees
Flood detail: none known
Property 1 type: Residential - Flats
Property 1 type again: Residential - House
Extra detail: one`;

const LOOKUP = "9001";
const NOW = new Date("2026-11-27T10:00:00Z");

function testSet() {
  return setOf([
    page("Page1", [
      q("Client_Name", "Client.ContactName", { required: true }),
      q("Client_Address", "Client.Address"),
      q("Client_Email", "Client.Email"),
      q("Start_Date", "InceptionDate"),
      q("PolicyholderType", "DropDown", {
        options: [
          { key: "Individual", value: "Individual" },
          { key: "Company", value: "Company" },
        ],
      }),
      q("Buildings_YN", "Radio", { options: yesNo() }),
      q("Buildings_SI", "Money"),
      q("Employees", "Number"),
      q("Flood_Detail", "Text"),
      q("Extra_Detail", "Text", { required: true }),
      q("RenewalReason", "Text", { showOnFirstPremiumQuote: false, showOnMtaQuote: false }),
      q("Choice_None", "DropDown"),
      q("Buildings_Wall", "DropDown", {
        options: [
          { key: "Brick", value: "Brick" },
          { key: "Stone", value: "Stone" },
        ],
      }),
    ], [
      show("Buildings_SI", rule("Buildings_YN", "EQUAL", "String", "Yes")),
      show("Flood_Detail", rule("PolicyholderType", "REGEX", "String", "^Comp")),
      show("Extra_Detail", rule("Start_Date", "GREATER_THAN", "Date", "2025-05-01")),
      show("Buildings_Wall", rule("Buildings_YN", "EQUAL", "String", "Yes")),
    ]),
    page("Page2", [
      q("MP", "MultiPage", {
        columns: [col("PropertyType", "FileLookup", { fileLookup: LOOKUP }), col("InsuredAddress", "Address")],
      }),
    ]),
  ]);
}

let next = 0;

function fact(value: string, quote: string, id = `f${++next}`): Fact {
  return { id, topic: "risk", label: "A fact", value, source: "submission", quote };
}

function mapped(f: Fact, destination: Destination, value: string | Record<string, string> = f.value, conversion?: string): Disposition {
  return conversion === undefined ? { factId: f.id, state: "mapped", destination, value } : { factId: f.id, state: "mapped", destination, value, conversion };
}

function question(name: string): Destination {
  return { kind: "question", name };
}

const LOOKUPS: CheckOptions["lookups"] = new Map([[LOOKUP, ["Residential - Flats", "Residential - House"]]]);

// The person's answers for the client name. They keep the required name quiet.
const NAME = { Client_Name_Title: "Mr", Client_Name_Firstname: "Alan", Client_Name_Surname: "Example" };

// NAME and an answer for Extra_Detail, which the start date can bring into play.
const BASE = { ...NAME, Extra_Detail: "x" };

// BASE and an answer in row 0 of MP, so that the row is in play.
const ROW0 = { ...BASE, "MP_InsuredAddress_AddressLine1_Row#0": "1 Sample Road" };

function check(facts: Fact[], dispositions: Disposition[], options: CheckOptions = {}, quoteType: "FirstPremium" | "Renewal" = "FirstPremium") {
  const mapping: Mapping = { facts, dispositions };
  return checkMapping(mapping, SUBMISSION, testSet(), quoteType, { now: NOW, lookups: LOOKUPS, answers: BASE, ...options });
}

function kinds(issues: MappingIssue[]): string[] {
  return issues.map((issue) => issue.kind);
}

// The names of the amounts that the "of which" checks block. Task 9aa: a fact with two mapped dispositions that code
// cannot prove becomes an "answers" decision. Its blocked amount is then an answer of the state "choose" with the
// issue text, and no answer of the fact goes to the body.
function blockedAmounts(result: { issues: MappingIssue[]; answers: { factId: string; name: string }[] }): string[] {
  const names: string[] = [];
  for (const issue of result.issues) {
    if (issue.kind === "sub-limit-value" && issue.blocking) names.push(issue.name);
    if (issue.kind === "many-dispositions" && issue.picks !== undefined) {
      for (const pick of issue.picks) {
        if (pick.state !== "choose" || pick.issue === null || !pick.issue.includes('"of which"')) continue;
        expect(result.answers.filter((answer) => answer.factId === issue.factId)).toEqual([]);
        names.push(pick.name);
      }
    }
  }
  return names;
}

function only(issues: MappingIssue[], kind: MappingIssue["kind"]): MappingIssue[] {
  return issues.filter((issue) => issue.kind === kind);
}

describe("checkMapping: the quote", () => {
  it("keeps a fact whose quote is in the text with white space folded", () => {
    const f = fact("Individual", "The client is an individual.");
    const result = check([f], [mapped(f, question("PolicyholderType"))]);
    expect(result.facts).toEqual([f]);
    expect(result.issues).toEqual([]);
    expect(result.answers).toEqual([{ factId: f.id, name: "PolicyholderType", value: "Individual" }]);
  });

  it("keeps a fact whose quote joins a term and its definition of a definition list, with the same fold as the extract step", () => {
    const f = fact("Individual", "Client type: Individual");
    const g = fact("Yes", "Holding broker? Yes");
    // Review R1: the old fold accepted these two forms.
    const h = fact("Individual", "Client type : Individual");
    const k = fact("Yes", "Holding broker? : Yes");
    const mapping: Mapping = { facts: [f, g, h, k], dispositions: [] };
    const result = checkMapping(mapping, "Client type\n: Individual\n\nHolding broker?\n: Yes", testSet(), "FirstPremium", { now: NOW, lookups: LOOKUPS, answers: BASE });
    expect(result.facts).toEqual([f, g, h, k]);
    expect(only(result.issues, "quote-not-found")).toEqual([]);
  });

  it("drops a fact whose quote is not in the text, with its disposition", () => {
    const f = fact("Company", "The client is a company.");
    const result = check([f], [mapped(f, question("PolicyholderType"))]);
    expect(result.facts).toEqual([]);
    expect(result.dispositions).toEqual([]);
    expect(result.answers).toEqual([]);
    expect(result.issues).toEqual([expect.objectContaining({ kind: "quote-not-found", factId: f.id, blocking: false })]);
  });

  // Task 9j: a fact can quote a value in pieces. checkMapping checks the pieces, not the joined quote.
  it("keeps a fact whose quote pieces are in the text, and drops one whose pieces are out of order", () => {
    const f: Fact = { ...fact("Business", "Business type: … Buildings sum insured"), quoteParts: ["Business type:", "Buildings sum insured"] };
    const g: Fact = { ...fact("Business", "Buildings sum insured … Business type:"), quoteParts: ["Buildings sum insured", "Business type:"] };
    const result = check([f, g], []);
    expect(result.facts).toEqual([f]);
    expect(only(result.issues, "quote-not-found")).toEqual([expect.objectContaining({ factId: g.id })]);
  });
});

describe("checkMapping: one disposition for each fact", () => {
  it("passes a fact with one disposition", () => {
    const f = fact("none known", "Flood detail: none known");
    expect(check([f], [{ factId: f.id, state: "not relevant", reason: "No question asks it." }]).issues).toEqual([]);
  });

  it("blocks a fact with no disposition", () => {
    const f = fact("none known", "Flood detail: none known");
    expect(check([f], []).issues).toEqual([expect.objectContaining({ kind: "no-disposition", factId: f.id, blocking: true })]);
  });

  it("blocks a fact with two dispositions", () => {
    const f = fact("none known", "Flood detail: none known");
    const result = check([f], [
      { factId: f.id, state: "not relevant", reason: "r" },
      { factId: f.id, state: "not mapped", reason: "r" },
    ]);
    expect(only(result.issues, "many-dispositions")).toEqual([expect.objectContaining({ factId: f.id, blocking: true })]);
  });

  it("reports a disposition for a fact that does not exist, and drops it", () => {
    const result = check([], [{ factId: "ghost", state: "not relevant", reason: "r" }]);
    expect(result.dispositions).toEqual([]);
    expect(result.issues).toEqual([expect.objectContaining({ kind: "unknown-fact", factId: "ghost", blocking: false })]);
  });
});

describe("checkMapping: the states", () => {
  it("blocks a fact that is not mapped, and a fact that needs clarification", () => {
    const a = fact("none known", "Flood detail: none known");
    const b = fact("sole trader", "Business type: sole trader");
    const result = check([a, b], [
      { factId: a.id, state: "not mapped", reason: "No question fits." },
      { factId: b.id, state: "needs clarification", question: "Which type?" },
    ]);
    expect(result.issues).toEqual([
      expect.objectContaining({ kind: "unresolved", factId: a.id, blocking: true, state: "not mapped" }),
      expect.objectContaining({ kind: "unresolved", factId: b.id, blocking: true, state: "needs clarification" }),
    ]);
  });

  // Task 9n, sub-task 5: each unresolved issue says why it is open, in fixed text. The model's question is not in the
  // message.
  it("says why each unresolved fact is open, in fixed text with no model text", () => {
    const a = fact("none known", "Flood detail: none known");
    const b = fact("sole trader", "Business type: sole trader");
    const result = check([a, b], [
      { factId: a.id, state: "not mapped", reason: "No question fits." },
      { factId: b.id, state: "needs clarification", question: "Which type?" },
    ]);
    expect(result.issues.map((issue) => issue.message)).toEqual(["No question takes this fact.", "The model asked a question about this fact."]);
    expect(result.issues.some((issue) => issue.message.includes("Which type?"))).toBe(false);
  });

  // Task 9n, sub-task 2: a client address replaced by a later premises address with the same text passes the existing
  // replacement check. The reverse order does not.
  it("passes a client address replaced by a later premises address with the same text, and blocks the reverse order", () => {
    const client = fact("1 Sample Road, Testville, Exampleshire, AB1 2CD", "Correspondence address: 1 Sample Road, Testville, Exampleshire, AB1 2CD");
    const premises = fact("1 Sample Road, Testville, Exampleshire, AB1 2CD", "1 Sample Road, Testville, Exampleshire, AB1 2CD");
    const address = { kind: "cell", table: "MP", column: "InsuredAddress", row: 0 } as const;
    const ok = check([client, premises], [
      { factId: client.id, state: "replaced", reason: "The same address as the premises address.", replacedBy: premises.id },
      mapped(premises, address, { AddressLine1: "1 Sample Road", TownCity: "Testville", County: "Exampleshire", Postcode: "AB1 2CD" }, "c"),
    ]);
    expect(only(ok.issues, "bad-replacement")).toEqual([]);
    const reverse = check([client, premises], [
      mapped(client, address, { AddressLine1: "1 Sample Road", TownCity: "Testville", County: "Exampleshire", Postcode: "AB1 2CD" }, "c"),
      { factId: premises.id, state: "replaced", reason: "r", replacedBy: client.id },
    ]);
    expect(only(reverse.issues, "bad-replacement").map((issue) => issue.factId)).toEqual([premises.id]);
  });

  it("passes a fact replaced by a later fact", () => {
    const a = fact("Residential - Flats", "Property 1 type: Residential - Flats");
    const b = fact("Residential - House", "Property 1 type again: Residential - House");
    const result = check([a, b], [
      { factId: a.id, state: "replaced", reason: "A later statement.", replacedBy: b.id },
      mapped(b, { kind: "cell", table: "MP", column: "PropertyType", row: 0 }),
    ]);
    expect(result.issues).toEqual([]);
  });

  it("blocks a fact replaced by a fact that does not exist, by itself, or by an earlier fact", () => {
    const a = fact("Residential - Flats", "Property 1 type: Residential - Flats");
    const b = fact("Residential - House", "Property 1 type again: Residential - House");
    const result = check([a, b], [
      { factId: a.id, state: "replaced", reason: "r", replacedBy: a.id },
      { factId: b.id, state: "replaced", reason: "r", replacedBy: a.id },
    ]);
    expect(only(result.issues, "bad-replacement").map((issue) => issue.factId)).toEqual([a.id, b.id]);
    expect(only(result.issues, "bad-replacement").every((issue) => issue.blocking)).toBe(true);
  });

  // Task 9p, sub-task 1: a replacement must name a fact that a question takes. The model replaced a client address with
  // a premises address that no disposition mapped, so the risk address stayed empty.
  describe("a replacement must name a mapped fact", () => {
    const later = (state: "not relevant" | "not mapped" | "needs clarification" | "none") => {
      const a = fact("Residential - Flats", "Property 1 type: Residential - Flats");
      const b = fact("Residential - House", "Property 1 type again: Residential - House");
      const own: Disposition[] =
        state === "not relevant"
          ? [{ factId: b.id, state: "not relevant", reason: "r" }]
          : state === "not mapped"
            ? [{ factId: b.id, state: "not mapped", reason: "r" }]
            : state === "needs clarification"
              ? [{ factId: b.id, state: "needs clarification", question: "Which type?" }]
              : [];
      return check([a, b], [{ factId: a.id, state: "replaced", reason: "A later statement.", replacedBy: b.id }, ...own]);
    };

    it.each(["not relevant", "not mapped", "needs clarification", "none"] as const)("blocks a fact replaced by a later fact with the state %s", (state) => {
      const result = later(state);
      const bad = only(result.issues, "bad-replacement");
      expect(bad).toHaveLength(1);
      expect(bad[0]).toEqual(expect.objectContaining({ blocking: true, message: "Only a later fact that a question takes can replace this fact." }));
      expect(result.dispositions.find((disposition) => disposition.factId === bad[0]!.factId)?.state).toBe("replaced");
    });

    it("passes a chain of replacements that ends in a mapped fact", () => {
      const a = fact("Residential - Flats", "Property 1 type: Residential - Flats");
      const b = fact("Residential - House", "Property 1 type again: Residential - House");
      const c = fact("one", "Extra detail: one");
      const result = check([a, b, c], [
        { factId: a.id, state: "replaced", reason: "r", replacedBy: b.id },
        { factId: b.id, state: "replaced", reason: "r", replacedBy: c.id },
        mapped(c, question("Extra_Detail")),
      ]);
      expect(only(result.issues, "bad-replacement")).toEqual([]);
    });

    it("blocks each fact of a chain of replacements that ends in no mapped fact", () => {
      const a = fact("Residential - Flats", "Property 1 type: Residential - Flats");
      const b = fact("Residential - House", "Property 1 type again: Residential - House");
      const c = fact("one", "Extra detail: one");
      const result = check([a, b, c], [
        { factId: a.id, state: "replaced", reason: "r", replacedBy: b.id },
        { factId: b.id, state: "replaced", reason: "r", replacedBy: c.id },
        { factId: c.id, state: "not relevant", reason: "r" },
      ]);
      expect(only(result.issues, "bad-replacement").map((issue) => issue.factId)).toEqual([a.id, b.id]);
    });

    // Review of Task 9p: each step of the chain must name a later fact, not only the first step.
    it("blocks a chain with a step back to an earlier fact, even when that fact is mapped", () => {
      const a = fact("Residential - Flats", "Property 1 type: Residential - Flats");
      const b = fact("one", "Extra detail: one");
      const c = fact("Residential - House", "Property 1 type again: Residential - House");
      const result = check([a, b, c], [
        { factId: a.id, state: "replaced", reason: "r", replacedBy: c.id },
        mapped(b, question("Extra_Detail")),
        { factId: c.id, state: "replaced", reason: "r", replacedBy: b.id },
      ]);
      expect(only(result.issues, "bad-replacement").map((issue) => issue.factId)).toEqual([a.id, c.id]);
    });

    it("blocks a loop of replacements", () => {
      const a = fact("Residential - Flats", "Property 1 type: Residential - Flats");
      const b = fact("Residential - House", "Property 1 type again: Residential - House");
      const result = check([a, b], [
        { factId: a.id, state: "replaced", reason: "r", replacedBy: b.id },
        { factId: b.id, state: "replaced", reason: "r", replacedBy: a.id },
      ]);
      expect(only(result.issues, "bad-replacement").map((issue) => issue.factId)).toEqual([a.id, b.id]);
    });
  });
});

describe("checkMapping: the destination", () => {
  it("blocks a destination that is not in the published set", () => {
    const f = fact("12", "Staff: 12 employees");
    const result = check([f], [mapped(f, question("Staff_Count"))]);
    expect(result.issues).toEqual([expect.objectContaining({ kind: "unknown-destination", factId: f.id, blocking: true, name: "Staff_Count" })]);
    expect(result.answers).toEqual([]);
  });

  it("blocks a column that the quote type does not show, and passes it for a quote type that shows it", () => {
    const set = setOf([page("Page1", [q("T", "MultiPage", { columns: [col("G", "Text", { showOnRenewalQuote: false }), col("K", "Text")] })])]);
    const f = fact("none known", "Flood detail: none known");
    const cell: Disposition = mapped(f, { kind: "cell", table: "T", column: "G", row: 0 });
    const issues = (quoteType: "FirstPremium" | "Adjustment" | "Renewal") => kinds(checkMapping({ facts: [f], dispositions: [cell] }, f.quote, set, quoteType).issues);
    expect(issues("Renewal")).toContain("not-for-quote-type");
    expect(issues("FirstPremium")).not.toContain("not-for-quote-type");
    expect(issues("Adjustment")).not.toContain("not-for-quote-type");
  });

  it("blocks a question that the quote type does not show, and passes it for a quote type that shows it", () => {
    const f = fact("none known", "Flood detail: none known");
    const first = check([f], [mapped(f, question("RenewalReason"))]);
    expect(first.issues).toEqual([expect.objectContaining({ kind: "not-for-quote-type", factId: f.id, blocking: true })]);
    const renewal = check([f], [mapped(f, question("RenewalReason"))], {}, "Renewal");
    expect(kinds(renewal.issues)).not.toContain("not-for-quote-type");
  });

  it("matches a question name with no regard to case, and sends the set's spelling", () => {
    const f = fact("12", "Staff: 12 employees");
    const result = check([f], [mapped(f, question("employees"), "12")]);
    expect(result.issues).toEqual([]);
    expect(result.answers).toEqual([{ factId: f.id, name: "Employees", value: "12" }]);
  });

  it("blocks a part that the composite type does not have", () => {
    const f = fact("Example", "Proposer: Mr Alan Example");
    const result = check([f], [mapped(f, { kind: "part", name: "Client_Name", part: "Middle" })]);
    expect(result.issues).toEqual([expect.objectContaining({ kind: "unknown-destination", blocking: true })]);
  });

  it("names a table cell with its row, and a client or cover destination by its question", () => {
    const a = fact("Residential - Flats", "Property 1 type: Residential - Flats");
    const b = fact("2026-12-01", "Cover to start on 2026-12-01.");
    const c = fact("Example", "Proposer: Mr Alan Example");
    const result = check([a, b, c], [
      mapped(a, { kind: "cell", table: "MP", column: "PropertyType", row: 1 }),
      mapped(b, { kind: "cover", field: "inceptionDate" }),
      mapped(c, { kind: "client", type: "ContactName", part: "Surname" }, "Example"),
    ]);
    expect(result.issues).toEqual([]);
    expect(result.answers).toEqual([
      { factId: a.id, name: "MP_PropertyType_Row#1", value: "Residential - Flats" },
      { factId: b.id, name: "Start_Date", value: "2026-12-01" },
      { factId: c.id, name: "Client_Name_Surname", value: "Example" },
    ]);
  });

  it("blocks a client type that the set does not ask", () => {
    const f = fact("Example", "Proposer: Mr Alan Example");
    const result = check([f], [mapped(f, { kind: "client", type: "CompanyName" })]);
    expect(result.issues).toEqual([expect.objectContaining({ kind: "unknown-destination", blocking: true })]);
  });
});

describe("checkMapping: the options", () => {
  it("passes a value that is one of the options, with no regard to case", () => {
    const f = fact("individual", "The client is an individual.");
    expect(check([f], [mapped(f, question("PolicyholderType"))]).issues).toEqual([]);
  });

  it("makes a value that fits no option need clarification, and keeps the options for the decision", () => {
    const f = fact("sole trader", "Business type: sole trader");
    const result = check([f], [mapped(f, question("PolicyholderType"))]);
    expect(result.issues).toEqual([
      expect.objectContaining({ kind: "misfit", factId: f.id, blocking: true, name: "PolicyholderType", value: "sole trader", options: ["Individual", "Company"] }),
    ]);
    expect(result.dispositions).toEqual([{ factId: f.id, state: "needs clarification", question: expect.any(String), destination: question("PolicyholderType") }]);
    expect(result.answers).toEqual([]);
  });

  it("takes the options of a FileLookup from its data lookup", () => {
    const a = fact("Residential - Flats", "Property 1 type: Residential - Flats");
    expect(check([a], [mapped(a, { kind: "cell", table: "MP", column: "PropertyType", row: 0 })]).issues).toEqual([]);
    const b = fact("sole trader", "Business type: sole trader");
    const misfit = check([b], [mapped(b, { kind: "cell", table: "MP", column: "PropertyType", row: 0 })], { answers: ROW0 });
    expect(misfit.issues).toEqual([expect.objectContaining({ kind: "misfit", options: ["Residential - Flats", "Residential - House"] })]);
  });

  it("blocks a FileLookup value when its lookup was not read", () => {
    const a = fact("Residential - Flats", "Property 1 type: Residential - Flats");
    const result = check([a], [mapped(a, { kind: "cell", table: "MP", column: "PropertyType", row: 0 })], { lookups: new Map() });
    expect(result.issues).toEqual([expect.objectContaining({ kind: "lookup-not-read", blocking: true, lookupId: LOOKUP })]);
  });
});

// Nic's decision on 2026-11-27: the model can give a clarification with the question that the value belongs to.
describe("checkMapping: a clarification with a destination", () => {
  function clarify(f: Fact, destination?: Destination): Disposition {
    return destination === undefined
      ? { factId: f.id, state: "needs clarification", question: "Which option fits?" }
      : { factId: f.id, state: "needs clarification", question: "Which option fits?", destination };
  }

  it("makes a misfit with the value and the options when the value fits no option", () => {
    const f = fact("sole trader", "Business type: sole trader");
    const disposition = clarify(f, question("policyholdertype"));
    const result = check([f], [disposition]);
    expect(result.issues).toEqual([
      expect.objectContaining({ kind: "misfit", factId: f.id, blocking: true, name: "PolicyholderType", value: "sole trader", options: ["Individual", "Company"] }),
    ]);
    expect(result.dispositions).toEqual([disposition]);
    expect(result.answers).toEqual([]);
  });

  it("takes the options of a FileLookup cell from its data lookup", () => {
    const f = fact("sole trader", "Business type: sole trader");
    const result = check([f], [clarify(f, { kind: "cell", table: "MP", column: "PropertyType", row: 0 })], { answers: ROW0 });
    expect(result.issues).toEqual([
      expect.objectContaining({ kind: "misfit", name: "MP_PropertyType_Row#0", value: "sole trader", options: ["Residential - Flats", "Residential - House"] }),
    ]);
  });

  it("blocks a FileLookup destination when its lookup was not read", () => {
    const f = fact("sole trader", "Business type: sole trader");
    const result = check([f], [clarify(f, { kind: "cell", table: "MP", column: "PropertyType", row: 0 })], { lookups: new Map() });
    expect(only(result.issues, "lookup-not-read")).toEqual([expect.objectContaining({ factId: f.id, blocking: true, lookupId: LOOKUP })]);
  });

  it("stays unresolved with no destination", () => {
    const f = fact("sole trader", "Business type: sole trader");
    const result = check([f], [clarify(f)]);
    expect(result.issues).toEqual([expect.objectContaining({ kind: "unresolved", factId: f.id, blocking: true, state: "needs clarification" })]);
  });

  it("blocks a destination that is not in the set, or not for the quote type", () => {
    const f = fact("sole trader", "Business type: sole trader");
    const unknown = check([f], [clarify(f, question("Staff_Count"))]);
    expect(unknown.issues).toEqual([expect.objectContaining({ kind: "unknown-destination", factId: f.id, blocking: true, name: "Staff_Count" })]);
    const notShown = check([f], [clarify(f, question("RenewalReason"))]);
    expect(notShown.issues).toEqual([expect.objectContaining({ kind: "not-for-quote-type", factId: f.id, blocking: true })]);
  });

  // It stayed unresolved before 2026-12-31. Then no decision opened, and the scheme default of the question stood unseen.
  it("opens a decision when the value fits an option, because the model's question still stands", () => {
    const f = fact("individual", "The client is an individual.");
    const result = check([f], [clarify(f, question("PolicyholderType"))]);
    expect(result.issues).toEqual([expect.objectContaining({ kind: "misfit", asked: true, factId: f.id, blocking: true, name: "PolicyholderType", options: ["Individual", "Company"] })]);
    expect(result.answers).toEqual([]);
  });

  // Nic's decision on 2026-11-27: no form check on the raw value of a clarification.
  it("runs no form check for a question that is not a choice, and stays unresolved", () => {
    const f = fact("none known", "Flood detail: none known");
    const unresolved = [expect.objectContaining({ kind: "unresolved", factId: f.id, blocking: true, state: "needs clarification" })];
    expect(check([f], [clarify(f, question("Employees"))]).issues).toEqual(unresolved);
    expect(check([f], [clarify(f, question("Start_Date"))]).issues).toEqual(unresolved);
    expect(check([f], [clarify(f, { kind: "part", name: "Client_Address", part: "Postcode" })]).issues).toEqual(unresolved);
    const text = check([f], [clarify(f, question("Extra_Detail"))], { answers: { ...BASE, Start_Date: "2026-12-01" } });
    expect(text.issues).toEqual(unresolved);
  });

  it("asks for the gate of a destination that is not in play", () => {
    const f = fact("250000", "Buildings sum insured: 250000");
    const result = check([f], [clarify(f, question("Buildings_SI"))]);
    expect(result.issues).toEqual([
      expect.objectContaining({ kind: "unresolved", factId: f.id, state: "needs clarification" }),
      expect.objectContaining({ kind: "gate", factId: f.id, blocking: true, name: "Buildings_SI", gate: "Buildings_YN", gateValue: "Yes" }),
    ]);
  });
});

describe("checkMapping: the forms", () => {
  it("passes a date as yyyy-MM-dd, and blocks another form", () => {
    const a = fact("2026-12-01", "Cover to start on 2026-12-01.");
    expect(check([a], [mapped(a, question("Start_Date"))]).issues).toEqual([]);
    const b = fact("2026-12-01", "Cover to start on 2026-12-01.");
    const result = check([b], [mapped(b, question("Start_Date"), "01/12/2026", "Day first.")]);
    // Task 9ai: code offers the fact value, which passes the check, for the person's accept.
    expect(result.answers).toEqual([]);
    expect(result.issues).toEqual([expect.objectContaining({ kind: "unproven-conversion", value: "2026-12-01", blocking: true, formFailed: expect.objectContaining({ value: "01/12/2026", form: "date" }) })]);
    const c = fact("12/01/2026", "Cover to start on 2026-12-01.");
    const kept = check([c], [mapped(c, question("Start_Date"), "12/01/2026")]);
    expect(kept.issues).toEqual([expect.objectContaining({ kind: "bad-form", form: "date", blocking: true, value: "12/01/2026" })]);
  });

  it("blocks a date that does not exist", () => {
    const f = fact("2026-12-01", "Cover to start on 2026-12-01.");
    const g = fact("2026-02-30", "Cover to start on 2026-12-01.");
    expect(check([g], [mapped(g, question("Start_Date"))]).issues).toEqual([expect.objectContaining({ kind: "bad-form", form: "date", value: "2026-02-30" })]);
    // Task 9ai: the fact value passes the check, so code offers it.
    const result = check([f], [mapped(f, question("Start_Date"), "2026-02-30", "A test.")]);
    expect(result.issues).toEqual([expect.objectContaining({ kind: "unproven-conversion", value: "2026-12-01" })]);
  });

  it("passes a plain number, and blocks a value that is not one", () => {
    const a = fact("250000", "Buildings sum insured: 250000");
    const b = fact("12", "Staff: 12 employees");
    const ok = check([a, b], [mapped(a, question("Employees")), mapped(b, question("Employees"), "12")]);
    expect(only(ok.issues, "bad-form")).toEqual([]);
    const c = fact("12 employees", "Staff: 12 employees");
    const bad = check([c], [mapped(c, question("Employees"))]);
    expect(bad.issues).toEqual([expect.objectContaining({ kind: "bad-form", form: "number", blocking: true })]);
  });

  it("passes a postcode of Core's default form, and blocks another", () => {
    const a = fact("AB1 2CD", "1 Sample Road, Testville, Exampleshire, AB1 2CD");
    expect(check([a], [mapped(a, { kind: "part", name: "Client_Address", part: "Postcode" })]).issues).toEqual([]);
    const b = fact("Testville", "1 Sample Road, Testville, Exampleshire, AB1 2CD");
    const result = check([b], [mapped(b, { kind: "part", name: "Client_Address", part: "Postcode" })]);
    expect(result.issues).toEqual([expect.objectContaining({ kind: "bad-form", form: "postcode", blocking: true })]);
  });

  it("checks a postcode against the scheme's own form when one is given", () => {
    const a = fact("AB1 2CD", "1 Sample Road, Testville, Exampleshire, AB1 2CD");
    const result = check([a], [mapped(a, { kind: "part", name: "Client_Address", part: "Postcode" })], { postcodeRegex: "^\\d{4}$" });
    expect(result.issues).toEqual([expect.objectContaining({ kind: "bad-form", form: "postcode" })]);
  });
});

describe("checkMapping: conflicts", () => {
  it("blocks two facts that give one destination different values", () => {
    const a = fact("Residential - Flats", "Property 1 type: Residential - Flats");
    const b = fact("Residential - House", "Property 1 type again: Residential - House");
    const cell: Destination = { kind: "cell", table: "MP", column: "PropertyType", row: 0 };
    const result = check([a, b], [mapped(a, cell), mapped(b, cell)]);
    expect(result.issues).toEqual([expect.objectContaining({ kind: "conflict", factId: b.id, with: a.id, blocking: true, name: "MP_PropertyType_Row#0" })]);
  });

  it("passes two facts that give one destination the same value", () => {
    const a = fact("12", "Staff: 12 employees");
    const b = fact("12", "Staff: 12");
    const result = check([a, b], [mapped(a, question("Employees")), mapped(b, question("Employees"))]);
    expect(only(result.issues, "conflict")).toEqual([]);
  });

  // Task 9q, sub-task 2: code accepts two facts on one question only when the answers are exactly equal. Code does not
  // fold the values, so "12" and "12.0" stay a conflict.
  it("keeps two answers that differ only in form a conflict", () => {
    const a = fact("12", "Staff: 12 employees");
    const b = fact("12.0", "Staff: 12");
    const result = check([a, b], [mapped(a, question("Employees")), mapped(b, question("Employees"), "12.0")]);
    expect(only(result.issues, "conflict")).toEqual([expect.objectContaining({ factId: b.id, with: a.id, blocking: true, name: "Employees" })]);
  });

  // Task 9q, sub-task 2: a choice answer is the option's own value, so two facts that fit one option give equal answers.
  it("passes two facts whose values fit the same option", () => {
    const a = fact("Individual", "The client is an individual.");
    const b = fact("sole trader", "Business type: sole trader");
    const result = check([a, b], [mapped(a, question("PolicyholderType")), mapped(b, question("PolicyholderType"), "individual", "A sole trader is an individual.")]);
    expect(only(result.issues, "conflict")).toEqual([]);
    expect(result.answers).toEqual([
      { factId: a.id, name: "PolicyholderType", value: "Individual" },
      { factId: b.id, name: "PolicyholderType", value: "Individual" },
    ]);
  });

  it("finds a conflict between a part and a split of the same question", () => {
    const a = fact("Mr Alan Example", "Proposer: Mr Alan Example");
    const b = fact("Exampleshire", "Exampleshire");
    const result = check([a, b], [
      mapped(a, question("Client_Name"), { Title: "Mr", Firstname: "Alan", Surname: "Example" }),
      mapped(b, { kind: "part", name: "Client_Name", part: "Surname" }),
    ], { answers: {} });
    expect(result.issues).toEqual([expect.objectContaining({ kind: "conflict", factId: b.id, with: a.id, name: "Client_Name_Surname" })]);
  });
});

describe("checkMapping: conversions", () => {
  it("fills the conversion of a name split that code can prove", () => {
    const f = fact("Mr Alan Example", "Proposer: Mr Alan Example");
    const result = check([f], [mapped(f, question("Client_Name"), { Title: "Mr", Firstname: "Alan", Surname: "Example" })]);
    expect(result.issues).toEqual([]);
    expect(result.dispositions[0]).toMatchObject({ conversion: "Code split the value into Title, Firstname, and Surname." });
    expect(result.answers.map((answer) => answer.name)).toEqual(["Client_Name_Title", "Client_Name_Firstname", "Client_Name_Surname"]);
  });

  it("blocks a split that code cannot prove and that has no conversion", () => {
    const f = fact("Mr Alan Example", "Proposer: Mr Alan Example");
    const result = check([f], [mapped(f, question("Client_Name"), { Title: "Mr", Firstname: "A.", Surname: "Example" })]);
    expect(result.issues).toEqual([expect.objectContaining({ kind: "missing-conversion", factId: f.id, blocking: true })]);
  });

  // Review of Task 9l: a split that code cannot prove passes only when each part is words of the fact. An initial is not,
  // so the question goes to the person as a Conversion decision.
  it("holds back a split that code cannot prove, with a part that is not words of the fact", () => {
    const f = fact("Mr Alan Example", "Proposer: Mr Alan Example");
    const result = check([f], [mapped(f, question("Client_Name"), { Title: "Mr", Firstname: "A.", Surname: "Example" }, "The first name as an initial.")], { answers: {} });
    expect(kinds(result.issues)).toEqual(["unproven-conversion", "required"]);
    expect(result.issues[0]).toMatchObject({ factId: f.id, name: "Client_Name", blocking: true });
    expect(result.answers).toEqual([]);
  });

  it("blocks a single value that differs from the fact and has no conversion", () => {
    const f = fact("12 employees", "Staff: 12 employees");
    const result = check([f], [mapped(f, question("Employees"), "12")]);
    expect(result.issues).toEqual([expect.objectContaining({ kind: "missing-conversion", factId: f.id, blocking: true })]);
  });

  it("copies an email into the email and its confirmation", () => {
    const f = fact("alan@example.test", "Email: alan@example.test");
    const result = check([f], [mapped(f, question("Client_Email"))]);
    expect(result.issues).toEqual([]);
    expect(result.answers).toEqual([
      { factId: f.id, name: "Client_Email_Email", value: "alan@example.test" },
      { factId: f.id, name: "Client_Email_ConfirmEmail", value: "alan@example.test" },
    ]);
  });

  it("blocks a name given as one value to a composite question", () => {
    const f = fact("Mr Alan Example", "Proposer: Mr Alan Example");
    const result = check([f], [mapped(f, question("Client_Name"))]);
    expect(result.issues).toEqual([expect.objectContaining({ kind: "bad-value", factId: f.id, blocking: true })]);
  });

  it("blocks parts given to a question that is not composite", () => {
    const f = fact("12", "Staff: 12 employees");
    const result = check([f], [mapped(f, question("Employees"), { Value: "12" })]);
    expect(result.issues).toEqual([expect.objectContaining({ kind: "bad-value", blocking: true })]);
  });
});

describe("checkMapping: in play", () => {
  it("passes an answer to a question whose trigger the answers meet", () => {
    const a = fact("Company", "Business type: sole trader");
    const b = fact("none known", "Flood detail: none known");
    const result = check([a, b], [mapped(a, question("PolicyholderType")), mapped(b, question("Flood_Detail"))]);
    expect(result.issues).toEqual([]);
  });

  it("reads the person's answer over a default whose name differs only in case", () => {
    const b = fact("none known", "Flood detail: none known");
    const result = check([b], [mapped(b, question("Flood_Detail"))], { defaults: { PolicyholderType: "Individual" }, answers: { ...BASE, policyholdertype: "Company" } });
    expect(result.issues).toEqual([]);
  });

  it("reports an answer to a question whose trigger the answers do not meet", () => {
    const a = fact("Individual", "The client is an individual.");
    const b = fact("none known", "Flood detail: none known");
    const result = check([a, b], [mapped(a, question("PolicyholderType")), mapped(b, question("Flood_Detail"))]);
    expect(result.issues).toEqual([expect.objectContaining({ kind: "not-in-play", factId: b.id, blocking: false, name: "Flood_Detail" })]);
  });

  it("treats a question that is possibly in play as in play, and names it", () => {
    const f = fact("one", "Extra detail: one");
    // Code reads only yyyy-MM-dd, so the start date makes the trigger of Extra_Detail unknown.
    const result = check([f], [mapped(f, question("Extra_Detail"))], { answers: { Start_Date: "1 December 2026", ...NAME } });
    expect(result.issues).toEqual([expect.objectContaining({ kind: "in-play-unknown", factId: f.id, blocking: false, name: "Extra_Detail" })]);
  });
});

describe("checkMapping: gates", () => {
  it("asks for the gate of a sum insured whose gate has no answer", () => {
    const f = fact("250000", "Buildings sum insured: 250000");
    const result = check([f], [mapped(f, question("Buildings_SI"))]);
    expect(result.issues).toEqual([
      expect.objectContaining({ kind: "gate", factId: f.id, blocking: true, name: "Buildings_SI", gate: "Buildings_YN", gateValue: "Yes" }),
    ]);
  });

  it("passes a sum insured whose gate has the answer that shows it", () => {
    const f = fact("250000", "Buildings sum insured: 250000");
    const result = check([f], [mapped(f, question("Buildings_SI"))], { answers: { Buildings_YN: "Yes", ...NAME } });
    expect(result.issues).toEqual([]);
  });

  it("reports a sum insured whose gate has another answer as not in play", () => {
    const f = fact("250000", "Buildings sum insured: 250000");
    const result = check([f], [mapped(f, question("Buildings_SI"))], { answers: { Buildings_YN: "No", ...NAME } });
    expect(result.issues).toEqual([expect.objectContaining({ kind: "not-in-play", factId: f.id })]);
  });

  it("asks for the gate when only a default answers it", () => {
    const f = fact("250000", "Buildings sum insured: 250000");
    const result = check([f], [mapped(f, question("Buildings_SI"))], { defaults: { Buildings_YN: "No" } });
    expect(result.issues).toEqual([expect.objectContaining({ kind: "gate", gate: "Buildings_YN" })]);
  });
});

describe("checkMapping: the in-play check of a misfit", () => {
  // A mapped value that fits no option and a clarification with a destination get the same in-play and gate checks.
  it("asks for the gate of a mapped misfit, as for a clarification with the same destination", () => {
    const f = fact("sole trader", "Business type: sole trader");
    const mappedResult = check([f], [mapped(f, question("Buildings_Wall"))]);
    const clarified = check([f], [{ factId: f.id, state: "needs clarification", question: "Which wall?", destination: question("Buildings_Wall") }]);
    for (const result of [mappedResult, clarified]) {
      expect(result.issues).toEqual([
        expect.objectContaining({ kind: "misfit", factId: f.id, blocking: true, name: "Buildings_Wall", options: ["Brick", "Stone"] }),
        expect.objectContaining({ kind: "gate", factId: f.id, blocking: true, name: "Buildings_Wall", gate: "Buildings_YN", gateValue: "Yes" }),
      ]);
    }
  });

  // Nic's decision on 2026-11-27: with no gate that can show the question, the misfit does not block.
  it("reports a mapped misfit that is not in play with no gate as not in play only, as for a clarification", () => {
    const f = fact("sole trader", "Business type: sole trader");
    const options = { answers: { ...BASE, Buildings_YN: "No" } };
    const mappedResult = check([f], [mapped(f, question("Buildings_Wall"))], options);
    const clarified = check([f], [{ factId: f.id, state: "needs clarification", question: "Which wall?", destination: question("Buildings_Wall") }], options);
    for (const result of [mappedResult, clarified]) {
      expect(result.issues).toEqual([expect.objectContaining({ kind: "not-in-play", factId: f.id, blocking: false, name: "Buildings_Wall" })]);
    }
  });
});

describe("checkMapping: required questions", () => {
  it("blocks a required question in play with no answer and no default", () => {
    const result = check([], [], { answers: {} });
    expect(only(result.issues, "required")).toEqual([
      expect.objectContaining({ kind: "required", factId: null, blocking: true, name: "Client_Name", inPlay: true }),
    ]);
  });

  it("passes a required question that a mapped fact answers", () => {
    const f = fact("Mr Alan Example", "Proposer: Mr Alan Example");
    const result = check([f], [mapped(f, question("Client_Name"), { Title: "Mr", Firstname: "Alan", Surname: "Example" })], { answers: {} });
    expect(only(result.issues, "required")).toEqual([]);
  });

  it("passes a required question that a default answers", () => {
    const result = check([], [], { answers: {}, defaults: { Client_Name_Title: "Mr", Client_Name_Firstname: "A", Client_Name_Surname: "B" } });
    expect(only(result.issues, "required")).toEqual([]);
  });

  it("blocks a required question that is possibly in play, and names it", () => {
    const result = check([], [], { answers: { Start_Date: "1 December 2026", ...NAME } });
    expect(only(result.issues, "required")).toEqual([expect.objectContaining({ name: "Extra_Detail", blocking: true, inPlay: "unknown" })]);
  });

  it("blocks a required question that a trigger brings into play", () => {
    const f = fact("2026-12-01", "Cover to start on 2026-12-01.");
    const result = check([f], [mapped(f, question("Start_Date"))], { answers: NAME });
    expect(only(result.issues, "required")).toEqual([expect.objectContaining({ name: "Extra_Detail", inPlay: true })]);
  });
});

describe("checkMapping: review fixes", () => {
  it("blocks two facts that give a cover date with no question different values", () => {
    const set = setOf([page("Page1", [q("Employees", "Number")])]);
    const a = fact("2026-12-01", "Cover to start on 2026-12-01.");
    const revised = "Revised start: 2026-12-02.";
    const b = fact("2026-12-02", revised);
    const destination: Destination = { kind: "cover", field: "inceptionDate" };
    const result = checkMapping({ facts: [a, b], dispositions: [mapped(a, destination), mapped(b, destination, "2026-12-02")] }, `${SUBMISSION}\n${revised}`, set, "FirstPremium", { now: NOW });
    expect(result.issues).toEqual([expect.objectContaining({ kind: "conflict", factId: b.id, with: a.id, blocking: true, name: "inceptionDate" })]);
    expect(result.cover).toEqual({ inceptionDate: { factId: a.id, value: "2026-12-01" } });
    const repeat = fact("1 December 2026", "Cover to start on 2026-12-01.");
    const same = checkMapping({ facts: [a, repeat], dispositions: [mapped(a, destination), mapped(repeat, destination, "2026-12-01", "The same date.")] }, SUBMISSION, set, "FirstPremium", { now: NOW });
    expect(same.issues).toEqual([]);
  });

  it("sends the matched option's own value, not the spelling of the mapping", () => {
    const a = fact("individual", "The client is an individual.");
    const b = fact("residential - flats", "Property 1 type: Residential - Flats");
    const result = check([a, b], [mapped(a, question("PolicyholderType")), mapped(b, { kind: "cell", table: "MP", column: "PropertyType", row: 0 })]);
    expect(result.issues).toEqual([]);
    expect(result.answers.map((answer) => answer.value)).toEqual(["Individual", "Residential - Flats"]);
  });

  it("keeps every issue message and the clarification question free of ids, values, names, and options", () => {
    const facts = [
      fact("sole trader", "Business type: sole trader", "fact-alpha"),
      fact("Company", "The client is a company.", "fact-beta"),
      fact("12 employees", "Staff: 12 employees", "fact-gamma"),
      fact("250000", "Buildings sum insured: 250000", "fact-delta"),
      fact("none known", "Flood detail: none known", "fact-eps"),
      fact("Residential - Flats", "Property 1 type: Residential - Flats", "fact-zeta"),
      fact("Residential - House", "Property 1 type again: Residential - House", "fact-eta"),
      fact("Testville", "1 Sample Road, Testville, Exampleshire, AB1 2CD", "fact-theta"),
      fact("Example", "Proposer: Mr Alan Example", "fact-iota"),
    ];
    const cell: Destination = { kind: "cell", table: "MP", column: "PropertyType", row: 0 };
    const dispositions: Disposition[] = [
      mapped(facts[0], question("PolicyholderType")),
      mapped(facts[1], question("PolicyholderType")),
      mapped(facts[2], question("Employees")),
      mapped(facts[3], question("Buildings_SI")),
      mapped(facts[4], question("Flood_Detail")),
      mapped(facts[5], cell),
      mapped(facts[6], cell),
      mapped(facts[7], { kind: "part", name: "Client_Address", part: "Postcode" }),
      mapped(facts[8], question("Staff_Count")),
      { factId: "fact-ghost", state: "not relevant", reason: "r" },
      { factId: "fact-eta", state: "replaced", reason: "r", replacedBy: "fact-alpha" },
    ];
    const result = check(facts, dispositions, { answers: {} });
    expect(result.issues.length).toBeGreaterThan(8);
    const forbidden = [
      ...facts.flatMap((f) => [f.id, f.value]),
      "fact-ghost",
      "PolicyholderType",
      "Employees",
      "Buildings_SI",
      "Buildings_YN",
      "Flood_Detail",
      "MP_PropertyType",
      "Client_Address",
      "Client_Name",
      "Staff_Count",
      "Individual",
    ];
    for (const issue of result.issues) {
      for (const text of forbidden) expect(issue.message).not.toContain(text);
    }
    const clarification = result.dispositions.find((d) => d.state === "needs clarification");
    expect(clarification).toBeDefined();
    if (clarification?.state === "needs clarification") {
      for (const text of forbidden) expect(clarification.question).not.toContain(text);
    }
  });

  it("leaves an answer that is not in play out of the body", () => {
    const a = fact("Individual", "The client is an individual.");
    const b = fact("none known", "Flood detail: none known");
    const result = check([a, b], [mapped(a, question("PolicyholderType")), mapped(b, question("Flood_Detail"))]);
    expect(result.issues).toEqual([expect.objectContaining({ kind: "not-in-play", factId: b.id, blocking: false })]);
    expect(result.answers).toEqual([{ factId: a.id, name: "PolicyholderType", value: "Individual" }]);
  });

  it("refuses any value for a DropDown with no options, as Core does", () => {
    const f = fact("none known", "Flood detail: none known");
    const result = check([f], [mapped(f, question("Choice_None"))]);
    expect(result.issues).toEqual([expect.objectContaining({ kind: "misfit", blocking: true, options: [] })]);
    expect(result.answers).toEqual([]);
  });

  it("names a postcode form that does not compile as the cause", () => {
    const a = fact("AB1 2CD", "1 Sample Road, Testville, Exampleshire, AB1 2CD");
    const result = check([a], [mapped(a, { kind: "part", name: "Client_Address", part: "Postcode" })], { postcodeRegex: "(" });
    expect(result.issues).toEqual([expect.objectContaining({ kind: "postcode-form-unreadable", blocking: true, pattern: "(" })]);
  });

  it("lets the person's answer win over a mapped fact, and reports the difference", () => {
    const a = fact("Individual", "The client is an individual.");
    const b = fact("none known", "Flood detail: none known");
    const result = check([a, b], [mapped(a, question("PolicyholderType")), mapped(b, question("Flood_Detail"))], { answers: { ...BASE, PolicyholderType: "Company" } });
    expect(result.issues).toEqual([expect.objectContaining({ kind: "conflict", factId: a.id, with: null, blocking: false, name: "PolicyholderType" })]);
    expect(result.answers).toEqual([{ factId: b.id, name: "Flood_Detail", value: "none known" }]);
  });

  it("matches a trigger target by its exact name, as Core keys it", () => {
    const set = setOf([
      page(
        "Page1",
        [q("Buildings_YN", "Radio", { options: yesNo() }), q("Other_YN", "Radio", { options: yesNo() }), q("Buildings_SI", "Money")],
        [show("Buildings_SI", rule("Buildings_YN", "REGEX", "String", "^Y")), show("buildings_si", rule("Other_YN", "EQUAL", "String", "Yes"))],
      ),
    ]);
    const f = fact("250000", "Buildings sum insured: 250000");
    const result = checkMapping({ facts: [f], dispositions: [mapped(f, question("Buildings_SI"))] }, SUBMISSION, set, "FirstPremium", { now: NOW });
    expect(result.issues).toEqual([expect.objectContaining({ kind: "not-in-play", factId: f.id })]);
  });
});

describe("checkMapping: in play on the final body", () => {
  const CHAIN = `Section: No
Kind: A
Detail: some detail`;

  // Section_YN shows Page2, which holds Kind. Kind shows Detail. Kind has no trigger of its own, so a rule reads its
  // answer even when its page is hidden. When Kind leaves the body, Core's check no longer shows Detail.
  function pageSet() {
    return setOf(
      [
        page("Page1", [q("Section_YN", "Radio", { options: yesNo() }), q("Detail", "Text", { required: true })], [show("Detail", rule("Kind", "EQUAL", "String", "A"))]),
        page("Page2", [q("Kind", "DropDown", { options: [{ key: "A", value: "A" }, { key: "B", value: "B" }] })]),
      ],
      [{ action: "Show", pageName: "Page2", rules: [rule("Section_YN", "EQUAL", "String", "Yes")] }],
    );
  }

  // Section_YN shows Kind, and Kind shows Detail.
  function chainSet() {
    return setOf([
      page(
        "Page1",
        [
          q("Section_YN", "Radio", { options: yesNo() }),
          q("Kind", "DropDown", { options: [{ key: "A", value: "A" }, { key: "B", value: "B" }] }),
          q("Detail", "Text", { required: true }),
        ],
        [show("Kind", rule("Section_YN", "EQUAL", "String", "Yes")), show("Detail", rule("Kind", "EQUAL", "String", "A"))],
      ),
    ]);
  }

  it("works out the triggers again after an answer leaves the body", () => {
    const a = fact("No", "Section: No");
    const b = fact("A", "Kind: A");
    const c = fact("some detail", "Detail: some detail");
    const mapping: Mapping = { facts: [a, b, c], dispositions: [mapped(a, question("Section_YN")), mapped(b, question("Kind")), mapped(c, question("Detail"))] };
    const result = checkMapping(mapping, CHAIN, pageSet(), "FirstPremium", { now: NOW });
    expect(result.answers).toEqual([{ factId: a.id, name: "Section_YN", value: "No" }]);
    expect(result.issues).toEqual([
      expect.objectContaining({ kind: "not-in-play", factId: b.id, name: "Kind" }),
      expect.objectContaining({ kind: "not-in-play", factId: c.id, name: "Detail" }),
    ]);
  });

  it("does not ask for a gate that is itself not in play", () => {
    const a = fact("No", "Section: No");
    const c = fact("some detail", "Detail: some detail");
    const mapping: Mapping = { facts: [a, c], dispositions: [mapped(a, question("Section_YN")), mapped(c, question("Detail"))] };
    const result = checkMapping(mapping, CHAIN, chainSet(), "FirstPremium", { now: NOW });
    expect(result.issues).toEqual([expect.objectContaining({ kind: "not-in-play", factId: c.id, name: "Detail" })]);
    expect(result.answers).toEqual([{ factId: a.id, name: "Section_YN", value: "No" }]);
  });
});

describe("checkMapping: every fact ends in the body or with an issue", () => {
  // From the T6 review. P is on Page2, which shows only when X is Yes. P has no trigger of its own, so the Hide rule of
  // Q2 reads P's answer. Pass 1 hides Q2. Pass 2 takes P out, so Q2 is in play again, and its answer must go back.
  it("puts back an answer whose question is in play again after another answer leaves", () => {
    const set = setOf(
      [
        page("Page1", [q("X", "Radio", { options: yesNo() }), q("Q2", "Text")], [hide("Q2", rule("P", "EQUAL", "String", "Yes"))]),
        page("Page2", [q("P", "Radio", { options: yesNo() })]),
      ],
      [{ rules: [rule("X", "EQUAL", "String", "Yes")], action: "Show", pageName: "Page2" }],
    );
    const a = fact("Yes", "P: Yes");
    const b = fact("foo", "Q2: foo");
    const mapping: Mapping = { facts: [a, b], dispositions: [mapped(a, question("P")), mapped(b, question("Q2"))] };
    const result = checkMapping(mapping, "P: Yes\nQ2: foo", set, "FirstPremium", { now: NOW, answers: { X: "No" } });
    expect(result.answers).toEqual([{ factId: b.id, name: "Q2", value: "foo" }]);
    expect(result.issues).toEqual([expect.objectContaining({ kind: "not-in-play", factId: a.id, name: "P" })]);
  });
});

describe("checkMapping: a gate in a multi-row question", () => {
  // A rule with no row on a column of a multi-row question matches any row. The gate is the first row in play. Core
  // always gives a multi-page the row "_Row#0" (IVS:84-94), so that row is the gate.
  it("asks for a gate whose test question is a column of another multi-row question", () => {
    const set = setOf([
      page("Page1", [q("SI", "Money")], [show("SI", rule("MP_Flag", "EQUAL", "String", "Yes"))]),
      page("Page2", [q("MP", "MultiPage", { columns: [col("Kind", "Text"), col("Flag", "Radio", { options: yesNo() })] })]),
    ]);
    const f = fact("250000", "Buildings sum insured: 250000");
    const mapping: Mapping = { facts: [f], dispositions: [mapped(f, question("SI"))] };
    const gated = checkMapping(mapping, SUBMISSION, set, "FirstPremium", { now: NOW, answers: { "MP_Kind_Row#1": "x" } });
    expect(gated.issues).toEqual([expect.objectContaining({ kind: "gate", factId: f.id, gate: "MP_Flag_Row#0", gateValue: "Yes" })]);

    const answered = checkMapping(mapping, SUBMISSION, set, "FirstPremium", { now: NOW, answers: { "MP_Kind_Row#1": "x", "MP_Flag_Row#1": "No" } });
    expect(answered.issues).toEqual([expect.objectContaining({ kind: "not-in-play", factId: f.id })]);
  });

  // Core never reads row 0 of a table for a rule outside the row (in-play.ts), so an answer there opens nothing.
  it("asks for no gate in row 0 of a table, and asks for the gate in a later row", () => {
    const set = setOf([
      page("Page1", [q("SI", "Money")], [show("SI", rule("T_Flag", "EQUAL", "String", "Yes"))]),
      page("Page2", [q("T", "TableControl", { columns: [col("Kind", "Text"), col("Flag", "Radio", { options: yesNo() })] })]),
    ]);
    const f = fact("250000", "Buildings sum insured: 250000");
    const mapping: Mapping = { facts: [f], dispositions: [mapped(f, question("SI"))] };
    const one = checkMapping(mapping, SUBMISSION, set, "FirstPremium", { now: NOW, answers: { "T_Kind_Row#0": "x" } });
    expect(one.issues).toEqual([expect.objectContaining({ kind: "not-in-play", factId: f.id })]);

    const two = checkMapping(mapping, SUBMISSION, set, "FirstPremium", { now: NOW, answers: { "T_Flag_Row#0": "Yes", "T_Kind_Row#1": "x" } });
    expect(two.issues).toEqual([expect.objectContaining({ kind: "gate", factId: f.id, gate: "T_Flag_Row#1", gateValue: "Yes" })]);
  });

  it("asks for the gate in row 0 of a multi-page whose name starts with the name of a table", () => {
    const set = setOf([
      page("Page1", [q("SI", "Money")], [show("SI", rule("Prop_Units_Flag", "EQUAL", "String", "Yes"))]),
      page("Page2", [q("Prop", "TableControl", { columns: [col("Kind", "Text")] }), q("Prop_Units", "MultiPage", { columns: [col("Flag", "Radio", { options: yesNo() })] })]),
    ]);
    const f = fact("250000", "Buildings sum insured: 250000");
    const mapping: Mapping = { facts: [f], dispositions: [mapped(f, question("SI"))] };
    const result = checkMapping(mapping, SUBMISSION, set, "FirstPremium", { now: NOW });
    expect(result.issues).toEqual([expect.objectContaining({ kind: "gate", factId: f.id, gate: "Prop_Units_Flag_Row#0", gateValue: "Yes" })]);
  });
});

// Nic, 2026-11-27, T9e: one fact can answer two or more questions, each by its position or by its label. The mapping
// gives one disposition for each part, and each conversion names its part of the fact. All values are synthetic.
describe("checkMapping: a split of one fact into two or more questions", () => {
  const UPLIFT = "Day one uplift on buildings and contents: 20% & 15%";
  const uplifts = () =>
    setOf([
      page("Page1", [
        q("Bld_Uplift", "DropDown", { options: ["15", "20", "25"].map((value) => ({ key: value, value })) }),
        q("Cnt_Uplift", "DropDown", { options: ["15", "20", "25"].map((value) => ({ key: value, value })) }),
      ]),
    ]);
  const run = (dispositions: Disposition[], f: Fact) => checkMapping({ facts: [f], dispositions }, UPLIFT, uplifts(), "FirstPremium", { now: NOW });

  it("passes a split when each conversion names a part that is in the fact value, with white space folded", () => {
    const f = fact("20%  &\n15%", UPLIFT);
    const result = run(
      [
        mapped(f, question("Bld_Uplift"), "20", 'Part "20%" of the fact, the first value, for buildings.'),
        mapped(f, question("Cnt_Uplift"), "15", 'Part "15%" of the fact, the second value, for contents.'),
      ],
      f,
    );
    expect(result.issues).toEqual([]);
    expect(result.answers).toEqual([
      { factId: f.id, name: "Bld_Uplift", value: "20" },
      { factId: f.id, name: "Cnt_Uplift", value: "15" },
    ]);
    expect(result.dispositions).toHaveLength(2);
  });

  it("blocks a split when a named part is not in the fact value", () => {
    const f = fact("20% & 15%", UPLIFT);
    const result = run(
      [
        mapped(f, question("Bld_Uplift"), "25", 'Part "25%" of the fact, for buildings.'),
        mapped(f, question("Cnt_Uplift"), "15", 'Part "15%" of the fact, for contents.'),
      ],
      f,
    );
    expect(only(result.issues, "many-dispositions")).toEqual([expect.objectContaining({ factId: f.id, blocking: true })]);
  });

  it("blocks a split when a conversion names no part, or a part is missing a conversion", () => {
    const f = fact("20% & 15%", UPLIFT);
    for (const second of [mapped(f, question("Cnt_Uplift"), "15", "The second value, for contents."), mapped(f, question("Cnt_Uplift"), "15")]) {
      const result = run([mapped(f, question("Bld_Uplift"), "20", 'Part "20%" of the fact, for buildings.'), second], f);
      expect(only(result.issues, "many-dispositions")).toEqual([expect.objectContaining({ factId: f.id, blocking: true })]);
    }
  });

  it("blocks a split whose two parts go to one destination", () => {
    const f = fact("20% & 15%", UPLIFT);
    const result = run(
      [
        mapped(f, question("Bld_Uplift"), "20", 'Part "20%" of the fact.'),
        mapped(f, question("bld_uplift"), "15", 'Part "15%" of the fact.'),
      ],
      f,
    );
    expect(only(result.issues, "many-dispositions")).toEqual([expect.objectContaining({ factId: f.id, blocking: true })]);
  });

  it("gives a part that fits no option a misfit with the part as its value, and keeps the answer of the other part", () => {
    const f = fact("35% & 15%", "Day one uplift on buildings and contents: 35% & 15%");
    const result = checkMapping(
      {
        facts: [f],
        dispositions: [mapped(f, question("Bld_Uplift"), "35% uplift", 'Part "35%" of the fact, for buildings.'), mapped(f, question("Cnt_Uplift"), "15", 'Part "15%" of the fact, for contents.')],
      },
      "Day one uplift on buildings and contents: 35% & 15%",
      uplifts(),
      "FirstPremium",
      { now: NOW },
    );
    expect(result.issues).toEqual([expect.objectContaining({ kind: "misfit", factId: f.id, blocking: true, name: "Bld_Uplift", value: "35%" })]);
    expect(result.answers).toEqual([{ factId: f.id, name: "Cnt_Uplift", value: "15" }]);
  });

  // Review of T9f: a choice also compares with one trailing % removed, the fold that rule 17 of the prompt allows.
  it.each([
    ["30", "30"],
    ["30%", "30%"],
  ])("maps the part \"30%\" to the option %j, and sends %j", (option, sent) => {
    const set = setOf([
      page("Page1", [
        q("Bld_Uplift", "DropDown", { options: ["15", "20", option].map((value) => ({ key: value, value })) }),
        q("Cnt_Uplift", "DropDown", { options: ["15", "20", option].map((value) => ({ key: value, value })) }),
      ]),
    ]);
    const f = fact("30% & 15%", "Day one uplift on buildings and contents: 30% & 15%");
    const result = checkMapping(
      {
        facts: [f],
        dispositions: [mapped(f, question("Bld_Uplift"), "30% uplift", 'Part "30%" of the fact, for buildings.'), mapped(f, question("Cnt_Uplift"), "15", 'Part "15%" of the fact, for contents.')],
      },
      "Day one uplift on buildings and contents: 30% & 15%",
      set,
      "FirstPremium",
      { now: NOW },
    );
    expect(result.issues).toEqual([]);
    expect(result.answers).toEqual([
      { factId: f.id, name: "Bld_Uplift", value: sent },
      { factId: f.id, name: "Cnt_Uplift", value: "15" },
    ]);
  });
});

// Review of T9e (2026-11-27): code compares the value of each part of a split with its named part, after folds that
// code can prove. A named part matches whole tokens of the fact value, and the parts of one split differ. A misfit
// shows the fact value or the named part, never the model's value. All values are synthetic.
describe("checkMapping: the value of each part of a split", () => {
  const options = ["15", "20", "35"].map((value) => ({ key: value, value }));
  const set = () =>
    setOf([
      page("Page1", [
        q("Cnt_YN", "Radio", { options: yesNo() }),
        q("Bld_Uplift", "DropDown", { options }),
        q("Cnt_Uplift", "DropDown", { options }),
        q("Bld_Years", "Number"),
        q("Cnt_Years", "Number"),
        q("Bld_SI", "Money"),
        q("Cnt_SI", "Money"),
      ], [show("Cnt_Uplift", rule("Cnt_YN", "EQUAL", "String", "Yes"))]),
    ]);
  const run = (value: string, dispositions: (f: Fact) => Disposition[], answers: Record<string, string> = { Cnt_YN: "Yes" }) => {
    const quote = `Synthetic line | ${value}`;
    const f = fact(value, quote);
    return { f, result: checkMapping({ facts: [f], dispositions: dispositions(f) }, `Intro\n${quote}`, set(), "FirstPremium", { now: NOW, answers }) };
  };

  // Review of T9f: a part with a trailing % fits its option with the % removed. So code sends the option of each
  // named part, never the swapped values of the model.
  it("sends the option of each named part for swapped parts of choice questions", () => {
    const { f, result } = run("20% & 15%", (f) => [
      mapped(f, question("Bld_Uplift"), "15", 'Part "20%" of the fact.'),
      mapped(f, question("Cnt_Uplift"), "20", 'Part "15%" of the fact.'),
    ]);
    expect(result.issues).toEqual([]);
    expect(result.answers.filter((answer) => answer.factId === f.id)).toEqual([
      { factId: f.id, name: "Bld_Uplift", value: "20" },
      { factId: f.id, name: "Cnt_Uplift", value: "15" },
    ]);
  });

  it("gives a misfit with the named part for swapped parts that fit no option", () => {
    const { f, result } = run("40% & 45%", (f) => [
      mapped(f, question("Bld_Uplift"), "45", 'Part "40%" of the fact.'),
      mapped(f, question("Cnt_Uplift"), "40", 'Part "45%" of the fact.'),
    ]);
    expect(result.issues).toEqual([
      expect.objectContaining({ kind: "misfit", factId: f.id, blocking: true, name: "Bld_Uplift", value: "40%" }),
      expect.objectContaining({ kind: "misfit", factId: f.id, blocking: true, name: "Cnt_Uplift", value: "45%" }),
    ]);
    expect(result.answers.filter((answer) => answer.factId === f.id)).toEqual([]);
  });

  it("sends the option of the named part when the value is another option", () => {
    const { f, result } = run("20% & 15%", (f) => [
      mapped(f, question("Bld_Uplift"), "35", 'Part "20%" of the fact.'),
      mapped(f, question("Cnt_Uplift"), "15", 'Part "15%" of the fact.'),
    ]);
    expect(result.issues).toEqual([]);
    expect(result.answers).toEqual([
      { factId: f.id, name: "Bld_Uplift", value: "20" },
      { factId: f.id, name: "Cnt_Uplift", value: "15" },
    ]);
  });

  it("maps the option that the named part fits when the value differs from the part", () => {
    const { f, result } = run("20 & 15", (f) => [
      mapped(f, question("Bld_Uplift"), "35", 'Part "20" of the fact.'),
      mapped(f, question("Cnt_Uplift"), "15", 'Part "15" of the fact.'),
    ]);
    expect(result.issues).toEqual([]);
    expect(result.answers).toEqual([
      { factId: f.id, name: "Bld_Uplift", value: "20" },
      { factId: f.id, name: "Cnt_Uplift", value: "15" },
    ]);
  });

  it("blocks a number that is not its named part", () => {
    const { f, result } = run("2 & 9", (f) => [
      mapped(f, question("Bld_Years"), "999", 'Part "2" of the fact.'),
      mapped(f, question("Cnt_Years"), "9", 'Part "9" of the fact.'),
    ]);
    expect(result.issues).toEqual([expect.objectContaining({ kind: "split-value", factId: f.id, blocking: true, name: "Bld_Years" })]);
    expect(result.answers).toEqual([{ factId: f.id, name: "Cnt_Years", value: "9" }]);
  });

  it("passes a sum with no currency sign and no thousands commas, and a number with no trailing %", () => {
    const { result } = run("£250,000 / £7,500", (f) => [
      mapped(f, question("Bld_SI"), "250000", 'Part "£250,000" of the fact.'),
      mapped(f, question("Cnt_SI"), "7500.00", 'Part "£7,500" of the fact.'),
    ]);
    expect(result.issues).toEqual([]);
    const percent = run("3% & 9%", (f) => [mapped(f, question("Bld_Years"), "3", 'Part "3%" of the fact.'), mapped(f, question("Cnt_Years"), "9", 'Part "9%" of the fact.')]);
    expect(percent.result.issues).toEqual([]);
  });

  it("blocks a split whose named part is only a piece of a token of the fact value", () => {
    const { f, result } = run("13 & 9+", (f) => [
      mapped(f, question("Bld_Years"), "3", 'Part "3" of the fact.'),
      mapped(f, question("Cnt_Years"), "9", 'Part "9+" of the fact.'),
    ]);
    expect(only(result.issues, "many-dispositions")).toEqual([expect.objectContaining({ factId: f.id, blocking: true })]);
  });

  it("blocks a split whose two dispositions name the same part", () => {
    const { f, result } = run("15% & 15%", (f) => [
      mapped(f, question("Bld_Uplift"), "15", 'Part "15%" of the fact.'),
      mapped(f, question("Cnt_Uplift"), "15", 'Part "15%" of the fact.'),
    ]);
    expect(only(result.issues, "many-dispositions")).toEqual([expect.objectContaining({ factId: f.id, blocking: true })]);
  });

  it("removes only the misfit of the part that is not in play with no gate", () => {
    const { f, result } = run(
      "30% & 40%",
      (f) => [mapped(f, question("Bld_Uplift"), "30", 'Part "30%" of the fact.'), mapped(f, question("Cnt_Uplift"), "40", 'Part "40%" of the fact.')],
      { Cnt_YN: "No" },
    );
    expect(result.issues).toEqual([
      expect.objectContaining({ kind: "misfit", factId: f.id, name: "Bld_Uplift", value: "30%" }),
      expect.objectContaining({ kind: "not-in-play", factId: f.id, blocking: false, name: "Cnt_Uplift" }),
    ]);
  });

  it("gives a mapped misfit that is not a split the fact value, not the model's value", () => {
    const { f, result } = run("about a fifth", (f) => [mapped(f, question("Bld_Uplift"), "Twenty per cent", "The model's words.")]);
    expect(result.issues).toEqual([expect.objectContaining({ kind: "misfit", factId: f.id, name: "Bld_Uplift", value: "about a fifth" })]);
  });
});

// T9f (Nic, 2026-11-27): a clarification can name a calculation. Code makes it in resolve.ts. checkMapping only
// carries the name of the calculation to the decision.
describe("checkMapping: a clarification that names a calculation", () => {
  function derived(f: Fact, destination: Destination, conversion: "age at inception" | "years since"): Disposition {
    return { factId: f.id, state: "needs clarification", question: "Which band?", destination, conversion };
  }

  it("gives a misfit with the fact value and the name of the calculation for a choice question", () => {
    const f = fact("sole trader", "Business type: sole trader");
    const result = check([f], [derived(f, question("PolicyholderType"), "age at inception")]);
    expect(result.issues).toEqual([
      expect.objectContaining({ kind: "misfit", factId: f.id, blocking: true, name: "PolicyholderType", value: "sole trader", derivation: "age at inception" }),
    ]);
    expect(result.answers).toEqual([]);
  });

  it("gives a derive issue with the fact value for a number question", () => {
    const f = fact("12 employees", "Staff: 12 employees");
    const result = check([f], [derived(f, question("Employees"), "years since")]);
    expect(result.issues).toEqual([expect.objectContaining({ kind: "derive", factId: f.id, blocking: true, name: "Employees", value: "12 employees", derivation: "years since" })]);
    expect(result.answers).toEqual([]);
  });

  it("stays unresolved for a text question", () => {
    const f = fact("none known", "Flood detail: none known");
    const result = check([f], [derived(f, question("Extra_Detail"), "years since")]);
    expect(only(result.issues, "unresolved")).toHaveLength(1);
    expect(only(result.issues, "derive")).toEqual([]);
  });

  it("gives a misfit with no calculation name when the clarification names none", () => {
    const f = fact("sole trader", "Business type: sole trader");
    const result = check([f], [{ factId: f.id, state: "needs clarification", question: "q", destination: question("PolicyholderType") }]);
    expect(only(result.issues, "misfit")[0]).not.toHaveProperty("derivation");
  });
});

// Task 9k, rule 21 of the map-submission prompt (Nic, 2026-11-29): an amount and then "of which" a part. When one fact
// holds both, the question of the whole takes the amount less the part. Code checks the subtraction with the amounts of
// the fact, and code gives the value and the conversion. Synthetic amounts only.
describe("checkMapping: an \"of which\" part of one fact", () => {
  const set = () => setOf([page("Page1", [q("Cnt_SI", "Money"), q("Elec_SI", "Money"), q("Cnt_Note", "TextBox")])]);
  const run = (value: string, quote: string, dispositions: (f: Fact) => Disposition[]) => {
    const f = fact(value, quote);
    return { f, result: checkMapping({ facts: [f], dispositions: dispositions(f) }, `Intro\n${quote}`, set(), "FirstPremium", { now: NOW }) };
  };
  const VALUE = "£40,000 of which electronic equipment £12,000";
  const QUOTE = `Contents | ${VALUE}`;

  it("passes the whole less the part, with the value and the subtraction from code", () => {
    const { f, result } = run(VALUE, QUOTE, (f) => [
      mapped(f, question("Cnt_SI"), "28000.00", "40000 less the electronic equipment of 12000"),
      mapped(f, question("Elec_SI"), "12000", "Part «£12,000» of the fact, the electronic equipment."),
    ]);
    expect(result.issues).toEqual([]);
    expect(result.answers).toEqual([
      { factId: f.id, name: "Cnt_SI", value: "28000" },
      { factId: f.id, name: "Elec_SI", value: "12000" },
    ]);
    expect(result.dispositions[0]).toMatchObject({ value: "28000", conversion: "Code took the part £12,000 from the amount £40,000: 28000." });
  });

  it("passes when the conversion of the part names no part, or the whole names its amount as a part", () => {
    const { result } = run(VALUE, QUOTE, (f) => [
      mapped(f, question("Cnt_SI"), "28000", "Part «£40,000» of the fact, less the electronic equipment."),
      mapped(f, question("Elec_SI"), "12000", "The electronic equipment."),
    ]);
    expect(result.issues).toEqual([]);
  });

  it("takes the amounts from the quote when the fact value holds only the whole", () => {
    const { result } = run("£40,000", QUOTE, (f) => [
      mapped(f, question("Cnt_SI"), "28000", "40000 less 12000"),
      mapped(f, question("Elec_SI"), "12000", "The electronic equipment."),
    ]);
    expect(result.issues).toEqual([]);
    expect(result.answers.map((answer) => answer.value)).toEqual(["28000", "12000"]);
  });

  it("blocks a wrong subtraction", () => {
    const { result } = run(VALUE, QUOTE, (f) => [
      mapped(f, question("Cnt_SI"), "30000", "Part «£40,000» of the fact."),
      mapped(f, question("Elec_SI"), "12000", "Part «£12,000» of the fact."),
    ]);
    expect(result.issues).toEqual([expect.objectContaining({ kind: "sub-limit-value", blocking: true, name: "Cnt_SI" })]);
  });

  // Second review R1 (Nic, 2026-11-29): the whole takes the amount less the part only when another mapped disposition
  // of the same fact takes the part. Else the part goes to no question.
  it("blocks the whole less the part when no disposition of the fact takes the part", () => {
    const { result } = run(VALUE, QUOTE, (f) => [
      mapped(f, question("Cnt_SI"), "28000", "Part «£40,000» of the fact."),
      mapped(f, question("Elec_SI"), "10000", "Part «£12,000» of the fact."),
    ]);
    expect(result.issues).toEqual([
      expect.objectContaining({ kind: "sub-limit-value", blocking: true, name: "Cnt_SI" }),
      expect.objectContaining({ kind: "sub-limit-value", blocking: true, name: "Elec_SI" }),
    ]);
    expect(result.answers).toEqual([]);
  });

  it("blocks a single number disposition of a fact with \"of which\" whose value is not an amount of the fact", () => {
    for (const value of ["27000", "28000"]) {
      const { result } = run(VALUE, QUOTE, (f) => [mapped(f, question("Cnt_SI"), value, "40000 less 12000")]);
      expect(result.issues).toEqual([expect.objectContaining({ kind: "sub-limit-value", blocking: true, name: "Cnt_SI" })]);
      expect(result.answers).toEqual([]);
    }
    // An amount of the fact needs no proof.
    const whole = run(VALUE, QUOTE, (f) => [mapped(f, question("Cnt_SI"), "40000", "The contents sum with no sign.")]);
    expect(whole.result.issues).toEqual([]);
  });

  // Second review O4 and O5: code proves the subtraction from the quote pieces only, never from the fact value that
  // the model wrote. Third review R2: code proves it from each piece alone, so a whole and a part in two pieces give no
  // proof. Pieces could link amounts across the text that they skip.
  it("proves the subtraction from one quote piece, not from the fact value or from two pieces", () => {
    const { result } = run(VALUE, "Contents | £40,000", (f) => [
      mapped(f, question("Cnt_SI"), "28000", "40000 less 12000"),
      mapped(f, question("Elec_SI"), "12000", "The electronic equipment."),
    ]);
    expect(blockedAmounts(result)).toEqual(["Cnt_SI"]);

    const pieces = ["Contents £40,000", "of which electronic £12,000"];
    const f: Fact = { ...fact("£40,000 of which electronic £12,000", pieces.join(" … ")), quoteParts: pieces };
    const joined = checkMapping(
      {
        facts: [f],
        dispositions: [mapped(f, question("Cnt_SI"), "28000", "40000 less 12000"), mapped(f, question("Elec_SI"), "12000", "The electronic equipment.")],
      },
      `Intro\n${pieces.join("\n")}`,
      set(),
      "FirstPremium",
      { now: NOW },
    );
    expect(blockedAmounts(joined)).toEqual(["Cnt_SI"]);

    const skipped = ["Contents £40,000", "of which electronic £12,000"];
    const g: Fact = { ...fact("£40,000 of which electronic £12,000", skipped.join(" … ")), quoteParts: skipped };
    const across = checkMapping(
      {
        facts: [g],
        dispositions: [mapped(g, question("Cnt_SI"), "28000", "40000 less 12000"), mapped(g, question("Elec_SI"), "12000", "The electronic equipment.")],
      },
      "Intro\nContents £40,000\nBuildings £300,000\nof which electronic £12,000",
      set(),
      "FirstPremium",
      { now: NOW },
    );
    expect(blockedAmounts(across)).toEqual(["Cnt_SI"]);

    const pieced = ["Synthetic header", "Contents £40,000 of which electronic £12,000"];
    const h: Fact = { ...fact("£40,000 of which electronic £12,000", pieced.join(" … ")), quoteParts: pieced };
    const one = checkMapping(
      {
        facts: [h],
        dispositions: [mapped(h, question("Cnt_SI"), "28000", "40000 less 12000"), mapped(h, question("Elec_SI"), "12000", "The electronic equipment.")],
      },
      `Intro\n${pieced.join("\n")}`,
      set(),
      "FirstPremium",
      { now: NOW },
    );
    expect(one.issues).toEqual([]);
  });

  // Fourth review R1: code subtracts one part only.
  it("blocks the whole when the clause of the part holds a second part", () => {
    const text = "£40,000 of which stock £12,000 and electronic equipment £5,000";
    const set2 = () => setOf([page("Page1", [q("Cnt_SI", "Money"), q("Stock_SI", "Money"), q("Elec_SI", "Money")])]);
    const f = fact(text, `Contents ${text}`);
    const result = checkMapping(
      {
        facts: [f],
        dispositions: [
          mapped(f, question("Cnt_SI"), "28000", "40000 less 12000"),
          mapped(f, question("Stock_SI"), "12000", "Part «£12,000» of the fact."),
          mapped(f, question("Elec_SI"), "5000", "Part «£5,000» of the fact."),
        ],
      },
      `Intro\nContents ${text}`,
      set2(),
      "FirstPremium",
      { now: NOW },
    );
    expect(blockedAmounts(result)).toEqual(["Cnt_SI"]);
  });

  it("blocks the whole when another disposition names a part after the marker that is not the proven part", () => {
    const text = "£40,000 of which stock £12,000. Electronic £5,000";
    const set2 = () => setOf([page("Page1", [q("Cnt_SI", "Money"), q("Stock_SI", "Money"), q("Elec_SI", "Money")])]);
    const f = fact(text, `Contents ${text}`);
    const result = checkMapping(
      {
        facts: [f],
        dispositions: [
          mapped(f, question("Cnt_SI"), "28000", "40000 less 12000"),
          mapped(f, question("Stock_SI"), "12000", "Part «£12,000» of the fact."),
          mapped(f, question("Elec_SI"), "5000", "Part «£5,000» of the fact."),
        ],
      },
      `Intro\nContents ${text}`,
      set2(),
      "FirstPremium",
      { now: NOW },
    );
    expect(blockedAmounts(result)).toEqual(["Cnt_SI"]);
  });

  // Third review O1: the part disposition must target a number question too.
  it("blocks the whole less the part when the part goes to a question that is not a number", () => {
    const { result } = run(VALUE, QUOTE, (f) => [
      mapped(f, question("Cnt_SI"), "28000", "40000 less 12000"),
      mapped(f, question("Cnt_Note"), "12000", "The electronic equipment."),
    ]);
    expect(blockedAmounts(result)).toEqual(["Cnt_SI"]);
  });

  it("accepts a single comma right before the marker", () => {
    const text = "£40,000, of which electronic £12,000";
    const { result } = run(text, `Contents ${text}`, (f) => [
      mapped(f, question("Cnt_SI"), "28000", "40000 less 12000"),
      mapped(f, question("Elec_SI"), "12000", "The electronic equipment."),
    ]);
    expect(result.issues).toEqual([]);
  });

  it("keeps the split check when the fact has no \"of which\"", () => {
    const { result } = run("£40,000 & £12,000", "Contents | £40,000 & £12,000", (f) => [
      mapped(f, question("Cnt_SI"), "28000", "Part «£40,000» of the fact."),
      mapped(f, question("Elec_SI"), "12000", "Part «£12,000» of the fact."),
    ]);
    expect(result.issues).toEqual([expect.objectContaining({ kind: "split-value", blocking: true, name: "Cnt_SI" })]);
  });

  it("blocks the whole less the part on a question that is not a number", () => {
    const { result } = run(VALUE, QUOTE, (f) => [
      mapped(f, question("Cnt_Note"), "28000", "40000 less 12000"),
      mapped(f, question("Elec_SI"), "12000", "Part «£12,000» of the fact."),
    ]);
    expect(only(result.issues, "split-value")).toEqual([expect.objectContaining({ blocking: true, name: "Cnt_Note" })]);
  });
});

// Task 9m, sub-task 3 (Nic, 2026-11-29, "Sum insured means Yes"). A sum insured for a cover is an explicit Yes to the
// gate question of that cover. One fact then gives the amount to its own question and Yes to the gate. Code accepts
// the extra gate Yes only within fixed limits. Code cannot prove that the gate belongs to the cover. Synthetic data.
describe("checkMapping: a gate Yes beside the sum insured of the same fact", () => {
  const GATE_YES = "A sum insured for the cover means that the cover is required.";
  const set = () =>
    setOf([
      page("Page1", [
        q("Cover_YN", "Radio", { options: yesNo() }),
        q("Other_YN", "Radio", { options: [{ key: "yes", value: "yes" }, { key: "NO", value: "NO" }] }),
        q("Cover_SI", "Money"),
        q("Odd_YN", "Radio", { options: [...yesNo(), { key: "Unknown", value: "Unknown" }] }),
        q("Cover_Note", "TextBox"),
      ]),
    ]);
  const QUOTE = "Loss of licence sum insured | £100,000";
  const run = (dispositions: (f: Fact) => Disposition[], value = "£100,000", quote = QUOTE) => {
    const f = fact(value, quote);
    return { f, result: checkMapping({ facts: [f], dispositions: dispositions(f) }, `Intro\n${quote}`, set(), "FirstPremium", { now: NOW }) };
  };
  const many = (result: ReturnType<typeof run>["result"], f: Fact) => only(result.issues, "many-dispositions").filter((issue) => issue.factId === f.id);

  it("accepts the gate Yes beside the sum, and sends both answers", () => {
    const { f, result } = run((f) => [mapped(f, question("Cover_SI"), "100000", "The sum with no currency sign."), mapped(f, question("Cover_YN"), "Yes", GATE_YES)]);
    expect(result.issues).toEqual([]);
    expect(result.answers).toEqual([
      { factId: f.id, name: "Cover_SI", value: "100000" },
      { factId: f.id, name: "Cover_YN", value: "Yes" },
    ]);
  });

  it("accepts a Yes and No question whose options differ in case only", () => {
    const { result } = run((f) => [mapped(f, question("Cover_SI"), "100000", "The sum with no currency sign."), mapped(f, question("Other_YN"), "yes", GATE_YES)]);
    expect(kinds(result.issues)).not.toContain("many-dispositions");
  });

  it("(a) refuses a value other than Yes", () => {
    const { f, result } = run((f) => [mapped(f, question("Cover_SI"), "100000", "The sum with no currency sign."), mapped(f, question("Cover_YN"), "No", GATE_YES)]);
    expect(many(result, f)).toHaveLength(1);
  });

  it("(b) refuses a question whose options are not exactly Yes and No", () => {
    for (const name of ["Odd_YN", "Cover_Note"]) {
      const { f, result } = run((f) => [mapped(f, question("Cover_SI"), "100000", "The sum with no currency sign."), mapped(f, question(name), "Yes", GATE_YES)]);
      expect(many(result, f), name).toHaveLength(1);
    }
  });

  it("(c) refuses another conversion", () => {
    for (const conversion of [undefined, "The cover is required.", `${GATE_YES} The broker asks for it.`]) {
      const { f, result } = run((f) => [mapped(f, question("Cover_SI"), "100000", "The sum with no currency sign."), mapped(f, question("Cover_YN"), "Yes", conversion)]);
      expect(many(result, f), String(conversion)).toHaveLength(1);
    }
  });

  it("(d) refuses a fact with no amount in a quote piece", () => {
    const { f, result } = run((f) => [mapped(f, question("Cover_Note"), "Required"), mapped(f, question("Cover_YN"), "Yes", GATE_YES)], "Required", "Loss of licence cover | Required");
    expect(many(result, f)).toHaveLength(1);
  });

  it("(e) refuses two gate Yes dispositions on one fact", () => {
    const { f, result } = run((f) => [
      mapped(f, question("Cover_SI"), "100000"),
      mapped(f, question("Cover_YN"), "Yes", GATE_YES),
      mapped(f, question("Other_YN"), "yes", GATE_YES),
    ]);
    expect(many(result, f)).toHaveLength(1);
  });

  // Review of Task 9m, R1: the gate Yes stands only beside mapped dispositions of the same fact, none to the gate, and
  // one to a number question whose value is an amount of the fact.
  it("R1 refuses the gate Yes beside a second answer to the same gate", () => {
    const { f, result } = run((f) => [mapped(f, question("Cover_YN"), "No", "The cover is not required."), mapped(f, question("Cover_YN"), "Yes", GATE_YES)]);
    expect(many(result, f)).toHaveLength(1);
  });

  it("R1 refuses the gate Yes beside an answer to an unrelated Yes and No question", () => {
    const { f, result } = run((f) => [mapped(f, question("Other_YN"), "NO", "The broker says no."), mapped(f, question("Cover_YN"), "Yes", GATE_YES)]);
    expect(many(result, f)).toHaveLength(1);
  });

  it("R1 refuses the gate Yes beside a disposition that is not mapped", () => {
    const { f, result } = run((f) => [{ factId: f.id, state: "not relevant", reason: "A note." }, mapped(f, question("Cover_YN"), "Yes", GATE_YES)]);
    expect(many(result, f)).toHaveLength(1);
  });

  it("R1 refuses the gate Yes when the number value is no amount of the fact", () => {
    const { f, result } = run((f) => [mapped(f, question("Cover_SI"), "50000", "Half of the sum."), mapped(f, question("Cover_YN"), "Yes", GATE_YES)]);
    expect(many(result, f)).toHaveLength(1);
  });

  // Review R5: the fact value is model text. The amount must be in a quote piece that holds the value.
  it("R5 refuses the gate Yes when the amount is only in the fact value", () => {
    const { f, result } = run(
      (f) => [mapped(f, question("Cover_SI"), "100000"), mapped(f, question("Cover_YN"), "Yes", GATE_YES)],
      "100000",
      "Loss of licence cover | Required",
    );
    expect(many(result, f)).toHaveLength(1);
  });

  // O1: under extract-facts rule 10 the label can be a quote piece. An amount in the label piece only is no amount of
  // the fact.
  it("O1 refuses the gate Yes when only the label piece holds an amount", () => {
    const f: Fact = { ...fact("Required", "Section 5 limit £2,000,000 … Required"), quoteParts: ["Section 5 limit £2,000,000", "Required"] };
    const result = checkMapping(
      { facts: [f], dispositions: [mapped(f, question("Cover_SI"), "2000000", "The limit with no currency sign."), mapped(f, question("Cover_YN"), "Yes", GATE_YES)] },
      "Intro\nSection 5 limit £2,000,000\nRequired",
      set(),
      "FirstPremium",
      { now: NOW },
    );
    expect(only(result.issues, "many-dispositions").filter((issue) => issue.factId === f.id)).toHaveLength(1);
  });
});

// Task 9n, sub-task 3 (Nic, 2026-11-29): a provable join of the proposer name and the trading name. Sub-task C: one
// condition answer beside the direct answers of a fact. Synthetic set and text only.
const JOIN_TEXT = `Proposer: Alan Example
Trading name: The Sample Arms
Other name: Sample Holdings
Short name: A. Example
Roof: natural slate, 100% pitched
Terrorism sum insured: £100,000
Flat roof: No
Activity | Disco, 1 per week
Nearest tree | 20 metres from the building
Storeys | 2
Contents cover: GBP 40,000
Sum insured | 250000
Claim free years: 3 & 9+
Contents: £40,000`;

function joinSet() {
  const options = (values: string[]) => values.map((value) => ({ key: value, value }));
  return setOf([
    page("P", [
      q("Insured_Name", "Client.CompanyName"),
      q("Trade", "Text"),
      q("Notes", "Text"),
      q("Roof", "DropDown", { options: options(["Slate", "Tile"]) }),
      q("FlatRoof", "Radio", { options: yesNo() }),
      q("RoofPct", "DropDown", { options: options(["0%", "1% to 25%"]) }),
      q("Terrorism", "Radio", { options: yesNo() }),
      q("TerrorismSI", "Money"),
      q("Sum", "Money"),
      q("BldCF", "DropDown", { options: options(["3 years", "9+ years"]) }),
      q("CntCF", "DropDown", { options: options(["3 years", "9+ years"]) }),
      q("ContentsSI", "Money"),
      q("ContentsCover", "DropDown", { options: options(["Required", "Not required"]) }),
      q("RoofOther", "DropDown", { options: options(["Slate", "Tile"]) }),
      q("Listed", "Radio", { options: yesNo() }),
    ]),
  ]);
}

function joinCheck(facts: Fact[], dispositions: Disposition[]) {
  return checkMapping({ facts, dispositions }, JOIN_TEXT, joinSet(), "FirstPremium", { now: NOW });
}

const JOIN_NAME = question("Insured_Name");
const JOINED = "Alan Example t/as The Sample Arms";

describe("checkMapping: the join of the proposer name and the trading name (Task 9n)", () => {
  const name = () => fact("Alan Example", "Proposer: Alan Example");
  const trading = () => fact("The Sample Arms", "Trading name: The Sample Arms");

  it("accepts the join on a Client.CompanyName question, gives the same answer from both facts, and fills the conversion of code", () => {
    const [a, b] = [name(), trading()];
    const result = joinCheck([a, b], [mapped(a, JOIN_NAME, JOINED, "joined"), mapped(b, JOIN_NAME, JOINED, "joined")]);
    expect(result.issues).toEqual([]);
    expect(result.answers.filter((answer) => answer.name === "Insured_Name").map((answer) => answer.value)).toEqual([JOINED, JOINED]);
    for (const disposition of result.dispositions) expect(disposition).toMatchObject({ conversion: "Code joined the proposer name and the trading name with t/as. The order of the two facts in the submission decides which name is the trading name." });
  });

  it("accepts the join with white space folded, and beside one direct answer of a fact", () => {
    const [a, b] = [name(), trading()];
    const result = joinCheck([a, b], [mapped(a, JOIN_NAME, "Alan  Example t/as\nThe Sample Arms", "j"), mapped(b, JOIN_NAME, JOINED, "j"), mapped(b, question("Trade"), "The Sample Arms")]);
    expect(result.issues).toEqual([]);
  });

  // Task 9ak: the join accepts t/a, t/as, and trading as, in any case, and code sends the one form t/as.
  it("accepts the markers t/a, t/as, and trading as in any case, and sends the value with t/as", () => {
    for (const value of ["Alan Example trading as The Sample Arms", "Alan Example t/a The Sample Arms", "Alan Example T/AS The Sample Arms", "Alan Example Trading  As The Sample Arms", "Alan Example T/a The Sample Arms"]) {
      const [a, b] = [name(), trading()];
      const result = joinCheck([a, b], [mapped(a, JOIN_NAME, value, "j"), mapped(b, JOIN_NAME, value, "j")]);
      expect(result.issues, value).toEqual([]);
      expect(result.answers.filter((answer) => answer.name === "Insured_Name").map((answer) => answer.value), value).toEqual([JOINED, JOINED]);
      for (const disposition of result.dispositions) expect(disposition, value).toMatchObject({ value: JOINED, conversion: JOIN_CONVERSION });
    }
  });

  it("accepts two dispositions that use different markers", () => {
    const [a, b] = [name(), trading()];
    const result = joinCheck([a, b], [mapped(a, JOIN_NAME, "Alan Example t/a The Sample Arms", "j"), mapped(b, JOIN_NAME, "Alan Example trading as The Sample Arms", "j")]);
    expect(result.issues).toEqual([]);
    expect(result.answers.filter((answer) => answer.name === "Insured_Name").map((answer) => answer.value)).toEqual([JOINED, JOINED]);
  });

  it("refuses a join whose names are not the two fact values", () => {
    for (const value of ["Alan Example t/a The Other Arms", "Alan Sample trading as The Sample Arms", "alan example t/as the sample arms", "Alan Example t/as t/a The Sample Arms"]) {
      const [a, b] = [name(), trading()];
      const result = joinCheck([a, b], [mapped(a, JOIN_NAME, value, "j"), mapped(b, JOIN_NAME, value, "j")]);
      expect(only(result.issues, "join-value").map((issue) => issue.factId), value).toEqual([a.id, b.id]);
      expect(result.answers.filter((answer) => answer.name === "Insured_Name"), value).toEqual([]);
    }
  });

  it("refuses a value that is not in a quote piece of its own fact", () => {
    const a = fact("Alan Example", "Short name: A. Example");
    const b = trading();
    const result = joinCheck([a, b], [mapped(a, JOIN_NAME, JOINED, "j"), mapped(b, JOIN_NAME, JOINED, "j")]);
    expect(only(result.issues, "join-value")).toHaveLength(2);
  });

  it("refuses the join when a third fact maps the same value to the question", () => {
    const [a, b] = [name(), trading()];
    const c = fact("Sample Holdings", "Other name: Sample Holdings");
    const result = joinCheck([a, b, c], [mapped(a, JOIN_NAME, JOINED, "j"), mapped(b, JOIN_NAME, JOINED, "j"), mapped(c, JOIN_NAME, JOINED, "j")]);
    expect(only(result.issues, "join-value").map((issue) => issue.factId)).toEqual([a.id, b.id, c.id]);
  });

  it("refuses the join on a question that is not a Client.CompanyName control", () => {
    const [a, b] = [name(), trading()];
    const result = joinCheck([a, b], [mapped(a, question("Notes"), JOINED, "j"), mapped(b, question("Notes"), JOINED, "j")]);
    expect(only(result.issues, "join-value")).toHaveLength(2);
  });

  // Order matters: the name fact comes before the trading name fact in the list of facts, which is the order of the
  // submission. Code cannot tell the two roles apart by their text, so a reversed list is refused.
  it("refuses the join when the trading name fact comes before the name fact in the list of facts", () => {
    const b = trading();
    const a = name();
    const result = joinCheck([b, a], [mapped(b, JOIN_NAME, JOINED, "j"), mapped(a, JOIN_NAME, JOINED, "j")]);
    expect(only(result.issues, "join-value")).toHaveLength(2);
  });

  it("refuses a fact with two join dispositions", () => {
    const [a, b] = [name(), trading()];
    const result = joinCheck([a, b], [mapped(a, JOIN_NAME, JOINED, "j"), mapped(a, JOIN_NAME, JOINED, "j"), mapped(b, JOIN_NAME, JOINED, "j")]);
    expect(result.issues.some((issue) => issue.blocking)).toBe(true);
    expect(result.answers.filter((answer) => answer.name === "Insured_Name")).toEqual([]);
  });

  it("keeps a single value with t/as that is the fact value as it is", () => {
    const a = fact("Alan Example t/as The Sample Arms", "Proposer: Alan Example\nTrading name: The Sample Arms");
    expect(joinCheck([a], [mapped(a, question("Notes"), "Alan Example t/as The Sample Arms")]).issues).toEqual([]);
  });
});

describe("checkMapping: one condition answer beside the direct answers of a fact (Task 9n)", () => {
  const roof = () => fact("natural slate, 100% pitched", "Roof: natural slate, 100% pitched");
  const STEP = "100% pitched, so no part of the roof is flat";

  it("accepts a direct answer and one condition answer with a step", () => {
    const r = roof();
    const result = joinCheck([r], [mapped(r, question("Roof"), "Slate", "Natural slate is Slate."), mapped(r, question("FlatRoof"), "No", STEP)]);
    expect(result.issues).toEqual([]);
    expect(result.answers.map((answer) => [answer.name, answer.value])).toEqual([
      ["Roof", "Slate"],
      ["FlatRoof", "No"],
    ]);
  });

  // Review R1 of Task 9n: with two dispositions, the other one was never checked as a direct answer. Probes.
  it("R1 keeps many-dispositions for a split of two choice questions with plain conversions (the rule 17 case)", () => {
    const f = fact("3 & 9+", "Claim free years: 3 & 9+");
    const result = joinCheck([f], [mapped(f, question("BldCF"), "9+ years", "Buildings have 9+ years."), mapped(f, question("CntCF"), "3 years", "Contents have 3 years.")]);
    expect(kinds(result.issues)).toContain("many-dispositions");
  });

  it("R1 keeps many-dispositions when the other disposition is not a direct answer of the fact", () => {
    const r = roof();
    const result = joinCheck([r], [mapped(r, question("Roof"), "Tile", "A roof."), mapped(r, question("FlatRoof"), "Yes", "A step.")]);
    expect(kinds(result.issues)).toContain("many-dispositions");
  });

  it("R1 keeps many-dispositions for a condition answer beside an answer to a number question, with any value", () => {
    const f = fact("£40,000", "Contents: £40,000");
    const result = joinCheck([f], [mapped(f, question("ContentsSI"), "40000", "No sign."), mapped(f, question("ContentsCover"), "Required", "A sum means cover.")]);
    expect(kinds(result.issues)).toContain("many-dispositions");
  });

  it("R1 accepts a direct answer that is the fact value, folded, beside a condition answer", () => {
    const r = fact("Slate", "Roof: natural slate, 100% pitched");
    const result = joinCheck([r], [mapped(r, question("Roof"), "slate"), mapped(r, question("FlatRoof"), "No", STEP)]);
    expect(kinds(result.issues)).not.toContain("many-dispositions");
  });

  it("R1 keeps many-dispositions for a condition answer beside two direct answers", () => {
    const r = roof();
    const result = joinCheck([r], [mapped(r, question("Roof"), "Slate", "c"), mapped(r, question("Trade"), "slate", "c"), mapped(r, question("FlatRoof"), "No", STEP)]);
    expect(kinds(result.issues)).toContain("many-dispositions");
  });

  // Review O5 of Task 9n: two questions with a shared option are two direct answers, not a direct answer and a step.
  it("O5 keeps many-dispositions when the condition question and the direct question share an option value", () => {
    const r = roof();
    expect(kinds(joinCheck([r], [mapped(r, question("Roof"), "Slate", "c"), mapped(r, question("RoofOther"), "Tile", STEP)]).issues)).toContain("many-dispositions");
    const y = fact("No", "Flat roof: No");
    expect(kinds(joinCheck([y], [mapped(y, question("FlatRoof"), "No"), mapped(y, question("Listed"), "Yes", STEP)]).issues)).toContain("many-dispositions");
  });

  // Review O6: a fact with an amount in a quote piece stays on the gate path of Task 9m.
  it("O6 keeps many-dispositions when a quote piece of the fact holds an amount", () => {
    const f = fact("£40,000", "Contents: £40,000");
    const result = joinCheck([f], [mapped(f, question("Trade"), "£40,000"), mapped(f, question("FlatRoof"), "No", STEP)]);
    expect(kinds(result.issues)).toContain("many-dispositions");
  });

  // Review O9 of Task 9n: the O6 guard counts a money amount only, so a count, a distance, or a number of storeys does
  // not refuse a condition answer.
  it.each([
    ["£40,000", "Contents: £40,000"],
    ["GBP 40,000", "Contents cover: GBP 40,000"],
    ["250000", "Sum insured | 250000"],
  ])("O9 keeps many-dispositions for a money amount: %s", (value, quote) => {
    const f = fact(value, quote);
    expect(kinds(joinCheck([f], [mapped(f, question("Trade"), value), mapped(f, question("FlatRoof"), "No", STEP)]).issues)).toContain("many-dispositions");
  });

  it.each([
    ["Disco, 1 per week", "Activity | Disco, 1 per week"],
    ["20 metres from the building", "Nearest tree | 20 metres from the building"],
    ["2", "Storeys | 2"],
  ])("O9 accepts a condition answer beside a number that is no money amount: %s", (value, quote) => {
    const f = fact(value, quote);
    const result = joinCheck([f], [mapped(f, question("Trade"), value), mapped(f, question("Listed"), "Yes", STEP)]);
    expect(kinds(result.issues)).not.toContain("many-dispositions");
    expect(result.answers.map((answer) => answer.name)).toEqual(["Trade", "Listed"]);
  });

  it("(a) keeps many-dispositions when no disposition goes to a Yes or No or choice question", () => {
    const r = roof();
    const result = joinCheck([r], [mapped(r, question("Trade"), "slate", "c"), mapped(r, question("Notes"), "pitched", "c")]);
    expect(kinds(result.issues)).toContain("many-dispositions");
  });

  it("(b) keeps many-dispositions when the condition answer has no conversion, or the gate sentence", () => {
    const r = roof();
    expect(kinds(joinCheck([r], [mapped(r, question("Trade"), "slate", "c"), mapped(r, question("FlatRoof"), "No")]).issues)).toContain("many-dispositions");
    const g = roof();
    const gate = "A sum insured for the cover means that the cover is required.";
    expect(kinds(joinCheck([g], [mapped(g, question("Trade"), "slate", "c"), mapped(g, question("FlatRoof"), "No", gate)]).issues)).toContain("many-dispositions");
    const e = roof();
    expect(kinds(joinCheck([e], [mapped(e, question("Trade"), "slate", "c"), mapped(e, question("FlatRoof"), "No", "  ")]).issues)).toContain("many-dispositions");
  });

  it("(c) keeps many-dispositions when another disposition of the fact is not mapped", () => {
    const r = roof();
    const result = joinCheck([r], [{ factId: r.id, state: "needs clarification", question: "Which roof?" }, mapped(r, question("FlatRoof"), "No", STEP)]);
    expect(kinds(result.issues)).toContain("many-dispositions");
  });

  it("(d) keeps many-dispositions when two dispositions have the same destination", () => {
    const r = roof();
    const result = joinCheck([r], [mapped(r, question("FlatRoof"), "No", STEP), mapped(r, question("FlatRoof"), "No", STEP)]);
    expect(kinds(result.issues)).toContain("many-dispositions");
  });

  it("(e) keeps many-dispositions for two condition answers beside a direct answer", () => {
    const r = roof();
    const result = joinCheck([r], [mapped(r, question("Roof"), "Slate", "c"), mapped(r, question("FlatRoof"), "No", STEP), mapped(r, question("RoofPct"), "0%", "No part is flat, so 0%.")]);
    expect(kinds(result.issues)).toContain("many-dispositions");
  });

  // The three limits that keep the checks of other tasks in force (found when the condition path weakened the split
  // and gate tests of T9e and Task 9m).
  it("keeps many-dispositions when a disposition names a part, so that a split stays on the split check", () => {
    const r = roof();
    const result = joinCheck([r], [mapped(r, question("Roof"), "Tile", "Part «slate» of the fact."), mapped(r, question("FlatRoof"), "No", STEP)]);
    expect(kinds(result.issues)).toContain("many-dispositions");
  });

  it("keeps many-dispositions for a Yes beside an answer to a number question, or any disposition with the gate sentence", () => {
    const s = fact("£100,000", "Terrorism sum insured: £100,000");
    expect(kinds(joinCheck([s], [mapped(s, question("Sum"), "100000", "c"), mapped(s, question("FlatRoof"), "Yes", "The cover is required.")]).issues)).toContain("many-dispositions");
    const t = fact("£100,000", "Terrorism sum insured: £100,000");
    const gate = "A sum insured for the cover means that the cover is required.";
    expect(kinds(joinCheck([t], [mapped(t, question("FlatRoof"), "No", "c"), mapped(t, question("Terrorism"), "Yes", gate)]).issues)).toContain("many-dispositions");
  });

  it("keeps many-dispositions when the condition value is copied from the fact value", () => {
    const r = fact("Slate, 3 & 9+", "Roof: natural slate, 100% pitched");
    const result = joinCheck([r], [mapped(r, question("Trade"), "x", "c"), mapped(r, question("Roof"), "slate", "c")]);
    expect(kinds(result.issues)).toContain("many-dispositions");
  });

  it("(e) does not combine a condition answer with the gate Yes of a sum insured on the same fact", () => {
    const s = fact("£100,000", "Terrorism sum insured: £100,000");
    const gate = "A sum insured for the cover means that the cover is required.";
    const result = joinCheck([s], [mapped(s, question("TerrorismSI"), "100000", "c"), mapped(s, question("Terrorism"), "Yes", gate), mapped(s, question("FlatRoof"), "No", "c")]);
    expect(kinds(result.issues)).toContain("many-dispositions");
  });
});

// Task 9r, sub-task 1 (Nic, 2026-11-30): an "of which" part in a second fact. The submission gives the whole on one line
// and "Of which" the part on the next line, and the model gives two facts. Code proves the subtraction across the two
// facts only within the limits of Task 9k, and only when the two quotes stand next to each other in the submission.
// A wrong value in the body is worse than an open decision, so any doubt gives no proof and the behaviour before the
// task. Synthetic amounts and labels only. The layout copies the form of a PDF transcript in layout mode.
describe('checkMapping: an "of which" part in a second fact (Task 9r)', () => {
  const set = () =>
    setOf([page("Page1", [q("Cnt_SI", "Money"), q("Elec_SI", "Money"), q("Stock_SI", "Money"), q("Cnt_Note", "TextBox"), q("Cnt_YN", "Radio", { options: yesNo() }), q("Elec_YN", "Radio", { options: yesNo() })])]);
  const WHOLE = "Unspecified Contents, Sum insured (£) 31,450";
  const PART = "Of which electronic equipment (£) 3,000";
  const LAYOUT = `Synthetic proposal\nUnspecified Contents, Sum insured (£)        31,450\nOf which electronic equipment (£)             3,000\nDeclarations follow\n`;
  const facts = (wholeQuote = WHOLE, partQuote = PART, wholeValue = "31,450", partValue = "3,000") => {
    const a: Fact = { id: "fa", topic: "risk", label: "Contents", value: wholeValue, source: "submission", quote: wholeQuote };
    const b: Fact = { id: "fb", topic: "risk", label: "Electronic equipment", value: partValue, source: "submission", quote: partQuote };
    return [a, b] as const;
  };
  const run = (
    wholeValue: string,
    options: { text?: string; wholeQuote?: string; partQuote?: string; partDestination?: string; partValue?: string; wholeFact?: string; partFact?: string; extra?: Fact[] } = {},
  ) => {
    const [a, b] = facts(options.wholeQuote, options.partQuote, options.wholeFact, options.partFact);
    const all = [a, b, ...(options.extra ?? [])];
    const dispositions: Disposition[] = [
      mapped(a, question("Cnt_SI"), wholeValue, "The contents sum insured with no sign or comma."),
      mapped(b, question(options.partDestination ?? "Elec_SI"), options.partValue ?? "3000", "The part with no sign or comma."),
      ...(options.extra ?? []).map((extra) => ({ factId: extra.id, state: "not relevant", reason: "A detail with no question." }) as Disposition),
    ];
    return checkMapping({ facts: all, dispositions }, options.text ?? LAYOUT, set(), "FirstPremium", { now: NOW });
  };
  // No proof: the whole amount goes to the question of the whole as before the task. A "£3k" part still gets the
  // sub-limit-value of Task 9k on its own question, because 3000 is no amount of its fact.
  // Review R1 (2026-11-30): with no proof, the whole of a fact that "of which" follows in the submission blocks with
  // sub-limit-value, so the whole never goes to the body unseen.
  const blocked = (result: ReturnType<typeof run>, whole: string) => {
    expect(only(result.issues, "sub-limit-value").filter((issue) => issue.factId === "fa")).toEqual([expect.objectContaining({ blocking: true, name: "Cnt_SI" })]);
    expect(result.answers).not.toContainEqual({ factId: "fa", name: "Cnt_SI", value: whole });
  };
  const noProof = (result: ReturnType<typeof run>, whole: string) => {
    expect(only(result.issues, "sub-limit-value").filter((issue) => issue.factId === "fa")).toEqual([]);
    expect(result.answers).toContainEqual({ factId: "fa", name: "Cnt_SI", value: whole });
  };

  it("passes the whole less the part, with the value and the subtraction from code", () => {
    const result = run("28450");
    expect(result.issues).toEqual([]);
    expect(result.answers).toEqual([
      { factId: "fa", name: "Cnt_SI", value: "28450" },
      { factId: "fb", name: "Elec_SI", value: "3000" },
    ]);
    expect(result.dispositions[0]).toMatchObject({ value: "28450", conversion: "Code took the part 3,000 from the amount 31,450: 28450." });
  });

  it("blocks the whole amount on the question of the whole with sub-limit-value, and keeps the part", () => {
    const result = run("31450");
    expect(result.issues).toEqual([expect.objectContaining({ kind: "sub-limit-value", factId: "fa", blocking: true, name: "Cnt_SI" })]);
    expect(result.answers).toEqual([{ factId: "fb", name: "Elec_SI", value: "3000" }]);
  });

  it("blocks any other value on the question of the whole", () => {
    const result = run("30000");
    expect(only(result.issues, "sub-limit-value")).toEqual([expect.objectContaining({ factId: "fa", blocking: true, name: "Cnt_SI" })]);
  });

  it("proves a part on the same line, right after the whole", () => {
    const text = "Synthetic proposal\nContents £31,450 of which electronic £3,000\n";
    const result = run("28450", { text, wholeQuote: "Contents £31,450", partQuote: "of which electronic £3,000", partFact: "£3,000", wholeFact: "£31,450" });
    expect(result.issues).toEqual([]);
    expect(result.answers.map((answer) => answer.value)).toEqual(["28450", "3000"]);
  });

  it("proves the rows of a markdown table, with the cell borders between the whole and the part", () => {
    const text = "| | |\n|---|---|\n| Contents sum insured | £31,450 |\n| Of which electronic equipment | £3,000 |\n";
    const result = run("28450", { text, wholeQuote: "Contents sum insured | £31,450", partQuote: "Of which electronic equipment | £3,000", wholeFact: "£31,450", partFact: "£3,000" });
    expect(result.issues).toEqual([]);
    const blocked = run("31450", { text, wholeQuote: "Contents sum insured | £31,450", partQuote: "Of which electronic equipment | £3,000", wholeFact: "£31,450", partFact: "£3,000" });
    expect(only(blocked.issues, "sub-limit-value")).toHaveLength(1);
  });

  it("gives no proof when the quote of the part does not start with \"of which\"", () => {
    const text = LAYOUT.replace("Of which electronic", "Electronic");
    noProof(run("31450", { text, partQuote: "Electronic equipment (£) 3,000" }), "31450");
    const later = LAYOUT.replace("Of which electronic equipment", "Electronic, of which equipment");
    noProof(run("31450", { text: later, partQuote: "Electronic, of which equipment (£) 3,000" }), "31450");
  });

  it("gives no proof when another line stands between the whole and the part", () => {
    const text = "Synthetic proposal\nUnspecified Contents, Sum insured (£)        31,450\nStock (£)                                     1,000\nOf which electronic equipment (£)             3,000\n";
    const stock: Fact = { id: "fs", topic: "risk", label: "Stock", value: "1,000", source: "submission", quote: "Stock (£) 1,000" };
    noProof(run("31450", { text, extra: [stock] }), "31450");
    noProof(run("31450", { text }), "31450");
  });

  it("gives no proof when a blank line or other text stands between the whole and the part", () => {
    blocked(run("31450", { text: LAYOUT.replace("31,450\n", "31,450\n\n") }), "31450");
    blocked(run("31450", { text: LAYOUT.replace("31,450\n", "31,450   (see note)\n") }), "31450");
  });

  it("gives no proof for different currencies", () => {
    const text = "Synthetic proposal\nContents sum insured £31,450\nOf which electronic equipment $3,000\n";
    blocked(run("31450", { text, wholeQuote: "Contents sum insured £31,450", partQuote: "Of which electronic equipment $3,000", wholeFact: "£31,450", partFact: "$3,000" }), "31450");
    const coded = "Synthetic proposal\nContents sum insured (USD) 31,450\nOf which electronic equipment (£) 3,000\n";
    blocked(run("31450", { text: coded, wholeQuote: "Contents sum insured (USD) 31,450", partQuote: "Of which electronic equipment (£) 3,000" }), "31450");
  });

  it("gives no proof when neither amount names a currency", () => {
    const text = "Synthetic proposal\nContents 31,450\nOf which electronic equipment 3,000\n";
    blocked(run("31450", { text, wholeQuote: "Contents 31,450", partQuote: "Of which electronic equipment 3,000" }), "31450");
  });

  it("gives no proof for a part that is not less than the whole", () => {
    const text = LAYOUT.replace("31,450", " 2,000");
    blocked(run("2000", { text, wholeQuote: "Unspecified Contents, Sum insured (£) 2,000", wholeFact: "2,000" }), "2000");
  });

  it("gives no proof when the part goes to a question that is not a number", () => {
    const result = run("31450", { partDestination: "Cnt_Note", partValue: "3,000" });
    blocked(result, "31450");
  });

  it("gives no proof when the part goes to the question of the whole", () => {
    // The part on the question of the whole blocks too, so neither amount goes to the body.
    const result = run("31450", { partDestination: "Cnt_SI" });
    expect(only(result.issues, "sub-limit-value").map((issue) => [issue.factId, "name" in issue ? issue.name : null])).toEqual([
      ["fa", "Cnt_SI"],
      ["fb", "Cnt_SI"],
    ]);
    expect(result.answers.filter((answer) => answer.name === "Cnt_SI")).toEqual([]);
  });

  it("gives no proof when the fact values are not the amounts of the quotes", () => {
    blocked(run("31450", { wholeFact: "31,000" }), "31450");
    blocked(run("31450", { partFact: "2,000", partValue: "2000" }), "31450");
  });

  // The limits of Task 9k on the clause of the part.
  it("gives no proof for a second amount, a limit word, a unit, or a second part", () => {
    const cases: [string, string][] = [
      ["Of which electronic equipment (£) 3,000 and stock (£) 1,000", "Of which electronic equipment (£) 3,000 and stock (£) 1,000"],
      ["Of which any one item (£) 3,000", "Of which any one item (£) 3,000"],
      ["Of which electronic equipment (£) 3,000 per item", "Of which electronic equipment (£) 3,000 per item"],
      ["Of which none is stock (£) 3,000", "Of which none is stock (£) 3,000"],
      ["Of which electronic equipment, computers, and tills (£) 3,000", "Of which electronic equipment, computers, and tills (£) 3,000"],
      ["Of which electronic equipment £3k", "Of which electronic equipment £3k"],
    ];
    for (const [line, quote] of cases) {
      const text = `Synthetic proposal\nUnspecified Contents, Sum insured (£)        31,450\n${line}\n`;
      blocked(run("31450", { text, partQuote: quote, partFact: quote.includes("£3k") ? "£3k" : "3,000" }), "31450");
    }
  });

  it("gives no proof when a second \"of which\" line follows the part", () => {
    const text = `${LAYOUT.split("Declarations")[0]}Of which stock (£)                            1,000\n`;
    blocked(run("31450", { text }), "31450");
  });

  it("gives no proof when the rest of the line of the part holds more text", () => {
    const text = LAYOUT.replace("3,000\n", "3,000    Buildings (£) 250,000\n");
    blocked(run("31450", { text }), "31450");
  });

  it("gives no proof when the quote of the whole or of the part is at more than one place", () => {
    const text = `${LAYOUT}Summary\nUnspecified Contents, Sum insured (£)        31,450\n`;
    blocked(run("31450", { text }), "31450");
    const twice = `${LAYOUT}Of which electronic equipment (£)             3,000\n`;
    blocked(run("31450", { text: twice }), "31450");
  });

  it("gives no proof when the whole has a second amount in its quote", () => {
    const text = "Synthetic proposal\nItem 2 Contents (£)        31,450\nOf which electronic equipment (£)             3,000\n";
    blocked(run("31450", { text, wholeQuote: "Item 2 Contents (£) 31,450" }), "31450");
  });

  it("gives no proof when a fact has a second disposition", () => {
    const [a, b] = facts();
    const result = checkMapping(
      {
        facts: [a, b],
        dispositions: [
          mapped(a, question("Cnt_SI"), "31450", "The contents sum insured with no sign or comma."),
          mapped(a, question("Stock_SI"), "31450", "Part «31,450» of the fact."),
          mapped(b, question("Elec_SI"), "3000", "The part with no sign or comma."),
        ],
      },
      LAYOUT,
      set(),
      "FirstPremium",
      { now: NOW },
    );
    expect(result.answers.filter((answer) => answer.factId === "fa")).toEqual([]);
  });

  it("gives the whole amount its own message, and any other value the message of sub-limit-value", () => {
    const whole = only(run("31450").issues, "sub-limit-value");
    expect(whole.map((issue) => issue.message)).toEqual(["The value is the whole amount, but the submission states an \"of which\" part of it right after. Take the part out, or answer the question yourself."]);
    const other = only(run("30000").issues, "sub-limit-value");
    expect(other.map((issue) => issue.message)).toEqual(['The value is not an amount of the fact. Code cannot prove it as an amount less its "of which" part.']);
  });

  // Review C1 (Critical): a gate Yes of rule 11 on the fact of the whole or of the part turned the proof off, and the
  // whole went to the body with no issue.
  it("ignores a gate Yes of rule 11 beside the whole or the part", () => {
    const GATE = "A sum insured for the cover means that the cover is required.";
    const [a, b] = facts();
    const go = (whole: string, gateOn: "fa" | "fb") =>
      checkMapping(
        {
          facts: [a, b],
          dispositions: [
            mapped(a, question("Cnt_SI"), whole, "The contents sum insured with no sign or comma."),
            ...(gateOn === "fa" ? [mapped(a, question("Cnt_YN"), "Yes", GATE)] : []),
            mapped(b, question("Elec_SI"), "3000", "The part with no sign or comma."),
            ...(gateOn === "fb" ? [mapped(b, question("Elec_YN"), "Yes", GATE)] : []),
          ],
        },
        LAYOUT,
        set(),
        "FirstPremium",
        { now: NOW },
      );
    for (const gateOn of ["fa", "fb"] as const) {
      const wrong = go("31450", gateOn);
      expect(only(wrong.issues, "sub-limit-value"), gateOn).toEqual([expect.objectContaining({ factId: "fa", blocking: true, name: "Cnt_SI" })]);
      expect(wrong.answers.filter((answer) => answer.name === "Cnt_SI"), gateOn).toEqual([]);
      const right = go("28450", gateOn);
      expect(right.issues.filter((issue) => issue.blocking), gateOn).toEqual([]);
      expect(right.answers, gateOn).toContainEqual({ factId: "fa", name: "Cnt_SI", value: "28450" });
      expect(right.answers, gateOn).toContainEqual({ factId: gateOn, name: gateOn === "fa" ? "Cnt_YN" : "Elec_YN", value: "Yes" });
    }
  });

  // Review R1: probes of the backstop.
  it("blocks the whole when the quote of the part leaves out the marker", () => {
    blocked(run("31450", { partQuote: "electronic equipment (£) 3,000" }), "31450");
  });

  it("blocks the whole when no fact takes the \"of which\" line", () => {
    const [a] = facts();
    const result = checkMapping({ facts: [a], dispositions: [mapped(a, question("Cnt_SI"), "31450", "The sum with no sign or comma.")] }, LAYOUT, set(), "FirstPremium", { now: NOW });
    expect(only(result.issues, "sub-limit-value")).toEqual([expect.objectContaining({ factId: "fa", name: "Cnt_SI" })]);
    const same = "Synthetic\nContents £31,450 of which electronic £3,000\n";
    const c: Fact = { id: "fa", topic: "risk", label: "Contents", value: "£31,450", source: "submission", quote: "Contents £31,450" };
    const inline = checkMapping({ facts: [c], dispositions: [mapped(c, question("Cnt_SI"), "31450", "The sum with no sign or comma.")] }, same, set(), "FirstPremium", { now: NOW });
    expect(only(inline.issues, "sub-limit-value")).toEqual([expect.objectContaining({ factId: "fa", name: "Cnt_SI" })]);
  });

  it("blocks the whole when the same lines stand under two locations", () => {
    const text = `Location 1\n${LAYOUT.split("Declarations")[0]}Location 2\n${LAYOUT.split("Declarations")[0]}`;
    blocked(run("31450", { text }), "31450");
    blocked(run("28450", { text }), "28450");
  });

  // Review R2: the line after the part can add to the part or name a second part.
  it("gives no proof when the next line adds to the part, and blocks the whole", () => {
    for (const next of ["- stock (£) 5,000", "+ stock (£) 9,000", "including stock (£) 9,000", "Stock 5,000", "(each and every item)", "                 and tills", "& tills", "plus tills", "• tills", "Tills, including scanners"]) {
      const text = `${LAYOUT.split("Declarations")[0]}${next}\n`;
      blocked(run("28450", { text }), "28450");
    }
  });

  // Review O3: a part that is excluded, uninsured, not insured, or not covered gives no proof.
  it("gives no proof for a part that is excluded or not insured", () => {
    for (const line of ["Of which excluded stock (£) 3,000", "Of which uninsured stock (£) 3,000", "Of which not insured (£) 3,000", "Of which stock not covered (£) 3,000"]) {
      const text = `Synthetic proposal\nUnspecified Contents, Sum insured (£)        31,450\n${line}\n`;
      blocked(run("28450", { text, partQuote: line }), "28450");
    }
  });
});

describe("subLimitOf: review O3 of Task 9r", () => {
  it("gives no proof for a part that is excluded, uninsured, not insured, or not covered", () => {
    for (const text of ["£40,000 of which excluded stock £12,000", "£40,000 of which uninsured stock £12,000", "£40,000 of which stock £12,000 not covered", "£40,000 of which stock £12,000 is excluded"]) {
      expect(subLimitOf(text, "28000", ["12000"]), text).toBeNull();
    }
    expect(subLimitOf("£40,000 of which stock £12,000", "28000", ["12000"])).not.toBeNull();
  });
});


// Task 9r, sub-task 3 (Nic, 2026-11-30): a trade fact and an activity fact that give one risk type question different
// options are a conflict for the person (the conflict path of Task 9q). Synthetic options only.
describe("checkMapping: a trade fact and an activity fact on one risk type question (Task 9r)", () => {
  const set = () =>
    setOf([
      page("Page1", [
        q("Risk_Type", "DropDown", {
          options: ["Public House", "With Activities", "Wine Bar"].map((value) => ({ key: value, value })),
        }),
      ]),
    ]);
  const TEXT = "Synthetic\nTrade: Public House - Tenanted\nActivity: Disco, 1 per week\n";
  const trade: Fact = { id: "ft", topic: "risk", label: "Trade", value: "Public House - Tenanted", source: "submission", quote: "Trade: Public House - Tenanted" };
  const activity: Fact = { id: "fx", topic: "risk", label: "Activity", value: "Disco, 1 per week", source: "submission", quote: "Activity: Disco, 1 per week" };

  it("gives a blocking conflict for the person", () => {
    const result = checkMapping(
      {
        facts: [trade, activity],
        dispositions: [
          mapped(trade, question("Risk_Type"), "Public House", "Public House - Tenanted is a public house."),
          mapped(activity, question("Risk_Type"), "With Activities", "A weekly disco is an activity, so the risk type is With Activities."),
        ],
      },
      TEXT,
      set(),
      "FirstPremium",
      { now: NOW },
    );
    expect(result.issues).toEqual([expect.objectContaining({ kind: "conflict", factId: "fx", with: "ft", blocking: true, name: "Risk_Type" })]);
  });
});

// Task 9t, sub-task 2b: tick marks are not a value. A mapped value that is only tick marks never goes to the body. On a
// choice question it is a misfit with every option. On any other question it blocks. All values are synthetic.
describe("checkMapping: a value that is only tick marks", () => {
  const TEXT = "Alarm fitted [x] [ ]\nAlarm note [x]";
  const alarmSet = () =>
    setOf([
      page("Page1", [
        q("Alarm", "DropDown", { options: ["No", "Internal", "External"].map((value) => ({ key: value, value })) }),
        q("AlarmNote", "Text"),
      ]),
    ]);

  it("makes a misfit with every option on a choice question, and sends nothing", () => {
    const marks = fact("[x] [ ]", "Alarm fitted [x] [ ]");
    const checked = checkMapping({ facts: [marks], dispositions: [mapped(marks, question("Alarm"))] }, TEXT, alarmSet(), "FirstPremium", { now: NOW });
    expect(checked.answers).toEqual([]);
    expect(only(checked.issues, "misfit")).toEqual([expect.objectContaining({ factId: marks.id, blocking: true, value: "[x] [ ]", options: ["No", "Internal", "External"] })]);
  });

  it("blocks on a question that is not a choice, and sends nothing", () => {
    const marks = fact("[x]", "Alarm note [x]");
    const checked = checkMapping({ facts: [marks], dispositions: [mapped(marks, question("AlarmNote"))] }, TEXT, alarmSet(), "FirstPremium", { now: NOW });
    expect(checked.answers).toEqual([]);
    expect(only(checked.issues, "bad-value")).toEqual([expect.objectContaining({ factId: marks.id, blocking: true })]);
  });
});

// Review O2 and N1 of Task 9t: the forms of tick marks. A value of marks and words is not marks only. White space alone
// is not marks: an empty value has its own checks.
describe("isTickMarks", () => {
  it.each(["[x]", "[X] [ ]", "[]", "[  ]", "(x)", "( )", "☐", "☑ ☐", "☒", "✓", "✔", "[✓]", "(✔)", "[☒] [☐]"])("is true for %s", (value) => {
    expect(isTickMarks(value)).toBe(true);
  });
  it.each(["", "   ", "[x] Yes", "Yes", "x", "[ab]", "No [ ]"])("is false for %j", (value) => {
    expect(isTickMarks(value)).toBe(false);
  });
});

describe("checkMapping: one line of a claim goes to the cells of one table row", () => {
  const LINE = "03/02/2024 Burst pipe in kitchen £410.50";
  const set = () => setOf([page("P", [q("Loss", "TableControl", { columns: [col("Date", "DatePicker"), col("Details", "Text"), col("Paid", "Money")] })])]);
  const cell = (column: string): Destination => ({ kind: "cell", table: "Loss", column, row: 0 });
  const run = (date: string, paid: string) => {
    const f = fact(LINE, LINE);
    const dispositions = [
      mapped(f, cell("Date"), date, "Part «03/02/2024» of the fact is the date."),
      mapped(f, cell("Details"), "Burst pipe in kitchen", "Part «Burst pipe in kitchen» of the fact is the detail."),
      mapped(f, cell("Paid"), paid, "Part «£410.50» of the fact is the amount."),
    ];
    return checkMapping({ facts: [f], dispositions }, LINE, set(), "FirstPremium", { now: NOW });
  };

  it("accepts a date and an amount in the form of their questions, when the named part proves them", () => {
    const result = run("2024-02-03", "410.50");
    expect(result.issues).toEqual([]);
    expect(result.answers.map(({ name, value }) => [name, value])).toEqual([
      ["Loss_Date_Row#0", "2024-02-03"],
      ["Loss_Details_Row#0", "Burst pipe in kitchen"],
      ["Loss_Paid_Row#0", "410.50"],
    ]);
  });

  it("gives the form of the question to a date that the model copies as it stands", () => {
    expect(run("03/02/2024", "410.50").answers).toContainEqual(expect.objectContaining({ name: "Loss_Date_Row#0", value: "2024-02-03" }));
  });

  it("refuses a date with the day and the month exchanged, and an amount that the part does not hold", () => {
    expect(run("2024-03-02", "410.50").issues.length).toBeGreaterThan(0);
    expect(run("2024-02-03", "41050").issues.length).toBeGreaterThan(0);
  });
});

describe("checkMapping: a part of a split that code cannot prove goes to the person", () => {
  const set = setOf([page("P", [q("Loss", "TableControl", { columns: [col("Date", "DatePicker"), col("Details", "Text"), col("Paid", "Money")] })])]);
  it.each([
    ["Paid", "Leak £500 paid £900 reserve", "£500 paid £900 reserve", "900"],
    ["Paid", "Leak £1,200 less £200", "£1,200 less £200", "200"],
    ["Date", "Leak 03/02/2024 to 05/02/2024", "03/02/2024 to 05/02/2024", "2024-02-05"],
    ["Paid", "Leak £1.5m", "5m", "5000000"],
    ["Paid", "Leak £1,250", "250", "250"],
    ["Paid", "Leak £410.50", "£410", "410"],
    ["Paid", "Leak £1.5m roof which failed", "5m", "5m"],
    ["Paid", "Leak £1,250 roof which failed", "250", "250"],
    ["Paid", "Leak £1.5m of which £10 is excess", "5m", "5m"],
    ["Paid", "Leak £1.5m of which £10 is excess", "5m", "5000000"],
  ])("%s from «%s»", (column, line, part, value) => {
    const f = fact(line, line);
    const to = (name: string): Destination => ({ kind: "cell", table: "Loss", column: name, row: 0 });
    const dispositions = [mapped(f, to("Details"), "Leak", "Part «Leak» of the fact."), mapped(f, to(column), value, `Part «${part}» of the fact.`)];
    const result = checkMapping({ facts: [f], dispositions }, line, set, "FirstPremium", { now: NOW });
    expect(result.answers.filter(({ name }) => name === `Loss_${column}_Row#0`)).toEqual([]);
    expect(result.issues.some((issue) => issue.blocking)).toBe(true);
  });
});

describe("checkMapping: a part that holds a whole amount passes", () => {
  const set = setOf([page("P", [q("Sum", "Money"), q("Stock", "Money"), q("Day", "InceptionDate"), q("Note", "Text")])]);
  const run = (value: string, quote: string, parts: [string, string, string][]) => {
    const f = fact(value, quote);
    const dispositions = parts.map(([name, part, given]) => mapped(f, question(name), given, `Part «${part}» of the fact.`));
    const result = checkMapping({ facts: [f], dispositions }, quote, set, "FirstPremium", { now: NOW });
    return result.answers.map(({ name, value: sent }) => [name, sent]);
  };

  it.each(["03/02/2024,£410.50,Leak", "03/02/2024,410.50,Leak"])("with commas between the values: %s", (line) => {
    const amount = line.split(",")[1]!;
    expect(run(line, line, [["Day", "03/02/2024", "2024-02-03"], ["Sum", amount, "410.50"], ["Note", "Leak", "Leak"]])).toEqual([["Day", "2024-02-03"], ["Sum", "410.50"], ["Note", "Leak"]]);
  });

  it.each(["£1,250,000", "1,250,000"])('in an "of which" pair with no currency sign on the part: %s', (whole) => {
    expect(run(whole, `Contents ${whole} of which 250,000 is stock`, [["Sum", whole, whole.replace(/\D/gu, "")], ["Stock", "250,000", "250000"]])).toContainEqual(["Stock", "250000"]);
  });
});

describe("checkMapping: a number of years and the option with the word years", () => {
  const split = (quote: string) => {
    const f = fact("3 & 9+", quote);
    const dispositions = [mapped(f, question("BldCF"), "3", "Part «3» of the fact is for buildings."), mapped(f, question("CntCF"), "9+", "Part «9+» of the fact is for contents.")];
    return checkMapping({ facts: [f], dispositions }, quote, joinSet(), "FirstPremium", { now: NOW });
  };

  it("takes the option when the quote speaks of years", () => {
    const result = split("Years claim free: 3 & 9+");
    expect(result.issues).toEqual([]);
    expect(result.answers.map(({ name, value }) => [name, value])).toEqual([["BldCF", "3 years"], ["CntCF", "9+ years"]]);
  });

  it("asks the person when the quote is not a label that asks for years", () => {
    expect(kinds(split("Claim free: 3 & 9+").issues)).toContain("misfit");
    expect(kinds(split("Claims in the last 5 years: 3 & 9+").issues)).toContain("misfit");
    expect(kinds(split("Years, less than: 3 & 9+").issues)).toContain("misfit");
  });
});
