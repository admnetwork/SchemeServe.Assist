import { describe, expect, it } from "vitest";
import { sampleReviewDefaults, sampleReviewSet } from "../../../test/sample-review-set";
import { checkMapping } from "../../domain/ingest/check-mapping";
import { resolveDecisions } from "../../domain/ingest/resolve";
import { buildReview, type ReviewModel } from "../../domain/ingest/review";
import { SAMPLE_CLEF, SAMPLE_MAPPING, SAMPLE_SUBMISSION_TEXT } from "../../domain/ingest/sample-review";
import { optionLabels } from "../../domain/ingest/set-behaviour";
import { quoteAnswers } from "../../domain/quote/quote-answers";
import { reviewText } from "./review-text";
import { decisionView } from "./useIngest";

// Task 9q, sub-task 3 (2026-11-30): a plain-text copy of the facts review, so that a person can compare a run with a
// case offline. Code builds it from the review in memory. Only the person's click puts it on the clipboard. Synthetic
// data only: the sample review.

const NOW = new Date("2026-11-27T10:00:00Z");

function sample() {
  const set = sampleReviewSet();
  const defaults = Object.fromEntries(quoteAnswers(sampleReviewDefaults(), new Map(), { today: "2026-11-27" }).map((answer) => [answer.questionName, answer.value]));
  const checked = checkMapping(SAMPLE_MAPPING, SAMPLE_SUBMISSION_TEXT, set, "FirstPremium", { defaults, now: NOW });
  const decisions = resolveDecisions(checked, set, "FirstPremium", { clef: SAMPLE_CLEF });
  const review = buildReview({ checked, set, quoteType: "FirstPremium", submission: SAMPLE_SUBMISSION_TEXT, decisions });
  const facts = new Map(checked.facts.map((fact) => [fact.id, fact]));
  const rows = decisions.map((decision) => ({
    decision,
    view: decisionView(decision, { text: SAMPLE_SUBMISSION_TEXT, facts, labels: optionLabels(set), invalid: new Map(), clefFailed: new Set() }),
  }));
  return { review, rows };
}

describe("reviewText", () => {
  it("lists the summary, each decision with its question and state, each mapped fact, and each unused fact", () => {
    const { review, rows } = sample();
    const lines = reviewText(review, rows, new Map()).split("\n");
    expect(lines[0]).toBe("Assist facts review");
    expect(lines).toContain("Summary: 14 facts. 7 mapped. 5 need you. 2 not relevant.");
    expect(lines).toContain("Decisions");
    expect(lines.some((line) => line.startsWith("D1 Misfit: PolicyholderType"))).toBe(true);
    expect(lines.some((line) => line.startsWith("D1 ") && line.includes("State: Clef chose. Not accepted yet."))).toBe(true);
    expect(lines).toContain('  Fact: "Policyholder type: Small business" (line 6)');
    expect(lines).toContain("Mapped facts");
    const insured = lines.find((line) => line.startsWith("- Insured name:"));
    expect(insured).toContain('"Insured: Larchmont Lettings Ltd"');
    expect(insured).toContain("Question: ");
    expect(insured).toContain("(Insured_Name)");
    expect(insured).toContain("Value: Larchmont Lettings Ltd.");
    expect(lines).toContain("Not relevant and replaced");
    // Two facts of the sample have the label "Start date": the mapped one and the replaced one.
    expect(lines.filter((line) => line.startsWith("- Start date:")).some((line) => line.includes("State: Replaced. Reason: A later line gives the start date."))).toBe(true);
    expect(lines.find((line) => line.startsWith("- Office hours:"))).toContain("State: Not relevant.");
  });

  it("lists each open fact with its issue, and says when the person marked it as not needed", () => {
    const { rows } = sample();
    const item = { id: "x1", label: "Synthetic fact", value: "1", excerpt: "Synthetic: 1", quote: { start: 0, end: 12, line: 3 }, message: "No question takes this fact.", issueKey: "unresolved:not mapped:" };
    const review: ReviewModel = {
      counts: { facts: 1, mapped: 0, needYou: 0, notRelevant: 0, withIssue: 0, notMapped: 1, unplaced: 0 },
      pages: [],
      unused: [],
      withIssue: [{ ...item, id: "x2", label: "Other fact", message: "The model asked a question about this fact.", question: "Which one?" }],
      notMapped: [item],
      unplaced: [],
    };
    const text = reviewText(review, rows.slice(0, 0), new Map([["x1", "unresolved:not mapped:"]]));
    expect(text).toContain("No question in this scheme takes these facts\n- Synthetic fact: \"Synthetic: 1\" (line 3). Issue: No question takes this fact. Marked as not needed.");
    expect(text).toContain('Facts with an issue\n- Other fact: "Synthetic: 1" (line 3). Issue: The model asked a question about this fact. The model asks: Which one?');
    expect(text).toContain("Decisions\nNone.");
  });

  // Task 9r, sub-task 4: the copy names the note of a sum insured whose amount goes to no question.
  it("names the note of a gate Yes whose amount goes to no question", () => {
    const { rows } = sample();
    const fact = { id: "g1", label: "Loss of licence", excerpt: "Loss of licence sum insured | £100,000", quote: { start: 0, end: 38, line: 2 }, formName: "Cover_YN", questionText: "Is the cover required?", value: "Yes", conversion: "A sum insured for the cover means that the cover is required.", changedByYou: false, noAmountQuestion: true as const };
    const review: ReviewModel = {
      counts: { facts: 1, mapped: 1, needYou: 0, notRelevant: 0, withIssue: 0, notMapped: 0, unplaced: 0 },
      pages: [{ pageId: "p1", title: "Cover", facts: [fact] }],
      unused: [],
      withIssue: [],
      notMapped: [],
      unplaced: [],
    };
    const line = reviewText(review, rows.slice(0, 0), new Map()).split("\n").find((item) => item.startsWith("- Loss of licence:"));
    expect(line).toContain("Note: The amount of this fact goes to no question.");
  });

  it("copies the line that says which answer puts a required question in play", () => {
    const { review, rows } = sample();
    const row = rows[0]!;
    const view = { ...row.view, because: [[{ name: "Exempt", text: "Are all paid below the threshold?", value: "No", source: { kind: "fact" as const, factId: "f2", label: "Below threshold", line: 2 } }]] };
    const lines = reviewText(review, [{ decision: row.decision, view }], new Map()).split("\n");
    expect(lines).toContain("  Shown because Are all paid below the threshold? (Exempt) is No, from the fact Below threshold (line 2).");
  });

  // Merge of Task 9v with main: a tick reading that code cannot prove is the model's value, not a value that code
  // worked out.
  it("copies a tick reading that code cannot prove as the model's reading", () => {
    const { review, rows } = sample();
    const row = rows[0]!;
    const view = { ...row.view, status: "derived-chose" as const, derived: { value: "Yes", computed: null, note: "Code cannot prove which column the marked box stands for.", preselected: true, by: "model" as const } };
    const decision = { ...row.decision, closed: null };
    const line = reviewText(review, [{ decision, view }], new Map()).split("\n").find((item) => /^D\d+ /.test(item))!;
    expect(line).toContain("State: The model read the tick box. Code cannot prove it. Not accepted yet.");
    expect(line).toContain("Value: Yes (the model's reading, not proven by code).");
    expect(line).not.toContain("worked out by code");
  });
});

