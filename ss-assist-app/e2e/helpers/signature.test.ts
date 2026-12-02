import { describe, expect, it } from "vitest";
import { sampleReviewDefaults, sampleReviewSet } from "../../test/sample-review-set";
import { checkMapping } from "../../src/domain/ingest/check-mapping";
import { resolveDecisions } from "../../src/domain/ingest/resolve";
import { buildReview, type ReviewModel } from "../../src/domain/ingest/review";
import { SAMPLE_CLEF, SAMPLE_MAPPING, SAMPLE_SUBMISSION_TEXT } from "../../src/domain/ingest/sample-review";
import { optionLabels } from "../../src/domain/ingest/set-behaviour";
import type { Submission } from "../../src/domain/ingest/submission";
import { quoteAnswers } from "../../src/domain/quote/quote-answers";
import { DECISION_TEXT, KIND_LABEL, STATUS_TEXT, type DecisionView, type PickRow } from "../../src/ui/ingest/DecisionRow";
import type { MappingCall } from "../../src/ui/ingest/mapping-run";
import { DONE_SOURCE, reviewText } from "../../src/ui/ingest/review-text";
import { decisionView } from "../../src/ui/ingest/useIngest";
import type { Decision } from "../../src/domain/ingest/resolve";
import { DONE_SOURCES, KIND_LABELS, STATES, diffSignatures, signatureOf } from "./signature";

// The decision signature of the e2e tests (slice 5 Task 27). Each text comes from the real reviewText, so that a change
// to review-text.ts breaks this test. Synthetic data only: the sample review and made-up sources.

const NOW = new Date("2026-11-27T10:00:00Z");

type Row = { decision: Decision; view: DecisionView };
type Run = { review: ReviewModel; rows: Row[]; marks: Map<string, string>; submission: Submission; calls: MappingCall[]; titles: Map<string, string> };

function pick(overrides: Partial<PickRow>): PickRow {
  return { key: "k", name: "Claims_Row1", text: "Claim amount", formName: "Claims", value: "1200", conversion: null, state: "offer", issue: null, done: null, given: null, parts: [], ...overrides };
}

// The sample review, with an "answers" decision and a closed decision added, and sources with every kind of line.
function run(): Run {
  const set = sampleReviewSet();
  const defaults = Object.fromEntries(quoteAnswers(sampleReviewDefaults(), new Map(), { today: "2026-11-27" }).map((answer) => [answer.questionName, answer.value]));
  const checked = checkMapping(SAMPLE_MAPPING, SAMPLE_SUBMISSION_TEXT, set, "FirstPremium", { defaults, now: NOW });
  const decisions = resolveDecisions(checked, set, "FirstPremium", { clef: SAMPLE_CLEF });
  const review = buildReview({ checked, set, quoteType: "FirstPremium", submission: SAMPLE_SUBMISSION_TEXT, decisions });
  const facts = new Map(checked.facts.map((fact) => [fact.id, fact]));
  const rows: Row[] = decisions.map((decision) => ({
    decision,
    view: decisionView(decision, { text: SAMPLE_SUBMISSION_TEXT, facts, labels: optionLabels(set), invalid: new Map(), clefFailed: new Set() }),
  }));
  const base = rows[2]!;
  const answers: Row = {
    // reviewText reads the kind of the view. The decision keeps the kind of its base row.
    decision: { ...base.decision, key: "answers:CLAIMS", number: 6, closed: null },
    view: {
      ...base.view,
      name: "Claims",
      kind: "answers",
      text: "Claims in the last five years",
      choices: [],
      notes: [],
      status: "needs-you",
      picks: [
        pick({ key: "a1", name: "Claims_Row1", value: "1200", conversion: "£1,200 as a plain number." }),
        pick({ key: "a2", name: "Claims_Row2", value: "300", done: "accepted", given: "350" }),
      ],
    },
  };
  const required = rows[4]!;
  const done: Row = {
    decision: { ...required.decision, key: "required:YEARBUILT_DONE", number: 7, closed: { source: "person", answers: [{ name: "YearBuilt", value: "1990" }] } },
    view: { ...required.view, status: "answered", open: false },
  };
  const submission: Submission = {
    name: "2 files",
    kind: "bundle",
    text: "File 1: note.eml\nSynthetic",
    characters: 900,
    files: [
      { name: "note.eml", kind: "email", characters: 400, number: 1, attachments: 2 },
      { name: "form.pdf", kind: "pdf", characters: 500, number: 2, parent: 1, unreadPages: [{ page: 3, reason: "rotated-text", detail: "The page has rotated or skewed text." }] },
      { name: "plan.dwg", kind: "other", characters: 0, parent: 1, notRead: "kind" },
    ],
    visionPages: [
      { page: 4, start: 0, end: 1, checked: true },
      { page: 2, start: 2, end: 3, checked: false },
    ],
  };
  const calls: MappingCall[] = [
    { kind: "extract", model: "m", task: "extract-facts", durationMs: 1000, facts: 14, dropped: 1, merged: 2, droppedFacts: [{ quote: "Roof: slate", value: "slate", label: "Roof" }] },
    { kind: "unit", unitId: "u1", number: 1, pageIds: ["P1"], model: "m", task: "map-submission", durationMs: 2000, failure: null },
    { kind: "unit", unitId: "u2", number: 2, pageIds: ["P2", "P3"], model: null, task: "map-submission", durationMs: null, failure: { kind: "unavailable", durationMs: 3000 } },
  ];
  const titles = new Map([["P2", "Cover"], ["P3", "Claims"]]);
  return { review, rows: [...rows, answers, done], marks: new Map(), submission, calls, titles };
}

