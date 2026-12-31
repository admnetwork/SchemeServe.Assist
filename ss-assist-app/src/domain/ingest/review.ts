import type { QuestionSet } from "../question-set/types";
import type { QuoteDraft } from "../quote/quote-answers";
import { GATE_YES_CONVERSION, isNumberControl, type CheckedMapping } from "./check-mapping";
import { COVER_FIELD_LABELS, foldWhiteSpace, QUOTE_PIECE_SEPARATOR, quotePieces, submissionFinder, submissionLocator, type Destination, type Disposition, type Fact, type MappedValue, type PieceSpan } from "./facts";
import { hasFormProblem, partLabelOf, type RowPart } from "./manual-rows";
import { visionMarkOf, type VisionMark, type VisionPage } from "./page-vision";
import { closedOf, type Closed, type Decision } from "./resolve";
import { upper } from "./rule-match";
import { isPlainTick, NOT_TICKED } from "./tick-box";
import { optionLabels, setBehaviour, type QuestionBehaviour, type QuoteType } from "./set-behaviour";

// The model of the facts review (slice 5 Task 10, artboards S03 and S04): the counts of the summary line, the stable
// numbers of the decisions, the mapped facts folded by page, and the facts not relevant or replaced.
// Slice 5 Task 18c (Nic's decision 3 of 2026-11-28): a fact whose quote is on a page that the vision model read gets a
// vision mark, from the span of the quote and the spans of those pages. A fact on a page that code read gets none.
// Code finds each quote in the submission. The marks in the submission come from these spans, never from model text.

// Where a quote is in the submission: the offsets in the text and the line of its start, from 1.
export type QuoteSpan = PieceSpan;

function fold(name: string): string {
  return upper(name);
}

// The message of a decision tells the person to accept a value. A fact with an issue has no such control, so its text
// gives the reason only. The note of the group says what the person can do.
export const NO_CONTROL_TEXT = "The submission does not give this value in the form that the question takes.";
function reasonOf(issue: CheckedMapping["issues"][number]): string {
  return issue.kind === "unproven-conversion" && !issue.notRestored && issue.formFailed === undefined ? NO_CONTROL_TEXT : issue.message;
}

// The span of each piece of the quote in the text, as quoteMatcher finds them (facts.ts): under each fold in the order
// of QUOTE_FOLDS. A quote of one text is one piece. Null when the quote is empty or not in the text.
export function findQuoteParts(text: string, quote: string | readonly string[]): QuoteSpan[] | null {
  return submissionFinder(text)(quote);
}

// The span of the quote in the text: from the start of its first piece to the end of its last piece, with the line of
// the start. Null when the quote is empty or not in the text.
export function findQuote(text: string, quote: string | readonly string[]): QuoteSpan | null {
  const spans = findQuoteParts(text, quote);
  if (spans === null) return null;
  const first = spans[0]!;
  return { start: first.start, end: spans[spans.length - 1]!.end, line: first.line, ...(first.file === undefined ? {} : { file: first.file }) };
}

// The place of a quote as the review shows it: "line 12", or "line 12 of <file name>" in a bundle (Task 18f). The line
// is global to the transcript.
export function lineText(span: { line: number; file?: string }): string {
  return span.file === undefined ? `line ${span.line}` : `line ${span.line} of ${span.file}`;
}

