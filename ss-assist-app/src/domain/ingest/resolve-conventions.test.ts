import { describe, expect, it } from "vitest";
import { page, q, setOf, yesNo } from "../../../test/property-owners-set";
import type { DraftAnswer, QuoteDraft } from "../quote/quote-answers";
import { checkMapping, type CheckOptions } from "./check-mapping";
import { checkConventions, type ConventionRow } from "./conventions";
import type { Destination, Disposition, Fact } from "./facts";
import { acceptConvention, answerDecision, closedOf, resolveDecisions, type ClefProposal, type Decision, type ResolveOptions } from "./resolve";

// Task 9u: a scheme convention prefills a decision like a Clef choice. A synthetic set and a synthetic submission.

const SUBMISSION = `Building age: unknown
Construction: timber frame
Alarm: none
Staff: 12`;

const NOW = new Date("2026-11-30T10:00:00Z");

function testSet() {
  return setOf([
    page("Page1", [
      q("AgeBuilt", "DropDown", {
        required: true,
        options: [
          { key: "Pre 1850", value: "Pre 1850" },
          { key: "Post 1850", value: "Post 1850" },
        ],
      }),
      q("Construction", "DropDown", {
        required: true,
        options: [
          { key: "Standard", value: "Standard" },
          { key: "Non-standard", value: "Non-standard" },
        ],
      }),
      q("Alarm", "Radio", { required: true, options: yesNo() }),
      q("Staff", "Number", { required: true }),
    ]),
  ]);
}

const ROWS: ConventionRow[] = [
  { question: "AgeBuilt", value: "Post 1850", condition: "no-answer", basis: "Synthetic pattern: Post 1850 on 2 of 2 test cases." },
  { question: "Construction", value: "Standard", condition: "no-answer", basis: "Synthetic pattern: standard construction." },
  { question: "Alarm", value: "No", condition: "no-answer", basis: "Synthetic pattern: no alarm." },
  { question: "Staff", value: "0", condition: "no-answer", basis: "Synthetic pattern: no staff." },
];

let next = 0;

function fact(value: string, quote: string): Fact {
  return { id: `c${++next}`, topic: "risk", label: "A fact", value, source: "submission", quote };
}

function mapped(f: Fact, name: string, value = f.value): Disposition {
  const destination: Destination = { kind: "question", name };
  return { factId: f.id, state: "mapped", destination, value };
}

function check(facts: Fact[], dispositions: Disposition[], options: CheckOptions = {}) {
  return checkMapping({ facts, dispositions }, SUBMISSION, testSet(), "FirstPremium", { now: NOW, ...options });
}

function conventions() {
  return checkConventions(ROWS, testSet(), "FirstPremium").usable;
}

function resolve(checked: ReturnType<typeof check>, options: ResolveOptions = {}) {
  return resolveDecisions(checked, testSet(), "FirstPremium", { conventions: conventions(), ...options });
}

function named(decisions: Decision[], name: string): Decision {
  const found = decisions.find((decision) => decision.name === name);
  if (found === undefined) throw new Error(`no decision ${name}`);
  return found;
}

function draftOf(entries: Record<string, DraftAnswer> = {}): QuoteDraft {
  return new Map(Object.entries(entries));
}