function text(value: Run): string {
  return reviewText(value.review, value.rows, value.marks, { submission: value.submission, calls: value.calls, titles: value.titles });
}

function withRow(value: Run, name: string, change: (row: Row) => Row): Run {
  return { ...value, rows: value.rows.map((row) => (row.view.name === name ? change(row) : row)) };
}

describe("signatureOf", () => {
  it("holds each decision with its kind, question name, value, value source, and state", () => {
    const signature = signatureOf(text(run()));
    expect(signature.decisions).toContainEqual({ kind: "misfit", name: "PolicyholderType", state: "Clef chose. Not accepted yet.", value: "Micro Enterprise customer", source: "clef", facts: ["Policyholder type: Small business"], choices: null, answers: [] });
    expect(signature.decisions).toContainEqual({ kind: "misfit", name: "POL_Required", state: "Needs you.", value: "5000000", source: "clef", facts: ["Property owners liability: £3m"], choices: null, answers: [] });
    expect(signature.decisions).toContainEqual({ kind: "conflict", name: "Target_Premium", state: "Needs you.", value: null, source: "none", facts: ["Target premium: 4200", "Budget for the premium: 4500"].sort(), choices: "4200, 4500", answers: [] });
    expect(signature.decisions).toContainEqual({ kind: "required", name: "YearBuilt", state: "Needs you.", value: null, source: "none", facts: [], choices: null, answers: [] });
    const answers = signature.decisions.find((decision) => decision.kind === "answers");
    expect(answers?.answers).toEqual([
      { name: "Claims_Row1", value: "1200", state: "Open." },
      { name: "Claims_Row2", value: "300", state: "Accepted. Your value: 350." },
    ]);
    expect(signature.decisions.map((decision) => decision.name)).toEqual([...signature.decisions.map((decision) => decision.name)].sort());
  });

  it("holds each closed decision with its value and who gave it", () => {
    expect(signatureOf(text(run())).done).toEqual([{ name: "YearBuilt", value: "1990", source: "person", answers: [] }]);
  });

  it("holds each mapped fact as a body answer with its question name, value, and quote", () => {
    const { bodyAnswers } = signatureOf(text(run()));
    expect(bodyAnswers).toContainEqual({ question: "Insured_Name", value: "Larchmont Lettings Ltd", quote: "Insured: Larchmont Lettings Ltd" });
    expect(bodyAnswers).toContainEqual({ question: "Terrorism", value: "No", quote: "Terrorism cover: not wanted" });
    expect(bodyAnswers).toHaveLength(7);
  });

  it("holds the files and pages not read, the vision pages, the drop counts, and the failed units", () => {
    const signature = signatureOf(text(run()));
    expect(signature.notRead).toEqual([
      { file: "form.pdf", page: 3, reason: "The page has rotated or skewed text." },
      { file: "plan.dwg", page: null, reason: "Assist cannot read this kind of file." },
    ]);
    expect(signature.visionPages).toEqual([2, 4]);
    expect(signature.drops).toEqual([
      { reason: "copy merged", count: 2 },
      { reason: "quote check", count: 1 },
    ]);
    expect(signature.failedUnits).toEqual([{ pages: "Cover, Claims", kind: "unavailable" }]);
  });

  it("follows the labels of the review", () => {
    expect(Object.keys(KIND_LABELS).sort()).toEqual(Object.values(KIND_LABEL).sort());
    expect(Object.values(KIND_LABELS).sort()).toEqual(Object.keys(KIND_LABEL).sort());
    const shown = [...Object.values(STATUS_TEXT), DECISION_TEXT.modelChose].map((status) => (status.endsWith(".") ? status : `${status}.`));
    expect([...STATES].sort()).toEqual(shown.sort());
    expect(Object.keys(DONE_SOURCES).sort()).toEqual(Object.values(DONE_SOURCE).sort());
  });
});

