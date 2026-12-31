import { describe, expect, it } from "vitest";
import { page, q, setOf } from "../../../test/property-owners-set";
import { sampleReviewDefaults, sampleReviewSet } from "../../../test/sample-review-set";
import { checkMapping } from "../../domain/ingest/check-mapping";
import { resolveDecisions } from "../../domain/ingest/resolve";
import { buildReview, type ReviewModel } from "../../domain/ingest/review";
import { SAMPLE_CLEF, SAMPLE_MAPPING, SAMPLE_SUBMISSION_TEXT } from "../../domain/ingest/sample-review";
import { optionLabels } from "../../domain/ingest/set-behaviour";
import { plainAnswers, quoteAnswers, sourcedAnswers, type DraftAnswer } from "../../domain/quote/quote-answers";
import { quoteRequestOf } from "../../domain/quote/quote-proposal";
import type { Submission } from "../../domain/ingest/submission";
import type { Disposition, Fact } from "../../domain/ingest/facts";
import type { MappingCall } from "./mapping-run";
import { REVIEW_DATA_MARKER, REVIEW_DATA_VERSION, type ReviewData } from "./review-data";
import { reviewText } from "./review-text";
import { decisionView } from "./decision-view";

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

// The copy split at the marker line: the text for people, and the data block (Task 35).
function split(copy: string): { text: string; data: ReviewData } {
  const at = copy.lastIndexOf(`\n\n${REVIEW_DATA_MARKER}\n`);
  expect(at).toBeGreaterThan(0);
  return { text: copy.slice(0, at), data: JSON.parse(copy.slice(at + REVIEW_DATA_MARKER.length + 3)) as ReviewData };
}

