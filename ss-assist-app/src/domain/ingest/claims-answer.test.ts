import { describe, expect, it } from "vitest";
import { page, q, setOf, yesNo } from "../../../test/property-owners-set";
import { checkMapping } from "./check-mapping";
import { asksForClaims, listedClaim } from "./claims-answer";
import type { Disposition, Fact } from "./facts";
import { resolveDecisions, wantsClef, wantsList } from "./resolve";

// A No to claims beside listed claims, and a question of the model about an answer that fits (2026-12-31). Synthetic data only.
const NOW = new Date("2026-12-31T12:00:00Z");
const QUESTION = "Any claims in the last five years?";
const fact = (id: string, quote: string, value: string, label: string, quoteParts?: string[]): Fact => ({
  id,
  topic: "risk",
  label,
  value,
  source: "submission",
  quote,
  ...(quoteParts ? { quoteParts } : {}),
});

describe("asksForClaims", () => {
  it.each([
    "Any claims in the last five years?",
    "Any losses or incidents giving rise to losses in the last 5 years",
    "Has the proposer suffered any loss, damage, or injury in the past five years?",
    "Has the proposer suffered a loss, claim or incident (which may give rise to a claim) at these premises in the last 5 years?",
    "Have you made a claim in the last 3 years?",
    "Has the business had any previous insurance claims?",
    "Claims in the last 5 years?",
    "Have there been claims in the past 5 years?",
    "Previous claims?",
    "Have you claimed in the last 5 years?",
    "Any claims over the last 5 years?",
    "Have you had any losses over the past 3 years?",
    "Any claims over 5 years?",
    "Have you suffered any losses or made any claims in the last 5 years? If yes, details required",
    "Are you aware of any claims in the last 5 years?",
  ])("is true for %s", (text) => expect(asksForClaims(text)).toBe(true));

  it.each([
    "Is any loss of licence cover required?",
    "Has any insurer refused a claim?",
    "Are any claims outstanding?",
    "Number of years claims free",
    "Is the building listed?",
    "Any loss of rent cover?",
    "Have you had no claims in the last 5 years?",
    "Are you aware of any incidents that may give rise to a claim?",
    "Any claims over £10,000 in the last 5 years?",
    "Any loss prevention measures?",
    "Has any insurer ever cancelled a policy or imposed terms due to claims?",
    "Is cover required for any loss or damage in transit?",
    "Any convictions?",
  ])("is false for %s", (text) => expect(asksForClaims(text)).toBe(false));
});

describe("listedClaim", () => {
  const find = (facts: Fact[], question = QUESTION, days = ["2026-12-31"]) => listedClaim({ question, facts, days })?.id ?? null;
  const count = (quote: string) => fact("count", quote, quote, "Claims history");
  const dated = (quote: string, label = "Claim 1 date") => fact("d", quote, quote, label);

  it.each(["Claims History [2 Claims]", "Number of claims: 3", "Two previous claims", "2 x claims", "2 water damage claims", "Claims history: No. of claims 2", "2 claims, both settled, excess £500", "1 claim since inception"])("finds the count of %s", (quote) => expect(find([count(quote)])).toBe("count"));

  it.each([
    ["14 Mar 2022", "Claim 1 date"],
    ["Claim on 18/02/2022, storm", "Storm"],
    ["Claims: 2024 water damage £4,500 settled", "Water damage"],
    ["March 2024 - storm claim £4,500", "Storm"],
    ["14/03/24 escape of water claim", "Water"],
    ["14.03.2024 escape of water claim", "Water"],
    ["Claim No. 1 | 14/03/2024 | Water damage | £4,500", "Water"],
    ["Claim no 12345 dated 14/03/2024", "Water"],
    ["Claim 14/03/2024 storm £4,500 less £250 excess", "Storm"],
    ["Accidental damage claim 03/2024 £900", "Damage"],
  ])("finds the dated claim %s", (quote, label) => expect(find([dated(quote, label)])).toBe("d"));

  it("finds a dated claim when only its value names the claim", () => {
    expect(find([fact("d", "Burst pipe", "14 Mar 2022, claim settled", "Escape of water", ["Burst pipe", "14 Mar 2022"])])).toBe("d");
  });

  it("finds nothing when each dated claim is before the period", () => {
    const old = dated("14 Mar 2012");
    expect(find([old])).toBeNull();
    expect(find([count("Claims History [1 Claim]"), old])).toBeNull();
    expect(find([old], "Any claims?")).toBe("d");
  });

  it("keeps a count that is more than the claims from before the period", () => {
    expect(find([count("3 claims"), dated("14 Mar 2012")])).toBe("count");
  });

  it.each(["Any claims in the last 12 months?", "Any claims in the last year?", "Any claims in the last 3yrs?", "Any claims within 2 years?", "Any claims in recent years?"])("reads the period of %s", (question) =>
    expect(find([dated("14/03/2022")], question)).toBeNull(),
  );

  it("counts the period back from the earlier of today and the inception date", () => {
    const claim = dated("10 Jan 2022");
    expect(find([claim], QUESTION, ["2026-12-31", "2027-02-01"])).toBe("d");
    expect(find([claim], QUESTION, ["2027-02-01"])).toBeNull();
  });

  it.each([
    "No relevant claims experience",
    "Claims history: 0 claims",
    "Claims free years: 9",
    "No claims since 14/03/2022",
    "Claims declaration signed 14/12/2026",
    "Claims excess 250",
    "Loss of licence from 01/12/2026",
    "Limit any one claim £5,000,000",
    "Excess £250 any one claim",
    "£2,000,000 any one incident",
    "Nil claims as at 01/12/2026",
    "Claims: None as at 01/12/2026",
    "Losses: Nil (confirmed 01/12/2026)",
    "Confirmed claims experience dated 01/12/2026",
    "Claims made basis from 01/01/2026",
    "Section 5 Claims History: none",
    "5 years claims history",
    "2024 | 0 claims | £0",
    "Claims in 2024 | 0",
    "Claims paid 2024: £0.00",
    "Claims experience 2021 to 2026: clear",
    "Never had a claim, trading from 01/04/2024",
    "The client has not had any claims. Company formed 01/04/2024",
    "24 hour claims helpline",
  ])("finds nothing for %s", (quote) => expect(find([fact("x", quote, quote, "Section")])).toBeNull());
});

