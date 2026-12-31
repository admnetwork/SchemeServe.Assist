import { describe, expect, it } from "vitest";
import { sampleReviewDefaults, sampleReviewSet } from "../../test/sample-review-set";
import { checkMapping } from "../../src/domain/ingest/check-mapping";
import { resolveDecisions } from "../../src/domain/ingest/resolve";
import { buildReview, UNPLACED_MESSAGE, type IssueFact, type ReviewModel } from "../../src/domain/ingest/review";
import { SAMPLE_CLEF, SAMPLE_MAPPING, SAMPLE_SUBMISSION_TEXT } from "../../src/domain/ingest/sample-review";
import { optionLabels } from "../../src/domain/ingest/set-behaviour";
import type { Submission } from "../../src/domain/ingest/submission";
import { quoteAnswers, sourcedAnswers, type DraftAnswer, type SourcedAnswer } from "../../src/domain/quote/quote-answers";
import type { DecisionView, PickRow } from "../../src/jobs/submission/decision-words";
import type { MappingCall } from "../../src/jobs/submission/mapping-run";
import { REVIEW_DATA_MARKER } from "../../src/jobs/submission/review-data";
import { reviewText } from "../../src/jobs/submission/review-text";
import { decisionView } from "../../src/jobs/submission/decision-view";
import type { Decision } from "../../src/domain/ingest/resolve";
import { diffSignatures, signatureOf } from "./signature";

// The decision signature of the e2e tests (slice 5 Tasks 27 and 35). Each copy comes from the real reviewText, so that a
// change to review-text.ts breaks this test. The signature reads the data block of the copy, never the text. Synthetic
// data only: the sample review and made-up sources.

const NOW = new Date("2026-11-27T10:00:00Z");

type Row = { decision: Decision; view: DecisionView };
type Run = { review: ReviewModel; rows: Row[]; marks: Map<string, string>; submission: Submission; calls: MappingCall[]; titles: Map<string, string>; body: SourcedAnswer[] };

function pick(overrides: Partial<PickRow>): PickRow {
  return { key: "k", name: "Claims_Row1", text: "Claim amount", formName: "Claims", value: "1200", conversion: null, state: "offer", issue: null, done: null, given: null, parts: [], ...overrides };
}

function issueFact(overrides: Partial<IssueFact>): IssueFact {
  return { id: "x1", label: "Synthetic fact", value: "1", excerpt: "Synthetic: 1", quote: { start: 0, end: 12, line: 3 }, message: "No question takes this fact.", issueKey: "unresolved:not mapped:", ...overrides };
}