// Where the quote of a fact is in the text (Task 9j): the span of the whole quote, the span of each piece to mark, the
// text of the pieces as code found them, joined with QUOTE_PIECE_SEPARATOR, and the vision mark. The vision mark is the
// mark of the first piece on a page that the vision model read. When code does not find the quote, the excerpt is the
// quote of the fact, and nothing is marked.
// places is present when the quote fits at more than one place (Task 9m, sub-task 4): the review shows the count, and
// the marks and the line are those of the first place. Code does not choose a place from the label.
export function factLocation(
  text: string,
  fact: Pick<Fact, "quote" | "place"> & { quoteParts?: readonly string[] },
  visionPages?: readonly VisionPage[],
): { quote: QuoteSpan | null; marks: QuoteSpan[]; excerpt: string; vision?: VisionMark; places?: number } {
  const located = fact.place ?? submissionLocator(text)(quotePieces(fact));
  if (located === null) return { quote: null, marks: [], excerpt: fact.quote };
  const marks = located.spans;
  const first = marks[0]!;
  const quote = { start: first.start, end: marks[marks.length - 1]!.end, line: first.line, ...(first.file === undefined ? {} : { file: first.file }) };
  const excerpt = marks.map((span) => text.slice(span.start, span.end)).join(QUOTE_PIECE_SEPARATOR);
  let vision: VisionMark | null = null;
  for (const span of marks) {
    vision = visionMarkOf(visionPages, span);
    if (vision !== null) break;
  }
  return { quote, marks, excerpt, ...(vision === null ? {} : { vision }), ...(located.places > 1 ? { places: located.places } : {}) };
}

// The closed state of a decision from the draft, as resolve.ts gives it: each required part, or with none required
// any part, has an answer of the person or of Clef. One answer of the person makes the source "person".
export function closedIn(draft: QuoteDraft, parts: readonly RowPart[]): Closed | null {
  return parts.length === 0 ? null : closedOf(draft, parts);
}

// The decisions seen since the review opened, by key: the number that the person saw, and the last form of each.
export type DecisionRegistry = ReadonlyMap<string, { number: number; decision: Decision }>;

// A question that the check refuses, with the message of SchemeServe.
export type RefusedAnswer = { name: string; message: string };

// True when an answer of the decision goes to the name. The check can name a question, a part of it, or the copy of a part. The name
// of an "answers" decision is the label of its fact, so it is not the name of a question.
function fillsName(decision: Decision, name: string): boolean {
  const names = [...(decision.kind === "answers" ? [] : [decision.name]), ...decision.parts.flatMap((part) => [part.name, ...(part.copies ?? [])]), ...(decision.closed?.answers.map((answer) => answer.name) ?? [])];
  return names.some((item) => fold(item) === fold(name));
}

// The decisions to show, with stable numbers. A decision keeps the number that it got first, so a later decision that
// comes or goes never renumbers another. A new decision takes the next number. A decision that the person or Clef
// closed stays visible after it leaves the current list, as the plan says. A decision that left with no answer goes,
// and its number stays free.
// P22 and P23 of slice 19: refused holds the messages of the check for the answers as they are now. A closed decision
// whose answer the check refuses opens again with its own number. So its question gets no second, invalid decision.
// isSent is false for an answer whose question left play. Such an answer goes nowhere, so its form keeps no decision open. The draft
// keeps it, so the decision opens again when the question comes back.
export function keepDecisions(
  registry: DecisionRegistry,
  current: readonly Decision[],
  draft: QuoteDraft,
  refused: readonly RefusedAnswer[] = [],
  isSent: (name: string) => boolean = () => true,
): { decisions: Decision[]; registry: DecisionRegistry } {
  const next = new Map(registry);
  let last = 0;
  for (const { number } of registry.values()) last = Math.max(last, number);
  const shown: Decision[] = [];
  const keys = new Set<string>();
  // The closed state of a decision that left the current list, or null when an answer in a wrong form keeps it open (P24 of slice
  // 19). Undefined when it goes. An "answers" decision keeps the closed state that it had, because its declines are not in the
  // draft (Task 9aa).
  const leftState = (decision: Decision): Closed | null | undefined => {
    if (decision.kind === "answers") return decision.closed ?? undefined;
    return closedIn(draft, decision.parts) ?? (hasFormProblem(draft, decision.parts.filter((part) => isSent(part.name))) ? null : undefined);
  };
  const others = [...current, ...[...registry.values()].map(({ decision }) => decision).filter((decision) => leftState(decision) !== undefined)].filter((decision) => decision.kind !== "invalid");
  for (const decision of current) {
    const known = registry.get(decision.key);
    if (known === undefined && decision.kind === "invalid" && others.some((other) => fillsName(other, decision.name))) continue;
    const number = known?.number ?? ++last;
    const kept = { ...decision, number };
    next.set(decision.key, { number, decision: kept });
    keys.add(decision.key);
    shown.push(kept);
  }
  for (const [key, { number, decision }] of registry) {
    if (keys.has(key)) continue;
    const closed = leftState(decision);
    if (closed !== undefined) shown.push({ ...decision, number, closed });
  }
  shown.sort((a, b) => a.number - b.number);
  for (const { name, message } of refused) {
    const own = shown.filter((decision) => fillsName(decision, name));
    if (own.length === 0 || own.some((decision) => decision.closed === null)) continue;
    const index = shown.indexOf(own[0]!);
    // The proposal of Clef or of code goes, because an Accept would put the refused answer in again, or replace the answer of the person.
    shown[index] = { ...own[0]!, closed: null, refused: message, clef: null, derived: null, convention: null };
  }
  return { decisions: shown, registry: next };
}