describe("a No to another question about claims", () => {
  it.each(["4 Any losses not reported to insurers | No", "12 Any claims declined by an insurer? | No", "7 Previous claims refused | No", "Any claims in 2024 | No"])("is no listed claim: %s", (quote) =>
    expect(listedClaim({ question: QUESTION, facts: [fact("x", quote, "No", "Section")], days: ["2026-12-31"] })).toBeNull(),
  );
});

describe("a No to claims in the mapping", () => {
  const set = setOf([
    page("Declarations", [
      q("ClaimsYN", "Radio", { required: true, text: "Any claims in the last five years", options: yesNo() }),
      q("ListedYN", "Radio", { text: "Is the building listed?", options: yesNo() }),
    ]),
  ]);
  const no = fact("no", "Any claims in the last five years? | No", "No", "Claims in five years");
  const claims = fact("claims", "Claims History [2 Claims]", "2 Claims", "Claims history");
  const map = (factId: string, name: string, value: string): Disposition => ({ factId, state: "mapped", destination: { kind: "question", name }, value });
  const read = (facts: Fact[], dispositions: Disposition[], answers: Record<string, string> = {}) =>
    checkMapping({ facts, dispositions }, facts.map((item) => item.quote).join("\n"), set, "FirstPremium", { now: NOW, answers });
  const unused: Disposition = { factId: "claims", state: "not mapped", reason: "No question." };

  it("sends no answer, and opens one decision with both facts", () => {
    const checked = read([claims, no], [unused, map("no", "ClaimsYN", "No")]);
    expect(checked.answers).toEqual([]);
    const decisions = resolveDecisions(checked, set, "FirstPremium", { today: "2026-12-31" });
    expect(decisions).toMatchObject([{ kind: "conflict", name: "ClaimsYN", closed: null, control: { kind: "options", options: ["Yes", "No"] } }]);
    expect([...decisions[0]!.factIds].sort()).toEqual(["claims", "no"]);
  });

  it.each(["Yes", "No"])("closes with the answer %s of the person", (value) => {
    const checked = read([claims, no], [unused, map("no", "ClaimsYN", "No")], { ClaimsYN: value });
    const decisions = resolveDecisions(checked, set, "FirstPremium", { today: "2026-12-31", draft: new Map([["ClaimsYN", { value, source: "person" }]]) });
    expect(decisions).toMatchObject([{ name: "ClaimsYN", closed: { source: "person", answers: [{ name: "ClaimsYN", value }] } }]);
  });

  it("keeps the No when the submission lists no claim, and a Yes beside listed claims", () => {
    expect(read([no], [map("no", "ClaimsYN", "No")]).answers).toMatchObject([{ name: "ClaimsYN", value: "No" }]);
    const yes = fact("no", "Any claims in the last five years? | Yes", "Yes", "Claims in five years");
    expect(read([claims, yes], [unused, map("no", "ClaimsYN", "Yes")]).answers).toMatchObject([{ name: "ClaimsYN", value: "Yes" }]);
  });

  it("asks also when the model is not sure of a third fact", () => {
    const third = fact("third", "Claims in household: No", "No", "Household");
    const checked = read([claims, no, third], [unused, map("no", "ClaimsYN", "No"), { factId: "third", state: "needs clarification", question: "Which?", destination: { kind: "question", name: "ClaimsYN" } }]);
    expect(checked.answers).toEqual([]);
    expect(resolveDecisions(checked, set, "FirstPremium", { today: "2026-12-31" })).toMatchObject([{ kind: "conflict", name: "ClaimsYN" }]);
  });

  it("does not count a claim fact that a later fact replaced", () => {
    const checked = read([claims, no], [{ factId: "claims", state: "replaced", reason: "Corrected.", replacedBy: "no" }, map("no", "ClaimsYN", "No")]);
    expect(checked.answers).toMatchObject([{ name: "ClaimsYN", value: "No" }]);
  });

  it("keeps a No to a question whose words on the form also name claims", () => {
    const listed = fact("l", "Have you had any claims, or is the building listed? | No", "No", "Listed");
    expect(read([claims, listed], [unused, map("l", "ListedYN", "No")]).answers).toMatchObject([{ name: "ListedYN", value: "No" }]);
  });

  it("keeps a No to another question beside listed claims", () => {
    const listed = fact("l", "Is the building listed? | No", "No", "Listed");
    expect(read([claims, listed], [unused, map("l", "ListedYN", "No")]).answers).toMatchObject([{ name: "ListedYN", value: "No" }]);
  });
});

