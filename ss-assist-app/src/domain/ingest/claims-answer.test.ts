import { describe, expect, it } from "vitest";
import { page, q, setOf, yesNo } from "../../../test/property-owners-set";
import { checkMapping } from "./check-mapping";
import { asksForClaims, listedClaim } from "./claims-answer";
import type { Disposition, Fact } from "./facts";
import { resolveDecisions } from "./resolve";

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
    "Have you made a claim in the last 3 years?",
    "Has the business had any previous insurance claims?",
  ])("is true for %s", (text) => expect(asksForClaims([text])).toBe(true));

  it.each([
    "Is any loss of licence cover required?",
    "Has any insurer refused a claim?",
    "Are any claims outstanding?",
    "Number of years claims free",
    "Is the building listed?",
    "Any loss of rent cover?",
  ])("is false for %s", (text) => expect(asksForClaims([text])).toBe(false));
});

describe("listedClaim", () => {
  const find = (facts: Fact[], asked = QUESTION, days = ["2026-12-31"]) => listedClaim({ asked: [asked], facts, days })?.id ?? null;
  const count = (quote: string) => fact("count", quote, quote, "Claims history");

  it("finds a count of claims", () => {
    expect(find([count("Claims History [2 Claims]")])).toBe("count");
    expect(find([count("Number of claims: 3")])).toBe("count");
    expect(find([count("Two previous claims")])).toBe("count");
  });

  it("finds a dated claim in the period, also when only the label or the value names the claim", () => {
    expect(find([fact("d", "14 Mar 2022", "14 Mar 2022", "Claim 1 date")])).toBe("d");
    expect(find([fact("d", "Claim on 18/02/2022, storm", "18/02/2022", "Storm")])).toBe("d");
    expect(find([fact("d", "Burst pipe", "14 Mar 2022, claim settled", "Escape of water", ["Burst pipe", "14 Mar 2022"])])).toBe("d");
  });

  it("finds nothing when each dated claim is before the period", () => {
    const old = fact("d", "14 Mar 2012", "14 Mar 2012", "Claim 1 date");
    expect(find([old])).toBeNull();
    expect(find([count("Claims History [1 Claim]"), old])).toBeNull();
    expect(find([old], "Any claims?")).toBe("d");
  });

  it("counts the period back from the earlier of today and the inception date", () => {
    const claim = fact("d", "10 Jan 2022", "10 Jan 2022", "Claim 1 date");
    expect(find([claim], QUESTION, ["2026-12-31", "2027-02-01"])).toBe("d");
    expect(find([claim], QUESTION, ["2027-02-01"])).toBeNull();
  });

  it.each([
    ["no claims", "No relevant claims experience"],
    ["a count of zero", "Claims history: 0 claims"],
    ["years with no claim", "Claims free years: 9"],
    ["a date since the last claim", "No claims since 14/03/2022"],
    ["the date of the declaration", "Claims declaration signed 14/12/2026"],
    ["an amount", "Claims excess 250"],
    ["a cover", "Loss of licence from 01/12/2026"],
  ])("finds nothing for %s", (_why, quote) => expect(find([fact("x", quote, quote, "Section")])).toBeNull());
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

  it("stays a fact with a question for a text question", () => {
    expect(read([paid], [ask("Note")]).issues).toMatchObject([{ kind: "unresolved", factId: "f1" }]);
  });
});