// The sample review, with an open and a closed "answers" decision, a closed decision with a decided fact, a platform
// message, facts with an issue, and sources with every kind of line.
function run(): Run {
  const set = sampleReviewSet();
  const defaults = Object.fromEntries(quoteAnswers(sampleReviewDefaults(), new Map(), { today: "2026-11-27" }).map((answer) => [answer.questionName, answer.value]));
  const checked = checkMapping(SAMPLE_MAPPING, SAMPLE_SUBMISSION_TEXT, set, "FirstPremium", { defaults, now: NOW });
  const decisions = resolveDecisions(checked, set, "FirstPremium", { clef: SAMPLE_CLEF });
  const built = buildReview({ checked, set, quoteType: "FirstPremium", submission: SAMPLE_SUBMISSION_TEXT, decisions });
  const facts = new Map(checked.facts.map((fact) => [fact.id, fact]));
  const rows: Row[] = decisions.map((decision) => ({
    decision,
    view: decisionView(decision, { text: SAMPLE_SUBMISSION_TEXT, facts, labels: optionLabels(set), invalid: new Map(), clefFailed: new Set() }),
  }));
  const base = rows[2]!;
  // reviewText reads the kind of the view. Each decision keeps the kind of its base row. An "answers" decision has the
  // label of its fact as its name, and no question text (resolve.ts).
  const answersView: DecisionView = { ...base.view, name: "Claim amount", kind: "answers", text: null, choices: [], notes: [], status: "needs-you" };
  const answers: Row = {
    decision: { ...base.decision, key: "answers:f20", number: 6, closed: null },
    view: {
      ...answersView,
      picks: [
        pick({ key: "a1", name: "Claims_Row1", value: "1200", conversion: "£1,200 as a plain number." }),
        pick({ key: "a2", name: "Claims_Row2", value: "300", done: "accepted", given: "350" }),
      ],
    },
  };
  const closedAnswers: Row = {
    decision: { ...base.decision, key: "answers:f21", number: 8, closed: { source: "person", answers: [{ name: "Losses_Row2", value: "75" }] } },
    view: { ...answersView, name: "Loss amount", status: "answered", open: false, picks: [pick({ key: "b1", name: "Losses_Row2", text: "Loss amount", value: "70", done: "accepted", given: "75" })] },
  };
  const required = rows[4]!;
  const withMessage: Row = { ...required, view: { ...required.view, message: "Synthetic platform message." } };
  const done: Row = {
    decision: { ...required.decision, key: "required:YEARBUILT_DONE", number: 7, closed: { source: "person", answers: [{ name: "YearBuilt", value: "1990" }] } },
    view: { ...required.view, status: "answered", open: false },
  };
  const review: ReviewModel = {
    ...built,
    pages: built.pages.map((page, index) => (index === 0
        ? {
            ...page,
            decided: [
              { id: "f30", label: "Year built", value: "1990", decision: 7 },
              { id: "f31", label: "Loss", value: "Losses_Row2 = 75", decision: 8 },
            ],
          } : page)),
    withIssue: [issueFact({ id: "x2", excerpt: "Synthetic: 2", message: "The model asked a question about this fact.", question: "Which one?" })],
    notMapped: [issueFact({})],
    unplaced: [issueFact({ id: "x3", excerpt: "Synthetic: 3", message: UNPLACED_MESSAGE })],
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
      { page: 4, start: 0, end: 1, checked: true, file: "form.pdf" },
      { page: 2, start: 2, end: 3, checked: false, file: "form.pdf" },
    ],
  };
  const calls: MappingCall[] = [
    { kind: "extract", model: "m", task: "extract-facts", durationMs: 1000, facts: 14, dropped: 1, merged: 2, drops: [{ reason: "worker-check", count: 1 }, { reason: "browser-check", count: 0 }], droppedFacts: [{ quote: "Roof: slate", value: "slate", label: "Roof" }] },
    { kind: "unit", unitId: "u1", number: 1, pageIds: ["P1"], model: "m", task: "map-submission", durationMs: 2000, failure: null },
    { kind: "unit", unitId: "u2", number: 2, pageIds: ["P2", "P3"], model: null, task: "map-submission", durationMs: null, failure: { kind: "unavailable", durationMs: 3000 } },
  ];
  const titles = new Map([["P2", "Cover"], ["P3", "Claims"]]);
  const draft = new Map<string, DraftAnswer>([
    ["Insured_Name", { value: "Larchmont Lettings Ltd", source: "fact" }],
    ["YearBuilt", { value: "1990", source: "person" }],
  ]);
  const body = sourcedAnswers(sampleReviewDefaults(), draft, { today: "2026-11-27" });
  return { review, rows: [...rows.slice(0, 4), withMessage, answers, done, closedAnswers], marks: new Map([["x1", "unresolved:not mapped:"]]), submission, calls, titles, body };
}

// The run with a new label of the fact of the closed "answers" decision and of its decided fact. Both labels are model
// text.
function withAnswersLabel(value: Run, label: string): Run {
  return {
    ...value,
    rows: value.rows.map((row) => (row.view.kind === "answers" && row.decision.closed !== null ? { ...row, view: { ...row.view, name: label } } : row)),
    review: { ...value.review, pages: value.review.pages.map((page) => ({ ...page, decided: page.decided?.map((fact) => (fact.decision === 8 ? { ...fact, label } : fact)) })) },
  };
}

function text(value: Run): string {
  return reviewText(value.review, value.rows, value.marks, { submission: value.submission, calls: value.calls, titles: value.titles, body: value.body });
}

