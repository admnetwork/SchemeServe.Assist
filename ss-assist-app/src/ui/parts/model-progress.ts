import { MODEL_PHASES, type ModelPhase } from "../../domain/act-stream";

// What the model does in the act calls that are open now, for the working line (slice 11 Task 38). Each Jobs has one
// (usage/job.ts), and jobs.send fills it. It holds counts and times only, and nothing of a request or a reply.
//
// It is a store, and not React state, so a signal renders the text of the working line only, and only when that text changes.

// waiting has no limit, because the clock of the line and its text stay true. silent: the model sent parts before, and then nothing for SILENT_MS.
export type ProgressPhase = ModelPhase | "silent";

// atWork is the count of the open calls. phase is absent before the first sign, with a call of Clef, and with a Worker from before
// the phase.
export type ProgressState = { atWork: number; phase?: ProgressPhase };

export type OpenCall = { sign(phase: ModelPhase): void; end(): void };

export type ModelProgress = {
  get(): ProgressState;
  subscribe(listener: () => void): () => void;
  begin(): OpenCall;
};

// The Worker tells a phase about every 5 s while parts come, and it sends a line with no phase every 15 s. So 45 s with no phase
// is a silence of the model, and not a slow line.
export const SILENT_MS = 45_000;
// The shortest time that a phase shows while calls are open. Without it, calls at the same time change the line back and forth.
export const PHASE_HOLD_MS = 4_000;
// The wait before a change shows. A call that starts when another one ends then gives one change and not two.
export const SETTLE_MS = 100;

// The words of each phase, on each screen.
export const PHASE_TEXT: Readonly<Record<ProgressPhase, string>> = {
  waiting: "Waiting for the model to start.",
  thinking: "The model is thinking.",
  writing: "The model is writing its answer.",
  silent: `Assist got no sign from the model for more than ${SILENT_MS / 1000} seconds.`,
};

// The count of the calls at work, for the end of a count of parts: "3 of 5 units done, 2 at work". One call gives no text.
export const atWorkText = (atWork: number): string => (atWork > 1 ? `, ${atWork} at work` : "");

const NONE: ProgressState = { atWork: 0 };

export function createModelProgress(): ModelProgress {
  const calls = new Set<{ phase?: ModelPhase; at: number }>();
  const listeners = new Set<() => void>();
  let shown = NONE;
  let changedAt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const show = (next: ProgressState) => {
    if (next.atWork === shown.atWork && next.phase === shown.phase) return;
    if (next.phase !== shown.phase) changedAt = Date.now();
    shown = next;
    for (const listener of [...listeners]) listener();
  };

  // A call that waits for its first part is not silent.
  const isAlive = (call: { phase?: ModelPhase; at: number }, now: number) => call.phase === "waiting" || now - call.at < SILENT_MS;

  // The phase of all the calls: the last one in MODEL_PHASES that a call has. A silence shows only when no call gives a sign.
  const phaseNow = (now: number): ProgressPhase | undefined => {
    const signed = [...calls].filter(({ phase }) => phase !== undefined);
    if (signed.length === 0) return undefined;
    const alive = signed.filter((call) => isAlive(call, now));
    return [...MODEL_PHASES].reverse().find((phase) => alive.some((call) => call.phase === phase)) ?? "silent";
  };

  const settle = () => {
    const now = Date.now();
    const next = phaseNow(now);
    const holdMs = changedAt + PHASE_HOLD_MS - now;
    // The first part of a reply shows at once, so the line does not wait when the model started.
    const isHeld = shown.phase !== undefined && shown.phase !== "waiting" && next !== shown.phase && holdMs > 0;
    const phase = isHeld ? shown.phase : next;
    show({ atWork: calls.size, ...(phase === undefined ? {} : { phase }) });
    // Look again at the end of the hold, or when a call gets silent.
    const silences = [...calls].flatMap(({ phase, at }) => (phase !== undefined && phase !== "waiting" && at + SILENT_MS > now ? [at + SILENT_MS - now] : []));
    const waits = isHeld ? [holdMs, ...silences] : silences;
    timer = waits.length === 0 ? undefined : setTimeout(settle, Math.min(...waits));
  };

  const changed = () => {
    clearTimeout(timer);
    // The next call can be another step, so no phase stays after the last call.
    if (calls.size === 0) show(NONE);
    else timer = setTimeout(settle, SETTLE_MS);
  };

  return {
    get: () => shown,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    begin() {
      const call: { phase?: ModelPhase; at: number } = { at: 0 };
      calls.add(call);
      changed();
      return {
        sign(phase) {
          call.phase = phase;
          call.at = Date.now();
          changed();
        },
        end() {
          if (calls.delete(call)) changed();
        },
      };
    },
  };
}