// optionLabels lives in set-behaviour.ts, so that resolve.ts can read the labels too (T9f).
export { optionLabels } from "./set-behaviour";

// One mapped fact row: the fact, its quote, the question, the value, and the conversion.
export type FactView = {
  id: string;
  label: string;
  // The text of the quote in the submission, as code found it, or the fact's quote when code did not find it.
  excerpt: string;
  quote: QuoteSpan | null;
  formName: string | null;
  questionText: string | null;
  value: string;
  conversion: string | null;
  // True when the person's answer replaced the value of the fact.
  changedByYou: boolean;
  // Present only when the quote is on a page that the vision model read.
  vision?: VisionMark;
  // Present only when the quote fits at more than one place of the submission (Task 9m).
  places?: number;
  // The labels of the other facts that give the same question the same value (Task 9q, sub-task 2). Present only when
  // such a fact exists. The rows of these facts stand together on the page.
  sameAnswer?: string[];
  // True when the row is a gate Yes from a sum insured (the conversion of rule 11) and no disposition of the fact goes
  // to a number question (Task 9r, sub-task 4). The note does not block.
  noAmountQuestion?: true;
  // The answer name of a cell of a table or a multi-page, with its row. Any other question has formName as its name.
  cellName?: string;
};

// The note of a gate Yes whose amount goes to no question (Task 9r, sub-task 4).
export const NO_AMOUNT_NOTE = "The amount of this fact goes to no question.";

// A fact whose value came from a closed decision (Task 9z): the review shows one short line "<label>: <value>, from
// D<n>" that links to the decision, in place of a full row. decision is the number of the decision.
export type DecidedFact = { id: string; label: string; value: string; decision: number };

// decided is present only when the page has a fact from a closed decision (Task 9z).
export type PageGroup = { pageId: string; title: string; facts: FactView[]; decided?: DecidedFact[] };

// A fact that is not relevant, replaced, or not in play, with its reason.
// value is the value that the model gave the fact, so that the copy can tell two facts of one quote apart (Task 9ad).
export type UnusedFact = { id: string; label: string; value?: string; excerpt: string; quote: QuoteSpan | null; state: "not relevant" | "replaced" | "not in play"; reason: string; vision?: VisionMark; places?: number };

// A fact with a blocking issue that is not a decision. The message is fixed text from check-mapping.ts. question is the
// model's question of a clarification that stays unresolved (Task 9n, sub-task 5). It is model text, so the review shows
// it as plain text in its own field, never in the message.
// issueKey names the blocking issues of the fact (issueKeyOf). A mark of the person holds it, so that a mark counts only
// for the issue that it resolved (review R4 of Task 9n).
// reason is the model's reason of a replaced or not relevant fact that has a blocking issue (review of Task 9p).
// value is the value that the model gave the fact. A fact marked as not needed shows it on its one line (Task 9ac).
// failedValue is the model's value that failed a form check or the join check (Task 9ai). It is model text.
export type IssueFact = { id: string; label: string; value: string; excerpt: string; quote: QuoteSpan | null; message: string; issueKey: string; question?: string; reason?: string; vision?: VisionMark; places?: number; failedValue?: string };

