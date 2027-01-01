import { DEFAULT_LIMIT_MINUTES } from "../scripts/spec-live-limit.mjs";
import { closeLists, openLists } from "./closed-lists";
import { callLines, totalsOf, type CallLine, type CallTotals, type ModelCall } from "./model-calls";
import type { OpenPoint, PageState } from "./page-state";
import { newMemory, TEST_WORDING, type PolicyName } from "./policy";
import { basesOfPrices, builtParts, optionalQuestionsRead, type Post, type SentDocument } from "./records";
import { LEFT_OUT, NO_RATE_OPTIONS, OPPOSITE_CHECK, SETTING, EXAMPLES, notesAtStop, STAY_OPTIONAL, STILL_OPEN, TEST_WORDINGS, type Choice, type Step, type StepContext } from "./steps";

// Runs the steps in order, and saves what each one left: the picture and the text of the page, the console errors, the failed requests,
// the time, and the calls of the model. It saves run.json after each step, so a run that breaks keeps what it has.

// isNotStarted: the limit of the run came before the step did anything, so the step did not fail.
export type StepReport = { step: string; ok: boolean; isNotStarted?: true; error?: string; seconds: number; model: CallTotals; consoleErrors: string[]; failedRequests: string[]; notes: Record<string, unknown> };
// builtInPage: what the page showed as built, from the last step that showed it.
// failedStep: the step where the run stopped, also when that step was not started.
export type RunReport = { file: string; startedAt: string; ok: boolean; failedStep: string | null; seconds: number; model: CallTotals; policy: PolicyName; calls: CallLine[]; refusedRequests: string[]; builtInPage: PageState["builtParts"]; leftOut: (OpenPoint & { step: string })[]; stillOpen: (OpenPoint & { step: string })[]; steps: StepReport[] };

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

const LIMIT_MS = DEFAULT_LIMIT_MINUTES * 60_000;
const NOT_STARTED = "not started, limit reached";

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));
const secondsOf = (ms: number) => Math.round(ms / 100) / 10;
const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

export async function runSteps(steps: readonly Step[], deps: RunnerDeps): Promise<RunReport> {
  const { calls, consoleErrors, failedRequests, picture, log, limitMs = LIMIT_MS, ...given } = deps;
  const { now, core, screen, save } = given;
  const start = now();
  const isLate = () => now() - start > limitMs;
  // The looks of the current step. A step whose first look is too late did nothing.
  let [looks, isNotStarted] = [0, false];
  const check = () => {
    given.check();
    looks += 1;
    if (!isLate()) return;
    isNotStarted = looks === 1;
    throw new Error(`The run reached its limit of ${Math.round(limitMs / 60_000)} minutes.`);
  };
  const context = { ...given, check, memory: newMemory() };
  const report: RunReport = { file: context.file.split(/[\\/]/).at(-1) ?? "", startedAt: new Date(start).toISOString(), ok: false, failedStep: null, seconds: 0, model: totalsOf([]), policy: given.policy, calls: [], refusedRequests: [], builtInPage: [], leftOut: [], stillOpen: [], steps: [] };
  for (const [index, { name, run, showsResult }] of steps.entries()) {
    const [from, errorsAt, requestsAt] = [now(), consoleErrors.length, failedRequests.length];
    const callsBefore = calls.length;
    let notes: Record<string, unknown> = {};
    const fileName = `${String(index + 1).padStart(2, "0")}-${name.replaceAll(" ", "-")}`;
    log(`${index + 1} of ${steps.length}: ${name}`);
    let error: string | undefined;
    [looks, isNotStarted] = [0, isLate()];
    try {
      if (!isNotStarted) await run({ ...context, note: (key, value) => (notes[key] = value), picture: (own) => picture(`${fileName}-${own.replaceAll(" ", "-")}.png`) });
      // The limit does not count here: a step that did its work is complete, and the next one does not start.
      given.check();
    } catch (failure) {
      error = messageOf(failure);
    }
    if (isNotStarted) error = NOT_STARTED;
    const seconds = secondsOf(now() - from);
    // A page that is broken must not hide the reason of the failure.
    // The picture shows the page of the person. The text has the closed lists too, and the next step gets the page with these lists closed.
    let opened: string[] = [];
    const parts = [
      () => picture(`${fileName}.png`),
      async () => void (opened = await openLists(screen)),
      async () => {
        const state = await screen.read();
        save(`${fileName}.txt`, state.text);
        if (state.dialog === null) [context.memory.last, report.builtInPage] = [state, state.builtParts.length > 0 ? state.builtParts : report.builtInPage];
      },
      () => closeLists(screen, opened),
    ];
    for (const keep of parts) {
      await keep().catch((failure: unknown) => {
        notes["not saved"] = messageOf(failure);
      });
    }
    // A run that stops here still gives its result.
    if (error !== undefined && showsResult && context.memory.last !== undefined) notes = notesAtStop(name, notes, context.memory.last);
    const { [STILL_OPEN]: open = [], [LEFT_OUT]: out = [], ...others } = notes;
    report.leftOut.push(...(out as OpenPoint[]).map((one) => ({ step: name, ...one })));
    report.stillOpen.push(...(open as OpenPoint[]).map((one) => ({ step: name, ...one })));
    report.steps.push({ step: name, ok: error === undefined, ...(isNotStarted ? { isNotStarted } : {}), ...(error === undefined ? {} : { error }), seconds, model: totalsOf(calls.slice(callsBefore)), consoleErrors: consoleErrors.slice(errorsAt), failedRequests: failedRequests.slice(requestsAt), notes: others });
    Object.assign(report, { ok: error === undefined && index === steps.length - 1, failedStep: error === undefined ? null : name, seconds: secondsOf(now() - start), model: totalsOf(calls), calls: callLines(calls, start), refusedRequests: [...core.refused] });
    save("run.json", json(report));
    save("posts.json", json(core.posts));
    save("overview.txt", overviewText(report, core.posts, core.documents()));
    if (error !== undefined) {
      log(stopText(report));
      break;
    }
  }
  return report;
}

