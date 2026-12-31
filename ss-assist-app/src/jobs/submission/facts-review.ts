import type { QuestionPageRows } from "../../domain/ingest/all-questions";
import type { Decision, DecisionKind } from "../../domain/ingest/resolve";
import type { IssueFact, ReviewModel } from "../../domain/ingest/review";
import type { ManualRow } from "../../domain/ingest/manual-rows";
import type { LookupState, PickActions } from "./decision-words";
import { answeredText, doneLine, reviewText } from "./review-text";
import type { ReviewRow } from "./submission-state";
import type { Ingest } from "./useIngest";

// The logic of the facts review: the counts of the open decisions, the marks of the person, and the copy as text.

// The kinds in the order of the open count line, each with its singular and plural word.
const KIND_WORDS: [DecisionKind, string, string][] = [
  ["misfit", "misfit", "misfits"],
  ["conflict", "conflict", "conflicts"],
  ["gate", "gate", "gates"],
  ["required", "required", "required"],
  ["invalid", "invalid", "invalid"],
  ["derive", "derived value", "derived values"],
  ["of-which", '"of which" amount', '"of which" amounts'],
  ["answers", "fact with answers", "facts with answers"],
  ["conversion", "unproven conversion", "unproven conversions"],
];

// The open decisions, their count by kind in words, and the count of each kind of proposal that one action accepts.
export function openSummary(rows: readonly ReviewRow[]) {
  const open = rows.filter((item) => item.view.open);
  const byKind = KIND_WORDS.flatMap(([kind, one, many]) => {
    const n = open.filter((item) => item.decision.kind === kind).length;
    return n === 0 ? [] : [`${n} ${n === 1 ? one : many}`];
  });
  const clefChoices = open.filter((item) => item.decision.clef?.preselected === true).length;
  const derivedChoices = open.filter((item) => item.decision.derived !== null && item.decision.derived.by === undefined).length;
  const conventionChoices = open.filter((item) => item.decision.convention !== null).length;
  return { open, byKind, clefChoices, derivedChoices, conventionChoices };
}

// A mark counts only for the issues that it resolved (review R4 of Task 9n).
export function isMarked(item: IssueFact, notNeeded: ReadonlyMap<string, string>): boolean {
  return notNeeded.get(item.id) === item.issueKey;
}

// The facts that the person did not mark (Task 9n), for "Mark all as not needed".
export function unmarkedIds(items: readonly IssueFact[], notNeeded: ReadonlyMap<string, string>): string[] {
  return items.filter((item) => !isMarked(item, notNeeded)).map((item) => item.id);
}

// The counts of a group in its summary (Task 9ac): "(27)", or "(27, 3 marked)" when the person marked some facts.
export function groupCounts(total: number, marked = 0): string {
  return marked === 0 ? `(${total})` : `(${total}, ${marked} marked)`;
}

// The line of a closed decision.
export function doneLineOf({ decision, view }: ReviewRow): string {
  return doneLine(decision, view) ?? `D${decision.number} ${view.name}`;
}

// The key of the decision that the person just closed, from the places of the decisions before and now (true is done). focused is
// the key of the decision that has the focus. Undefined when no answer of the person closed a decision, because code and Clef can
// close one too. Null when the person closed more than one with one press.
export function lastAnswered(rows: readonly ReviewRow[], before: ReadonlyMap<string, boolean>, now: ReadonlyMap<string, boolean>, focused: string | null): string | null | undefined {
  const answered = rows.filter(({ decision: { key, closed } }) => before.get(key) === false && now.get(key) === true && closed?.source === "person");
  const [first] = answered;
  if (first === undefined) return undefined;
  if (answered.some(({ decision }) => decision.key === focused)) return focused;
  // One answer can close two decisions of the same question.
  return answered.every(({ view }) => view.name === first.view.name) ? first.decision.key : null;
}

// The line in the place of the last answered decision.
export function answeredLine({ decision, view }: ReviewRow): string {
  return `D${decision.number} answered: ${answeredText(decision, view) ?? ""}`;
}

// The options of the data lookup of a decision or a row. Undefined for a control with no lookup.
export function lookupOf(lookups: ReadonlyMap<number, LookupState>, { control }: Pick<Decision | ManualRow, "control">): LookupState | undefined {
  return control.kind === "lookup" && control.lookupId !== null ? lookups.get(control.lookupId) : undefined;
}

// The first text of "Add a value to this list": the value of the submission that no option matches, or the value of the
// body that SchemeServe did not find in the lookup, such as a default.
export function seedOf(decision: Decision, pages: readonly QuestionPageRows[]): string {
  if (decision.kind === "invalid") return pages.flatMap((page) => page.rows).find((row) => row.name.toLowerCase() === decision.name.toLowerCase())?.values[decision.name] ?? "";
  return decision.kind === "misfit" || decision.kind === "conversion" ? decision.value : "";
}

// The actions of the answers of an "answers" decision (Task 9aa).
export function pickActions(ingest: Pick<Ingest, "acceptPick" | "declinePick" | "undoPick" | "acceptAllPicks">, decisionKey: string): PickActions {
  return {
    accept: (key) => ingest.acceptPick(decisionKey, key),
    decline: ingest.declinePick,
    undo: (key) => ingest.undoPick(decisionKey, key),
    acceptAll: () => ingest.acceptAllPicks(decisionKey),
  };
}

// The review as text (Task 9q, sub-task 3). Task 9ad: it also names the sources, the extract counts, the failed units, and
// the dropped facts. Task 35: and each answer of the body that the quote request sends, with its source. It goes to the
// clipboard only, on the click.
export function reviewCopy({ state, quote, reviewRows, notNeeded }: Pick<Ingest, "state" | "quote" | "reviewRows" | "notNeeded">, review: ReviewModel): string {
  const run = state.kind === "ready" ? state.review?.run : undefined;
  const sources = state.kind === "ready" ? { submission: state.submission ?? undefined, calls: run?.calls, titles: run?.titles, body: quote?.sourcedBody, changesOnly: quote?.adjustment !== undefined } : {};
  return reviewText(review, reviewRows, notNeeded, sources);
}