describe("equal signatures", () => {
  it("leaves out the decision numbers", () => {
    const base = run();
    const renumbered = { ...base, rows: base.rows.map((row) => ({ ...row, decision: { ...row.decision, number: row.decision.number + 20 } })) };
    expect(text(renumbered)).not.toBe(text(base));
    expect(signatureOf(text(renumbered))).toEqual(signatureOf(text(base)));
  });

  it("leaves out the order of the decisions, the facts, the pages, and the vision pages", () => {
    const base = run();
    const reordered: Run = {
      ...base,
      rows: [...base.rows].reverse().map((row) => ({ ...row, view: { ...row.view, quotes: [...row.view.quotes].reverse() } })),
      review: { ...base.review, pages: [...base.review.pages].reverse().map((page) => ({ ...page, facts: [...page.facts].reverse() })), unused: [...base.review.unused].reverse() },
      submission: { ...base.submission, visionPages: [...(base.submission.visionPages ?? [])].reverse() },
    };
    expect(text(reordered)).not.toBe(text(base));
    expect(signatureOf(text(reordered))).toEqual(signatureOf(text(base)));
  });

  it("leaves out the durations", () => {
    const base = run();
    const slower = { ...base, calls: base.calls.map((call) => ({ ...call, durationMs: 99999 })) as MappingCall[] };
    expect(signatureOf(text(slower))).toEqual(signatureOf(text(base)));
  });

  it("leaves out the Clef score, but keeps the option and whether it is preselected", () => {
    const base = run();
    const scored = withRow(base, "PolicyholderType", (row) => ({ ...row, view: { ...row.view, clef: { ...row.view.clef!, score: 0.84 } } }));
    expect(text(scored)).not.toBe(text(base));
    expect(signatureOf(text(scored))).toEqual(signatureOf(text(base)));
  });

  it("leaves out the conversions", () => {
    const base = run();
    const converted: Run = {
      ...base,
      review: { ...base.review, pages: base.review.pages.map((page) => ({ ...page, facts: page.facts.map((fact) => ({ ...fact, conversion: "Another conversion. Value: 1." })) })) },
      rows: base.rows.map((row) => ({ ...row, view: { ...row.view, picks: row.view.picks?.map((item) => ({ ...item, conversion: "Other text." })) } })),
    };
    expect(text(converted)).not.toBe(text(base));
    expect(signatureOf(text(converted))).toEqual(signatureOf(text(base)));
  });
});

