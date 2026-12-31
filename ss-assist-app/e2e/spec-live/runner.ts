import { totalsOf, type CallTotals, type ModelCall } from "./model-calls";
import type { Step, StepContext } from "./steps";

// Runs the steps in order, and saves what each one left: the picture and the text of the page, the console errors, the failed requests,
// the time, and the calls of the model. It saves run.json after each step, so a run that breaks keeps what it has.

export type StepReport = { step: string; ok: boolean; error?: string; seconds: number; model: CallTotals; consoleErrors: string[]; failedRequests: string[]; notes: Record<string, unknown> };
export type RunReport = { file: string; startedAt: string; ok: boolean; failedStep: string | null; seconds: number; model: CallTotals; refusedRequests: string[]; steps: StepReport[] };

export type RunnerDeps = Omit<StepContext, "note"> & {
  calls: readonly ModelCall[];
  // The lists grow during the run. Each step gets its own part.
  consoleErrors: readonly string[];
  failedRequests: readonly string[];
  picture: (name: string) => Promise<void>;
  save: (name: string, text: string) => void;
  log: (text: string) => void;
};

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));
const secondsOf = (ms: number) => Math.round(ms / 100) / 10;
const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

export async function runSteps(steps: readonly Step[], deps: RunnerDeps): Promise<RunReport> {
  const { calls, consoleErrors, failedRequests, picture, save, log, ...context } = deps;
  const { now, core, screen, check } = context;
  const start = now();
  const report: RunReport = { file: context.file.split(/[\\/]/).at(-1) ?? "", startedAt: new Date(start).toISOString(), ok: false, failedStep: null, seconds: 0, model: totalsOf([]), refusedRequests: [], steps: [] };
  for (const [index, { name, run }] of steps.entries()) {
    const [from, errorsAt, requestsAt] = [now(), consoleErrors.length, failedRequests.length];
    const callsBefore = calls.length;
    const notes: Record<string, unknown> = {};
    log(`${index + 1} of ${steps.length}: ${name}`);
    let error: string | undefined;
    try {
      await run({ ...context, note: (key, value) => (notes[key] = value) });
      check();
    } catch (failure) {
      error = messageOf(failure);
    }
    const seconds = secondsOf(now() - from);
    const fileName = `${String(index + 1).padStart(2, "0")}-${name.replaceAll(" ", "-")}`;
    // A page that is broken must not hide the reason of the failure.
    for (const keep of [() => picture(`${fileName}.png`), async () => save(`${fileName}.txt`, (await screen.read()).text)]) {
      await keep().catch((failure: unknown) => {
        notes["not saved"] = messageOf(failure);
      });
    }
    report.steps.push({ step: name, ok: error === undefined, ...(error === undefined ? {} : { error }), seconds, model: totalsOf(calls.slice(callsBefore)), consoleErrors: consoleErrors.slice(errorsAt), failedRequests: failedRequests.slice(requestsAt), notes });
    Object.assign(report, { ok: error === undefined && index === steps.length - 1, failedStep: error === undefined ? null : name, seconds: secondsOf(now() - start), model: totalsOf(calls), refusedRequests: [...core.refused] });
    save("run.json", json(report));
    save("posts.json", json(core.posts));
    if (error !== undefined) {
      log(`The step "${name}" failed: ${error}`);
      break;
    }
  }
  return report;
}

export function reportText({ ok, failedStep, seconds, model, steps }: RunReport): string {
  const notes = steps.at(-1)?.notes ?? {};
  const cost = `${model.calls} model calls, ${model.promptTokens} tokens in, ${model.completionTokens} tokens out, USD ${model.usd.toFixed(2)}${model.withoutUsage === 0 ? "" : ` (${model.withoutUsage} calls gave no count)`}`;
  const errors = steps.reduce((sum, { consoleErrors, failedRequests }) => sum + consoleErrors.length + failedRequests.length, 0);
  return [
    ok ? "The run is complete." : `The run stopped at the step "${failedStep}": ${steps.at(-1)?.error}`,
    `${seconds} seconds, ${cost}`,
    `Console errors and failed requests: ${errors}`,
    ...steps.map((one) => `  ${one.ok ? "ok" : "FAILED"}  ${one.step}: ${one.seconds} seconds, ${one.model.calls} calls`),
    ...("records" in notes ? [`Records: ${JSON.stringify(notes.records)}`] : []),
  ].join("\n");
}
