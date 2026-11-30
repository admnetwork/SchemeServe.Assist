import { describe, expect, it } from "vitest";
import { page, q, rule, setOf, show, yesNo } from "../../../test/property-owners-set";
import type { DryRun } from "../quote/dry-run";
import type { QuoteDraft } from "../quote/quote-answers";
import type { CheckedMapping } from "./check-mapping";
import { resolveDecisions } from "./resolve";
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
    const shown = withShownBecause(decisions, reasons);
    expect(shown[0]?.kind).toBe("invalid");
    expect(shown[0]?.shownBecause?.[0]?.[0]?.source).toEqual({ kind: "default" });
  });
});
