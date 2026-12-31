import type { ClosedBy, Decision } from "../../domain/ingest/resolve";
import { closedValue, issueText, lineText, NO_AMOUNT_NOTE, closedText, tickText, type DecidedFact, type FactView, type IssueFact, type QuoteSpan, type ReviewModel, type UnusedFact } from "../../domain/ingest/review";
import { NOT_READ_TEXT, type BundleFile } from "../../domain/ingest/file-bundle";
import type { UnreadPage } from "../../domain/ingest/pdf-layout";
import type { VisionPage } from "../../domain/ingest/page-vision";
import type { Submission } from "../../domain/ingest/submission";
import type { AnswerSource, SourcedAnswer } from "../../domain/quote/quote-answers";
import { plainText } from "../plain-text";
import { repairedFacts, repairedText, repairedTexts, type DropCount, type DropReason, type DroppedFact, type MappingCall, type RepairedFact } from "./mapping-run";
import { becauseLines, issueFactLines, KIND_LABEL, statusText, type DecisionView, type PickRow } from "./decision-words";
import {
  REVIEW_DATA_MARKER,
  REVIEW_DATA_VERSION,
  type ReviewData,
  type ReviewDataDecision,
  type ReviewDataIssue,
  type ReviewDataIssueSection,
  type ReviewDataPickState,
  type ReviewDataSources,
  type ReviewDataValueSource,
} from "./review-data";

// The facts review as plain text (Task 9q, sub-task 3, 2026-11-30), so that a person can compare a run with a case
// offline. Code builds it from the review in memory, in the order of the review. The text holds case data, so it goes
// to the clipboard only on the person's click, and never to storage, a log line, or a Source.
// After the text, the copy appends one JSON block with the same review data (Task 35, review-data.ts).

const UNUSED_STATE: Record<UnusedFact["state"], string> = { replaced: "Replaced", "not relevant": "Not relevant", "not in play": "Not in play" };

// The text with each run of white space as one space, so that a text across a line break stays on one line of the copy
// (Task 35, review R2 of Task 27).
function fold(text: string): string {
  return text.replace(/\s+/gu, " ").trim();
}

function where(excerpt: string, quote: QuoteSpan | null): string {
  return `"${fold(excerpt)}"${quote === null ? "" : ` (${lineText(quote)})`}`;
}

function question(text: string | null, formName: string | null): string {
  const shown = plainText(text);
  if (shown === "") return formName ?? "";
  return formName === null ? shown : `${shown} (${formName})`;
}

// The value of an open decision and its source: the value that code worked out, the model's value or suggestion that code cannot
// prove, Clef's option, or a convention. Null when no value is preselected. The copy and the data block share it.
function openValue(view: DecisionView): { value: string; source: ReviewDataValueSource } | null {
  if (view.derived?.by !== undefined) return { value: view.derived.value, source: "model" };
  if (view.derived) return { value: view.derived.value, source: "code" };
  if (view.clef !== null) return { value: view.clef.option, source: "clef" };
  if (view.convention) return { value: view.convention.value, source: "convention" };
  return null;
}

// The value of a decision: the answers that close it, else the value that code worked out or Clef's option.
function decisionValue(decision: Decision, view: DecisionView): string | null {
  if (decision.closed !== null) {
    const value = decision.closed.answers.map((answer) => (decision.closed!.answers.length > 1 ? `${answer.name} = ${closedText(answer)}` : closedText(answer))).join(", ");
    return decision.closed.source === "convention" ? `${value} (convention)` : value;
  }
  const open = openValue(view);
  if (open === null) return null;
  const value = tickText(fold(open.value));
  switch (open.source) {
    // A value with a conversion that code cannot prove is the model's value (Task 9l). A tick reading that code cannot
    // prove is the model's value too (Task 9v).
    case "model":
      return view.kind === "conversion" ? `${value} (the model's value, not proven by code)` : `${value} (the model's reading, not proven by code)`;
    case "code":
      return `${value} (worked out by code)`;
    case "clef":
      return `${value} (Clef, ${Math.round(view.clef!.score * 100)}%)`;
    case "convention":
      return `${value} (convention, not accepted)`;
  }
}

