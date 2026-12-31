import { plural } from "../text";
import type { IssueFact } from "../../domain/ingest/review";
import { unmarkedIds } from "./facts-review";
import { changeCount } from "./quote-words";
import type { ReviewRow } from "./submission-state";
import type { Ingest } from "./useIngest";
import type { QuoteWrite } from "./useQuoteWrite";

// The status of a submission as a whole: the count of its open decisions, the words of its stages, and the decision of a
// question that the check names.

// The number of the decision row of an invalid question, by its name or a part name, with no regard to case.
export function decisionOf(rows: readonly DecisionTarget[], name: string): number | null {
  const key = name.toLowerCase();
  const row = rows.find((item) => item.name.toLowerCase() === key) ?? rows.find((item) => item.parts.some((part) => part.name.toLowerCase() === key));
  return row === undefined ? null : row.number;
}

// A decision row as the validation status links to it.
export type DecisionTarget = { number: number; name: string; parts: readonly { name: string }[] };

// The names that a decision fills. The name of an "answers" decision is the label of its fact, so its answers give the names.
function targetOf(decision: ReviewRow["decision"]): DecisionTarget {
  const { number, name, parts } = decision;
  if (decision.kind !== "answers") return { number, name, parts };
  return { number, name: "", parts: [...parts, ...decision.picks.flatMap((pick) => (pick.done === "declined" ? [] : [{ name: pick.name }, ...pick.given]))] };
}

// Each decision that the check can name. With a review, its decisions. Else the rows of the manual form.
export function decisionTargets({ review, reviewRows, rows }: Pick<Ingest, "review" | "reviewRows" | "rows">): DecisionTarget[] {
  return review !== null
    ? reviewRows.map(({ decision }) => targetOf(decision))
    : rows.map((row, index) => ({ number: index + 1, name: row.name, parts: row.parts }));
}

// The open rows whose answer the check refused, in the order of their numbers (P25 of slice 19).
export function refusedRows({ review, reviewRows, rows }: Pick<Ingest, "review" | "reviewRows" | "rows">): number[] {
  return review !== null
    ? reviewRows.filter(({ view }) => view.open && (view.status === "refused" || view.kind === "invalid")).map(({ decision }) => decision.number)
    : rows.flatMap((row, index) => (row.open && row.message !== null && (row.byPerson || row.kind === "invalid") ? [index + 1] : []));
}

// The links of a refused row: the next refused row, or null when no other row is refused. Undefined for any other row.
export function refusedLinks(refused: readonly number[], n: number): { next: number | null } | undefined {
  if (!refused.includes(n)) return undefined;
  const next = refused.find((other) => other > n) ?? refused[0]!;
  return { next: next === n ? null : next };
}

export function openDecisions({ review, rows }: Pick<Ingest, "review" | "rows">): number {
  return review !== null ? review.counts.needYou : rows.filter((row) => row.open).length;
}

// A review of the original text sends nothing more to a model while the data choice asks for a clean copy.
export function canRetry({ needsClean, cleanReview }: Pick<Ingest, "needsClean" | "cleanReview">): boolean {
  return !needsClean || cleanReview !== null;
}

// The groups of the review whose facts block Confirm until the person marks each one.
export type FactGroup = "issues" | "notMapped" | "unplaced";
export type OpenFacts = { group: FactGroup; count: number; text: string };

const FACT_GROUP_TEXT: Readonly<Record<FactGroup, string>> = { issues: "with an issue", notMapped: "with no question", unplaced: "of a failed unit" };

// The open facts of each group, for the Act stage (P27 of slice 19). A group with no open fact has no entry.
export function openFactGroups({ review, notNeeded }: Pick<Ingest, "review" | "notNeeded">): OpenFacts[] {
  if (review === null) return [];
  const groups: [FactGroup, readonly IssueFact[]][] = [["issues", review.withIssue], ["notMapped", review.notMapped], ["unplaced", review.unplaced]];
  return groups.flatMap(([group, items]) => {
    const count = unmarkedIds(items, notNeeded).length;
    return count === 0 ? [] : [{ group, count, text: `${plural(count, "fact", "facts")} ${FACT_GROUP_TEXT[group]}` }];
  });
}