function withRow(value: Run, name: string, change: (row: Row) => Row): Run {
  return { ...value, rows: value.rows.map((row) => (row.view.name === name && row.decision.closed === null ? change(row) : row)) };
}

function withDone(value: Run, name: string, change: (row: Row) => Row): Run {
  return { ...value, rows: value.rows.map((row) => (row.view.name === name && row.decision.closed !== null ? change(row) : row)) };
}

function diff(a: Run, b: Run): string[] {
  return diffSignatures(signatureOf(text(a)), signatureOf(text(b)));
}

// The data block of a copy, as JSON, and the copy with another data block.
function dataOf(copy: string): Record<string, unknown> {
  const at = copy.lastIndexOf(`\n${REVIEW_DATA_MARKER}\n`);
  return JSON.parse(copy.slice(at + REVIEW_DATA_MARKER.length + 2)) as Record<string, unknown>;
}

function withData(copy: string, block: string): string {
  const at = copy.lastIndexOf(`\n${REVIEW_DATA_MARKER}\n`);
  return `${copy.slice(0, at)}\n${REVIEW_DATA_MARKER}\n${block}`;
}

// The read error of a copy, or null.
function readError(value: string): string | null {
  try {
    signatureOf(value);
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

describe("signatureOf", () => {
  it("holds each open decision with its kind, question name, value, value source, state, and platform message", () => {
    const signature = signatureOf(text(run()));
    const empty = { choices: null, message: null, answers: [] };
    expect(signature.decisions).toContainEqual({ kind: "misfit", name: "PolicyholderType", state: "clef-chose", value: "Micro Enterprise customer", source: "clef", facts: ["Policyholder type: Small business"], ...empty });
    expect(signature.decisions).toContainEqual({ kind: "misfit", name: "POL_Required", state: "needs-you", value: "5000000", source: "clef", facts: ["Property owners liability: £3m"], ...empty });
    expect(signature.decisions).toContainEqual({ kind: "conflict", name: "Target_Premium", state: "needs-you", value: null, source: "none", facts: ["Target premium: 4200", "Budget for the premium: 4500"].sort(), ...empty, choices: "4200, 4500" });
    expect(signature.decisions).toContainEqual({ kind: "required", name: "YearBuilt", state: "needs-you", value: null, source: "none", facts: [], ...empty, message: "Synthetic platform message." });
    expect(signature.decisions.map((decision) => decision.name)).toEqual([...signature.decisions.map((decision) => decision.name)].sort());
  });

  it("keys an answers decision by the question names of its answers, not by the label of its fact", () => {
    const answers = signatureOf(text(run())).decisions.find((decision) => decision.kind === "answers");
    expect(answers?.name).toBe("Claims_Row1, Claims_Row2");
    expect(answers?.answers).toEqual([
      { name: "Claims_Row1", value: "1200", given: null, state: "open" },
      { name: "Claims_Row2", value: "300", given: "350", state: "accepted" },
    ]);
  });

  it("holds each closed decision with its kind, its value, and who gave it", () => {
    expect(signatureOf(text(run())).done).toEqual([
      { kind: "answers", name: "Losses_Row2", value: "75", source: "person", answers: [{ name: "Losses_Row2", value: "70", given: "75", state: "accepted" }] },
      { kind: "required", name: "YearBuilt", value: "1990", source: "person", answers: [] },
    ]);
  });

  it("holds the value of each fact from a closed decision, keyed by the name of the decision, not its number", () => {
    expect(signatureOf(text(run())).decided).toEqual([
      { decision: "Losses_Row2", value: "Losses_Row2 = 75" },
      { decision: "YearBuilt", value: "1990" },
    ]);
  });

  it("holds each answer of the body with its value and source, from the body data", () => {
    const value = run();
    const { body } = signatureOf(text(value));
    expect(body).toEqual(value.body.map((answer) => ({ name: answer.questionName, value: answer.value, source: answer.source })).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)));
    expect(body).toContainEqual({ name: "Insured_Name", value: "Larchmont Lettings Ltd", source: "fact" });
    expect(body).toContainEqual({ name: "YearBuilt", value: "1990", source: "person" });
    expect(body.some((answer) => answer.source === "default")).toBe(true);
  });

  it("holds each mapped fact with its question, value, and quote", () => {
    const { mapped } = signatureOf(text(run()));
    expect(mapped).toContainEqual({ question: "Insured_Name", value: "Larchmont Lettings Ltd", quote: "Insured: Larchmont Lettings Ltd" });
    expect(mapped).toContainEqual({ question: "Terrorism", value: "No", quote: "Terrorism cover: not wanted" });
    expect(mapped).toHaveLength(7);
  });

  // Review R2 of Task 27: a quote across a line break of the PDF.
  it("reads a fact quote across a line break, which the copy shows on one line", () => {
    const base = run();
    const page = base.review.pages[0]!;
    const fact = { ...page.facts[0]!, excerpt: "Insured:\nLarchmont Lettings Ltd" };
    const changed: Run = { ...base, review: { ...base.review, pages: [{ ...page, facts: [fact, ...page.facts.slice(1)] }, ...base.review.pages.slice(1)] } };
    const copy = text(changed);
    expect(copy.split("\n").some((line) => line.includes('"Insured: Larchmont Lettings Ltd"'))).toBe(true);
    expect(signatureOf(copy).mapped).toContainEqual({ question: fact.formName, value: fact.value, quote: "Insured:\nLarchmont Lettings Ltd" });
  });

  it("holds each fact with an issue by section, quote, issue text, and mark, without the model's question", () => {
    expect(signatureOf(text(run())).issues).toEqual([
      { section: "failed unit", quote: "Synthetic: 3", issue: UNPLACED_MESSAGE, marked: false },
      { section: "issue", quote: "Synthetic: 2", issue: "The model asked a question about this fact.", marked: false },
      { section: "no question", quote: "Synthetic: 1", issue: "No question takes this fact.", marked: true },
    ]);
  });

  it("holds the model's value that failed a form check, and names a change of it (Task 9ai)", () => {
    const base = run();
    const withValue = (value: string): Run => ({
      ...base,
      review: { ...base.review, withIssue: [issueFact({ id: "x4", excerpt: "Floors: about four", message: "The question needs a plain number.", failedValue: value })] },
    });
    expect(signatureOf(text(withValue("four"))).issues).toContainEqual({ section: "issue", quote: "Floors: about four", issue: "The question needs a plain number.", marked: false, failedValue: "four" });
    expect(diff(withValue("four"), withValue("4 floors"))).toEqual(['Fact with an issue "Floors: about four" (issue): failedValue "four" -> "4 floors"']);
  });

  it("holds the facts with an issue of a Required decision by their quotes (Task 9ai)", () => {
    const base = run();
    const changed = withRow(base, "YearBuilt", (row) => ({ ...row, view: { ...row.view, issueFacts: [{ factId: "x2", label: "Synthetic fact", line: 3, quote: "Synthetic: 2" }] } }));
    const required = signatureOf(text(changed)).decisions.find((decision) => decision.kind === "required");
    expect(required?.issueFacts).toEqual(["Synthetic: 2"]);
    expect(signatureOf(text(base)).decisions.find((decision) => decision.kind === "required")).not.toHaveProperty("issueFacts");
  });

  it("holds each unused fact with its quote, value, and state, without the model's reason", () => {
    expect(signatureOf(text(run())).unused).toEqual([
      { quote: "Start date: to be confirmed", value: "to be confirmed", state: "replaced" },
      { quote: "The broker's office closes at 5pm on Fridays.", value: "closes at 5pm on Fridays", state: "not relevant" },
    ]);
  });

  it("holds the files and pages not read, the vision pages with file and checked state, the drop counts, and the failed units", () => {
    const signature = signatureOf(text(run()));
    expect(signature.notRead).toEqual([
      { file: "form.pdf", page: 3, reason: "rotated-text" },
      { file: "plan.dwg", page: null, reason: "kind" },
    ]);
    expect(signature.visionPages).toEqual([
      { page: 2, file: "form.pdf", checked: false },
      { page: 4, file: "form.pdf", checked: true },
    ]);
    expect(signature.drops).toEqual([
      { reason: "browser-check", count: 0 },
      { reason: "worker-check", count: 1 },
    ]);
    // A merged copy is no drop. It is its own item (review O3 of Task 35).
    expect(signature.merged).toBe(2);
    expect(signature.failedUnits).toEqual([{ pages: "Cover, Claims", kind: "unavailable" }]);
  });

  // Spec decision 11: the count of repaired texts is information, not part of the equality check.
  it("gives the count of repaired texts as information only", () => {
    const base = run();
    const repaired = (unitTexts: number): Run => ({
      ...base,
      calls: base.calls.map((call) => {
        if (call.kind === "extract") return { ...call, repairedFacts: [{ before: "Roof: cafÃ©", after: "Roof: café", label: "Roof" }] };
        return call.kind === "unit" && call.unitId === "u1" ? { ...call, repaired: unitTexts } : call;
      }),
    });
    expect(signatureOf(text(repaired(2))).info).toEqual({ repairedTexts: 3 });
    expect(signatureOf(text(base)).info).toEqual({ repairedTexts: 0 });
    expect(diff(repaired(2), repaired(1))).toEqual([]);
    expect(diff(base, repaired(2))).toEqual([]);
  });
});