// The state of an answer of an "answers" decision (Task 9aa).
function pickStateOf(pick: PickRow): ReviewDataPickState {
  if (pick.done === "accepted") return "accepted";
  if (pick.done === "declined") return "declined";
  if (pick.state === "not-in-play") return "not-in-play";
  return "open";
}

// The state of an answer of an "answers" decision as text (Task 9aa).
function pickState(pick: PickRow): string {
  switch (pickStateOf(pick)) {
    case "accepted":
      return pick.given !== null && pick.given !== pick.value ? `Accepted. Your value: ${fold(pick.given)}.` : "Accepted.";
    case "declined":
      return "Not this.";
    case "not-in-play":
      return "Not in play.";
    case "open":
      return "Open.";
  }
}

// One line for each answer of an "answers" decision (Task 9aa): the question, the model's value, the conversion, and
// the state.
function pickLines(view: DecisionView): string[] {
  return (view.picks ?? []).map((pick) => {
    let line = `  Answer: ${question(pick.text, pick.name)}. Value from the model: ${fold(pick.value)}.`;
    if (pick.conversion !== null) line += ` Conversion: ${fold(pick.conversion)}`;
    line += ` State: ${pickState(pick)}`;
    if (pick.issue !== null && pick.done === null && pick.state !== "not-in-play") line += ` Issue: ${fold(pick.issue)}`;
    return line;
  });
}

// Who gave the value of a closed decision (Task 9z).
export const DONE_SOURCE: Record<ClosedBy, string> = { person: "you", clef: "Clef", convention: "convention", derived: "worked out by code" };

// The one line of a closed decision in the Done group (Task 9z): the number, the question text and name, the value,
// and who gave it. With kind, the line also names the kind of the decision after the number, as the copy does (Task
// 35). Null for an open decision.
export function doneLine(decision: Decision, view: DecisionView, options: { kind?: boolean } = {}): string | null {
  if (decision.closed === null) return null;
  const text = plainText(view.text);
  const name = text === "" ? view.name : `${text} (${view.name})`;
  const head = options.kind === true ? `D${decision.number} ${KIND_LABEL[view.kind]}: ${name}` : `D${decision.number} ${name}`;
  // An "answers" decision lists its accepted answers with their names (Task 9aa).
  if (view.picks !== undefined) {
    const accepted = view.picks.filter((pick) => pick.done === "accepted").map((pick) => `${pick.name} = ${pick.given ?? pick.value}`);
    return `${head}: ${accepted.length === 0 ? "no answer accepted" : accepted.join(", ")} (${DONE_SOURCE[decision.closed.source]})`;
  }
  const value = closedValue(decision.closed, view.labels);
  return `${head}: ${value} (${DONE_SOURCE[decision.closed.source]})`;
}

// The answer of a closed decision, for the line in its old place. Null for an open decision.
export function answeredText({ closed }: Decision, view: DecisionView): string | null {
  if (closed === null) return null;
  if (view.picks === undefined) return closedValue(closed, view.labels);
  return `${view.picks.filter((pick) => pick.done === "accepted").length} of ${view.picks.length} accepted`;
}

// The short line of a fact whose value came from a closed decision (Task 9z).
export function decidedLine(fact: DecidedFact): string {
  return `${fact.label}: ${fact.value}, from D${fact.decision}`;
}

