import { describe, expect, it } from "vitest";
import { page, q, setOf, yesNo } from "../../../test/property-owners-set";
import { checkMapping } from "../../domain/ingest/check-mapping";
import type { Disposition, Fact } from "../../domain/ingest/facts";
import { acceptDerived, answerDecision, resolveDecisions, wantsClef, type Decision } from "../../domain/ingest/resolve";
import { buildReview, openFactIds } from "../../domain/ingest/review";
import { optionLabels } from "../../domain/ingest/set-behaviour";
import type { QuoteDraft } from "../../domain/quote/quote-answers";
import { reviewText } from "./review-text";
import { decisionView } from "./decision-view";

// Task 9w (Nic, 2026-11-30): a number answer that the "of which" check of Task 9r blocks becomes a decision on the
// question of the whole. When the next fact is an "of which" part with one amount, code preselects the whole less the
// part as a value worked out by code. Nothing goes to the body before the person accepts it. The amounts come from the
// submission, never from the model's text. Synthetic amounts and labels only.

const NOW = new Date("2026-11-27T10:00:00Z");
const GATE = "A sum insured for the cover means that the cover is required.";

const set = () =>
  setOf([
    page("Page1", [
      q("Cnt_SI", "Money", { text: "Contents sum insured" }),
      q("Elec_SI", "Money", { text: "Electronic equipment sum insured" }),
      q("Cnt_YN", "Radio", { text: "Contents cover?", options: yesNo() }),
    ]),
  ]);

// The pub layout of a PDF transcript: the whole, the "of which" part, and a page footer with numbers on the next line.
// The footer refuses the proof of Task 9r (review R2), so the backstop blocks the whole.
const LAYOUT = `Synthetic proposal
Unspecified Contents, Sum insured (£)        31,450
Of which electronic equipment (£)             3,000
Page 3 of 12        Ref 4471
`;
const WHOLE_QUOTE = "Unspecified Contents, Sum insured (£) 31,450";
const PART_QUOTE = "Of which electronic equipment (£) 3,000";

const whole = (quote = WHOLE_QUOTE, value = "31,450"): Fact => ({ id: "fa", topic: "risk", label: "Contents", value, source: "submission", quote });
const part = (quote = PART_QUOTE, value = "3,000"): Fact => ({ id: "fb", topic: "risk", label: "Electronic equipment", value, source: "submission", quote });

function to(f: Fact, name: string, value: string, conversion = "The amount with no sign or comma."): Disposition {
  return { factId: f.id, state: "mapped", destination: { kind: "question", name }, value, conversion };
}

function run(options: { text?: string; facts?: Fact[]; dispositions?: Disposition[]; answers?: Record<string, string>; draft?: QuoteDraft } = {}) {
  const facts = options.facts ?? [whole(), part()];
  const dispositions = options.dispositions ?? [to(facts[0]!, "Cnt_SI", "31450"), ...(facts[1] === undefined ? [] : [to(facts[1], "Elec_SI", "3000")])];
  const text = options.text ?? LAYOUT;
  const checked = checkMapping({ facts, dispositions }, text, set(), "FirstPremium", { now: NOW, answers: options.answers ?? {} });
  const decisions = resolveDecisions(checked, set(), "FirstPremium", { draft: options.draft ?? new Map(), today: "2026-11-27" });
  return { checked, decisions, text };
}

function ofWhich(decisions: Decision[]): Decision {
  const found = decisions.filter((decision) => decision.name === "Cnt_SI");
  expect(found).toHaveLength(1);
  return found[0]!;
}

function viewOf(result: ReturnType<typeof run>, decision: Decision) {
  const facts = new Map(result.checked.facts.map((fact) => [fact.id, fact]));
  return decisionView(decision, { text: result.text, facts, labels: optionLabels(set()), invalid: new Map(), clefFailed: new Set() });
}

const NOTE = '31,450 less the "of which" part 3,000 (Electronic equipment, line 3) = 28,450. Code could not prove the layout, so accept it or enter another value.';

