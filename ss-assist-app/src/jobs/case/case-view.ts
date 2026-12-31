import type { CaseQuestions } from "./useCaseQuestions";
import type { OpenCase, OpenCaseState } from "./useOpenCase";

// What each view of the open case shows about its reads.

// What Assist never reads for a case, as in C03. Context always lists them as not read. Slice 7 Task 21 removed the
// documents line: the card "Documents on the case" lists them on Show.
export const CASE_NOT_READ = ["Notes and diary entries on the case not read."] as const;

// The question set source of the answers, when Assist read one for this case.
export function setSourceOf(questions: CaseQuestions) {
  return questions.kind === "read" ? questions.source : null;
}

// The count of the sources that Context lists for the open case. The loop strip says "<n> sources read".
export function caseSourceCount(openCase: OpenCase, questions: CaseQuestions): number {
  return openCase.sources.length + (setSourceOf(questions) ? 1 : 0);
}

// What the strip says about the reads of a status proposal. It agrees with Context: the count of its sources, a new read that goes
// on, or no open case. It never says "0 sources read" while Assist reads the case again.
export type CaseLoad = number | "reading" | "not open";

export function caseLoad(state: OpenCaseState, questions: CaseQuestions): CaseLoad {
  if (state.kind === "open") return caseSourceCount(state.openCase, questions);
  return state.kind === "reading" ? "reading" : "not open";
}

// The lines of Context for what Assist did not read.
export function caseNotRead(openCase: OpenCase, questions: CaseQuestions): string[] {
  return [...openCase.notRead, ...(questions.kind === "not-read" ? [questions.text] : []), ...CASE_NOT_READ];
}

// The record of the history that a status change acts on. Only a whole history gives a latest record (history.ts). Without it,
// no record is the latest.
export function latestRecordId(openCase: OpenCase): number | null {
  return openCase.history?.latest?.caseRecordId ?? null;
}
