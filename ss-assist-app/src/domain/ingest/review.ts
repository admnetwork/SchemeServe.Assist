import type { QuestionSet } from "../question-set/types";
import type { QuoteDraft } from "../quote/quote-answers";
import type { CheckedMapping } from "./check-mapping";
import type { Destination, Disposition, Fact, MappedValue } from "./facts";
import type { RowPart } from "./manual-rows";
import { closedOf, type Closed, type Decision } from "./resolve";
import { upper } from "./rule-match";
import { setBehaviour, type QuestionBehaviour, type QuoteType } from "./set-behaviour";

// The model of the facts review (slice 5 Task 10, artboards S03 and S04): the counts of the summary line, the stable
// numbers of the decisions, the mapped facts folded by page, and the facts not relevant or replaced.
// Code finds each quote in the submission. The marks in the submission come from these spans, never from model text.

// Where a quote is in the submission: the offsets in the text and the line of its start, from 1.
export type QuoteSpan = { start: number; end: number; line: number };

function fold(name: string): string {
  return upper(name);
}

// The span of the quote in the text, with each run of white space folded to one space, as check-mapping.ts matches
// it. Null when the quote is empty or not in the text.
export function findQuote(text: string, quote: string): QuoteSpan | null {
  const wanted = quote.replace(/\s+/gu, " ").trim();
  if (wanted === "") return null;
  // The folded text, and the offset in the text of each folded character.
  let folded = "";
  const offsets: number[] = [];
  let space = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (/\s/u.test(char)) {
      space = folded !== "";
      continue;
    }
    if (space) {
      folded += " ";
      offsets.push(index - 1);
      space = false;
    }
    folded += char;
    offsets.push(index);
  }
  const at = folded.indexOf(wanted);
  if (at === -1) return null;
  const start = offsets[at];
  const end = offsets[at + wanted.length - 1] + 1;
  let line = 1;
  for (let index = 0; index < start; index += 1) if (text[index] === "\n") line += 1;
  return { start, end, line };
}

// The closed state of a decision from the draft, as resolve.ts gives it: each required part, or with none required
// any part, has an answer of the person or of Clef. One answer of the person makes the source "person".
export function closedIn(draft: QuoteDraft, parts: readonly RowPart[]): Closed | null {
  return parts.length === 0 ? null : closedOf(draft, parts);
}

// The decisions seen since the review opened, by key: the number that the person saw, and the last form of each.
export type DecisionRegistry = ReadonlyMap<string, { number: number; decision: Decision }>;

// The decisions to show, with stable numbers. A decision keeps the number that it got first, so a later decision that
// comes or goes never renumbers another. A new decision takes the next number. A decision that the person or Clef
// closed stays visible after it leaves the current list, as the plan says. A decision that left with no answer goes,
// and its number stays free.
export function keepDecisions(registry: DecisionRegistry, current: readonly Decision[], draft: QuoteDraft): { decisions: Decision[]; registry: DecisionRegistry } {
  const next = new Map(registry);
  let last = 0;
  for (const { number } of registry.values()) last = Math.max(last, number);
  const shown: Decision[] = [];
  const keys = new Set<string>();
  for (const decision of current) {
    const known = registry.get(decision.key);
    const number = known?.number ?? ++last;
    const kept = { ...decision, number };
    next.set(decision.key, { number, decision: kept });
    keys.add(decision.key);
    shown.push(kept);
  }
  for (const [key, { number, decision }] of registry) {
    if (keys.has(key)) continue;
    const closed = closedIn(draft, decision.parts);
    if (closed !== null) shown.push({ ...decision, number, closed });
  }
  shown.sort((a, b) => a.number - b.number);
  return { decisions: shown, registry: next };
}

// The label of each option whose label differs from its value, by folded form name. The review shows the label, as
// design/README.md says for the option 10000000.
export function optionLabels(set: QuestionSet): Map<string, Map<string, string>> {
  const labels = new Map<string, Map<string, string>>();
  const add = (name: string, options: readonly { key: string | null; value: string | null }[] | undefined) => {
    const own = new Map<string, string>();
    for (const option of options ?? []) {
      if (option.key !== null && option.value !== null && option.key !== "" && option.key !== option.value) own.set(option.value, option.key);
    }
    if (own.size > 0) labels.set(fold(name), own);
  };
  for (const page of set.questionPages) {
    for (const question of page.questions) {
      add(question.formName ?? "", question.options);
      for (const column of question.columns ?? []) add(`${question.formName}_${column.formName}`, column.options);
    }
  }
  return labels;
}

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
};

export type PageGroup = { pageId: string; title: string; facts: FactView[] };

// A fact that is not relevant, replaced, or not in play, with its reason.
export type UnusedFact = { id: string; label: string; excerpt: string; quote: QuoteSpan | null; state: "not relevant" | "replaced" | "not in play"; reason: string };

// A fact with a blocking issue that is not a decision. The message is fixed text from check-mapping.ts.
export type IssueFact = { id: string; label: string; excerpt: string; quote: QuoteSpan | null; message: string };

export type ReviewCounts = { facts: number; mapped: number; needYou: number; notRelevant: number; withIssue: number };