function decisionLines(rows: readonly { decision: Decision; view: DecisionView }[]): string[] {
  if (rows.length === 0) return ["None."];
  return rows.flatMap(({ decision, view }) => {
    const name = view.text === null ? fold(view.name) : `${fold(view.name)} (${fold(plainText(view.text))})`;
    const value = decisionValue(decision, view);
    const status = statusText(view);
    const lines = [`D${decision.number} ${KIND_LABEL[view.kind]}: ${name}. State: ${status}${status.endsWith(".") ? "" : "."}${value === null ? "" : ` Value: ${value}.`}`];
    for (const quote of view.quotes) lines.push(`  Fact: "${fold(quote.text)}"${quote.locator === null ? "" : ` (${quote.locator})`}`);
    lines.push(...pickLines(view));
    if (view.choices !== undefined && view.choices.length > 0) lines.push(`  Values of the facts: ${view.choices.map(fold).join(", ")}`);
    for (const line of becauseLines(view.because ?? [])) lines.push(`  ${fold(line)}`);
    for (const line of issueFactLines(view.issueFacts ?? [])) lines.push(`  ${fold(line)}`);
    if (view.message !== null) lines.push(`  Message from the platform: ${fold(view.message)}`);
    for (const note of view.notes) lines.push(`  Note: ${fold(note)}`);
    return lines;
  });
}

function factLine(fact: FactView): string {
  let line = `- ${fold(fact.label)}: ${where(fact.excerpt, fact.quote)}. Question: ${question(fact.questionText, fact.formName)}. Value: ${fold(fact.value)}.`;
  if (fact.conversion !== null) line += ` Conversion: ${fold(fact.conversion)}`;
  if (fact.changedByYou) line += " Changed by you.";
  if (fact.sameAnswer !== undefined && fact.sameAnswer.length > 0) line += ` Same answer from: ${fact.sameAnswer.map(fold).join(", ")}.`;
  if (fact.noAmountQuestion === true) line += ` Note: ${NO_AMOUNT_NOTE}`;
  return line;
}

function openLine(item: IssueFact, marks: ReadonlyMap<string, string>): string {
  let line = `- ${fold(item.label)}: ${where(item.excerpt, item.quote)}. Issue: ${fold(issueText(item))}`;
  if (item.question !== undefined) line += ` The model asks: ${fold(item.question)}`;
  if (item.reason !== undefined) line += ` The model's reason: ${fold(item.reason)}`;
  if (marks.get(item.id) === item.issueKey) line += " Marked as not needed.";
  return line;
}

function section(title: string, lines: readonly string[]): string[] {
  return lines.length === 0 ? [] : ["", title, ...lines];
}

// What the copy names beside the review (Task 9ad): the submission with its files and its pages not read, the calls of
// the model job, and the titles of the pages by page id. body is each answer of the body of the check with its source
// (Task 35): the check and a new business write send the same answers without the sources (useIngest.ts, quote).
// changesOnly is true for an adjustment or a renewal, whose write sends only the changes.
export type ReviewTextSources = { submission?: Submission; calls?: readonly MappingCall[]; titles?: ReadonlyMap<string, string>; body?: readonly SourcedAnswer[]; changesOnly?: boolean };

// The line under the title of the body of an adjustment or a renewal (review O4 of Task 35).
const CHANGES_ONLY = "The write sends only the changes.";

// The most characters of a dropped quote in the copy.
const DROPPED_QUOTE_MAX = 120;

function unreadLines(pages: readonly UnreadPage[] | undefined): string[] {
  return (pages ?? []).map((page) => `  Page ${page.page} not read: ${page.detail}`);
}

function fileLines(file: BundleFile): string[] {
  const parts = [file.number === undefined ? `- ${file.name}.` : `- File ${file.number}: ${file.name}.`];
  if (file.parent !== undefined) parts.push(`Attachment of file ${file.parent}.`);
  if (file.notRead !== undefined) return [`${parts.join(" ")} Not read: ${NOT_READ_TEXT[file.notRead]}`];
  parts.push(`${file.characters} characters.`);
  return [parts.join(" "), ...unreadLines(file.unreadPages)];
}

// The line of a page that the vision model read (Task 35): the page, the file of a bundle, and whether code checked
// each tick box against a text layer.
function visionLine(page: VisionPage): string {
  const file = page.file === undefined ? "" : ` File: ${page.file}.`;
  const checked = page.checked ? "Assist checked each tick box against a text layer." : "Assist could not check each tick box against a text layer.";
  return `  Page ${page.page} read by the vision model.${file} ${checked}`;
}