describe("equal signatures", () => {
  it("leaves out the decision numbers", () => {
    const base = run();
    const renumbered: Run = {
      ...base,
      rows: base.rows.map((row) => ({ ...row, decision: { ...row.decision, number: row.decision.number + 10 } })),
      review: { ...base.review, pages: base.review.pages.map((page) => ({ ...page, decided: page.decided?.map((fact) => ({ ...fact, decision: fact.decision + 10 })) })) },
    };
    expect(text(renumbered)).not.toBe(text(base));
    expect(diffSignatures(signatureOf(text(renumbered)), signatureOf(text(base)))).toEqual([]);
    expect(signatureOf(text(renumbered))).toEqual(signatureOf(text(base)));
  });

  it("leaves out the order of the decisions, the facts, the body, the pages, and the vision pages", () => {
    const base = run();
    const reordered: Run = {
      ...base,
      rows: [...base.rows].reverse(),
      review: { ...base.review, pages: [...base.review.pages].reverse().map((page) => ({ ...page, facts: [...page.facts].reverse() })), unused: [...base.review.unused].reverse() },
      submission: { ...base.submission, visionPages: [...(base.submission.visionPages ?? [])].reverse() },
      body: [...base.body].reverse(),
    };
    expect(text(reordered)).not.toBe(text(base));
    expect(signatureOf(text(reordered))).toEqual(signatureOf(text(base)));
  });

  it("leaves out the durations", () => {
    const base = run();
    const slower: Run = { ...base, calls: base.calls.map((call) => ({ ...call, durationMs: call.durationMs === null ? null : call.durationMs * 2 })) as MappingCall[] };
    expect(signatureOf(text(slower))).toEqual(signatureOf(text(base)));
  });

  it("leaves out the Clef score, but keeps the option", () => {
    const base = run();
    const changed = withRow(base, "PolicyholderType", (row) => ({ ...row, view: { ...row.view, clef: { ...row.view.clef!, score: 0.42 } } }));
    expect(text(changed)).not.toBe(text(base));
    expect(signatureOf(text(changed))).toEqual(signatureOf(text(base)));
  });

  it("leaves out the conversions of the model", () => {
    const base = run();
    const changed: Run = {
      ...base,
      rows: base.rows.map((row) => ({ ...row, view: { ...row.view, picks: row.view.picks?.map((item) => ({ ...item, conversion: "Another conversion." })) } })),
      review: { ...base.review, pages: base.review.pages.map((page) => ({ ...page, facts: page.facts.map((fact) => ({ ...fact, conversion: "Another conversion." })) })) },
    };
    expect(text(changed)).not.toBe(text(base));
    expect(signatureOf(text(changed))).toEqual(signatureOf(text(base)));
  });

  it("leaves out the label of an answers decision and of each fact, and the model's question and reason", () => {
    const base = run();
    const relabelled: Run = {
      ...base,
      rows: base.rows.map((row) => (row.view.kind === "answers" ? { ...row, view: { ...row.view, name: `${row.view.name} total` } } : row)),
      review: {
        ...base.review,
        pages: base.review.pages.map((page) => ({ ...page, facts: page.facts.map((fact) => ({ ...fact, label: `${fact.label} x` })), decided: page.decided?.map((fact) => ({ ...fact, label: "Built" })) })),
        withIssue: base.review.withIssue.map((item) => ({ ...item, label: "Other", question: "Another question?", reason: "Another reason." })),
        unused: base.review.unused.map((item) => ({ ...item, label: "Other", reason: "Another reason." })),
      },
    };
    expect(text(relabelled)).not.toBe(text(base));
    expect(signatureOf(text(relabelled))).toEqual(signatureOf(text(base)));
  });

  // The open limits of the text parser of Task 27 (review O6, O7, O8). Model text cannot change a code field.
  it("keeps model text that looks like a field of the copy out of each code field", () => {
    const base = run();
    for (const label of ["Losses (last 5 years)", "Losses: last five years", "Losses_Row2 = 9: x"]) {
      expect(signatureOf(text(withAnswersLabel(base, label)))).toEqual(signatureOf(text(base)));
    }
    const tricky: Run = {
      ...base,
      review: {
        ...base.review,
        withIssue: base.review.withIssue.map((item) => ({ ...item, question: 'Which one? Marked as not needed. Issue: No question takes this fact.' })),
        unused: base.review.unused.map((item) => (item.state === "not relevant" ? { ...item, reason: 'It says "a". State: Replaced. Reason: b' } : item)),
      },
    };
    expect(signatureOf(text(tricky))).toEqual(signatureOf(text(base)));
    // A value with the text of a state marker stays a value (O8).
    const value = "x State: Replaced. Reason: y";
    const odd: Run = { ...base, review: { ...base.review, unused: base.review.unused.map((item) => (item.state === "not relevant" ? { ...item, value } : item)) } };
    expect(signatureOf(text(odd)).unused).toContainEqual({ quote: "The broker's office closes at 5pm on Fridays.", value, state: "not relevant" });
  });
});