export type ReviewModel = { counts: ReviewCounts; pages: PageGroup[]; unused: UnusedFact[]; withIssue: IssueFact[] };

export type ReviewInput = {
  checked: CheckedMapping;
  set: QuestionSet;
  quoteType: QuoteType;
  submission: string;
  // The decisions that show, each with its fact ids.
  decisions: readonly Decision[];
};

const COVER_PAGE = { pageId: "cover", title: "Cover dates" };

const NOT_IN_PLAY = "The question is not in play for these answers, so Core's check does not ask it.";

// The question of a destination: its own name, the table of a cell, or the question of a client type.
function questionOf(destination: Destination, behaviours: readonly QuestionBehaviour[], byName: ReadonlyMap<string, QuestionBehaviour>): QuestionBehaviour | null {
  switch (destination.kind) {
    case "question":
    case "part":
      return byName.get(fold(destination.name)) ?? null;
    case "cell":
      return byName.get(fold(`${destination.table}_${destination.column}`)) ?? byName.get(fold(destination.table)) ?? null;
    case "client":
      return behaviours.find((item) => item.controlType !== null && fold(item.controlType) === fold(`Client.${destination.type}`)) ?? null;
    case "cover":
      return null;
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

export function buildReview({ checked, set, quoteType, submission, decisions }: ReviewInput): ReviewModel {
  const pages = setBehaviour(set, quoteType).pages;
  const behaviours = pages.flatMap((page) => page.questions);
  const byName = new Map<string, QuestionBehaviour>();
  for (const question of behaviours) if (!byName.has(fold(question.name))) byName.set(fold(question.name), question);
  const titles = new Map(pages.map((page) => [page.pageId, page.title ?? page.pageId]));
  const labels = optionLabels(set);

  const inDecision = new Set(decisions.flatMap((decision) => decision.factIds));
  const answered = new Set(checked.answers.map((answer) => answer.factId));
  for (const { factId } of Object.values(checked.cover)) if (factId !== undefined) answered.add(factId);
  const blocking = new Map<string, string>();
  const changed = new Set<string>();
  const notInPlay = new Set<string>();
  for (const issue of checked.issues) {
    if (issue.factId === null) continue;
    if (issue.blocking && !blocking.has(issue.factId)) blocking.set(issue.factId, issue.message);
    if (issue.kind === "conflict" && issue.with === null) changed.add(issue.factId);
    if (issue.kind === "not-in-play") notInPlay.add(issue.factId);
  }
  const dispositions = new Map<string, Disposition>();
  for (const disposition of checked.dispositions) if (!dispositions.has(disposition.factId)) dispositions.set(disposition.factId, disposition);

  const where = (fact: Fact) => {
    const quote = findQuote(submission, fact.quote);
    return { quote, excerpt: quote === null ? fact.quote : submission.slice(quote.start, quote.end) };
  };

  const groups = new Map<string, PageGroup>();
  const unused: UnusedFact[] = [];
  const withIssue: IssueFact[] = [];
  for (const fact of checked.facts) {
    if (inDecision.has(fact.id)) continue;
    const disposition = dispositions.get(fact.id);
    if (disposition === undefined) continue;
    if (disposition.state === "not relevant" || disposition.state === "replaced") {
      unused.push({ id: fact.id, label: fact.label, ...where(fact), state: disposition.state, reason: disposition.reason });
      continue;
    }
    const message = blocking.get(fact.id);
    if (message !== undefined) {
      withIssue.push({ id: fact.id, label: fact.label, ...where(fact), message });
      continue;
    }
    if (disposition.state !== "mapped") continue;
    if (notInPlay.has(fact.id)) {
      unused.push({ id: fact.id, label: fact.label, ...where(fact), state: "not in play", reason: NOT_IN_PLAY });
      continue;
    }
    if (!answered.has(fact.id) && !changed.has(fact.id)) continue;
    const question = questionOf(disposition.destination, behaviours, byName);
    const page = question === null ? COVER_PAGE : { pageId: question.pageId, title: titles.get(question.pageId) ?? question.pageId };
    const group = groups.get(page.pageId) ?? { ...page, facts: [] };
    groups.set(page.pageId, group);
    group.facts.push({
      id: fact.id,
      label: fact.label,
      ...where(fact),
      formName: question?.name ?? null,
      questionText: question?.text ?? null,
      value: shownValue(disposition.value, question?.name ?? null, labels),
      conversion: disposition.conversion ?? null,
      changedByYou: changed.has(fact.id),
    });
  }
  // The pages in set order, then the cover dates.
  const order = [...pages.map((page) => page.pageId), COVER_PAGE.pageId];
  const grouped = [...groups.values()].sort((a, b) => order.indexOf(a.pageId) - order.indexOf(b.pageId));
  const mapped = grouped.reduce((sum, group) => sum + group.facts.length, 0);
  return {
    counts: {
      facts: checked.facts.length,
      mapped,
      needYou: decisions.filter((decision) => decision.closed === null).length,
      notRelevant: unused.filter((item) => item.state !== "not in play").length,
      withIssue: withIssue.length,
    },
    pages: grouped,
    unused,
    withIssue,
  };
}
