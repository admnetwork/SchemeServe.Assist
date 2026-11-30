import { describe, expect, it } from "vitest";
import { page, q, rule, setOf, show, yesNo } from "../../../test/property-owners-set";
import type { DryRun } from "../quote/dry-run";
import type { QuoteDraft } from "../quote/quote-answers";
import { checkMapping, type CheckedMapping } from "./check-mapping";
import type { Fact } from "./facts";
import { resolveDecisions } from "./resolve";
import { issueKeyOf, withoutMarked } from "./review";
import { shownBecauseOf, withShownBecause } from "./shown-because";

// Task 9s (Nic, 2026-11-30): a required or invalid decision says which answer puts its question in play, and where
// that answer came from. Synthetic set and values only.

const NOW = new Date("2026-11-27T10:00:00Z");
const EXEMPT_TEXT = "Are all employees paid below the threshold?";

function set() {
  return setOf([
    page(
      "Page1",
      [q("Exempt", "Radio", { text: EXEMPT_TEXT, options: yesNo() }), q("RefNumber", "Text", { required: true, text: "Reference number" }), q("Other", "Text")],
      [show("RefNumber", rule("Exempt", "EQUAL", "String", "No"))],
    ),
  ]);
}

const NONE: QuoteDraft = new Map();

describe("shownBecauseOf", () => {
  it("names the fact that gives the controlling answer", () => {
    const reasons = shownBecauseOf(set(), "FirstPremium", { defaults: {}, answers: [{ factId: "f2", name: "Exempt", value: "No" }], draft: NONE, now: NOW });
    expect(reasons.get("REFNUMBER")).toEqual([[{ name: "Exempt", text: EXEMPT_TEXT, value: "No", source: { kind: "fact", factId: "f2" } }]]);
    // A question with no trigger has no reason.
    expect(reasons.has("OTHER")).toBe(false);
  });

  it("names the scheme default when no fact and no person gives the answer", () => {
    const reasons = shownBecauseOf(set(), "FirstPremium", { defaults: { Exempt: "No" }, answers: [], draft: NONE, now: NOW });
    expect(reasons.get("REFNUMBER")?.[0]?.[0]?.source).toEqual({ kind: "default" });
  });

  it("names the case for an answer of the case", () => {
    const reasons = shownBecauseOf(set(), "Adjustment", {
      defaults: { Exempt: "No" },
      caseAnswers: new Map([["Exempt", { value: "No", source: "case" }]]),
      answers: [],
      draft: NONE,
      now: NOW,
    });
    expect(reasons.get("REFNUMBER")?.[0]?.[0]?.source).toEqual({ kind: "case" });
  });

  it("names the person, and the person's answer wins over the fact", () => {
    const draft: QuoteDraft = new Map([["Exempt", { value: "No", source: "person" }]]);
    const reasons = shownBecauseOf(set(), "FirstPremium", { defaults: {}, answers: [{ factId: "f2", name: "Exempt", value: "Yes" }], draft, now: NOW });
    expect(reasons.get("REFNUMBER")).toEqual([[{ name: "Exempt", text: EXEMPT_TEXT, value: "No", source: { kind: "person" } }]]);
  });

  it("names Clef for an accepted choice of Clef", () => {
    const draft: QuoteDraft = new Map([["exempt", { value: "No", source: "clef" }]]);
    const reasons = shownBecauseOf(set(), "FirstPremium", { defaults: {}, answers: [], draft, now: NOW });
    expect(reasons.get("REFNUMBER")?.[0]?.[0]?.source).toEqual({ kind: "clef" });
  });

  // Task 9ad: a rule can test the same answer more than once. The reason names each condition once, in order.
  it("names a repeated condition once, and a repeated branch once", () => {
    const repeated = setOf([
      page(
        "Page1",
        [q("Exempt", "Radio", { text: EXEMPT_TEXT, options: yesNo() }), q("Trade", "Text"), q("RefNumber", "Text", { required: true, text: "Reference number" })],
        [
          show("RefNumber", rule("Exempt", "EQUAL", "String", "No"), rule("Trade", "EQUAL", "String", "Tea room"), rule("Exempt", "EQUAL", "String", "No")),
          show("RefNumber", rule("Exempt", "EQUAL", "String", "No"), rule("Trade", "EQUAL", "String", "Tea room")),
        ],
      ),
    ]);
    const answers = [
      { factId: "f2", name: "Exempt", value: "No" },
      { factId: "f3", name: "Trade", value: "Tea room" },
    ];
    const reasons = shownBecauseOf(repeated, "FirstPremium", { defaults: {}, answers, draft: NONE, now: NOW });
    expect(reasons.get("REFNUMBER")?.map((branch) => branch.map((condition) => condition.name))).toEqual([["Exempt", "Trade"]]);
  });

  it("gives no reason when the controlling answer changes and the question leaves play", () => {
    const draft: QuoteDraft = new Map([["Exempt", { value: "Yes", source: "person" }]]);
    const reasons = shownBecauseOf(set(), "FirstPremium", { defaults: {}, answers: [{ factId: "f2", name: "Exempt", value: "No" }], draft, now: NOW });
    expect(reasons.has("REFNUMBER")).toBe(false);
  });
});