// The lines of one section of the text, after its title, up to the next blank line.
function sectionOf(text: string, title: string): string[] {
  const lines = text.split("\n");
  const at = lines.indexOf(title);
  if (at < 0) return [];
  const end = lines.indexOf("", at);
  return lines.slice(at + 1, end < 0 ? undefined : end);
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
    // Task 9ad: an unused fact names its value, so that two facts of one quote can be told apart.
    expect(lines.find((line) => line.startsWith("- Office hours:"))).toContain(". Value: closes at 5pm on Fridays. State:");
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

  // Task 9ad: the copy names the sources, the extract counts, the failed units, and the facts dropped at the quote check,
  // so that a person can find the cause of a missing fact from the copy alone. Synthetic names and values only.
  it("copies the files of a bundle, the extract counts, the failed units, and the dropped facts", () => {
    const { review, rows } = sample();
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
    };
    const calls: MappingCall[] = [
      { kind: "extract", model: "m", task: "extract-facts", durationMs: 1, facts: 14, dropped: 1, merged: 2, drops: [{ reason: "worker-check", count: 1 }, { reason: "browser-check", count: 0 }], droppedFacts: [{ quote: "Roof: slate", value: "slate", label: "Roof" }] },
      { kind: "unit", unitId: "u1", number: 1, pageIds: ["P1"], model: "m", task: "map-submission", durationMs: 1, failure: null },
      { kind: "unit", unitId: "u2", number: 2, pageIds: ["P2", "P3"], model: null, task: "map-submission", durationMs: null, failure: { kind: "unavailable", durationMs: 1 } },
    ];
    const titles = new Map([["P2", "Cover"], ["P3", "Claims"]]);
    const { text } = split(reviewText(review, rows, new Map(), { submission, calls, titles }));
    expect(text).toContain(
      [
        "Sources",
        "- File 1: note.eml. 400 characters.",
        "- File 2: form.pdf. Attachment of file 1. 500 characters.",
        "  Page 3 not read: The page has rotated or skewed text.",
        "- plan.dwg. Attachment of file 1. Not read: Assist cannot read this kind of file.",
        "- Extract: 17 facts from the model. 14 kept. 1 dropped at the quote check. 2 copies merged.",
        "- Dropped quotes: 1 not found in the submission by the Worker. 0 not found in the submission by the browser.",
        "- Unit 2 failed (unavailable). Pages: Cover, Claims.",
      ].join("\n"),
    );
    expect(text.endsWith('Dropped facts\n- Roof: "Roof: slate". Value: slate. Reason: The quote is not in the submission.')).toBe(true);
  });

  // 2026-12-02: code repaired model text with broken encoding. The copy says so beside the extract counts, and lists
  // each repaired fact with its quote before and after (review O1).
  it("copies the count of the texts that Assist repaired in the model replies, and each repaired fact", () => {
    const { review, rows } = sample();
    const repairedFacts = [
      { before: "Sum insured: Â£250,000", after: "Sum insured: £250,000", label: "Sum insured" },
      { before: "CafÃ© on the corner", after: "Café on the corner" },
    ];
    const calls: MappingCall[] = [
      { kind: "extract", model: "m", task: "extract-facts", durationMs: 1, facts: 3, dropped: 0, merged: 0, drops: [], droppedFacts: [], repairedFacts },
      { kind: "unit", unitId: "u1", number: 1, pageIds: ["P1"], model: "m", task: "map-submission", durationMs: 1, failure: null, repaired: 1 },
    ];
    const { text } = split(reviewText(review, rows, new Map(), { calls }));
    expect(text).toContain(
      ["- Extract: 3 facts from the model. 3 kept. 0 dropped at the quote check. 0 copies merged.", "- Dropped quotes: none.", "- Assist corrected wrong characters in 3 texts in the model replies."].join("\n"),
    );
    expect(
      text.endsWith(
        ["Repaired facts", '- Sum insured: "Sum insured: Â£250,000" repaired to "Sum insured: £250,000".', '- Fact: "CafÃ© on the corner" repaired to "Café on the corner".'].join("\n"),
      ),
    ).toBe(true);
  });

  it("copies no repair line when Assist repaired no text", () => {
    const { review, rows } = sample();
    const calls: MappingCall[] = [{ kind: "extract", model: "m", task: "extract-facts", durationMs: 1, facts: 3, dropped: 0, merged: 0, drops: [], droppedFacts: [] }];
    expect(reviewText(review, rows, new Map(), { calls })).not.toContain("corrected wrong characters");
  });

  it("copies the pages not read of one file", () => {
    const { review, rows } = sample();
    const submission: Submission = { name: "form.pdf", kind: "pdf", text: "Synthetic", characters: 9, unreadPages: [{ page: 2, reason: "no-text", detail: "The page has no text layer." }] };
    const { text } = split(reviewText(review, rows, new Map(), { submission }));
    expect(text).toContain("Sources\n- form.pdf. 9 characters.\n  Page 2 not read: The page has no text layer.\n");
    expect(text).not.toContain("Dropped facts");
  });

  // Task 9l: a value that code cannot prove is the model's value, with the model's conversion text and its own state.
  it("copies a value that code cannot prove with its state and the model's conversion", () => {
    const text = "Contents sum insured: £40,000";
    const set = setOf([page("Page1", [q("Contents_SI", "Money", { text: "Contents sum insured" })])]);
    const contents: Fact = { id: "c", topic: "risk", label: "Contents", value: "£40,000", source: "submission", quote: text };
    const disposition: Disposition = { factId: "c", state: "mapped", destination: { kind: "question", name: "Contents_SI" }, value: "27000", conversion: "Less the part of 13,000." };
    const checked = checkMapping({ facts: [contents], dispositions: [disposition] }, text, set, "FirstPremium", { now: NOW });
    const decisions = resolveDecisions(checked, set, "FirstPremium", { draft: new Map() });
    const review = buildReview({ checked, set, quoteType: "FirstPremium", submission: text, decisions });
    const rows = decisions.map((decision) => ({
      decision,
      view: decisionView(decision, { text, facts: new Map([[contents.id, contents]]), labels: optionLabels(set), invalid: new Map(), clefFailed: new Set() }),
    }));
    const lines = reviewText(review, rows, new Map()).split("\n");
    const line = lines.find((item) => /^D\d+ /.test(item))!;
    expect(line).toContain("D1 Conversion: Contents_SI (Contents sum insured).");
    expect(line).toContain("State: Value from the model. Not accepted yet.");
    expect(line).toContain("Value: 27000 (the model's value, not proven by code).");
    expect(lines).toContain("  Note: The model's conversion: Less the part of 13,000.");
    expect(review.withIssue).toEqual([]);
  });

  // Task 35: each Done line names the kind of the closed decision, as each open decision does.
  it("copies the kind on each Done line", () => {
    const { review, rows } = sample();
    const required = rows.find((row) => row.view.kind === "required")!;
    const done = {
      decision: { ...required.decision, key: "required:YEARBUILT_DONE", number: 7, closed: { source: "person" as const, answers: [{ name: "YearBuilt", value: "1990" }] } },
      view: { ...required.view, status: "answered" as const, open: false },
    };
    const { text, data } = split(reviewText(review, [...rows, done], new Map()));
    expect(sectionOf(text, "Done")).toEqual(["D7 Required: In what year was the building built? (YearBuilt): 1990 (you)."]);
    expect(data.decisions.find((decision) => decision.number === 7)).toMatchObject({ kind: "required", name: "YearBuilt", open: false, closed: { source: "person", answers: [{ name: "YearBuilt", value: "1990" }] } });
  });

  // Task 35: the Body section and the data block list each answer that goes to the quote body, with its source. Both
  // come from the same answers as the body of the quote request.
  it("lists each answer of the body with its source, the same answers that the quote request sends", () => {
    const { review, rows } = sample();
    const draft = new Map<string, DraftAnswer>([
      ["Insured_Name", { value: "Larchmont Lettings Ltd", source: "fact" }],
      ["YearBuilt", { value: "1990", source: "person" }],
      ["Claims_Row#1", { value: "1200", source: "case" }],
    ]);
    const body = sourcedAnswers(sampleReviewDefaults(), draft, { today: "2026-11-27" });
    const request = quoteRequestOf({ schemeId: 71616, initialise: sampleReviewDefaults(), body: plainAnswers(body), draft, cover: {}, checkedAt: "2026-11-27T10:00:00Z", openDecisions: 0, openFacts: 0, openRequestIssues: 0 });
    const { text, data } = split(reviewText(review, rows, new Map(), { body }));
    const lines = sectionOf(text, "Body of the check");
    expect(lines).toContain("- Insured_Name: Larchmont Lettings Ltd. Source: mapped fact.");
    expect(lines).toContain("- YearBuilt: 1990. Source: decided fact.");
    expect(lines).toContain("- Claims_Row#1: 1200. Source: case.");
    expect(lines.some((line) => line.endsWith(". Source: default."))).toBe(true);
    const read = lines.map((line) => /^- (.+?): (.*)\. Source: (?:mapped fact|decided fact|default|case)\.$/u.exec(line)).map((match) => ({ questionName: match![1], value: match![2] }));
    expect(read).toEqual(request.answers);
    expect(data.body?.map(({ name, value }) => ({ questionName: name, value }))).toEqual(request.answers);
    expect(data.body?.find((answer) => answer.name === "YearBuilt")?.source).toBe("person");
  });

  it("has no Body section and no body data when the copy has no body", () => {
    const { review, rows } = sample();
    const { text, data } = split(reviewText(review, rows, new Map()));
    expect(text.split("\n")).not.toContain("Body of the check");
    expect(data.body).toBeNull();
  });

  // Task 35: each page that the vision model read names its file and whether code checked its tick boxes.
  it("copies the file and the checked state of each page that the vision model read", () => {
    const { review, rows } = sample();
    const submission: Submission = {
      name: "form.pdf",
      kind: "pdf",
      text: "Synthetic",
      characters: 9,
      visionPages: [
        { page: 4, start: 0, end: 1, checked: true, file: "form.pdf" },
        { page: 2, start: 2, end: 3, checked: false },
      ],
    };
    const { text, data } = split(reviewText(review, rows, new Map(), { submission }));
    expect(sectionOf(text, "Sources")).toEqual([
      "- form.pdf. 9 characters.",
      "  Page 4 read by the vision model. File: form.pdf. Assist checked each tick box against a text layer.",
      "  Page 2 read by the vision model. Assist could not check each tick box against a text layer.",
    ]);
    expect(data.sources.visionPages).toEqual([
      { page: 4, file: "form.pdf", checked: true },
      { page: 2, file: null, checked: false },
    ]);
  });

  // Task 35: the count of the dropped quotes by reason stands beside the extract counts.
  it("copies the count of dropped quotes by reason beside the extract counts", () => {
    const { review, rows } = sample();
    const calls: MappingCall[] = [
      { kind: "extract", model: "m", task: "extract-facts", durationMs: 1, facts: 10, dropped: 3, merged: 2, drops: [{ reason: "worker-check", count: 1 }, { reason: "browser-check", count: 2 }], droppedFacts: [] },
    ];
    const { text, data } = split(reviewText(review, rows, new Map(), { calls }));
    expect(sectionOf(text, "Sources")).toEqual([
      "- Extract: 15 facts from the model. 10 kept. 3 dropped at the quote check. 2 copies merged.",
      "- Dropped quotes: 1 not found in the submission by the Worker. 2 not found in the submission by the browser.",
    ]);
    expect(data.sources.extract).toEqual({ given: 15, kept: 10, dropped: 3, merged: 2 });
    expect(data.sources.drops).toEqual([
      { reason: "worker-check", count: 1 },
      { reason: "browser-check", count: 2 },
    ]);
    // A merged copy is no drop (mapping-run.ts). The block gives its count in extract only.
    expect(data.sources.extract?.merged).toBe(2);
  });

  // Task 35, review R2 of Task 27: a quote across a line break of the PDF stays on one line of the copy. So does each
  // note, platform message, conversion, and question of the model.
  it("folds the white space of each quote, note, message, conversion, and model question onto one line", () => {
    const { rows } = sample();
    const fact = { id: "m1", label: "Insured\nname", excerpt: "Insured:\n  Larchmont\tLettings Ltd", quote: { start: 0, end: 30, line: 2 }, formName: "Insured_Name", questionText: "Proposer\nname", value: "Larchmont Lettings Ltd", conversion: "Joined\nthe two lines.", changedByYou: false };
    const review: ReviewModel = {
      counts: { facts: 3, mapped: 1, needYou: 0, notRelevant: 1, withIssue: 1, notMapped: 0, unplaced: 0 },
      pages: [{ pageId: "p1", title: "Proposer", facts: [fact] }],
      unused: [{ id: "u1", label: "Office", value: "closes\nat 5pm", excerpt: "Office closes\nat 5pm", quote: null, state: "not relevant", reason: "Not a\nquestion." }],
      withIssue: [{ id: "x1", label: "Roof", value: "slate", excerpt: "Roof:\nslate", quote: null, message: "The model asked a question about this fact.", issueKey: "k", question: "Which\nroof?", reason: "Two\nroofs." }],
      notMapped: [],
      unplaced: [],
    };
    const row = rows[0]!;
    const view = { ...row.view, quotes: [{ factId: "f1", text: "Policyholder\ntype: Small business", locator: "line 6" }], message: "Synthetic\nplatform message.", notes: ["A note\non two lines."] };
    const { text, data } = split(reviewText(review, [{ decision: row.decision, view }], new Map()));
    const lines = text.split("\n");
    expect(lines).toContain('- Insured name: "Insured: Larchmont Lettings Ltd" (line 2). Question: Proposer name (Insured_Name). Value: Larchmont Lettings Ltd. Conversion: Joined the two lines.');
    expect(lines).toContain('  Fact: "Policyholder type: Small business" (line 6)');
    expect(lines).toContain("  Message from the platform: Synthetic platform message.");
    expect(lines).toContain("  Note: A note on two lines.");
    expect(lines).toContain('- Roof: "Roof: slate". Issue: The model asked a question about this fact. The model asks: Which roof? The model\'s reason: Two roofs.');
    expect(lines).toContain('- Office: "Office closes at 5pm". Value: closes at 5pm. State: Not relevant. Reason: Not a question.');
    // The data block keeps the text as code read it. A note can quote the model, so it is model text (review O1).
    expect(data.mapped[0]!.quote).toBe("Insured:\n  Larchmont\tLettings Ltd");
    expect(data.decisions[0]!.model.notes).toEqual(["A note\non two lines."]);
    expect(data.decisions[0]).not.toHaveProperty("notes");
  });

  // Task 35: the data block holds the same items as the text. Model text sits in its own fields.
  it("appends one data block that parses with JSON.parse and holds the same items as the text", () => {
    const { review, rows } = sample();
    const issue = { id: "x2", label: "Other fact", value: "1", excerpt: "Synthetic: 2", quote: null, message: "The model asked a question about this fact.", issueKey: "k2", question: "Which one?", reason: "A reason." };
    const marked = { id: "x1", label: "Synthetic fact", value: "1", excerpt: "Synthetic: 1", quote: null, message: "No question takes this fact.", issueKey: "unresolved:not mapped:" };
    const withIssues: ReviewModel = { ...review, withIssue: [issue], notMapped: [marked] };
    const body = sourcedAnswers(sampleReviewDefaults(), new Map(), { today: "2026-11-27" });
    const copy = reviewText(withIssues, rows, new Map([["x1", "unresolved:not mapped:"]]), { body });
    expect(copy.split("\n").filter((line) => line === REVIEW_DATA_MARKER)).toHaveLength(1);
    const { text, data } = split(copy);
    expect(data.version).toBe(REVIEW_DATA_VERSION);
    const decisionLines = sectionOf(text, "Decisions").filter((line) => /^D\d+ /u.test(line));
    expect(data.decisions.filter((decision) => decision.open).map((decision) => decision.number)).toEqual(decisionLines.map((line) => Number(/^D(\d+)/u.exec(line)![1])));
    expect(data.decisions.map((decision) => decision.kind)).toEqual(rows.map((row) => row.view.kind));
    const mappedLines = sectionOf(text, "Mapped facts").filter((line) => line.startsWith("- "));
    expect(data.mapped).toHaveLength(mappedLines.length);
    expect(data.mapped.map((fact) => fact.value)).toEqual(review.pages.flatMap((page) => page.facts.map((fact) => fact.value)));
    expect(data.unused).toHaveLength(sectionOf(text, "Not relevant and replaced").length);
    expect(data.body).toHaveLength(sectionOf(text, "Body of the check").length);
    expect(data.issues).toEqual([
      { section: "issue", quote: "Synthetic: 2", line: null, file: null, issue: "The model asked a question about this fact.", issueKey: "k2", marked: false, value: "1", failedValue: null, model: { label: "Other fact", question: "Which one?", reason: "A reason." } },
      { section: "no question", quote: "Synthetic: 1", line: null, file: null, issue: "No question takes this fact.", issueKey: "unresolved:not mapped:", marked: true, value: "1", failedValue: null, model: { label: "Synthetic fact", question: null, reason: null } },
    ]);
    const clef = data.decisions.find((decision) => decision.name === "PolicyholderType")!;
    expect(clef).toMatchObject({ kind: "misfit", open: true, state: "clef-chose", value: { value: "Micro Enterprise customer", source: "clef" }, facts: ["Policyholder type: Small business"] });
    expect(typeof clef.clefScore).toBe("number");
    const insured = data.mapped.find((fact) => fact.question === "Insured_Name")!;
    expect(insured).toMatchObject({ quote: "Insured: Larchmont Lettings Ltd", value: "Larchmont Lettings Ltd", model: { label: "Insured name" } });
    const office = data.unused.find((fact) => fact.state === "not relevant")!;
    expect(office.model.reason).toBe(review.unused.find((fact) => fact.state === "not relevant")!.reason);
  });

  // Review O4 of Task 35: for an adjustment or a renewal, the write sends only the changes, not the body of the check.
  it("says under the body of the check that the write sends only the changes of an adjustment", () => {
    const { review, rows } = sample();
    const body = sourcedAnswers(sampleReviewDefaults(), new Map(), { today: "2026-11-27" });
    const { text } = split(reviewText(review, rows, new Map(), { body, changesOnly: true }));
    expect(sectionOf(text, "Body of the check")[0]).toBe("The write sends only the changes.");
    expect(sectionOf(text, "Body of the check")).toHaveLength(body.length + 1);
    const plain = split(reviewText(review, rows, new Map(), { body })).text;
    expect(plain).not.toContain("The write sends only the changes.");
  });

  // Review O2 of Task 35: the head line of a decision folds its name and its question text, so model text with a line
  // break or with the marker line cannot add a line to the copy.
  it("folds the name and the question text of a decision onto its head line", () => {
    const { review, rows } = sample();
    const row = rows[0]!;
    const label = `Claim\n${REVIEW_DATA_MARKER}\namount`;
    const view = { ...row.view, kind: "answers" as const, name: label, text: "Claim\ntext" };
    const copy = reviewText(review, [{ decision: { ...row.decision, closed: null }, view }], new Map());
    expect(copy.split("\n").filter((line) => line === REVIEW_DATA_MARKER)).toHaveLength(1);
    const { text, data } = split(copy);
    const heads = sectionOf(text, "Decisions").filter((line) => /^D\d+ /u.test(line));
    expect(heads).toEqual([`D${row.decision.number} Answers: Claim ${REVIEW_DATA_MARKER} amount (Claim text). State: ${heads[0]!.split(". State: ")[1]}`]);
    expect(data.decisions[0]!.model.label).toBe(label);
  });
});
