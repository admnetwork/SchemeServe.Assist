// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page, q, setOf } from "../../../test/property-owners-set";
import { checkMapping } from "../../domain/ingest/check-mapping";
import type { Disposition, Fact } from "../../domain/ingest/facts";
import { resolveDecisions } from "../../domain/ingest/resolve";
import { buildReview } from "../../domain/ingest/review";
import { optionLabels } from "../../domain/ingest/set-behaviour";
import { DecisionRow } from "./DecisionRow";
import { DECISION_TEXT } from "../../jobs/submission/decision-words";
import { REVIEW_DATA_MARKER, type ReviewData } from "../../jobs/submission/review-data";
import { reviewText } from "../../jobs/submission/review-text";
import { decisionView } from "../../jobs/submission/decision-view";

// Task 9ai (Nic, 2026-12-02): the review shows the model's value that failed a form check, and a Required decision names
// the fact with an issue on its question, with a link to the fact row. Synthetic data only.

const SUBMISSION = `Floors: about four
Year property built 1600`;

const NOW = new Date("2026-11-27T10:00:00Z");

function testSet() {
  return setOf([page("Page1", [q("YearBuilt", "Number", { required: true, text: "Year property built" }), q("Floors", "Number")])]);
}

const floors: Fact = { id: "f5", topic: "risk", label: "Floors", value: "about four", source: "submission", quote: "Floors: about four" };
const built: Fact = { id: "f6", topic: "risk", label: "Year built", value: "1700", source: "submission", quote: "Year property built 1600" };
const dispositions: Disposition[] = [
  { factId: "f5", state: "mapped", destination: { kind: "question", name: "Floors" }, value: "four", conversion: "Words." },
  { factId: "f6", state: "mapped", destination: { kind: "question", name: "YearBuilt" }, value: "17th century", conversion: "The century." },
];

function run() {
  const set = testSet();
  const checked = checkMapping({ facts: [floors, built], dispositions }, SUBMISSION, set, "FirstPremium", { now: NOW });
  const decisions = resolveDecisions(checked, set, "FirstPremium");
  const review = buildReview({ checked, set, quoteType: "FirstPremium", submission: SUBMISSION, decisions });
  const facts = new Map(checked.facts.map((fact) => [fact.id, fact]));
  const rows = decisions.map((decision) => ({ decision, view: decisionView(decision, { text: SUBMISSION, facts, labels: optionLabels(set), invalid: new Map(), clefFailed: new Set() }) }));
  return { review, rows };
}

afterEach(cleanup);

describe("Task 9ai: the Required decision of a question with a fact that has an issue", () => {
  it("names the fact and its line, and not 'No fact in the submission'", () => {
    const { rows } = run();
    const required = rows.find((row) => row.view.kind === "required")!;
    expect(required.view.notes).not.toContain(DECISION_TEXT.noFact);
    expect(required.view.issueFacts).toEqual([{ factId: "f6", label: "Year built", line: 2, quote: "Year property built 1600" }]);
  });

  it("shows the line with a link to the fact row", () => {
    const { rows } = run();
    const required = rows.find((row) => row.view.kind === "required")!;
    const onShowFact = vi.fn();
    const onSelect = vi.fn();
    render(<DecisionRow number={1} view={required.view} values={{}} onAnswer={vi.fn()} onSelect={onSelect} onShowFact={onShowFact} />);
    const row = within(screen.getByRole("group", { name: "D1 YearBuilt" }));
    expect(row.getByText((_, element) => element?.tagName === "P" && element.textContent === "A fact for this question has an issue: Year built (line 2).")).toBeTruthy();
    expect(row.queryByText(DECISION_TEXT.noFact)).toBeNull();
    fireEvent.click(row.getByRole("button", { name: "Show the fact Year built" }));
    expect(onShowFact).toHaveBeenCalledWith("f6");
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("still says 'No fact in the submission' when no fact of the question has an issue", () => {
    const set = testSet();
    const checked = checkMapping({ facts: [], dispositions: [] }, SUBMISSION, set, "FirstPremium", { now: NOW });
    const [decision] = resolveDecisions(checked, set, "FirstPremium");
    const view = decisionView(decision!, { text: SUBMISSION, facts: new Map(), labels: optionLabels(set), invalid: new Map(), clefFailed: new Set() });
    expect(view.notes).toContain(DECISION_TEXT.noFact);
    expect(view.issueFacts).toBeUndefined();
  });
});

describe("Task 9ai: the copy of the review", () => {
  it("shows the model's value that failed the form check, and the fact with an issue of the decision", () => {
    const { review, rows } = run();
    const copy = reviewText(review, rows, new Map());
    const text = copy.slice(0, copy.lastIndexOf(REVIEW_DATA_MARKER));
    expect(text).toContain('- Floors: "Floors: about four" (line 1). Issue: Value from the model: four. The question needs a plain number.');
    expect(text).toContain('- Year built: "Year property built 1600" (line 2). Issue: Value from the model: 17th century. The question needs a plain number.');
    expect(text).toContain("  A fact for this question has an issue: Year built (line 2).");
    const data = JSON.parse(copy.slice(copy.lastIndexOf(REVIEW_DATA_MARKER) + REVIEW_DATA_MARKER.length + 1)) as ReviewData;
    expect(data.issues.map((item) => item.failedValue).sort()).toEqual(["17th century", "four"]);
    expect(data.issues.every((item) => item.issue === "The question needs a plain number.")).toBe(true);
    expect(data.decisions.find((decision) => decision.kind === "required")?.issueFacts).toEqual(["Year property built 1600"]);
  });
});

describe("Task 9ai review O3: the row shows one of the two lines", () => {
  it("says 'No fact in the submission' when the view cannot show the fact with an issue", () => {
    const { rows } = run();
    const required = rows.find((row) => row.view.kind === "required")!;
    const set = testSet();
    const view = decisionView(required.decision, { text: SUBMISSION, facts: new Map(), labels: optionLabels(set), invalid: new Map(), clefFailed: new Set() });
    expect(view.issueFacts).toBeUndefined();
    expect(view.notes).toContain(DECISION_TEXT.noFact);
  });
});