// The text of each reason of a dropped quote (Task 35).
const DROP_TEXT: Record<DropReason, string> = {
  "worker-check": "not found in the submission by the Worker",
  "browser-check": "not found in the submission by the browser",
};

function dropsLine(drops: readonly DropCount[]): string {
  if (drops.every((drop) => drop.count === 0)) return "- Dropped quotes: none.";
  return `- Dropped quotes: ${drops.map((drop) => `${drop.count} ${DROP_TEXT[drop.reason]}.`).join(" ")}`;
}

// The Sources section: each file with what code read, the counts of the extract call, the dropped quotes by reason, the
// count of repaired texts of all model replies, and each unit that failed.
function sourceLines({ submission, calls = [], titles }: ReviewTextSources): string[] {
  const lines: string[] = [];
  if (submission !== undefined) {
    if (submission.kind === "bundle") lines.push(...(submission.files ?? []).flatMap(fileLines));
    else lines.push(`- ${submission.name}. ${submission.characters} characters.`, ...unreadLines(submission.unreadPages));
    lines.push(...(submission.visionPages ?? []).map(visionLine));
  }
  for (const call of calls) {
    if (call.kind === "extract") {
      const given = call.facts + call.dropped + call.merged;
      lines.push(`- Extract: ${given} facts from the model. ${call.facts} kept. ${call.dropped} dropped at the quote check. ${call.merged} ${call.merged === 1 ? "copy" : "copies"} merged.`);
      lines.push(dropsLine(call.drops));
      const repaired = repairedText(calls);
      if (repaired !== null) lines.push(`- ${repaired}`);
    }
    if (call.kind === "unit" && call.failure !== null) {
      const pages = call.pageIds.map((id) => titles?.get(id) ?? id).join(", ");
      lines.push(`- Unit ${call.number} failed (${call.failure.kind}). Pages: ${pages}.`);
    }
  }
  return lines;
}

function short(text: string): string {
  const folded = fold(text);
  return folded.length <= DROPPED_QUOTE_MAX ? folded : `${folded.slice(0, DROPPED_QUOTE_MAX - 1)}…`;
}

function droppedLine(fact: DroppedFact): string {
  return `- ${fold(fact.label ?? "Fact")}: "${short(fact.quote)}". Value: ${fold(fact.value)}. Reason: The quote is not in the submission.`;
}

function repairedLine(fact: RepairedFact): string {
  return `- ${fold(fact.label ?? "Fact")}: "${short(fact.before)}" repaired to "${short(fact.after)}".`;
}

// The source of a body answer as the copy names it (Task 35).
const BODY_SOURCE: Record<AnswerSource, string> = {
  fact: "mapped fact",
  person: "decided fact",
  clef: "decided fact",
  derived: "decided fact",
  convention: "decided fact",
  default: "default",
  case: "case",
  request: "quote request",
};

function bodyLine(answer: SourcedAnswer): string {
  return `- ${answer.questionName}: ${fold(answer.value)}. Source: ${BODY_SOURCE[answer.source]}.`;
}

// The line and the file of a quote, for the data block.
function placeOf(quote: QuoteSpan | null): { line: number | null; file: string | null } {
  return { line: quote?.line ?? null, file: quote?.file ?? null };
}

function decisionData({ decision, view }: { decision: Decision; view: DecisionView }): ReviewDataDecision {
  const answers = view.kind === "answers";
  return {
    number: decision.number,
    kind: view.kind,
    name: answers ? null : view.name,
    questionText: view.text === null ? null : plainText(view.text),
    formName: view.formName,
    open: decision.closed === null,
    state: view.status,
    stateText: statusText(view),
    value: decision.closed === null ? openValue(view) : null,
    clefScore: view.clef?.score ?? null,
    closed: decision.closed === null ? null : { source: decision.closed.source, answers: decision.closed.answers.map(({ name, value }) => ({ name, value })) },
    facts: view.quotes.map((quote) => quote.text),
    choices: view.choices !== undefined && view.choices.length > 0 ? [...view.choices] : null,
    message: view.message,
    answers: (view.picks ?? []).map((pick) => ({
      name: pick.name,
      questionText: pick.text === null ? null : plainText(pick.text),
      formName: pick.formName,
      value: pick.value,
      given: pick.given,
      state: pickStateOf(pick),
      issue: pick.issue,
      model: { conversion: pick.conversion },
    })),
    because: becauseLines(view.because ?? []),
    issueFacts: (view.issueFacts ?? []).map((fact) => fact.quote),
    model: { label: answers ? view.name : null, notes: [...view.notes] },
  };
}