const stopText = ({ failedStep, steps }: RunReport) => {
  const last = steps.at(-1);
  return `The run stopped ${last?.isNotStarted ? "before" : "at"} the step "${failedStep}": ${last?.error}${last?.isNotStarted ? "." : ""}`;
};

const errorsOf = (steps: RunReport["steps"]) => steps.reduce((sum, { consoleErrors, failedRequests }) => sum + consoleErrors.length + failedRequests.length, 0);

export function reportText(report: RunReport): string {
  const { ok, seconds, model, steps, leftOut, stillOpen } = report;
  const notes = steps.at(-1)?.notes ?? {};
  const cost = `${model.calls} model calls, ${model.saved === 0 ? "" : `${model.saved} of them from the saved replies and ${model.calls - model.saved} from the model, `}${model.promptTokens} tokens in, ${model.completionTokens} tokens out, USD ${model.usd.toFixed(2)}${model.withoutUsage === 0 ? "" : ` (${model.withoutUsage} calls gave no count)`}`;
  const errors = errorsOf(steps);
  return [
    ok ? "The run is complete." : stopText(report),
    `${seconds} seconds, ${cost}`,
    `Console errors and failed requests: ${errors}. Failed model calls: ${model.failed}`,
    ...steps.map((one) => `  ${one.ok ? "ok" : one.isNotStarted ? NOT_STARTED : "FAILED"}  ${one.step}: ${one.seconds} seconds, ${one.model.calls} calls`),
    ...(stillOpen.length === 0 ? [] : ["What the person still sees as open or missing:", ...stillOpen.map(({ step, place, text }) => `  ${step}, ${place}: ${text}`)]),
    ...(leftOut.length === 0 ? [] : [`Left out: ${leftOut.length} parts of the specification. See overview.txt.`]),
    ...("records" in notes ? [`Records: ${JSON.stringify(notes.records)}`] : []),
  ].join("\n");
}

// The declines that Assist read and that the import does not create, from the last look of the page. SchemeServe can give a price for such a case.
const lostDeclines = (leftOut: readonly OpenPoint[]) =>
  leftOut.flatMap(({ place, text }) => (/^You left out /.test(place) ? (text.startsWith("Decline: ") ? [`Left out: ${text.slice("Decline: ".length)}`] : []) : /^Assist cannot build \d+ declines?\b/.test(place) ? [`Assist cannot build it: ${text}`] : []));

