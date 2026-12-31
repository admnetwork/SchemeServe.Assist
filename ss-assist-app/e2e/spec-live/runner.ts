import { closeLists, openLists } from "./closed-lists";
import { callLines, totalsOf, type CallLine, type CallTotals, type ModelCall } from "./model-calls";
import type { OpenPoint } from "./page-state";
import { newMemory, type PolicyName } from "./policy";
import { builtParts, type Post, type SentDocument } from "./records";
import { LEFT_OUT, STILL_OPEN, type Step, type StepContext } from "./steps";

// Runs the steps in order, and saves what each one left: the picture and the text of the page, the console errors, the failed requests,
// the time, and the calls of the model. It saves run.json after each step, so a run that breaks keeps what it has.

export type StepReport = { step: string; ok: boolean; error?: string; seconds: number; model: CallTotals; consoleErrors: string[]; failedRequests: string[]; notes: Record<string, unknown> };
export type RunReport = { file: string; startedAt: string; ok: boolean; failedStep: string | null; seconds: number; model: CallTotals; policy: PolicyName; calls: CallLine[]; refusedRequests: string[]; leftOut: (OpenPoint & { step: string })[]; stillOpen: (OpenPoint & { step: string })[]; steps: StepReport[] };

export type RunnerDeps = Omit<StepContext, "note" | "picture" | "memory"> & {
  calls: readonly ModelCall[];
  // The lists grow during the run. Each step gets its own part.
  consoleErrors: readonly string[];
  failedRequests: readonly string[];
  // The limit for the full run. The model calls cost money, so a run must not go on with no end.
  limitMs?: number;
  picture: (name: string) => Promise<void>;
  log: (text: string) => void;
};

export const LIMIT_MS = 30 * 60_000;

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));
const secondsOf = (ms: number) => Math.round(ms / 100) / 10;
const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

export async function runSteps(steps: readonly Step[], deps: RunnerDeps): Promise<RunReport> {
  const { calls, consoleErrors, failedRequests, picture, log, limitMs = LIMIT_MS, ...given } = deps;
  const { now, core, screen, save } = given;
  const start = now();
  const check = () => {
    given.check();
    if (now() - start > limitMs) throw new Error(`The run reached its limit of ${Math.round(limitMs / 60_000)} minutes.`);
  };
  const context = { ...given, check, memory: newMemory() };
  const report: RunReport = { file: context.file.split(/[\\/]/).at(-1) ?? "", startedAt: new Date(start).toISOString(), ok: false, failedStep: null, seconds: 0, model: totalsOf([]), policy: given.policy, calls: [], refusedRequests: [], leftOut: [], stillOpen: [], steps: [] };
  for (const [index, { name, run }] of steps.entries()) {
    const [from, errorsAt, requestsAt] = [now(), consoleErrors.length, failedRequests.length];
    const callsBefore = calls.length;
    const notes: Record<string, unknown> = {};
    const fileName = `${String(index + 1).padStart(2, "0")}-${name.replaceAll(" ", "-")}`;
    log(`${index + 1} of ${steps.length}: ${name}`);
    let error: string | undefined;
    try {
      await run({ ...context, note: (key, value) => (notes[key] = value), picture: (own) => picture(`${fileName}-${own.replaceAll(" ", "-")}.png`) });
      check();
    } catch (failure) {
      error = messageOf(failure);
    }
    const seconds = secondsOf(now() - from);
    const { [STILL_OPEN]: open = [], [LEFT_OUT]: out = [], ...others } = notes;
    report.leftOut.push(...(out as OpenPoint[]).map((one) => ({ step: name, ...one })));
    report.stillOpen.push(...(open as OpenPoint[]).map((one) => ({ step: name, ...one })));
    // A page that is broken must not hide the reason of the failure.
    // The picture shows the page of the person. The text has the closed lists too, and the next step gets the page with these lists closed.
    let opened: string[] = [];
    const parts = [
      () => picture(`${fileName}.png`),
      async () => void (opened = await openLists(screen)),
      async () => save(`${fileName}.txt`, (await screen.read()).text),
      () => closeLists(screen, opened),
    ];
    for (const keep of parts) {
      await keep().catch((failure: unknown) => {
        others["not saved"] = messageOf(failure);
      });
    }
    report.steps.push({ step: name, ok: error === undefined, ...(error === undefined ? {} : { error }), seconds, model: totalsOf(calls.slice(callsBefore)), consoleErrors: consoleErrors.slice(errorsAt), failedRequests: failedRequests.slice(requestsAt), notes: others });
    Object.assign(report, { ok: error === undefined && index === steps.length - 1, failedStep: error === undefined ? null : name, seconds: secondsOf(now() - start), model: totalsOf(calls), calls: callLines(calls, start), refusedRequests: [...core.refused] });
    save("run.json", json(report));
    save("posts.json", json(core.posts));
    save("overview.txt", overviewText(report, core.posts, core.documents()));
    if (error !== undefined) {
      log(`The step "${name}" failed: ${error}`);
      break;
    }
  }
  return report;
}