function issueData(section: ReviewDataIssueSection, marks: ReadonlyMap<string, string>): (item: IssueFact) => ReviewDataIssue {
  return (item) => ({
    section,
    quote: item.excerpt,
    ...placeOf(item.quote),
    issue: item.message,
    issueKey: item.issueKey,
    marked: marks.get(item.id) === item.issueKey,
    value: item.value,
    failedValue: item.failedValue ?? null,
    model: { label: item.label, question: item.question ?? null, reason: item.reason ?? null },
  });
}

function sourcesData({ submission, calls = [], titles }: ReviewTextSources): ReviewDataSources {
  const files =
    submission === undefined
      ? []
      : submission.kind === "bundle"
        ? (submission.files ?? []).map((file) => ({ name: file.name, number: file.number ?? null, parent: file.parent ?? null, characters: file.characters, notRead: file.notRead ?? null }))
        : [{ name: submission.name, number: null, parent: null, characters: submission.characters, notRead: null }];
  const unread =
    submission === undefined
      ? []
      : submission.kind === "bundle"
        ? (submission.files ?? []).flatMap((file) => (file.unreadPages ?? []).map((page) => ({ file: file.name, page })))
        : (submission.unreadPages ?? []).map((page) => ({ file: submission.name, page }));
  const extract = calls.find((call) => call.kind === "extract");
  return {
    files,
    notReadPages: unread.map(({ file, page }) => ({ file, page: page.page, reason: page.reason, detail: page.detail })),
    visionPages: (submission?.visionPages ?? []).map((page) => ({ page: page.page, file: page.file ?? null, checked: page.checked })),
    extract: extract === undefined ? null : { given: extract.facts + extract.dropped + extract.merged, kept: extract.facts, dropped: extract.dropped, merged: extract.merged },
    drops: extract === undefined ? [] : extract.drops.map(({ reason, count }) => ({ reason, count })),
    failedUnits: calls.flatMap((call) => (call.kind === "unit" && call.failure !== null ? [{ number: call.number, pages: call.pageIds.map((id) => titles?.get(id) ?? id), kind: call.failure.kind }] : [])),
    repairedTexts: repairedTexts(calls),
  };
}

// The data block of the copy (Task 35): the same review data as the text, from the review in memory. The arguments are
// those of reviewText.
export function reviewData(
  review: ReviewModel,
  rows: readonly { decision: Decision; view: DecisionView }[],
  marks: ReadonlyMap<string, string>,
  sources: ReviewTextSources = {},
): ReviewData {
  const calls = sources.calls ?? [];
  return {
    version: REVIEW_DATA_VERSION,
    counts: { ...review.counts },
    sources: sourcesData(sources),
    decisions: rows.map(decisionData),
    decided: review.pages.flatMap((page) => (page.decided ?? []).map((fact) => ({ decision: fact.decision, value: fact.value, model: { label: fact.label } }))),
    body: sources.body === undefined ? null : sources.body.map((answer) => ({ name: answer.questionName, value: answer.value, source: answer.source })),
    changesOnly: sources.changesOnly === true,
    mapped: review.pages.flatMap((page) =>
      page.facts.map((fact) => ({
        page: page.title,
        quote: fact.excerpt,
        ...placeOf(fact.quote),
        question: fact.formName,
        questionText: fact.questionText === null ? null : plainText(fact.questionText),
        value: fact.value,
        changedByYou: fact.changedByYou,
        noAmountQuestion: fact.noAmountQuestion === true,
        model: { label: fact.label, conversion: fact.conversion, sameAnswer: [...(fact.sameAnswer ?? [])] },
      })),
    ),
    issues: [...review.withIssue.map(issueData("issue", marks)), ...review.notMapped.map(issueData("no question", marks)), ...review.unplaced.map(issueData("failed unit", marks))],
    unused: review.unused.map((item) => ({ state: item.state, quote: item.excerpt, ...placeOf(item.quote), value: item.value ?? null, model: { label: item.label, reason: item.reason } })),
    dropped: calls.flatMap((call) => (call.kind === "extract" ? call.droppedFacts.map((fact) => ({ model: { label: fact.label ?? null, quote: fact.quote, value: fact.value } })) : [])),
    repaired: repairedFacts(calls).map((fact) => ({ model: { label: fact.label ?? null, before: fact.before, after: fact.after } })),
  };
}

