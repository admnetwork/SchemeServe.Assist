import type { ClosedBy, Decision } from "../../domain/ingest/resolve";
import { closedValue, lineText, NO_AMOUNT_NOTE, type DecidedFact, type FactView, type IssueFact, type QuoteSpan, type ReviewModel, type UnusedFact } from "../../domain/ingest/review";
import { NOT_READ_TEXT, type BundleFile } from "../../domain/ingest/file-bundle";
import type { UnreadPage } from "../../domain/ingest/pdf-layout";
import type { Submission } from "../../domain/ingest/submission";
import { plainText } from "../plain-text";
import { repairedFacts, repairedText, type DroppedFact, type MappingCall, type RepairedFact } from "./mapping-run";
import { becauseLines, KIND_LABEL, statusText, type DecisionView, type PickRow } from "./DecisionRow";

// The facts review as plain text (Task 9q, sub-task 3, 2026-11-30), so that a person can compare a run with a case
// offline. Code builds it from the review in memory, in the order of the review. The text holds case data, so it goes
// to the clipboard only on the person's click, and never to storage, a log line, or a Source.

const UNUSED_STATE: Record<UnusedFact["state"], string> = { replaced: "Replaced", "not relevant": "Not relevant", "not in play": "Not in play" };

function where(excerpt: string, quote: QuoteSpan | null): string {
  return `"${excerpt}"${quote === null ? "" : ` (${lineText(quote)})`}`;
}

function question(text: string | null, formName: string | null): string {
  const shown = plainText(text);
  if (shown === "") return formName ?? "";
  return formName === null ? shown : `${shown} (${formName})`;
}

// The value of a decision: the answers that close it, else the value that code worked out or Clef's option.
function decisionValue(decision: Decision, view: DecisionView): string | null {
  if (decision.closed !== null) {
    const value = decision.closed.answers.map((answer) => (decision.closed!.answers.length > 1 ? `${answer.name} = ${answer.value}` : answer.value)).join(", ");
    return decision.closed.source === "convention" ? `${value} (convention)` : value;
  }
  // A value with a conversion that code cannot prove is the model's value (Task 9l).
  if (view.derived?.by === "model" && view.kind === "conversion") return `${view.derived.value} (the model's value, not proven by code)`;
  // A tick reading that code cannot prove is the model's value (Task 9v).
  if (view.derived?.by === "model") return `${view.derived.value} (the model's reading, not proven by code)`;
  if (view.derived) return `${view.derived.value} (worked out by code)`;
  if (view.clef !== null) return `${view.clef.option} (Clef, ${Math.round(view.clef.score * 100)}%)`;
  if (view.convention) return `${view.convention.value} (convention, not accepted)`;
  return null;
}

// The state of an answer of an "answers" decision as text (Task 9aa).
function pickState(pick: PickRow): string {
  if (pick.done === "accepted") return pick.given !== null && pick.given !== pick.value ? `Accepted. Your value: ${pick.given}.` : "Accepted.";
  if (pick.done === "declined") return "Not this.";
  if (pick.state === "not-in-play") return "Not in play.";
  return "Open.";
}

// One line for each answer of an "answers" decision (Task 9aa): the question, the model's value, the conversion, and
// the state.
function pickLines(view: DecisionView): string[] {
  return (view.picks ?? []).map((pick) => {
    let line = `  Answer: ${question(pick.text, pick.name)}. Value from the model: ${pick.value}.`;
    if (pick.conversion !== null) line += ` Conversion: ${pick.conversion}`;
    line += ` State: ${pickState(pick)}`;
    if (pick.issue !== null && pick.done === null && pick.state !== "not-in-play") line += ` Issue: ${pick.issue}`;
    return line;
  });
}

// Who gave the value of a closed decision (Task 9z).
export const DONE_SOURCE: Record<ClosedBy, string> = { person: "you", clef: "Clef", convention: "convention", derived: "worked out by code" };

// The one line of a closed decision in the Done group (Task 9z): the number, the question text and name, the value,
// and who gave it. Null for an open decision.
export function doneLine(decision: Decision, view: DecisionView): string | null {
  if (decision.closed === null) return null;
  const text = plainText(view.text);
  const name = text === "" ? view.name : `${text} (${view.name})`;
  // An "answers" decision lists its accepted answers with their names (Task 9aa).
  if (view.picks !== undefined) {
    const accepted = view.picks.filter((pick) => pick.done === "accepted").map((pick) => `${pick.name} = ${pick.given ?? pick.value}`);
    return `D${decision.number} ${name}: ${accepted.length === 0 ? "no answer accepted" : accepted.join(", ")} (${DONE_SOURCE[decision.closed.source]})`;
  }
  const value = closedValue(decision.closed, view.labels);
  return `D${decision.number} ${name}: ${value} (${DONE_SOURCE[decision.closed.source]})`;
}

// The short line of a fact whose value came from a closed decision (Task 9z).
export function decidedLine(fact: DecidedFact): string {
  return `${fact.label}: ${fact.value}, from D${fact.decision}`;
}