// What was built, what was left out, and what is open, for a person who compares it with the specification. The run has no answer key.
export function overviewText(report: RunReport, posts: readonly Post[], documents: readonly SentDocument[]): string {
  const { file, ok, failedStep, steps, builtInPage, leftOut, stillOpen } = report;
  const pointLines = (points: readonly OpenPoint[]) => [...new Set(points.map(({ place, text }) => `${place}: ${text}`))];
  const choices = steps.flatMap(({ notes }) => (Array.isArray(notes.choices) ? (notes.choices as Choice[]) : []));
  const part = (title: string, lines: readonly string[]) => ["", title, ...(lines.length === 0 ? ["  nothing"] : lines.map((line) => `  ${line}`))];
  const settings = choices.filter(({ kind }) => kind === SETTING);
  const built = builtParts(posts, documents);
  return `${[
    `The result of the run on ${file}. Nothing compares it with an answer key.`,
    ok ? "The run is complete." : failedStep === null ? "The run is not complete." : stopText(report),
    `Console errors and failed requests: ${errorsOf(steps)}. Failed model calls: ${report.model.failed}.`,
    ...part("DECLINES OF THE SPECIFICATION THAT THE BUILD DOES NOT HAVE", steps.some(({ notes }) => STAY_OPTIONAL in notes) ? lostDeclines(leftOut) : ["not known, because the run did not complete the hand over"]),
    ...part("ENDORSEMENTS WITH A TEST WORDING", steps.flatMap(({ notes }) => (notes[TEST_WORDINGS] as string[] | undefined) ?? []).map((one) => `${one}: "${TEST_WORDING}"`)),
    "",
    "WHAT WAS BUILT",
    ...(posts.length === 0
      ? ["  The import wrote nothing. The text of the page of each step shows the build.", ...builtInPage.flatMap(({ title, lines }) => part(`On the page: ${title}: ${lines.length}`, lines))]
      : built.flatMap(({ title, lines }) => part(title, lines))),
    ...part("WHAT WAS LEFT OUT", pointLines(leftOut)),
    ...part("WHAT IS OPEN", pointLines(stillOpen)),
    ...part("RULES THAT ANOTHER TEXT OF THE SPECIFICATION DOES NOT AGREE WITH", [
      steps.flatMap(({ notes }) => (notes[OPPOSITE_CHECK] as string | undefined) ?? []).at(-1) ?? "The page did not say that it compared the rules with the whole specification.",
      ...choices.filter(({ disagrees }) => disagrees === true).flatMap(({ choice, entries = [] }) => [choice.split(":")[0]!, ...entries.map((one) => `  ${one}`)]),
    ]),
    ...part("THE PRICES OF THE EXAMPLE CASES", steps.flatMap(({ notes }) => (notes[EXAMPLES] as string[] | undefined) ?? [])),
    ...part("THE QUESTION THAT EACH PRICE USES", posts.length === 0 ? ["not known, because the import wrote nothing"] : basesOfPrices(posts)),
    ...part("QUESTIONS THAT STAY OPTIONAL, WITH THE REASON OF THE PAGE", steps.flatMap(({ notes }) => (notes[STAY_OPTIONAL] as string[] | undefined) ?? [])),
    ...part("QUESTIONS THAT NOT EACH CLIENT MUST ANSWER, WITH THE RULES THAT READ THEM", settings.flatMap(({ decision, choice, entries = [] }) => [`${decision}: ${choice}`, ...entries.map((one) => `  ${one}`)])),
    ...part("OPTIONAL QUESTIONS THAT A RULE OR A PRICE READS", posts.length === 0 ? ["not known, because the import wrote nothing"] : optionalQuestionsRead(posts, settings.filter(({ choice }) => choice.startsWith("Ask it only when it matters")).map(({ decision }) => decision))),
    ...part("OPTIONS THAT NO RATE TABLE NAMES", steps.flatMap(({ notes }) => (notes[NO_RATE_OPTIONS] as string[] | undefined) ?? [])),
    ...part("THE CHOICES OF THE RUN", choices.filter(({ kind }) => kind !== SETTING).flatMap(({ decision, choice, entries = [] }) => [`${choice} <- ${decision}`, ...entries.map((one) => `  ${one}`)])),
  ].join("\n")}\n`;
}