describe("a question of the model about a question whose options hold the value", () => {
  const set = setOf([page("Staff", [q("ExemptYN", "Radio", { text: "Is the client exempt?", options: yesNo() }), q("Note", "Text", { text: "Note" })])]);
  const paid = fact("f1", "All employees paid below the threshold: No", "No", "Threshold");
  const ask = (name: string): Disposition => ({ factId: "f1", state: "needs clarification", question: "Is the client exempt?", destination: { kind: "question", name } });
  const read = (facts: Fact[], dispositions: Disposition[]) =>
    checkMapping({ facts, dispositions }, facts.map((item) => item.quote).join("\n"), set, "FirstPremium", { now: NOW, defaults: { ExemptYN: "Yes" } });

  it("opens a decision, so the scheme default does not stand unseen", () => {
    const decisions = resolveDecisions(read([paid], [ask("ExemptYN")]), set, "FirstPremium", { today: "2026-12-31" });
    expect(decisions).toMatchObject([{ kind: "misfit", asked: true, name: "ExemptYN", closed: null, clef: null, control: { kind: "options", options: ["Yes", "No"] } }]);
    expect(decisions[0]!.message).toBe("The model is not sure that this fact answers the question. Pick the answer.");
  });

  it("keeps the answer of another fact", () => {
    const other = fact("f2", "Exempt: No", "No", "Exempt");
    const checked = read([paid, other], [ask("ExemptYN"), { factId: "f2", state: "mapped", destination: { kind: "question", name: "ExemptYN" }, value: "No" }]);
    expect(checked.answers).toMatchObject([{ name: "ExemptYN", value: "No" }]);
    expect(checked.issues).toMatchObject([{ kind: "unresolved", factId: "f1" }]);
  });

  it("gives a conflict with a different answer of another fact", () => {
    const other = fact("f2", "Exempt: Yes", "Yes", "Exempt");
    const checked = read([paid, other], [ask("ExemptYN"), { factId: "f2", state: "mapped", destination: { kind: "question", name: "ExemptYN" }, value: "Yes" }]);
    expect(checked.answers).toEqual([]);
    expect(resolveDecisions(checked, set, "FirstPremium", { today: "2026-12-31" })).toMatchObject([{ kind: "conflict", name: "ExemptYN" }]);
  });

  it("keeps the decision of another fact whose value code cannot prove", () => {
    const other = fact("f2", "Exempt: No, except one in 2019", "No, except one in 2019", "Exempt");
    const checked = read([paid, other], [ask("ExemptYN"), { factId: "f2", state: "mapped", destination: { kind: "question", name: "ExemptYN" }, value: "No", conversion: "No with an exception." }]);
    expect(resolveDecisions(checked, set, "FirstPremium", { today: "2026-12-31" })).toMatchObject([{ kind: "conversion", name: "ExemptYN", factIds: ["f2"], value: "No" }]);
  });

  it("asks for no proposal of the model", () => {
    const [decision] = resolveDecisions(read([paid], [ask("ExemptYN")]), set, "FirstPremium", { today: "2026-12-31" });
    expect(wantsClef(decision!)).toBe(false);
    expect(wantsList(decision!)).toBe(false);
  });

  it("stays a fact with a question for a text question", () => {
    expect(read([paid], [ask("Note")]).issues).toMatchObject([{ kind: "unresolved", factId: "f1" }]);
  });
});