function decisionLines(rows: readonly { decision: Decision; view: DecisionView }[]): string[] {
  if (rows.length === 0) return ["None."];
  return rows.flatMap(({ decision, view }) => {
    const name = view.text === null ? view.name : `${view.name} (${plainText(view.text)})`;
    const value = decisionValue(decision, view);
    const status = statusText(view);
    const lines = [`D${decision.number} ${KIND_LABEL[view.kind]}: ${name}. State: ${status}${status.endsWith(".") ? "" : "."}${value === null ? "" : ` Value: ${value}.`}`];
    for (const quote of view.quotes) lines.push(`  Fact: "${quote.text}"${quote.locator === null ? "" : ` (${quote.locator})`}`);
    lines.push(...pickLines(view));
    if (view.choices !== undefined && view.choices.length > 0) lines.push(`  Values of the facts: ${view.choices.join(", ")}`);
    for (const line of becauseLines(view.because ?? [])) lines.push(`  ${line}`);
    if (view.message !== null) lines.push(`  Message from the platform: ${view.message}`);
    for (const note of view.notes) lines.push(`  Note: ${note}`);
    return lines;
  });
}

function factLine(fact: FactView): string {
  let line = `- ${fact.label}: ${where(fact.excerpt, fact.quote)}. Question: ${question(fact.questionText, fact.formName)}. Value: ${fact.value}.`;
  if (fact.conversion !== null) line += ` Conversion: ${fact.conversion}`;
  if (fact.changedByYou) line += " Changed by you.";
  if (fact.sameAnswer !== undefined && fact.sameAnswer.length > 0) line += ` Same answer from: ${fact.sameAnswer.join(", ")}.`;
  if (fact.noAmountQuestion === true) line += ` Note: ${NO_AMOUNT_NOTE}`;
  return line;
}

function openLine(item: IssueFact, marks: ReadonlyMap<string, string>): string {
  let line = `- ${item.label}: ${where(item.excerpt, item.quote)}. Issue: ${item.message}`;
  if (item.question !== undefined) line += ` The model asks: ${item.question}`;
  if (item.reason !== undefined) line += ` The model's reason: ${item.reason}`;
  if (marks.get(item.id) === item.issueKey) line += " Marked as not needed.";
  return line;
}

function section(title: string, lines: readonly string[]): string[] {
  return lines.length === 0 ? [] : ["", title, ...lines];
}

// What the copy names beside the review (Task 9ad): the submission with its files and its pages not read, the calls of
// the model job, and the titles of the pages by page id.
export type ReviewTextSources = { submission?: Submission; calls?: readonly MappingCall[]; titles?: ReadonlyMap<string, string> };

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

// The Sources section: each file with what code read, the counts of the extract call, the count of repaired texts of
// all model replies, and each unit that failed.
function sourceLines({ submission, calls = [], titles }: ReviewTextSources): string[] {
  const lines: string[] = [];
  if (submission !== undefined) {
    if (submission.kind === "bundle") lines.push(...(submission.files ?? []).flatMap(fileLines));
    else lines.push(`- ${submission.name}. ${submission.characters} characters.`, ...unreadLines(submission.unreadPages));
    const vision = submission.visionPages ?? [];
    if (vision.length > 0) lines.push(`  Pages read by the vision model: ${vision.map((page) => page.page).join(", ")}.`);
  }
  for (const call of calls) {
    if (call.kind === "extract") {
      const given = call.facts + call.dropped + call.merged;
      lines.push(`- Extract: ${given} facts from the model. ${call.facts} kept. ${call.dropped} dropped at the quote check. ${call.merged} ${call.merged === 1 ? "copy" : "copies"} merged.`);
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
  const folded = text.replace(/\s+/gu, " ").trim();
  return folded.length <= DROPPED_QUOTE_MAX ? folded : `${folded.slice(0, DROPPED_QUOTE_MAX - 1)}…`;
}

function droppedLine(fact: DroppedFact): string {
  return `- ${fact.label ?? "Fact"}: "${short(fact.quote)}". Value: ${fact.value}. Reason: The quote is not in the submission.`;
}

function repairedLine(fact: RepairedFact): string {
  return `- ${fact.label ?? "Fact"}: "${short(fact.before)}" repaired to "${short(fact.after)}".`;
}

// The review as text. rows are the decisions as the review shows them. marks holds the issue key of each mark of the
// person, by fact id (useIngest, notNeeded). sources adds the Sources and the Dropped facts sections (Task 9ad).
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
  const mapped = review.pages.flatMap((page) => [`Page: ${page.title}`, ...page.facts.map(factLine), ...(page.decided ?? []).map((fact) => `- ${decidedLine(fact)}.`)]);
  // Task 9z: the open decisions, then the done decisions with their values and sources.
  const done = rows.flatMap(({ decision, view }) => {
    const line = doneLine(decision, view);
    return line === null ? [] : [`${line}.`, ...pickLines(view)];
  });
  const unused = review.unused.map((item) => `- ${item.label}: ${where(item.excerpt, item.quote)}.${item.value === undefined ? "" : ` Value: ${item.value}.`} State: ${UNUSED_STATE[item.state]}. Reason: ${item.reason}`);
  return [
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
    ...section("Not relevant and replaced", unused),
    ...section("Dropped facts", (sources.calls ?? []).flatMap((call) => (call.kind === "extract" ? call.droppedFacts.map(droppedLine) : []))),
    ...section("Repaired facts", repairedFacts(sources.calls ?? []).map(repairedLine)),
  ].join("\n");
}