describe("diffSignatures", () => {
  it("gives no difference for equal signatures", () => {
    const signature = signatureOf(text(run()));
    expect(diffSignatures(signature, signatureOf(text(run())))).toEqual([]);
  });

  it("names the decision of a changed value by its question name, with the old and the new value", () => {
    const base = run();
    const changed = withRow(base, "PolicyholderType", (row) => ({ ...row, view: { ...row.view, clef: { ...row.view.clef!, option: "Charity" } } }));
    expect(diffSignatures(signatureOf(text(base)), signatureOf(text(changed)))).toEqual(['Decision PolicyholderType: value "Micro Enterprise customer" -> "Charity"']);
  });

  it("names the decision of a changed value source by its question name", () => {
    const base = run();
    const changed = withRow(base, "PolicyholderType", (row) => ({
      ...row,
      view: { ...row.view, clef: null, derived: { value: "Micro Enterprise customer", computed: null, note: "Synthetic.", preselected: true } },
    }));
    expect(diffSignatures(signatureOf(text(base)), signatureOf(text(changed)))).toEqual(['Decision PolicyholderType: source "clef" -> "code"']);
  });

  it("names the decision of a changed kind by its question name", () => {
    const base = run();
    const changed = withRow(base, "PolicyholderType", (row) => ({ ...row, view: { ...row.view, kind: "gate" } }));
    expect(diffSignatures(signatureOf(text(base)), signatureOf(text(changed)))).toEqual(['Decision PolicyholderType: kind "misfit" -> "gate"']);
  });

  it("names a decision, a body answer, a page, and a drop reason that only one signature has", () => {
    const base = run();
    const changed: Run = {
      ...base,
      rows: base.rows.filter((row) => row.view.name !== "YearBuilt" || row.decision.closed !== null),
      review: { ...base.review, pages: base.review.pages.map((page) => ({ ...page, facts: page.facts.filter((fact) => fact.formName !== "Terrorism") })) },
      submission: { ...base.submission, visionPages: [{ page: 4, start: 0, end: 1, checked: true }] },
      calls: base.calls.map((call) => (call.kind === "extract" ? { ...call, dropped: 3 } : call)),
    };
    expect(diffSignatures(signatureOf(text(base)), signatureOf(text(changed)))).toEqual([
      'Decision YearBuilt: only in the first signature (kind "required", state "Needs you.", value none, source "none")',
      'Body answer Terrorism: only in the first signature (value "No", quote "Terrorism cover: not wanted")',
      "Vision page 2: only in the first signature",
      'Drops quote check: count "1" -> "3"',
    ]);
  });
});

describe("the parser", () => {
  it("refuses a line that it cannot read, with the line number and the line", () => {
    const lines = text(run()).split("\n");
    const at = lines.indexOf("Decisions") + 1;
    lines.splice(at, 0, "D9 Unknown kind: Synthetic. State: Needs you.");
    expect(() => signatureOf(lines.join("\n"))).toThrow(`Line ${at + 1} cannot be read: D9 Unknown kind: Synthetic. State: Needs you.`);
  });

  it("refuses an unknown section, a decision value with no known source, and a page with no file", () => {
    const base = text(run());
    expect(() => signatureOf(base.replace("\nMapped facts\n", "\nOther facts\n"))).toThrow(/^Line \d+ cannot be read: Other facts$/);
    expect(() => signatureOf(base.replace("Value: Micro Enterprise customer (Clef, 91%).", "Value: Micro Enterprise customer."))).toThrow(/^Line \d+ cannot be read: D1 Misfit/);
    expect(() => signatureOf(base.replace("Sources\n", "Sources\n  Page 9 not read: Synthetic.\n"))).toThrow(/^Line \d+ cannot be read:   Page 9 not read/);
  });

  it("refuses a text with no title or no Decisions section", () => {
    expect(() => signatureOf("Synthetic")).toThrow("Line 1 cannot be read: Synthetic");
    const head = text(run()).split("\n").slice(0, 2).join("\n");
    expect(() => signatureOf(head)).toThrow("The text has no Decisions section.");
  });
});