// The issue text of a fact row and of the copy: the model's value that failed, then the fixed message (Task 9ai).
export function issueText(item: Pick<IssueFact, "message" | "failedValue">): string {
  return item.failedValue === undefined ? item.message : `Value from the model: ${item.failedValue}. ${item.message}`;
}

// notMapped counts the facts that no question takes (Task 9n, sub-task 4). withIssue counts the other facts with an issue.
export type ReviewCounts = { facts: number; mapped: number; needYou: number; notRelevant: number; withIssue: number; notMapped: number; unplaced: number };

// notMapped holds the facts whose state is "not mapped": code gives that state when no page takes a fact (Task 9n).
// unplaced holds the facts that are not mapped while a unit failed. Code cannot tell that no question takes them, because
// a question of the pages of the failed unit may take them (review R4 of Task 9n).
export type ReviewModel = { counts: ReviewCounts; pages: PageGroup[]; unused: UnusedFact[]; withIssue: IssueFact[]; notMapped: IssueFact[]; unplaced: IssueFact[] };

export type ReviewInput = {
  checked: CheckedMapping;
  set: QuestionSet;
  quoteType: QuoteType;
  submission: string;
  // The decisions that show, each with its fact ids.
  decisions: readonly Decision[];
  // The pages that the vision model read, with their spans in the submission (Task 18c).
  visionPages?: readonly VisionPage[];
  // True when a unit of the model job failed, so that its pages are not covered (review R4 of Task 9n).
  unitFailed?: boolean;
};

// The message of a fact that is not mapped while a unit failed (review R4 of Task 9n).
export const UNPLACED_MESSAGE = "No question took this fact, but a unit failed. A question of its pages may take it.";

const COVER_PAGE = { pageId: "cover", title: "Cover dates" };

const NOT_IN_PLAY = "The question is not in play for these answers, so SchemeServe does not ask it.";

// The question of a destination: its own name, the table of a cell, the question of a client type, or the question of
// the control type of a cover date. checkMapping sends a cover date to such a question when the set has one (Task 9ad).
function questionOf(destination: Destination, behaviours: readonly QuestionBehaviour[], byName: ReadonlyMap<string, QuestionBehaviour>): QuestionBehaviour | null {
  switch (destination.kind) {
    case "question":
    case "part":
      return byName.get(fold(destination.name)) ?? null;
    case "cell":
      return byName.get(fold(`${destination.table}_${destination.column}`)) ?? byName.get(fold(destination.table)) ?? null;
    case "client":
      return behaviours.find((item) => item.controlType !== null && fold(item.controlType) === fold(`Client.${destination.type}`)) ?? null;
    case "cover": {
      const type = destination.field === "inceptionDate" ? "InceptionDate" : "ExpiryDate";
      return behaviours.find((item) => item.controlType !== null && fold(item.controlType) === fold(type)) ?? null;
    }
  }
}

// The value as a person reads it: a choice shows its option label, and a composite shows each part with its name.
function shownValue(value: MappedValue, name: string | null, labels: ReadonlyMap<string, ReadonlyMap<string, string>>): string {
  if (typeof value !== "string") {
    return Object.entries(value)
      .map(([part, text]) => `${part}: ${text}`)
      .join(", ");
  }
  return (name === null ? undefined : labels.get(fold(name))?.get(value)) ?? value;
}

// The text of an empty answer of a tick box.
export const NOT_TICKED_TEXT = "Not ticked";
export function tickText(value: string): string {
  return value === NOT_TICKED ? NOT_TICKED_TEXT : value;
}

// The text of an answer that closes a decision, with no option label.
export function closedText({ value, emptied }: Closed["answers"][number]): string {
  return emptied ? "no answer" : tickText(value);
}

// The value of a closed decision as a person reads it: an option shows its label. A decision of more than one part
// shows each part with its label (Task 9z, P30 of slice 19). labels holds the option labels of the question.
export function closedValue(closed: Closed, labels: ReadonlyMap<string, string> | undefined): string {
  const shown = (answer: Closed["answers"][number]) => labels?.get(answer.value) ?? closedText(answer);
  if (closed.answers.length === 1) return shown(closed.answers[0]!);
  return closed.answers.map((answer) => `${partLabelOf(answer.name) ?? answer.name}: ${shown(answer)}`).join(", ");
}