export type StageView = { name: string; status: string; done: boolean; current: boolean; state?: "busy" | "blocked" | "stopped" | "none"; facts?: OpenFacts[] };

type StageInput = Pick<Ingest, "state" | "sources" | "review" | "reviewRows" | "rows" | "check" | "notNeeded" | "requestIssues" | "leftOut" | "cleanReview" | "outdated">;

// The other open work of the person that blocks Confirm: the issues of a quote request, and the answers with a made-up value.
function otherOpenWork({ requestIssues, leftOut, cleanReview }: StageInput): string[] {
  const issues = requestIssues.filter((issue) => !leftOut.has(issue.key)).length;
  const madeUp = cleanReview?.madeUp.length ?? 0;
  return [...(issues === 0 ? [] : [`${plural(issues, "issue", "issues")} of the request open`]), ...(madeUp === 0 ? [] : [`${plural(madeUp, "made-up value", "made-up values")} open`])];
}

// The words and the mark of the Act stage (N5 of slice 19). The decisions that the person did not answer come first, then the
// questions that the check refuses, then the open facts and the other open work. It is done only when nothing of them is left, the
// check is Valid, and the scheme did not change since the read.
function actStage(ingest: StageInput, quote: QuoteWrite | undefined): Omit<StageView, "name" | "current"> {
  const { state, check } = ingest;
  if (state.kind === "empty") return { status: "waiting for a submission", done: false };
  if (state.kind === "failed") return { status: "stopped", done: false, state: "stopped" };
  if (state.kind === "cleaning") return { status: "waiting for your clean copy", done: false };
  if (state.kind === "loading") return { status: "waiting", done: false };
  if (state.kind === "mapping") {
    const { progress } = state;
    if (progress.step === "extract") return { status: "the model reads the facts", done: false, state: "busy" };
    return { status: progress.step === "units" ? `${progress.done} of ${plural(progress.total, "unit", "units")} done` : "Clef chooses options", done: false, state: "busy" };
  }
  const changes = quote === undefined ? 0 : changeCount(quote);
  const drafted = `${plural(changes, "change", "changes")} drafted`;
  // After Confirm, the answers are fixed, and the result is in the Apply stage.
  if (quote?.confirmed === true) return { status: drafted, done: true };
  const facts = openFactGroups(ingest);
  const withFacts = facts.length === 0 ? {} : { facts };
  const open = openDecisions(ingest);
  const unanswered = open - refusedRows(ingest).length;
  if (unanswered > 0) return { status: `${plural(open, "decision", "decisions")} open`, done: false, state: "blocked", ...withFacts };
  if (isOutdatedShown(ingest, quote)) return { status: "scheme changed, read it again", done: false, state: "blocked", ...withFacts };
  if (check.kind === "invalid") {
    const count = check.questions.length;
    return { status: count === 0 ? "check Invalid" : plural(count, "invalid question", "invalid questions"), done: false, state: "blocked", ...withFacts };
  }
  if (open > 0) return { status: `${plural(open, "decision", "decisions")} open`, done: false, state: "blocked", ...withFacts };
  if (check.kind === "checking") return { status: "checking", done: false, state: "busy", ...withFacts };
  if (check.kind !== "valid") return { status: "not checked", done: false, ...withFacts };
  const other = otherOpenWork(ingest);
  if (other.length > 0) return { status: other.join(", "), done: false, state: "blocked", ...withFacts };
  if (facts.length > 0) return { status: "Valid", done: false, state: "blocked", facts };
  return { status: changes === 0 ? "Valid" : `Valid, ${drafted}`, done: true };
}

