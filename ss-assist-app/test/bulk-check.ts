import type { GeneratedAnswers, Verdict } from "../src/domain/synthetic/answers";
import type { MadeSet } from "../src/domain/synthetic/make-sets";

// A made-up answer set for the tests of the bulk check. It has only the parts that the check reads.
export function madeSet(number: number, verdict: Verdict = "valid", over: Partial<GeneratedAnswers> = {}): MadeSet {
  const answers: GeneratedAnswers = {
    verdict,
    answers: [{ questionName: "BuildingSum", value: `${number}000` }],
    blank: [],
    unfilled: [],
    fixedIssues: [],
    fixedNotes: [],
    failures: verdict === "invalid" ? [{ name: "BuildingSum", problem: "fails", rule: "number", detail: null }] : [],
    stable: true,
    stop: null,
    passes: 1,
    changing: [],
    ...over,
  };
  return { number, answers } as unknown as MadeSet;
}