// The value of a closed "answers" decision (Task 9aa): each accepted answer with its name, and an option with its label.
// "" when the person accepted no answer.
export function answersValue(closed: Closed, labels: ReadonlyMap<string, ReadonlyMap<string, string>>): string {
  return closed.answers.map((answer) => `${answer.name} = ${labels.get(fold(answer.name.replace(/_Row#?\d+$/i, "")))?.get(answer.value) ?? closedText(answer)}`).join(", ");
}

// The value that the body sends for a part of a fact: the answer of the check, else the mapped value. The check can
// send the option that the named part of a split fits, such as "30" for the part "30%", in place of the model's value
// (review of T9f). So the row shows the answer that goes out.
function sentValue(answers: CheckedMapping["answers"], factId: string, owner: string | null, value: MappedValue): MappedValue {
  if (typeof value !== "string" || owner === null) return value;
  return answers.find((answer) => answer.factId === factId && fold(answer.name) === owner)?.value ?? value;
}

export function buildReview({ checked, set, quoteType, submission, decisions, visionPages, unitFailed = false }: ReviewInput): ReviewModel {
  const pages = setBehaviour(set, quoteType).pages;
  const behaviours = pages.flatMap((page) => page.questions);
  const byName = new Map<string, QuestionBehaviour>();
  for (const question of behaviours) if (!byName.has(fold(question.name))) byName.set(fold(question.name), question);
  const titles = new Map(pages.map((page) => [page.pageId, page.title ?? page.pageId]));
  const labels = optionLabels(set);

  // A closed gate decision does not hold its facts (Task 9y). Its answer goes to the gate question, not to the questions
  // of its facts, so each fact then shows as the check places it: mapped, not in play, or with an issue.
  const inDecision = new Set(decisions.flatMap((decision) => (decision.kind === "gate" && decision.closed !== null ? [] : decision.factIds)));
  // Task 9z: the closed decision that gives the value of each fact. A gate gives no value to its facts, so it is not one.
  const closedBy = new Map<string, Decision>();
  for (const decision of decisions) {
    if (decision.closed === null || decision.kind === "gate") continue;
    for (const id of decision.factIds) if (!closedBy.has(id)) closedBy.set(id, decision);
  }
  // The question of each "of which" decision with its facts (Task 9w). A part of a split fact on such a question shows
  // no mapped row, because its value does not go to the body.
  const ofWhich = new Set(decisions.flatMap((decision) => (decision.kind === "of-which" ? decision.factIds.map((id) => `${id} ${fold(decision.name)}`) : [])));
  const answered = new Set(checked.answers.map((answer) => answer.factId));
  for (const { factId } of Object.values(checked.cover)) if (factId !== undefined) answered.add(factId);
  const blocking = new Map<string, CheckedMapping["issues"][number]>();
  // The first blocking issue of each fact that no decision shows. A split fact uses it (T9e).
  const blockingOther = new Map<string, CheckedMapping["issues"][number]>();
  const changed = new Set<string>();
  const notInPlay = new Set<string>();
  // The names of the questions that are not in play, by fact id. A split fact decides each part by its name.
  const notInPlayNames = new Map<string, Set<string>>();
  for (const issue of checked.issues) {
    if (issue.factId === null) continue;
    if (issue.blocking && !blocking.has(issue.factId)) blocking.set(issue.factId, issue);
    // A blocked "of which" answer is a decision too (Task 9w).
    // The answers of a fact with more than one disposition are a decision too (Task 9aa).
    const decided =
      issue.kind === "misfit" ||
      issue.kind === "gate" ||
      (issue.kind === "conflict" && issue.with !== null) ||
      (issue.kind === "sub-limit-value" && issue.ofWhich !== undefined) ||
      // A value that code cannot prove is a decision too (Task 9l).
      issue.kind === "unproven-conversion" ||
      (issue.kind === "many-dispositions" && issue.picks !== undefined);
    if (issue.blocking && !decided && !blockingOther.has(issue.factId)) blockingOther.set(issue.factId, issue);
    if (issue.kind === "conflict" && issue.with === null) changed.add(issue.factId);
    if (issue.kind === "not-in-play") {
      notInPlay.add(issue.factId);
      notInPlayNames.set(issue.factId, (notInPlayNames.get(issue.factId) ?? new Set()).add(fold(issue.name)));
    }
  }
  const dispositions = new Map<string, Disposition[]>();
  for (const disposition of checked.dispositions) dispositions.set(disposition.factId, [...(dispositions.get(disposition.factId) ?? []), disposition]);

  const where = (fact: Fact) => {
    const { quote, excerpt, vision, places } = factLocation(submission, fact, visionPages);
    return { quote, excerpt, ...(vision === undefined ? {} : { vision }), ...(places === undefined ? {} : { places }) };
  };

  const groups = new Map<string, PageGroup>();
  // The answer name and the sent value of each mapped row, for the rows of two facts with the same answer (Task 9q).
  const answerOf = new Map<FactView, { owner: string; value: string }>();
  const unused: UnusedFact[] = [];
  const withIssue: IssueFact[] = [];
  const notMapped: IssueFact[] = [];
  const unplaced: IssueFact[] = [];
  for (const fact of checked.facts) {
    const own = dispositions.get(fact.id) ?? [];
    // A split fact gives values for two or more questions (T9e). A part in a decision does not hide the other parts.
    const split = own.length > 1 && checked.issues.every((issue) => issue.kind !== "many-dispositions" || issue.factId !== fact.id);
    const decided = split ? undefined : closedBy.get(fact.id);
    if (decided !== undefined) {
      // Task 9aa: an "answers" decision with no accepted answer gives the fact no value, so the fact shows in Done only.
      const accepted = decided.kind === "answers" ? decided.picks.filter((pick) => pick.done === "accepted" && pick.given.length > 0) : [];
      if (decided.kind === "answers" && accepted.length === 0) continue;
      const formName = decided.kind === "answers" ? accepted[0]!.formName : decided.formName;
      const question = (formName === null ? undefined : byName.get(fold(formName))) ?? byName.get(fold(decided.name)) ?? (own[0]?.state === "mapped" ? questionOf(own[0].destination, behaviours, byName) : null);
      const page = question === null ? COVER_PAGE : { pageId: question.pageId, title: titles.get(question.pageId) ?? question.pageId };
      const group = groups.get(page.pageId) ?? { ...page, facts: [] };
      groups.set(page.pageId, group);
      const value =
        decided.kind === "answers" ? answersValue(decided.closed!, labels) : closedValue(decided.closed!, decided.formName === null ? undefined : labels.get(fold(decided.formName)));
      group.decided = [...(group.decided ?? []), { id: fact.id, label: fact.label, value, decision: decided.number }];
      continue;
    }
    if (!split && inDecision.has(fact.id)) continue;
    const disposition = own[0];
    if (disposition === undefined) continue;
    const unusedState = disposition.state === "not relevant" || disposition.state === "replaced";
    // A blocking issue comes first, so that a bad replacement is an open fact, not an unused one (review of Task 9p).
    const issue = (split ? blockingOther : blocking).get(fact.id);
    if (unusedState && issue === undefined) {
      unused.push({ id: fact.id, label: fact.label, value: fact.value, ...where(fact), state: disposition.state, reason: disposition.reason });
      continue;
    }
    if (issue !== undefined) {
      const item: IssueFact = { id: fact.id, label: fact.label, value: fact.value, ...where(fact), message: reasonOf(issue), issueKey: issueKeyOf(checked, fact.id) };
      if (unusedState) item.reason = disposition.reason;
      if ((issue.kind === "bad-form" || issue.kind === "join-value") && issue.value !== undefined) item.failedValue = issue.value;
      if (issue.kind === "unresolved" && issue.state === "not mapped") {
        if (unitFailed) unplaced.push({ ...item, message: UNPLACED_MESSAGE });
        else notMapped.push(item);
        continue;
      }
      if (issue.kind === "unresolved" && disposition.state === "needs clarification") item.question = disposition.question;
      withIssue.push(item);
      continue;
    }
    const mapped = own.filter((item): item is Extract<Disposition, { state: "mapped" }> => item.state === "mapped");
    if (mapped.length === 0) continue;
    if (!split && notInPlay.has(fact.id)) {
      unused.push({ id: fact.id, label: fact.label, value: fact.value, ...where(fact), state: "not in play", reason: NOT_IN_PLAY });
      continue;
    }
    // Task 9r, sub-task 4: a gate Yes from a sum insured whose fact gives no number question its amount.
    const toNumber = mapped.some((item) => isNumberControl(questionOf(item.destination, behaviours, byName)?.controlType ?? null));
    // The name that the check gives a question that is not in play: the question, with the row of a cell.
    const ownerOf = (part: (typeof mapped)[number], question: QuestionBehaviour | null) =>
      question === null ? null : fold(question.name + (part.destination.kind === "cell" ? `_Row#${part.destination.row}` : ""));
    const outOfPlay = (part: (typeof mapped)[number]) => {
      const owner = ownerOf(part, questionOf(part.destination, behaviours, byName));
      return owner !== null && notInPlayNames.get(fact.id)?.has(owner) === true;
    };
    // Task 9ad: a split fact shows one "not in play" row only when no part is in play and no decision holds the fact. A
    // part in play is a mapped row or a part of an open decision, so the fact is used.
    if (split && mapped.every(outOfPlay)) {
      if (!inDecision.has(fact.id)) unused.push({ id: fact.id, label: fact.label, value: fact.value, ...where(fact), state: "not in play", reason: NOT_IN_PLAY });
      continue;
    }
    for (const part of split ? mapped : mapped.slice(0, 1)) {
      const question = questionOf(part.destination, behaviours, byName);
      const owner = ownerOf(part, question);
      if (split && outOfPlay(part)) continue;
      if (!answered.has(fact.id) && !changed.has(fact.id)) continue;
      if (owner !== null && ofWhich.has(`${fact.id} ${owner}`)) continue;
      const page = question === null ? COVER_PAGE : { pageId: question.pageId, title: titles.get(question.pageId) ?? question.pageId };
      const group = groups.get(page.pageId) ?? { ...page, facts: [] };
      groups.set(page.pageId, group);
      const sent = sentValue(checked.answers, fact.id, owner, part.value);
      const row: FactView = {
        id: fact.id,
        label: fact.label,
        ...where(fact),
        formName: question?.name ?? null,
        // A cover date that no question takes shows the name of its field (Task 9ad).
        questionText: question?.text ?? (part.destination.kind === "cover" ? COVER_FIELD_LABELS[part.destination.field] : null),
        // A tick box shows the value of the model, such as "Yes", because the quote shows it. The body has the stored form.
        value: shownValue(question !== null && isPlainTick(question) ? part.value : sent, question?.name ?? null, labels),
        conversion: part.conversion ?? null,
        changedByYou: changed.has(fact.id),
        ...(question !== null && part.destination.kind === "cell" ? { cellName: `${question.name}_Row#${part.destination.row}` } : {}),
        ...(!toNumber && part.conversion !== undefined && foldWhiteSpace(part.conversion) === GATE_YES_CONVERSION ? { noAmountQuestion: true as const } : {}),
      };
      group.facts.push(row);
      if (owner !== null && typeof sent === "string") answerOf.set(row, { owner, value: sent });
    }
  }
  for (const group of groups.values()) group.facts = withSameAnswers(group.facts, answerOf);
  // The pages in set order, then the cover dates.
  const order = [...pages.map((page) => page.pageId), COVER_PAGE.pageId];
  const grouped = [...groups.values()].sort((a, b) => order.indexOf(a.pageId) - order.indexOf(b.pageId));
  const mapped = grouped.reduce((sum, group) => sum + group.facts.length + (group.decided?.length ?? 0), 0);
  return {
    counts: {
      facts: checked.facts.length,
      mapped,
      needYou: decisions.filter((decision) => decision.closed === null).length,
      notRelevant: unused.filter((item) => item.state !== "not in play").length,
      withIssue: withIssue.length,
      notMapped: notMapped.length,
      unplaced: unplaced.length,
    },
    pages: grouped,
    unused,
    withIssue,
    notMapped,
    unplaced,
  };
}