describe('Task 9w: a blocked "of which" whole becomes a decision', () => {
  it("gives a decision on the question of the whole, with the whole less the part preselected and not accepted", () => {
    const result = run();
    const decision = ofWhich(result.decisions);
    expect(decision.kind).toBe("of-which");
    expect(decision.factIds).toEqual(["fa"]);
    expect(decision.text).toBe("Contents sum insured");
    expect(decision.derived).toEqual({ value: "28450", computed: 28450, note: NOTE, preselected: true });
    expect(decision.closed).toBeNull();
    expect(wantsClef(decision)).toBe(false);
  });

  it("sends nothing to the question of the whole before the accept, and the accepted value after it", () => {
    const before = run();
    expect(before.checked.answers.filter((answer) => answer.name === "Cnt_SI")).toEqual([]);
    expect(before.checked.answers).toContainEqual({ factId: "fb", name: "Elec_SI", value: "3000" });
    const accepted = acceptDerived(new Map(), ofWhich(before.decisions));
    expect(accepted.ok).toBe(true);
    if (!accepted.ok) return;
    expect(accepted.draft.get("Cnt_SI")).toEqual({ value: "28450", source: "derived" });
    const after = run({ draft: accepted.draft, answers: { Cnt_SI: "28450" } });
    expect(ofWhich(after.decisions).closed).toEqual({ source: "derived", answers: [{ name: "Cnt_SI", value: "28450" }] });
  });

  it("takes the person's own value in place of the value that code worked out", () => {
    const decision = ofWhich(run().decisions);
    const answered = answerDecision(new Map(), decision, "30000");
    expect(answered.ok && answered.draft.get("Cnt_SI")).toEqual({ value: "30000", source: "person" });
  });

  it("shows the question, the amount in the submission, the model's value, the reason, and the note", () => {
    const result = run();
    const view = viewOf(result, ofWhich(result.decisions));
    expect(view.status).toBe("derived-chose");
    expect(view.quotes.map((quote) => quote.factId)).toEqual(["fa"]);
    expect(view.notes).toEqual([
      'The submission states an "of which" part right after this amount, and code could not prove the value of the question. Accept a value or enter one.',
      "Amount in the submission: 31,450. Value from the model: 31450.",
      NOTE,
    ]);
  });

  it("shows no fact of the decision under the facts with an issue, so no mark is offered", () => {
    const result = run();
    const review = buildReview({ checked: result.checked, set: set(), quoteType: "FirstPremium", submission: result.text, decisions: result.decisions });
    expect(review.withIssue).toEqual([]);
    expect(review.notMapped).toEqual([]);
    expect(openFactIds(review, new Map())).toEqual([]);
    expect(review.counts.needYou).toBe(1);
  });

  it("shows no mapped row with the model's value when a gate Yes stands beside the blocked whole", () => {
    const a = whole();
    const b = part();
    const result = run({ facts: [a, b], dispositions: [to(a, "Cnt_SI", "31450"), to(a, "Cnt_YN", "Yes", GATE), to(b, "Elec_SI", "3000")] });
    const decision = ofWhich(result.decisions);
    expect(decision.derived?.value).toBe("28450");
    const review = buildReview({ checked: result.checked, set: set(), quoteType: "FirstPremium", submission: result.text, decisions: result.decisions });
    expect(review.withIssue).toEqual([]);
    const rows = review.pages.flatMap((group) => group.facts).filter((row) => row.id === "fa");
    expect(rows.map((row) => row.formName)).toEqual(["Cnt_YN"]);
  });

  it("gives an empty field when no fact takes the \"of which\" line", () => {
    const result = run({ facts: [whole()] });
    const decision = ofWhich(result.decisions);
    expect(decision.kind).toBe("of-which");
    expect(decision.derived).toBeNull();
    expect(decision.closed).toBeNull();
    const view = viewOf(result, decision);
    expect(view.status).toBe("needs-you");
    expect(view.notes).toEqual([
      'The submission states an "of which" part right after this amount, and code could not prove the value of the question. Accept a value or enter one.',
      "Amount in the submission: 31,450. Value from the model: 31450.",
      'Code found no "of which" part to take out. Enter the value.',
    ]);
  });

  it("gives an empty field for a part in another currency", () => {
    const text = LAYOUT.replace("Of which electronic equipment (£)", "Of which electronic equipment ($)");
    const result = run({ text, facts: [whole(), part("Of which electronic equipment ($) 3,000")] });
    const decision = ofWhich(result.decisions);
    expect(decision.kind).toBe("of-which");
    expect(decision.derived).toBeNull();
  });

  it("gives an empty field for a part that is not less than the whole", () => {
    const text = LAYOUT.replace("3,000", "40,000");
    const a = whole();
    const b = part("Of which electronic equipment (£) 40,000", "40,000");
    const result = run({ text, facts: [a, b], dispositions: [to(a, "Cnt_SI", "31450"), to(b, "Elec_SI", "40000")] });
    const decision = ofWhich(result.decisions);
    expect(decision.kind).toBe("of-which");
    expect(decision.derived).toBeNull();
  });

  it("takes a bare amount of the part in the currency of the whole", () => {
    const text = LAYOUT.replace("Of which electronic equipment (£)             3,000", "Of which electronic equipment                 3,000");
    const result = run({ text, facts: [whole(), part("Of which electronic equipment 3,000")] });
    expect(ofWhich(result.decisions).derived?.value).toBe("28450");
  });

  it("gives an empty field when the quote of the part is at more than one place", () => {
    const text = `${LAYOUT}Of which electronic equipment (£)             3,000\n`;
    const result = run({ text });
    const decision = ofWhich(result.decisions);
    expect(decision.kind).toBe("of-which");
    expect(decision.derived).toBeNull();
  });

  it("puts the decision and its note in the copy of the review", () => {
    const result = run();
    const review = buildReview({ checked: result.checked, set: set(), quoteType: "FirstPremium", submission: result.text, decisions: result.decisions });
    const rows = result.decisions.map((decision) => ({ decision, view: viewOf(result, decision) }));
    const lines = reviewText(review, rows, new Map()).split("\n");
    const head = lines.find((line) => line.startsWith("D1 "));
    expect(head).toBe("D1 Of which: Cnt_SI (Contents sum insured). State: Worked out by code. Not accepted yet. Value: 28450 (worked out by code).");
    expect(lines).toContain(`  Note: ${NOTE}`);
    expect(lines).toContain("  Note: Amount in the submission: 31,450. Value from the model: 31450.");
    expect(lines.some((line) => line.startsWith("Facts with an issue"))).toBe(false);
  });
});
