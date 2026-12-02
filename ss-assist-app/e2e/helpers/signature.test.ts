import { describe, expect, it } from "vitest";
import { sampleReviewDefaults, sampleReviewSet } from "../../test/sample-review-set";
import { checkMapping } from "../../src/domain/ingest/check-mapping";
import { resolveDecisions } from "../../src/domain/ingest/resolve";
import { buildReview, UNPLACED_MESSAGE, type IssueFact, type ReviewModel } from "../../src/domain/ingest/review";
import { TICK_READING_NOTE } from "../../src/domain/ingest/check-mapping";
import checkMappingSource from "../../src/domain/ingest/check-mapping.ts?raw";
import { SAMPLE_CLEF, SAMPLE_MAPPING, SAMPLE_SUBMISSION_TEXT } from "../../src/domain/ingest/sample-review";
import { optionLabels } from "../../src/domain/ingest/set-behaviour";
import type { Submission } from "../../src/domain/ingest/submission";
import { quoteAnswers } from "../../src/domain/quote/quote-answers";
import { DECISION_TEXT, KIND_LABEL, STATUS_TEXT, type DecisionView, type PickRow } from "../../src/ui/ingest/DecisionRow";
import type { MappingCall } from "../../src/ui/ingest/mapping-run";
import { DONE_SOURCE, reviewText } from "../../src/ui/ingest/review-text";
import reviewTextSource from "../../src/ui/ingest/review-text.ts?raw";
import { decisionView } from "../../src/ui/ingest/useIngest";
import type { Decision } from "../../src/domain/ingest/resolve";
import { DONE_SOURCES, ISSUE_MESSAGES, KIND_LABELS, LINE, STATES, diffSignatures, signatureOf } from "./signature";

// The decision signature of the e2e tests (slice 5 Task 27). Each text comes from the real reviewText, so that a change
// to review-text.ts breaks this test. Synthetic data only: the sample review and made-up sources.

const NOW = new Date("2026-11-27T10:00:00Z");

type Row = { decision: Decision; view: DecisionView };
type Run = { review: ReviewModel; rows: Row[]; marks: Map<string, string>; submission: Submission; calls: MappingCall[]; titles: Map<string, string> };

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
  return { review, rows: [...rows.slice(0, 4), withMessage, answers, done, closedAnswers], marks: new Map([["x1", "unresolved:not mapped:"]]), submission, calls, titles };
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
  return reviewText(value.review, value.rows, value.marks, { submission: value.submission, calls: value.calls, titles: value.titles });
}

function withRow(value: Run, name: string, change: (row: Row) => Row): Run {
  return { ...value, rows: value.rows.map((row) => (row.view.name === name && row.decision.closed === null ? change(row) : row)) };
}

function diff(a: Run, b: Run): string[] {
  return diffSignatures(signatureOf(text(a)), signatureOf(text(b)));
}