describe("resolveDecisions: a scheme convention", () => {
  it("prefills a Required decision with no answer, not accepted, with the basis", () => {
    const decision = named(resolve(check([], [])), "AgeBuilt");
    expect(decision.kind).toBe("required");
    expect(decision.convention).toEqual({ value: "Post 1850", basis: "Synthetic pattern: Post 1850 on 2 of 2 test cases." });
    // Not accepted: the decision stays open, and the draft holds nothing.
    expect(decision.closed).toBeNull();
  });

  it("gives no convention with no convention rows", () => {
    const decision = named(resolveDecisions(check([], []), testSet(), "FirstPremium"), "AgeBuilt");
    expect(decision.convention).toBeNull();
  });

  it("gives no convention when a fact answers the question", () => {
    const f = fact("12", "Staff: 12");
    // The fact gives an answer, and the check calls it invalid.
    const checked = check([f], [mapped(f, "Staff")]);
    const decisions = resolve(checked, { dryRun: { status: "Invalid", questions: [{ name: "Staff", message: "Synthetic message." }], pages: [] } });
    expect(named(decisions, "Staff").kind).toBe("invalid");
    expect(named(decisions, "Staff").convention).toBeNull();
  });

  it("gives no convention when a default answers the question", () => {
    const checked = check([], [], { defaults: { Staff: "3" } });
    const decisions = resolve(checked, { defaults: { Staff: "3" }, dryRun: { status: "Invalid", questions: [{ name: "Staff", message: "Synthetic message." }], pages: [] } });
    expect(named(decisions, "Staff").convention).toBeNull();
  });

  it("gives no convention when the person answered", () => {
    const draft = draftOf({ AgeBuilt: { value: "Pre 1850", source: "person" } });
    const decision = named(resolve(check([], []), { draft }), "AgeBuilt");
    expect(decision.convention).toBeNull();
    expect(decision.closed?.source).toBe("person");
  });

  it("gives no convention when Clef answered or gives a proposal", () => {
    const f = fact("timber frame", "Construction: timber frame");
    const checked = check([f], [mapped(f, "Construction")]);
    const misfit = named(resolve(checked), "Construction");
    expect(misfit.kind).toBe("misfit");
    // With no Clef proposal, the misfit gets the convention.
    expect(misfit.convention?.value).toBe("Standard");
    const clef: ReadonlyMap<string, ClefProposal> = new Map([[misfit.key, { option: "Non-standard", score: 0.9 }]]);
    expect(named(resolve(checked, { clef }), "Construction").convention).toBeNull();
    const draft = draftOf({ Construction: { value: "Non-standard", source: "clef" } });
    expect(named(resolve(checked, { draft }), "Construction").convention).toBeNull();
  });

  it("never prefills a conflict decision", () => {
    const a = fact("Yes", "Alarm: none");
    const b = fact("No", "Alarm: none");
    const checked = check([a, b], [mapped(a, "Alarm"), mapped(b, "Alarm")]);
    const decision = named(resolve(checked), "Alarm");
    expect(decision.kind).toBe("conflict");
    expect(decision.convention).toBeNull();
  });

  it("ignores a convention whose value the misfit decision does not offer", () => {
    // A Yes fact on a question with No and other options and no Yes drops the No option (Task 9q, 1c).
    const set = setOf([
      page("Page1", [q("Shutters", "DropDown", { required: true, options: [{ key: "No", value: "No" }, { key: "Front", value: "Front" }] })]),
    ]);
    const f = fact("Yes", "Alarm: none");
    const checked = checkMapping({ facts: [f], dispositions: [mapped(f, "Shutters")] }, SUBMISSION, set, "FirstPremium", { now: NOW });
    const usable = checkConventions([{ question: "Shutters", value: "No", condition: "no-answer", basis: "Synthetic." }], set, "FirstPremium").usable;
    const decision = named(resolveDecisions(checked, set, "FirstPremium", { conventions: usable }), "Shutters");
    expect(decision.kind).toBe("misfit");
    expect(decision.convention).toBeNull();
  });
});

describe("acceptConvention", () => {
  it("puts the convention value into the draft with the source convention, and the decision closes", () => {
    const checked = check([], []);
    const decision = named(resolve(checked), "AgeBuilt");
    const result = acceptConvention(draftOf(), decision);
    if (!result.ok) throw new Error(result.reason);
    expect(result.draft.get("AgeBuilt")).toEqual({ value: "Post 1850", source: "convention" });
    expect(closedOf(result.draft, decision.parts)).toEqual({ source: "convention", answers: [{ name: "AgeBuilt", value: "Post 1850" }] });
    // The accepted decision keeps its convention.
    const after = named(resolve(checked, { draft: result.draft }), "AgeBuilt");
    expect(after.convention?.value).toBe("Post 1850");
    expect(after.closed?.source).toBe("convention");
  });

  it("refuses a decision with no convention, and never replaces the person's answer", () => {
    const decision = named(resolve(check([], [])), "AgeBuilt");
    expect(acceptConvention(draftOf(), { ...decision, convention: null })).toEqual({ ok: false, reason: "no-convention" });
    const draft = draftOf({ AgeBuilt: { value: "Pre 1850", source: "person" } });
    expect(acceptConvention(draft, decision)).toEqual({ ok: false, reason: "closed-by-person" });
  });

  it("lets the person's answer replace an accepted convention", () => {
    const decision = named(resolve(check([], [])), "AgeBuilt");
    const accepted = acceptConvention(draftOf(), decision);
    if (!accepted.ok) throw new Error(accepted.reason);
    const answered = answerDecision(accepted.draft, decision, "Pre 1850");
    if (!answered.ok) throw new Error(answered.reason);
    expect(answered.draft.get("AgeBuilt")).toEqual({ value: "Pre 1850", source: "person" });
  });
});
