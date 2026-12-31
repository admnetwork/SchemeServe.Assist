import { plural } from "../text";
import type { IngestState } from "./submission-state";
import type { Ingest } from "./useIngest";
import type { QuoteWrite } from "./useQuoteWrite";

// The status of a submission as a whole: the count of its open decisions, the words of its stages, and the decision of a
// question that the check names.

// The number of the decision row of an invalid question, by its name or a part name, with no regard to case.
export function decisionOf(rows: readonly DecisionTarget[], name: string): number | null {
  const key = name.toLowerCase();
  const row = rows.find((item) => item.name.toLowerCase() === key || item.parts.some((part) => part.name.toLowerCase() === key));
  return row === undefined ? null : row.number;
}

// A decision row as the validation status links to it.
export type DecisionTarget = { number: number; name: string; parts: readonly { name: string }[] };

// Each decision that the check can name. With a review, its decisions. Else the rows of the manual form.
export function decisionTargets({ review, reviewRows, rows }: Pick<Ingest, "review" | "reviewRows" | "rows">): DecisionTarget[] {
  return review !== null
    ? reviewRows.map(({ decision }) => ({ number: decision.number, name: decision.name, parts: decision.parts }))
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

// The Act stage. open is the count of the open decisions.
export function actStatus(state: IngestState, open: number): string {
  if (state.kind === "empty") return "waiting for a submission";
  if (state.kind === "ready") return `${plural(open, "decision", "decisions")} open`;
  if (state.kind === "failed") return "stopped";
  if (state.kind === "mapping") return "the model maps the submission";
  return state.kind === "cleaning" ? "waiting for your clean copy" : "waiting";
}

// The Apply stage.
export function applyStatus(quote: QuoteWrite | undefined): string {
  if (quote === undefined) return "nothing to apply";
  if (!quote.writable) return "not available on live";
  if (quote.progress?.kind === "running") return "running";
  // After the run, the state of step 1: done, held, failed, not run, or outcome unknown (artboards S08 and S09).
  if (quote.progress?.kind === "finished") return quote.progress.run.result.steps[0]?.state ?? "not run";
  if (quote.outdated) return "blocked";
  return quote.proposal === null ? "waiting for a Valid check" : "waiting for Confirm";
}

// The three stages, each with its words, and whether it is done and is the one in progress.
export function submissionStages(ingest: Pick<Ingest, "state" | "sources" | "review" | "rows">, quote: QuoteWrite | undefined) {
  const { state } = ingest;
  const open = openDecisions(ingest);
  const sources = ingest.sources.length;
  const progress = quote?.progress;
  return [
    { name: "Load", status: `${plural(sources, "source", "sources")} read`, done: sources > 0, current: state.kind === "loading" },
    {
      name: "Act",
      status: actStatus(state, open),
      done: state.kind === "ready" && open === 0,
      current: state.kind === "ready" || state.kind === "mapping" || state.kind === "cleaning",
    },
    {
      name: "Apply",
      status: applyStatus(quote),
      done: progress?.kind === "finished" && progress.run.result.steps[0]?.state === "done",
      current: quote !== undefined && quote.proposal !== null && progress?.kind !== "finished",
    },
  ];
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