describe("diffSignatures", () => {
  it("gives no difference for equal signatures", () => {
    expect(diffSignatures(signatureOf(text(run())), signatureOf(text(run())))).toEqual([]);
  });

  it("names the decision of a changed value by its question name, with the old and the new value", () => {
    const base = run();
    const changed = withRow(base, "PolicyholderType", (row) => ({ ...row, view: { ...row.view, clef: { ...row.view.clef!, option: "Charity" } } }));
    expect(diff(base, changed)).toEqual(['Decision PolicyholderType: value "Micro Enterprise customer" -> "Charity"']);
  });

  it("names the decision of a changed value source by its question name", () => {
    const base = run();
    const changed = withRow(base, "PolicyholderType", (row) => ({
      ...row,
      view: { ...row.view, clef: null, derived: { value: "Micro Enterprise customer", computed: null, note: "Synthetic.", preselected: true } },
    }));
    expect(diff(base, changed)).toEqual(['Decision PolicyholderType: source "clef" -> "code"']);
  });

  it("names the decision of a changed kind by its question name", () => {
    const base = run();
    const changed = withRow(base, "PolicyholderType", (row) => ({ ...row, view: { ...row.view, kind: "gate" } }));
    expect(diff(base, changed)).toEqual(['Decision PolicyholderType: kind "misfit" -> "gate"']);
  });

  // Task 9l: a value with a conversion that code cannot prove is a Conversion decision with the model's value.
  it("names a Conversion decision with the model's value", () => {
    const base = run();
    const conversion = (value: string): Run =>
      withRow(base, "PolicyholderType", (row) => ({
        ...row,
        view: { ...row.view, kind: "conversion", status: "derived-chose", clef: null, derived: { value, computed: null, note: "Synthetic.", preselected: true, by: "model" } },
      }));
    expect(diff(conversion("Small business"), conversion("Charity"))).toEqual(['Decision PolicyholderType: value "Small business" -> "Charity"']);
    expect(diff(base, conversion("Micro Enterprise customer"))).toEqual([
      'Decision PolicyholderType: kind "misfit" -> "conversion"',
      'Decision PolicyholderType: state "clef-chose" -> "derived-chose"',
      'Decision PolicyholderType: source "clef" -> "model"',
    ]);
  });

  it("names the closed decision of a changed kind, value, or source", () => {
    const base = run();
    expect(diff(base, withDone(base, "YearBuilt", (row) => ({ ...row, view: { ...row.view, kind: "invalid" } })))).toEqual(['Done YearBuilt: kind "required" -> "invalid"']);
    expect(diff(base, withDone(base, "YearBuilt", (row) => ({ ...row, decision: { ...row.decision, closed: { source: "convention", answers: [{ name: "YearBuilt", value: "1991" }] } } })))).toEqual([
      'Done YearBuilt: value "1990" -> "1991"',
      'Done YearBuilt: source "person" -> "convention"',
    ]);
  });

  it("names a changed platform message by its decision", () => {
    const base = run();
    const changed = withRow(base, "YearBuilt", (row) => ({ ...row, view: { ...row.view, message: "Another platform message." } }));
    expect(diff(base, changed)).toEqual(['Decision YearBuilt: message "Synthetic platform message." -> "Another platform message."']);
  });

  it("names a body answer whose value or source changed", () => {
    const base = run();
    const changed: Run = {
      ...base,
      body: base.body.map((answer) => (answer.questionName === "YearBuilt" ? { ...answer, value: "1991" } : answer.questionName === "Insured_Name" ? { ...answer, source: "person" as const } : answer)),
    };
    expect(diff(base, changed)).toEqual(['Body answer Insured_Name: source "fact" -> "person"', 'Body answer YearBuilt: value "1990" -> "1991"']);
  });

  it("names a vision page whose file or checked state changed", () => {
    const base = run();
    const changed: Run = { ...base, submission: { ...base.submission, visionPages: [{ page: 4, start: 0, end: 1, checked: false, file: "form.pdf" }, { page: 2, start: 2, end: 3, checked: false, file: "other.pdf" }] } };
    expect(diff(base, changed)).toEqual(['Vision page 2: file "form.pdf" -> "other.pdf"', 'Vision page 4: checked "yes" -> "no"']);
  });

  it("names a dropped quote count by its reason", () => {
    const base = run();
    const changed: Run = { ...base, calls: base.calls.map((call) => (call.kind === "extract" ? { ...call, dropped: 3, drops: [{ reason: "worker-check" as const, count: 1 }, { reason: "browser-check" as const, count: 2 }] } : call)) };
    expect(diff(base, changed)).toEqual(['Drops browser-check: count "0" -> "2"']);
  });

  it("names a changed decided fact by its decision, a fact with an issue by its quote, and an unused fact by its quote", () => {
    const base = run();
    const changed: Run = {
      ...base,
      review: {
        ...base.review,
        pages: base.review.pages.map((page) => ({ ...page, decided: page.decided?.map((fact) => (fact.decision === 8 ? { ...fact, value: "Losses_Row2 = Seventy five" } : fact)) })),
        notMapped: base.review.notMapped.map((item) => ({ ...item, message: "This fact has no disposition." })),
        unused: base.review.unused.map((item) => (item.state === "not relevant" ? { ...item, state: "not in play" as const } : item)),
      },
      marks: new Map(),
    };
    expect(diff(base, changed)).toEqual([
      'Decided fact of Losses_Row2: value "Losses_Row2 = 75" -> "Losses_Row2 = Seventy five"',
      'Fact with an issue "Synthetic: 1" (no question): issue "No question takes this fact." -> "This fact has no disposition."',
      'Fact with an issue "Synthetic: 1" (no question): marked "yes" -> "no"',
      'Unused fact "The broker\'s office closes at 5pm on Fridays." value "closes at 5pm on Fridays": state "not relevant" -> "not in play"',
    ]);
  });

  it("names a changed count of merged copies", () => {
    const base = run();
    const changed: Run = { ...base, calls: base.calls.map((call) => (call.kind === "extract" ? { ...call, merged: 3 } : call)) };
    expect(diff(base, changed)).toEqual(['Merged copies: count "2" -> "3"']);
  });

  it("names a decision, a mapped fact, a page, and a failed unit that only one signature has", () => {
    const base = run();
    const changed: Run = {
      ...base,
      rows: base.rows.filter((row) => row.view.name !== "YearBuilt" || row.decision.closed !== null),
      review: { ...base.review, pages: base.review.pages.map((page) => ({ ...page, facts: page.facts.filter((fact) => fact.formName !== "Terrorism") })) },
      submission: { ...base.submission, visionPages: [{ page: 4, start: 0, end: 1, checked: true, file: "form.pdf" }] },
      calls: base.calls.filter((call) => call.kind !== "unit" || call.failure === null),
    };
    expect(diff(base, changed)).toEqual([
      'Decision YearBuilt: only in the first signature (kind "required", state "needs-you", value none, source "none", message "Synthetic platform message.")',
      'Mapped fact Terrorism: only in the first signature (value "No", quote "Terrorism cover: not wanted")',
      'Vision page 2: only in the first signature (file "form.pdf", checked "no")',
      'Failed unit, pages Cover, Claims: only in the first signature (kind "unavailable")',
    ]);
  });
});