describe("withShownBecause", () => {
  const checked: Pick<CheckedMapping, "answers" | "issues"> = {
    answers: [],
    issues: [
      { kind: "required", factId: null, blocking: true, name: "RefNumber", inPlay: true, message: "" },
      { kind: "required", factId: null, blocking: true, name: "Other", inPlay: true, message: "" },
    ],
  };

  it("sets the reason of a required decision from the current reasons, and removes a reason that no longer holds", () => {
    const decisions = resolveDecisions(checked, set(), "FirstPremium");
    const now = shownBecauseOf(set(), "FirstPremium", { defaults: {}, answers: [{ factId: "f2", name: "Exempt", value: "No" }], draft: NONE, now: NOW });
    const shown = withShownBecause(decisions, now);
    expect(shown.find((decision) => decision.name === "RefNumber")?.shownBecause?.[0]?.[0]?.value).toBe("No");
    expect(shown.find((decision) => decision.name === "Other")?.shownBecause).toBeUndefined();
    // A kept decision with an earlier reason gets the current reasons, so no stale answer stays.
    const later = withShownBecause(shown, new Map());
    expect(later.find((decision) => decision.name === "RefNumber")?.shownBecause).toBeUndefined();
  });

  it("sets the reason of an invalid decision, and of no other kind", () => {
    const dryRun: DryRun = { status: "Invalid", questions: [{ name: "RefNumber", message: "Synthetic message" }], pages: [] };
    const decisions = resolveDecisions({ answers: [], issues: [] }, set(), "FirstPremium", { dryRun });
    const reasons = shownBecauseOf(set(), "FirstPremium", { defaults: { Exempt: "No" }, answers: [], draft: NONE, now: NOW });
    const shown = withShownBecause(decisions, reasons, { checkCurrent: true });
    expect(shown[0]?.kind).toBe("invalid");
    expect(shown[0]?.shownBecause?.[0]?.[0]?.source).toEqual({ kind: "default" });
  });

  it("gives an invalid decision no line when the answers changed after the check that gave Core's message (review O2)", () => {
    const dryRun: DryRun = { status: "Invalid", questions: [{ name: "RefNumber", message: "Synthetic message" }], pages: [] };
    const decisions = resolveDecisions({ answers: [], issues: [] }, set(), "FirstPremium", { dryRun });
    const reasons = shownBecauseOf(set(), "FirstPremium", { defaults: { Exempt: "No" }, answers: [], draft: NONE, now: NOW });
    expect(withShownBecause(decisions, reasons, { checkCurrent: false })[0]?.shownBecause).toBeUndefined();
    expect(withShownBecause(decisions, reasons)[0]?.shownBecause).toBeUndefined();
  });

  it("gives no line while a conflict decision on the controlling question is open (review R1)", () => {
    const issues: CheckedMapping["issues"] = [
      { kind: "conflict", factId: "f2", with: "f1", blocking: true, name: "Exempt", message: "" },
      { kind: "required", factId: null, blocking: true, name: "RefNumber", inPlay: true, message: "" },
    ];
    const answers = [
      { factId: "f1", name: "Exempt", value: "No" },
      { factId: "f2", name: "Exempt", value: "Yes" },
    ];
    const decisions = resolveDecisions({ answers, issues }, set(), "FirstPremium");
    const reasons = shownBecauseOf(set(), "FirstPremium", { defaults: {}, answers, draft: NONE, now: NOW });
    expect(reasons.get("REFNUMBER")?.[0]?.[0]?.source).toEqual({ kind: "fact", factId: "f1" });
    expect(withShownBecause(decisions, reasons).find((decision) => decision.name === "RefNumber")?.shownBecause).toBeUndefined();
  });
});

