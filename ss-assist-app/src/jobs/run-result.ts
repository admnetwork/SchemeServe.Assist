import type { Step, StepResult, StepState } from "../domain/proposal";

// How a run after Confirm ended, for the banner of the result (Q3 and Q4 of slice 19, artboards C06, C07, A09, and A10). The
// submission, the cases, and the scheme edit use these words. Only a run whose included steps are all done, with no difference in
// a read-back, gets the look of a success.

// The look of the banner. "warning" is for a held step, and for a run with a part that is not done or not checked.
export type ResultTone = "all-done" | "warning" | "stop" | "unknown-outcome";
export type ResultBanner = { tone: ResultTone; text: string };

// Who pressed Confirm, and when. by is absent when Assist did not read the name.
export type SignOff = { by?: string; at: string };

export type SignOffUnit = "change" | "step";

const count = (n: number, unit: SignOffUnit) => `${unit}${n === 1 ? "" : "s"}`;

export function signOffText(by: string | undefined, time: string, environment: string, included: number, of: number, unit: SignOffUnit): string {
  return `Confirmed ${by === undefined ? "" : `by ${by} `}at ${time} on ${environment}. ${included} of ${of} ${count(of, unit)} ${of === 1 ? "was" : "were"} included.`;
}

type NotDone = Exclude<StepState, "done">;

const HEAD: Readonly<Record<NotDone, string>> = { failed: "Failed", held: "Held", "not run": "Not run", "outcome unknown": "Outcome unknown" };
const TONE: Readonly<Record<NotDone, ResultTone>> = { failed: "stop", held: "warning", "not run": "stop", "outcome unknown": "unknown-outcome" };
const OTHER: Readonly<Record<NotDone, (n: number) => string>> = {
  failed: (n) => `Step ${n} failed.`,
  held: (n) => `Step ${n} is held.`,
  "not run": (n) => `Step ${n} did not run.`,
  "outcome unknown": (n) => `The outcome of step ${n} is unknown.`,
};

export const firstLine = (result: StepResult | undefined): string | undefined => result?.message?.split("\n")[0];

type BannerInput = {
  steps: readonly Pick<Step, "n">[];
  results: readonly StepResult[];
  isIncluded: (n: number) => boolean;
  environment: string;
  unit: SignOffUnit;
};

// The banner names the first step that is not done, as the strip does, and then each other one. A step with no result did not
// run. The banner of a proposal with one step also has the message of the step.
export function runBanner({ steps, results, isIncluded, environment, unit }: BannerInput): ResultBanner {
  const of = steps.length;
  const ended = steps.map(({ n }) => {
    const result = results.find((item) => item.n === n);
    return { n, state: result?.state ?? ("not run" as const), differs: result?.check === "differs", message: firstLine(result) };
  });
  const included = ended.filter(({ n }) => isIncluded(n));
  const done = included.filter(({ state }) => state === "done");
  const leftOut = ended.filter(({ n }) => !isIncluded(n)).map(({ n }) => `You left out step ${n}, so it did not run.`);
  const notDone = included.flatMap(({ n, state, message }) => (state === "done" ? [] : [{ n, state, message }]));
  const [first, ...others] = notDone;
  const message = of === 1 ? ended[0]?.message : undefined;
  const text = (parts: readonly (string | undefined)[]) => parts.filter((part) => part !== undefined).join(" ");

  if (first === undefined) {
    const differs = done.filter((step) => step.differs).map(({ n }) => `The read-back of step ${n} differs.`);
    return {
      tone: differs.length === 0 && done.length > 0 ? "all-done" : "warning",
      text: text([`${done.length} of ${of} ${count(of, unit)} done on ${environment}.`, message, ...differs, ...leftOut]),
    };
  }
  const head = of === 1 ? `${HEAD[first.state]}.` : first.state === "not run" ? `Step ${first.n} of ${of} did not run.` : `${HEAD[first.state]} at step ${first.n} of ${of}.`;
  const kept = done.length === 0 ? undefined : done.length === 1 ? `Step ${done[0]?.n} is done, and Assist did not undo it.` : `${done.length} steps are done, and Assist did not undo them.`;
  const tone = notDone.some(({ state }) => state === "failed") ? "stop" : TONE[first.state];
  return { tone, text: text([head, message, kept, ...others.map(({ n, state }) => OTHER[state](n)), ...leftOut]) };
}