// The parse error of a text, or null.
function parseError(value: string): string | null {
  try {
    signatureOf(value);
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

describe("signatureOf", () => {
  it("holds each decision with its kind, question name, value, value source, state, and platform message", () => {
    const signature = signatureOf(text(run()));
    const empty = { choices: null, message: null, answers: [] };
    expect(signature.decisions).toContainEqual({ kind: "misfit", name: "PolicyholderType", state: "Clef chose. Not accepted yet.", value: "Micro Enterprise customer", source: "clef", facts: ["Policyholder type: Small business"], ...empty });
    expect(signature.decisions).toContainEqual({ kind: "misfit", name: "POL_Required", state: "Needs you.", value: "5000000", source: "clef", facts: ["Property owners liability: £3m"], ...empty });
    expect(signature.decisions).toContainEqual({ kind: "conflict", name: "Target_Premium", state: "Needs you.", value: null, source: "none", facts: ["Target premium: 4200", "Budget for the premium: 4500"].sort(), ...empty, choices: "4200, 4500" });
    expect(signature.decisions).toContainEqual({ kind: "required", name: "YearBuilt", state: "Needs you.", value: null, source: "none", facts: [], ...empty, message: "Synthetic platform message." });
    expect(signature.decisions.map((decision) => decision.name)).toEqual([...signature.decisions.map((decision) => decision.name)].sort());
  });

  it("keys an answers decision by the question names of its answers, not by the label of its fact", () => {
    const answers = signatureOf(text(run())).decisions.find((decision) => decision.kind === "answers");
    expect(answers?.name).toBe("Claims_Row1, Claims_Row2");
    expect(answers?.answers).toEqual([
      { name: "Claims_Row1", value: "1200", state: "Open." },
      { name: "Claims_Row2", value: "300", state: "Accepted. Your value: 350." },
    ]);
  });

  it("holds each closed decision with its value and who gave it, also a closed answers decision whose label has a space", () => {
    expect(text(run())).toContain("D8 Loss amount: Losses_Row2 = 75 (you).");
    expect(signatureOf(text(run())).done).toEqual([
      { name: "Losses_Row2", value: "Losses_Row2 = 75", source: "person", answers: [{ name: "Losses_Row2", value: "70", state: "Accepted. Your value: 75." }] },
      { name: "YearBuilt", value: "1990", source: "person", answers: [] },
    ]);
  });

  it("holds the value of each fact from a closed decision, keyed by the name of the decision, not its number", () => {
    expect(text(run())).toContain("- Year built: 1990, from D7.");
    expect(text(run())).toContain("- Loss: Losses_Row2 = 75, from D8.");
    expect(signatureOf(text(run())).decided).toEqual([
      { decision: "Losses_Row2", value: "Losses_Row2 = 75" },
      { decision: "YearBuilt", value: "1990" },
    ]);
  });

  it("keeps the label of a fact out of the value of a closed answers decision and of its decided fact", () => {
    const base = signatureOf(text(run()));
    for (const label of ["Losses (last 5 years)", "Losses: last five years", "Losses_Row2 = 9: x"]) {
      const changed = withAnswersLabel(run(), label);
      expect(text(changed)).toContain(`D8 ${label}: Losses_Row2 = 75 (you).`);
      expect(signatureOf(text(changed))).toEqual(base);
    }
  });

  it("keeps a label with a colon out of the value of a decided fact", () => {
    const base = run();
    const changed: Run = { ...base, review: { ...base.review, pages: base.review.pages.map((page) => ({ ...page, decided: page.decided?.map((fact) => (fact.decision === 7 ? { ...fact, label: "Year: built" } : fact)) })) } };
    expect(text(changed)).toContain("- Year: built: 1990, from D7.");
    expect(signatureOf(text(changed))).toEqual(signatureOf(text(base)));
  });

  it("gives the value of a closed answers decision with no accepted answer as no answer accepted", () => {
    const base = run();
    const changed: Run = {
      ...base,
      rows: base.rows.map((row) =>
        row.view.kind === "answers" && row.decision.closed !== null ? { ...row, view: { ...row.view, picks: row.view.picks?.map((item) => ({ ...item, done: "declined" as const, given: null })) } } : row,
      ),
      review: { ...base.review, pages: base.review.pages.map((page) => ({ ...page, decided: page.decided?.filter((fact) => fact.decision !== 8) })) },
    };
    expect(signatureOf(text(changed)).done).toContainEqual({ name: "Losses_Row2", value: "no answer accepted", source: "person", answers: [{ name: "Losses_Row2", value: "70", state: "Not this." }] });
  });

  it("holds each mapped fact as a body answer with its question, value, and quote", () => {
    const { bodyAnswers } = signatureOf(text(run()));
    expect(bodyAnswers).toContainEqual({ question: "Proposer name (Insured_Name)", value: "Larchmont Lettings Ltd", quote: "Insured: Larchmont Lettings Ltd" });
    expect(bodyAnswers).toContainEqual({ question: "Is terrorism cover required? (Terrorism)", value: "No", quote: "Terrorism cover: not wanted" });
    expect(bodyAnswers).toHaveLength(7);
  });

  it("keeps the whole question of a mapped fact whose question has no form name", () => {
    const base = run();
    const page = base.review.pages[0]!;
    const fact = { ...page.facts[0]!, formName: null, questionText: "Turnover (GBP)" };
    const changed: Run = { ...base, review: { ...base.review, pages: [{ ...page, facts: [fact] }] } };
    expect(signatureOf(text(changed)).bodyAnswers).toEqual([{ question: "Turnover (GBP)", value: fact.value, quote: fact.excerpt }]);
  });

  it("holds each fact with an issue by section, quote, issue text, and mark, without the model's question", () => {
    expect(signatureOf(text(run())).issues).toEqual([
      { section: "failed unit", quote: "Synthetic: 3", issue: UNPLACED_MESSAGE, marked: false },
      { section: "issue", quote: "Synthetic: 2", issue: "The model asked a question about this fact.", marked: false },
      { section: "no question", quote: "Synthetic: 1", issue: "No question takes this fact.", marked: true },
    ]);
  });

  it("holds each unused fact with its quote, value, and state, without the model's reason", () => {
    expect(signatureOf(text(run())).unused).toEqual([
      { quote: "Start date: to be confirmed", value: "to be confirmed", state: "Replaced" },
      { quote: "The broker's office closes at 5pm on Fridays.", value: "closes at 5pm on Fridays", state: "Not relevant" },
    ]);
  });

  // Task 9l: a value with a conversion that code cannot prove is a Conversion decision with the model's value.
  it("holds a Conversion decision with the model's value, and names it in a diff", () => {
    const base = run();
    const conversion = (value: string): Run =>
      withRow(base, "PolicyholderType", (row) => ({
        ...row,
        view: { ...row.view, kind: "conversion", status: "derived-chose", clef: null, derived: { value, computed: null, note: "Synthetic.", preselected: true, by: "model" } },
      }));
    const copy = text(conversion("Small business"));
    expect(copy).toContain("Conversion: PolicyholderType (Policyholder type). State: Not proven by code. Not accepted yet. Value: Small business (the model's value, not proven by code).");
    expect(signatureOf(copy).decisions).toContainEqual({
      kind: "conversion",
      name: "PolicyholderType",
      state: "Not proven by code. Not accepted yet.",
      value: "Small business",
      source: "model",
      facts: ["Policyholder type: Small business"],
      choices: null,
      message: null,
      answers: [],
    });
    expect(diff(conversion("Small business"), conversion("Charity"))).toEqual(['Decision PolicyholderType: value "Small business" -> "Charity"']);
    expect(diff(base, conversion("Micro Enterprise customer"))).toEqual([
      'Decision PolicyholderType: kind "misfit" -> "conversion"',
      'Decision PolicyholderType: state "Clef chose. Not accepted yet." -> "Not proven by code. Not accepted yet."',
      'Decision PolicyholderType: source "clef" -> "model"',
    ]);
  });

  // Task 9ag: the count of the repaired texts of the model replies is in the signature. The label and the quotes of a
  // repaired fact are model text.
  it("holds the count of repaired texts, and leaves out the label and the quotes of each repaired fact", () => {
    const base = run();
    const repaired = (before: string, unitTexts: number): Run => ({
      ...base,
      calls: base.calls.map((call) => {
        if (call.kind === "extract") return { ...call, repairedFacts: [{ before, after: "Roof: café", label: "Roof" }] };
        return call.kind === "unit" && call.unitId === "u1" ? { ...call, repaired: unitTexts } : call;
      }),
    });
    const copy = text(repaired("Roof: cafÃ©", 2));
    expect(copy).toContain("- Assist repaired the encoding of 3 texts in the model replies.");
    expect(copy).toContain("Repaired facts\n- Roof:");
    expect(signatureOf(copy).repairedTexts).toBe(3);
    expect(signatureOf(text(base)).repairedTexts).toBe(0);
    expect(signatureOf(text(repaired("Roof: cafÃƒÂ©", 2)))).toEqual(signatureOf(copy));
    expect(diff(repaired("Roof: cafÃ©", 2), repaired("Roof: cafÃ©", 1))).toEqual(['Repaired texts: count "3" -> "2"']);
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
    const shown = [...Object.values(STATUS_TEXT), DECISION_TEXT.modelChose, DECISION_TEXT.unprovenChose].map((status) => (status.endsWith(".") ? status : `${status}.`));
    expect([...STATES].sort()).toEqual(shown.sort());
    expect(Object.keys(DONE_SOURCES).sort()).toEqual(Object.values(DONE_SOURCE).sort());
  });

  // The issue messages of the copy are a closed list: each message of messageOf in check-mapping.ts, the tick reading
  // note, and the message of a fact that a failed unit may take.
  it("knows each issue message of check-mapping.ts", () => {
    const start = checkMappingSource.indexOf("function messageOf(");
    // The comments of the body can hold an apostrophe, which would start a literal, so the test leaves them out.
    const body = checkMappingSource
      .slice(start, checkMappingSource.indexOf("\n}\n", start))
      .split("\n")
      .filter((line) => !line.trim().startsWith("//"))
      .join("\n");
    const literals = [...body.matchAll(/"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'/gu)].map((found) => found[1] ?? found[2] ?? "").filter((literal) => literal.endsWith("."));
    expect(literals.length).toBeGreaterThan(20);
    expect([...ISSUE_MESSAGES].sort()).toEqual([...new Set([...literals, TICK_READING_NOTE, UNPLACED_MESSAGE])].sort());
  });

  // A new field of the copy, such as " Places: 2." after a conversion, must fail this test until the parser knows it. A
  // pattern that refused each unknown marker in a conversion would also refuse a conversion of the model that holds
  // "Note: " or "Value: ", so the guard is this test.
  it("knows each field marker of review-text.ts", () => {
    const code = reviewTextSource
      .split("\n")
      .filter((line) => !line.trim().startsWith("//"))
      .join("\n");
    const markers = [...new Set([...code.matchAll(/(?<=[ "`}])[A-Z][a-z' ]*: /gu)].map((found) => found[0]))].sort();
    // A marker starts after a space, a quote, or the end of a placeholder, so names in the code such as formName do not count.
    // The test checks only the markers that end in ": ". A marker that ends in a period, such as " Changed by you.", needs
    // its own test.
    expect(markers.length).toBeGreaterThan(15);
    const sources = Object.values(LINE).map((pattern) => pattern.source);
    expect(markers.filter((marker) => !sources.some((source) => source.includes(marker)))).toEqual([]);
  });
});

describe("equal signatures", () => {
  it("leaves out the decision numbers", () => {
    const base = run();
    const renumbered: Run = {
      ...base,
      rows: base.rows.map((row) => ({ ...row, decision: { ...row.decision, number: row.decision.number + 20 } })),
      review: { ...base.review, pages: base.review.pages.map((page) => ({ ...page, decided: page.decided?.map((fact) => ({ ...fact, decision: fact.decision + 20 })) })) },
    };
    expect(text(renumbered)).not.toBe(text(base));
    expect(signatureOf(text(renumbered))).toEqual(signatureOf(text(base)));
  });

  it("leaves out the order of the decisions, the facts, the pages, and the vision pages", () => {
    const base = run();
    const reordered: Run = {
      ...base,
      rows: [...base.rows].reverse().map((row) => ({ ...row, view: { ...row.view, quotes: [...row.view.quotes].reverse() } })),
      review: {
        ...base.review,
        pages: [...base.review.pages].reverse().map((page) => ({ ...page, facts: [...page.facts].reverse() })),
        unused: [...base.review.unused].reverse(),
      },
      submission: { ...base.submission, visionPages: [...(base.submission.visionPages ?? [])].reverse() },
    };
    expect(text(reordered)).not.toBe(text(base));
    expect(signatureOf(text(reordered))).toEqual(signatureOf(text(base)));
  });

  it("leaves out the durations", () => {
    const base = run();
    const slower = { ...base, calls: base.calls.map((call) => ({ ...call, durationMs: 99999 })) as MappingCall[] };
    // The copy holds no duration today. If a later change puts one in the copy, this assertion fails, and the parser
    // must then leave the duration out.
    expect(text(slower)).toBe(text(base));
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

  it("names a changed platform message by its decision", () => {
    const base = run();
    const changed = withRow(base, "YearBuilt", (row) => ({ ...row, view: { ...row.view, message: "Another platform message." } }));
    expect(diff(base, changed)).toEqual(['Decision YearBuilt: message "Synthetic platform message." -> "Another platform message."']);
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
      'Unused fact "The broker\'s office closes at 5pm on Fridays." value "closes at 5pm on Fridays": state "Not relevant" -> "Not in play"',
    ]);
  });

  it("names an unused fact whose value changed", () => {
    const base = run();
    const changed: Run = { ...base, review: { ...base.review, unused: base.review.unused.map((item) => (item.state === "replaced" ? { ...item, value: "soon" } : item)) } };
    expect(diff(base, changed)).toEqual([
      'Unused fact "Start date: to be confirmed" value "to be confirmed": only in the first signature (state "Replaced")',
      'Unused fact "Start date: to be confirmed" value "soon": only in the second signature (state "Replaced")',
    ]);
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
    expect(diff(base, changed)).toEqual([
      'Decision YearBuilt: only in the first signature (kind "required", state "Needs you.", value none, source "none", message "Synthetic platform message.")',
      'Body answer Is terrorism cover required? (Terrorism): only in the first signature (value "No", quote "Terrorism cover: not wanted")',
      "Vision page 2: only in the first signature",
      'Drops quote check: count "1" -> "3"',
    ]);
  });
});

describe("the parser", () => {
  const expectedDecision = "(section Decisions) cannot be read. Expected a decision or a line of a decision.";

  it("refuses a line that it cannot read, with the line number and the section, never the line", () => {
    const lines = text(run()).split("\n");
    const at = lines.indexOf("Decisions") + 1;
    lines.splice(at, 0, "D9 Unknown kind: Synthetic. State: Needs you.");
    const error = parseError(lines.join("\n"));
    expect(error).toBe(`Line ${at + 1} ${expectedDecision}`);
    expect(error).not.toContain("Synthetic");
  });

  it("refuses an unknown section, a section out of order, and a second Decisions section", () => {
    const base = text(run());
    expect(parseError(base.replace("\nMapped facts\n", "\nOther facts\n"))).toMatch(/^Line \d+ \(section Facts that a failed unit may take\) cannot be read\. Expected a section title\.$/u);
    const [head = "", rest = ""] = base.split("\n\nDecisions\n");
    const [decisions = "", after = ""] = rest.split("\n\nDone\n");
    expect(parseError(`${head}\n\nDone\n${after}\n\nDecisions\n${decisions}`)).toMatch(/Expected a section title in the order of the copy, each section once\.$/u);
    expect(parseError(`${base}\n\nDecisions\nNone.`)).toMatch(/Expected a section title in the order of the copy, each section once\.$/u);
  });

  it("refuses a decision value with no known source, and a page with no file", () => {
    const base = text(run());
    expect(parseError(base.replace("Value: Micro Enterprise customer (Clef, 91%).", "Value: Micro Enterprise customer."))).toMatch(/Expected a decision value with a known source\.$/u);
    expect(parseError(base.replace("Sources\n", "Sources\n  Page 9 not read: Synthetic.\n"))).toMatch(/^Line \d+ \(section Sources\) cannot be read\. Expected a page not read after the line of its file\.$/u);
  });

  it("refuses a malformed mapped line that ends like a fact from a closed decision", () => {
    const base = text(run());
    const line = base.split("\n").find((item) => item.startsWith("- Insured name:"))!;
    // A typo in the marker, and a decision number that the Done section does not have.
    expect(parseError(base.replace(line, `${line.replace(". Question: ", ". Questoin: ").slice(0, -1)}, from D3.`))).toMatch(
      /^Line \d+ \(section Mapped facts\) cannot be read\. Expected a fact from a closed decision that the Done section has\.$/u,
    );
    // A line with a question, and a decision number that the Done section has.
    expect(parseError(base.replace(line, `${line.replace(". Value: ", ". Valeu: ").slice(0, -1)}, from D7.`))).toMatch(/^Line \d+ \(section Mapped facts\) cannot be read\./u);
    // A typo in the marker, and a decision number that the Done section has (review O4).
    expect(parseError(base.replace(line, `${line.replace(". Question: ", ". Questoin: ").slice(0, -1)}, from D7.`))).toMatch(
      /^Line \d+ \(section Mapped facts\) cannot be read\. Expected a fact from a closed decision that ends with the value of that decision\.$/u,
    );
  });

  it("does not let the model's question or reason move into the quote, the issue, the state, or the mark", () => {
    const base = run();
    const changed: Run = {
      ...base,
      review: {
        ...base.review,
        withIssue: base.review.withIssue.map((item) => ({ ...item, question: 'The form says "x". Issue: No question takes this fact.' })),
        unused: base.review.unused.map((item) => (item.state === "not relevant" ? { ...item, reason: 'It says "a". State: Replaced. Reason: b' } : item)),
      },
    };
    expect(signatureOf(text(changed))).toEqual(signatureOf(text(base)));
  });

  it("refuses a fact with an issue whose mark the copy cannot tell from the model's text", () => {
    const base = run();
    // The model's question ends with the text of the mark, and the person did not mark the fact. The copy then reads the
    // same as a marked fact, because the mark comes after the model's text.
    const changed: Run = { ...base, review: { ...base.review, withIssue: base.review.withIssue.map((item) => ({ ...item, question: "Which one? Marked as not needed." })) } };
    expect(parseError(text(changed))).toMatch(/^Line \d+ \(section Facts with an issue\) cannot be read\. Expected a fact with an issue whose mark does not come after the model's text\.$/u);
  });

  it("refuses a summary with text that is not in its fixed form", () => {
    const base = text(run());
    const summary = base.split("\n")[1]!;
    expect(parseError(base.replace(summary, `${summary} 3 other.`))).toBe("Line 2 (section head) cannot be read. Expected the summary.");
  });

  it("refuses a text with no title or no Decisions section", () => {
    expect(parseError("Synthetic")).toBe("Line 1 (section head) cannot be read. Expected the title of the copy.");
    const head = text(run()).split("\n").slice(0, 2).join("\n");
    expect(parseError(head)).toBe("The text has no Decisions section.");
  });
});