// The rows of a page with the facts of one answer together (Task 9q, sub-task 2). Two facts that give one question the
// same value both pass the check (checkMapping keeps a conflict only for different values). Each such row names the
// other facts, and a later row moves up to stand after the first row of its question. The other rows keep their order.
function withSameAnswers(rows: readonly FactView[], answerOf: ReadonlyMap<FactView, { owner: string; value: string }>): FactView[] {
  const byOwner = new Map<string, FactView[]>();
  for (const row of rows) {
    const answer = answerOf.get(row);
    if (answer !== undefined) byOwner.set(answer.owner, [...(byOwner.get(answer.owner) ?? []), row]);
  }
  const ordered: FactView[] = [];
  const placed = new Set<FactView>();
  for (const row of rows) {
    if (placed.has(row)) continue;
    const answer = answerOf.get(row);
    const together = answer === undefined ? [row] : byOwner.get(answer.owner)!;
    for (const item of together) {
      placed.add(item);
      const own = answerOf.get(item);
      // The list never names the fact of the row (Task 9ad), and names each label once.
      const others = [...new Set(together.filter((other) => other.id !== item.id && own !== undefined && answerOf.get(other)?.value === own.value).map((other) => other.label))];
      ordered.push(others.length === 0 ? item : { ...item, sameAnswer: others });
    }
  }
  return ordered;
}