// Review R1 of Task 9s: of two facts that give the controlling question different values, the body sends the first
// until the person picks one (useIngest, sendDraft). The in-play check and the reason use the same value.
describe("a conflict on the controlling question", () => {
  const text = "Synthetic form\nPaid below threshold: Yes\nExempt from reference: No";
  const yes: Fact = { id: "f1", topic: "employees", label: "Below threshold", value: "Yes", source: "submission", quote: "Paid below threshold: Yes" };
  const no: Fact = { id: "f2", topic: "employees", label: "Exempt", value: "No", source: "submission", quote: "Exempt from reference: No" };
  const exempt = { kind: "question" as const, name: "Exempt" };
  const mapping = {
    facts: [yes, no],
    dispositions: [
      { factId: "f1", state: "mapped" as const, destination: exempt, value: "Yes" },
      { factId: "f2", state: "mapped" as const, destination: exempt, value: "No" },
    ],
  };

  it("checkMapping works out the triggers on the first value, as the body sends it", () => {
    const checked = checkMapping(mapping, text, set(), "FirstPremium", { now: NOW });
    expect(checked.issues).toContainEqual(expect.objectContaining({ kind: "conflict", name: "Exempt", blocking: true }));
    // The first fact gives Yes, so RefNumber is not in play and is not required.
    expect(checked.issues.some((issue) => issue.kind === "required" && issue.name === "RefNumber")).toBe(false);
  });

  it("the reason uses the first value, so the second fact is never named", () => {
    const reversed = [
      { factId: "f2", name: "Exempt", value: "No" },
      { factId: "f1", name: "Exempt", value: "Yes" },
    ];
    const reasons = shownBecauseOf(set(), "FirstPremium", { defaults: {}, answers: reversed, draft: NONE, now: NOW });
    expect(reasons.get("REFNUMBER")?.[0]?.[0]).toEqual({ name: "Exempt", text: EXEMPT_TEXT, value: "No", source: { kind: "fact", factId: "f2" } });
    const inOrder = shownBecauseOf(set(), "FirstPremium", { defaults: {}, answers: [...reversed].reverse(), draft: NONE, now: NOW });
    expect(inOrder.has("REFNUMBER")).toBe(false);
  });
});

describe("shownBecauseOf: review fixes of Task 9s", () => {
  it("gives no line when code cannot name the source of a controlling value (review R2)", () => {
    // The case holds a raw value that the body changed, so the value that the rule read has no certain source.
    const reasons = shownBecauseOf(set(), "Adjustment", {
      defaults: { Exempt: "No" },
      caseAnswers: new Map([["Exempt", { value: "no ", source: "case" }]]),
      answers: [],
      draft: NONE,
      now: NOW,
    });
    expect(reasons.has("REFNUMBER")).toBe(false);
  });

  it("never names a fact that the person marked as not needed: the reason uses the answers of the body (review R2)", () => {
    const answers = [
      { factId: "f1", name: "Exempt", value: "No" },
      { factId: "f2", name: "Exempt", value: "Yes" },
    ];
    const checked: Pick<CheckedMapping, "answers" | "cover" | "issues"> = {
      answers,
      cover: {},
      issues: [{ kind: "conflict", factId: "f1", with: "f2", blocking: true, name: "Exempt", message: "" }],
    };
    const marks = new Map([["f1", issueKeyOf(checked, "f1")]]);
    const reasons = shownBecauseOf(set(), "FirstPremium", { defaults: {}, answers: withoutMarked(checked, marks).answers, draft: NONE, now: NOW });
    expect(reasons.has("REFNUMBER")).toBe(false);
  });

  it("gives no line for a question that a Show trigger with no rules always shows (review O1)", () => {
    const always = setOf([
      page("Page1", [q("Exempt", "Radio", { options: yesNo() }), q("RefNumber", "Text", { required: true })], [show("RefNumber"), show("RefNumber", rule("Exempt", "EQUAL", "String", "No"))]),
    ]);
    const reasons = shownBecauseOf(always, "FirstPremium", { defaults: { Exempt: "No" }, answers: [], draft: NONE, now: NOW });
    expect(reasons.has("REFNUMBER")).toBe(false);
  });
});
