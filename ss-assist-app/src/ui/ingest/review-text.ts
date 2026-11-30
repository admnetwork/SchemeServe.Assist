import type { ClosedBy, Decision } from "../../domain/ingest/resolve";
import { closedValue, lineText, NO_AMOUNT_NOTE, type DecidedFact, type FactView, type IssueFact, type QuoteSpan, type ReviewModel, type UnusedFact } from "../../domain/ingest/review";
import { plainText } from "../plain-text";
import { becauseLines, DECISION_TEXT, KIND_LABEL, STATUS_TEXT, type DecisionView, type PickRow } from "./DecisionRow";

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
    const status = view.status === "derived-chose" && view.derived?.by === "model" ? DECISION_TEXT.modelChose : STATUS_TEXT[view.status];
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

// The review as text. rows are the decisions as the review shows them. marks holds the issue key of each mark of the
// person, by fact id (useIngest, notNeeded).
export function reviewText(review: ReviewModel, rows: readonly { decision: Decision; view: DecisionView }[], marks: ReadonlyMap<string, string>): string {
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
  const unused = review.unused.map((item) => `- ${item.label}: ${where(item.excerpt, item.quote)}. State: ${UNUSED_STATE[item.state]}. Reason: ${item.reason}`);
  return [
    "Assist facts review",
    summary,
    "",
    "Decisions",
    ...decisionLines(rows.filter(({ decision }) => decision.closed === null)),
    ...section("Done", done),
    ...section("Facts with an issue", review.withIssue.map((item) => openLine(item, marks))),
    ...section("No question in this scheme takes these facts", review.notMapped.map((item) => openLine(item, marks))),
    ...section("Facts that a failed unit may take", review.unplaced.map((item) => openLine(item, marks))),
    ...section("Mapped facts", mapped),
    ...section("Not relevant and replaced", unused),
  ].join("\n");
}