// The key of the blocking issues of a fact: each blocking issue of the fact, with its kind, state, and name, in the
// order of the check. "" when the fact has none (review R4 of Task 9n). A mark of the person holds the key, so a mark
// stops counting when the issues of the fact change, for example after a new mapping of its unit.
export function issueKeyOf(checked: Pick<CheckedMapping, "issues">, factId: string): string {
  return checked.issues
    .filter((issue) => issue.blocking && issue.factId === factId)
    .map((issue) => [issue.kind, "state" in issue ? issue.state : "", "name" in issue ? fold(issue.name) : ""].join(":"))
    .join("|");
}

// The ids of the facts that are still open: each fact with an issue, each fact that no question takes, and each fact
// that a failed unit may take, that the person did not mark for its current issues (Task 9n, sub-task 4, Nic's rule of
// 2026-11-29: every fact is resolved before Confirm). marks holds the issue key of each mark, by fact id.
export function openFactIds(review: ReviewModel, marks: ReadonlyMap<string, string>): string[] {
  return [...review.withIssue, ...review.notMapped, ...review.unplaced].filter((item) => marks.get(item.id) !== item.issueKey).map((item) => item.id);
}

// The answers and the cover dates of the check without those of each fact that the person marked as not needed for
// its current issues (review R3 of Task 9n). A fact with many dispositions still gives answers, so the mark must take
// them out of the body and the proposal.
export function withoutMarked(checked: Pick<CheckedMapping, "answers" | "cover" | "issues">, marks: ReadonlyMap<string, string>): Pick<CheckedMapping, "answers" | "cover"> {
  const marked = new Set([...marks].filter(([id, key]) => key !== "" && issueKeyOf(checked, id) === key).map(([id]) => id));
  if (marked.size === 0) return { answers: checked.answers, cover: checked.cover };
  const cover: CheckedMapping["cover"] = {};
  for (const [field, value] of Object.entries(checked.cover) as [keyof CheckedMapping["cover"], { factId: string; value: string }][]) {
    if (!marked.has(value.factId)) cover[field] = value;
  }
  return { answers: checked.answers.filter((answer) => !marked.has(answer.factId)), cover };
}