// The review as text, then the data block after its marker line. rows are the decisions as the review shows them.
// marks holds the issue key of each mark of the person, by fact id (useIngest, notNeeded). sources adds the Sources, the
// Body of the check, and the Dropped facts sections (Task 9ad, Task 35).
export function reviewText(
  review: ReviewModel,
  rows: readonly { decision: Decision; view: DecisionView }[],
  marks: ReadonlyMap<string, string>,
  sources: ReviewTextSources = {},
): string {
  const { counts } = review;
  let summary = `Summary: ${counts.facts} ${counts.facts === 1 ? "fact" : "facts"}. ${counts.mapped} mapped. ${counts.needYou} need you. ${counts.notRelevant} not relevant.`;
  if (counts.withIssue > 0) summary += ` ${counts.withIssue} with an issue.`;
  if (counts.notMapped > 0) summary += ` ${counts.notMapped} with no question.`;
  if (counts.unplaced > 0) summary += ` ${counts.unplaced} that a failed unit may take.`;
  const mapped = review.pages.flatMap((page) => [`Page: ${page.title}`, ...page.facts.map(factLine), ...(page.decided ?? []).map((fact) => `- ${fold(decidedLine(fact))}.`)]);
  // Task 9z: the open decisions, then the done decisions with their kinds, values, and sources.
  const done = rows.flatMap(({ decision, view }) => {
    const line = doneLine(decision, view, { kind: true });
    return line === null ? [] : [`${fold(line)}.`, ...pickLines(view)];
  });
  const unused = review.unused.map(
    (item) => `- ${fold(item.label)}: ${where(item.excerpt, item.quote)}.${item.value === undefined ? "" : ` Value: ${fold(item.value)}.`} State: ${UNUSED_STATE[item.state]}. Reason: ${fold(item.reason)}`,
  );
  const text = [
    "Assist facts review",
    summary,
    ...section("Sources", sourceLines(sources)),
    "",
    "Decisions",
    ...decisionLines(rows.filter(({ decision }) => decision.closed === null)),
    ...section("Done", done),
    ...section("Facts with an issue", review.withIssue.map((item) => openLine(item, marks))),
    ...section("No question in this scheme takes these facts", review.notMapped.map((item) => openLine(item, marks))),
    ...section("Facts that a failed unit may take", review.unplaced.map((item) => openLine(item, marks))),
    ...section("Mapped facts", mapped),
    ...section("Body of the check", sources.body === undefined || sources.body.length === 0 ? [] : [...(sources.changesOnly === true ? [CHANGES_ONLY] : []), ...sources.body.map(bodyLine)]),
    ...section("Not relevant and replaced", unused),
    ...section("Dropped facts", (sources.calls ?? []).flatMap((call) => (call.kind === "extract" ? call.droppedFacts.map(droppedLine) : []))),
    ...section("Repaired facts", repairedFacts(sources.calls ?? []).map(repairedLine)),
  ].join("\n");
  return `${text}\n\n${REVIEW_DATA_MARKER}\n${JSON.stringify(reviewData(review, rows, marks, sources), null, 2)}`;
}