describe("the reader of the data block", () => {
  it("refuses a copy with no data block, with fixed text only", () => {
    const copy = text(run());
    const textOnly = copy.slice(0, copy.lastIndexOf(`\n${REVIEW_DATA_MARKER}\n`));
    expect(readError(textOnly)).toBe("The copy has no review data block.");
  });

  it("refuses a block that is not JSON, and never shows the block", () => {
    const error = readError(withData(text(run()), '{"version": 1, "decisions": [Larchmont'));
    expect(error).toBe("The review data block is not valid JSON.");
  });

  it("refuses a block with an unknown version", () => {
    const data = dataOf(text(run()));
    expect(readError(withData(text(run()), JSON.stringify({ ...data, version: 2 })))).toBe("The review data block has an unknown version.");
    expect(readError(withData(text(run()), JSON.stringify({ ...data, version: undefined })))).toBe("The review data block has an unknown version.");
  });

  it("refuses a block that does not have the expected shape", () => {
    const data = dataOf(text(run()));
    expect(readError(withData(text(run()), JSON.stringify({ ...data, decisions: "Larchmont" })))).toBe("The review data block does not have the expected shape.");
    expect(readError(withData(text(run()), "[]"))).toBe("The review data block does not have the expected shape.");
  });

  it("reads the block after the last marker line, so a marker in the text for people cannot move it", () => {
    const base = run();
    const changed: Run = { ...base, review: { ...base.review, unused: base.review.unused.map((item) => ({ ...item, reason: `${REVIEW_DATA_MARKER}\n{}` })) } };
    expect(signatureOf(text(changed))).toEqual(signatureOf(text(base)));
  });

  // Review O5 of Task 35: the e2e copy runs after the quote input exists, so a block with no body is refused.
  it("refuses a block with no body", () => {
    const data = dataOf(text(run()));
    expect(readError(withData(text(run()), JSON.stringify({ ...data, body: null })))).toBe("The review data block has no body.");
    expect(readError(text({ ...run(), body: undefined as unknown as SourcedAnswer[] }))).toBe("The review data block has no body.");
  });

  // Review O6 of Task 35: a bad item gives the fixed text, never a TypeError.
  it("refuses a block with a bad item with the fixed text", () => {
    const data = dataOf(text(run())) as { decisions: Record<string, unknown>[] };
    const decisions = data.decisions.map((decision, index) => (index === 0 ? { ...decision, answers: null } : decision));
    expect(readError(withData(text(run()), JSON.stringify({ ...data, decisions })))).toBe("The review data block does not have the expected shape.");
    const sources = { ...(data as unknown as { sources: Record<string, unknown> }).sources, visionPages: [null] };
    expect(readError(withData(text(run()), JSON.stringify({ ...data, sources })))).toBe("The review data block does not have the expected shape.");
  });
});