// The words and the mark of the Apply stage. acts is the Act stage.
function applyStage(ingest: StageInput, quote: QuoteWrite | undefined, act: Pick<StageView, "state" | "facts">): Omit<StageView, "name" | "current"> {
  if (quote === undefined || ingest.state.kind === "empty") return { status: "nothing to apply", done: false };
  if (!quote.writable) return { status: "not available on live", done: false, state: "none" };
  if (quote.progress?.kind === "running") return { status: "running", done: false, state: "busy" };
  // After the run, the state of step 1: done, held, failed, not run, or outcome unknown (artboards S08 and S09). It is done only when
  // the file of step 2 is on the case too, and each read-back agrees.
  if (quote.progress?.kind === "finished") {
    const { steps } = quote.progress.run.result;
    const status = steps[0]?.state ?? "not run";
    if (status !== "done") return { status, done: false, state: "stopped" };
    const attach = quote.attachIncluded ? steps.find(({ n }) => n === 2) : undefined;
    if (attach !== undefined && attach.state !== "done") return { status: `quote done, file ${attach.state}`, done: false, state: "stopped" };
    if (steps[0]?.check === "differs" || attach?.check === "differs") return { status: "done, with differences", done: false, state: "stopped" };
    return { status, done: true };
  }
  if (ingest.state.kind !== "ready") return { status: "opens when Valid", done: false };
  if (quote.outdated || act.state === "blocked" || (quote.proposal !== null && quote.issues.some((issue) => issue.blocking))) return { status: "blocked", done: false, state: "blocked" };
  return { status: quote.proposal === null ? "opens when Valid" : "waiting for Confirm", done: false };
}

// The three stages, each with its words, its mark, and whether it is done and is the one in progress.
export function submissionStages(ingest: StageInput, quote: QuoteWrite | undefined): StageView[] {
  const { state } = ingest;
  const sources = ingest.sources.length;
  const act = actStage(ingest, quote);
  return [
    { name: "Load", status: `${plural(sources, "source", "sources")} read`, done: sources > 0, current: state.kind === "loading" },
    { name: "Act", ...act, current: state.kind === "ready" || state.kind === "mapping" || state.kind === "cleaning" },
    { name: "Apply", ...applyStage(ingest, quote, act), current: quote !== undefined && quote.proposal !== null && quote.progress?.kind !== "finished" },
  ];
}

const KIND_TITLE = { "new-business": "New business", adjustment: "Adjustment", renewal: "Renewal" } as const;

// The title of a submission after the drop (N4 of slice 19): the kind of the proposal, and the state of the proposal. The strip
// beside it says what blocks it. A submission has no proposal number, because it has no line in the history of proposals.
export function submissionTitle(ingest: StageInput & Pick<Ingest, "purpose">, quote: QuoteWrite | undefined): string {
  const { status, done, state } = applyStage(ingest, quote, actStage(ingest, quote));
  let words = "no proposal yet";
  if (state === "none") words = "no proposal on live";
  else if (quote?.progress !== undefined) words = done ? "done" : status;
  else if (quote !== undefined && quote.proposal !== null) words = state === "blocked" ? "proposal blocked" : "proposal ready";
  return `${KIND_TITLE[ingest.purpose]} from a submission: ${words}`;
}

type Confirmed = Pick<QuoteWrite, "confirmed"> | undefined;

// The notice of a Publish after the check. A quote that the person confirmed needs no new check.
export function isOutdatedShown({ outdated }: Pick<Ingest, "outdated">, quote: Confirmed): boolean {
  return outdated && quote?.confirmed !== true;
}

// The offer to map the submission with the model. A quote that the person confirmed has none, because a mapping starts again.
export function mapOfferShown({ mapOffer }: Pick<Ingest, "mapOffer">, quote: Confirmed): Ingest["mapOffer"] {
  return quote?.confirmed === true ? undefined : mapOffer;
}