export function reportText({ ok, failedStep, seconds, model, steps, leftOut, stillOpen }: RunReport): string {
  const notes = steps.at(-1)?.notes ?? {};
  const cost = `${model.calls} model calls, ${model.promptTokens} tokens in, ${model.completionTokens} tokens out, USD ${model.usd.toFixed(2)}${model.withoutUsage === 0 ? "" : ` (${model.withoutUsage} calls gave no count)`}`;
  const errors = steps.reduce((sum, { consoleErrors, failedRequests }) => sum + consoleErrors.length + failedRequests.length, 0);
  return [
    ok ? "The run is complete." : `The run stopped at the step "${failedStep}": ${steps.at(-1)?.error}`,
    `${seconds} seconds, ${cost}`,
    `Console errors and failed requests: ${errors}`,
    ...steps.map((one) => `  ${one.ok ? "ok" : "FAILED"}  ${one.step}: ${one.seconds} seconds, ${one.model.calls} calls`),
    ...(stillOpen.length === 0 ? [] : ["What the person still sees as open or missing:", ...stillOpen.map(({ step, place, text }) => `  ${step}, ${place}: ${text}`)]),
    ...(leftOut.length === 0 ? [] : [`Left out: ${leftOut.length} parts of the specification. See overview.txt.`]),
    ...("records" in notes ? [`Records: ${JSON.stringify(notes.records)}`] : []),
  ].join("\n");
}

// What was built, what was left out, and what is open, for a person who compares it with the specification. The run has no answer key.
export function overviewText(report: RunReport, posts: readonly Post[], documents: readonly SentDocument[]): string {
  const { file, ok, failedStep, steps, leftOut, stillOpen } = report;
  const pointLines = (points: readonly OpenPoint[]) => [...new Set(points.map(({ place, text }) => `${place}: ${text}`))];
  const choices = steps.flatMap(({ notes }) => (Array.isArray(notes.choices) ? (notes.choices as { decision: string; choice: string }[]) : []));
  const part = (title: string, lines: readonly string[]) => ["", title, ...(lines.length === 0 ? ["  nothing"] : lines.map((line) => `  ${line}`))];
  const built = builtParts(posts, documents);
  return `${[
    `The result of the run on ${file}. Nothing compares it with an answer key.`,
    ok ? "The run is complete." : failedStep === null ? "The run is not complete." : `The run stopped at the step "${failedStep}": ${steps.at(-1)?.error}`,
    "",
    "WHAT WAS BUILT",
    ...(posts.length === 0 ? ["  The import wrote nothing. The text of the page of each step shows the build."] : built.flatMap(({ title, lines }) => part(title, lines))),
    ...part("WHAT WAS LEFT OUT", pointLines(leftOut)),
    ...part("WHAT IS OPEN", pointLines(stillOpen)),
    ...part("THE CHOICES OF THE RUN", choices.map(({ decision, choice }) => `${choice} <- ${decision}`)),
  ].join("\n")}\n`;
}
