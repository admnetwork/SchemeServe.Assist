import type { ModelPhase } from "../../domain/act-stream";

// What the model does in the act calls that are open now, for the working line (slice 11 Task 38). Each Jobs has one
// (usage/job.ts), and jobs.send fills it. It holds counts and times only, and nothing of a request or a reply.
//
// It is a store, and not React state, so a signal renders the text of the working line only, and only when that text changes.

// The phases of one call come from the Worker. The other ones are:
// - working: two or more calls are open, and at least one of them sent a part. The phases of the calls differ, so the line does not
//   name one of them.
// - silent: the model sent parts before, and then nothing for SILENT_MS. With more calls, all of them are silent.
// - partly-silent: some of the open calls are silent, and quiet is their count.
// - no-server: no line of any kind came for SILENT_MS.
export type ProgressPhase = ModelPhase | "working" | "silent" | "partly-silent" | "no-server";

// atWork is the count of the open calls. phase is absent before the first sign, with a call of Clef, and with a Worker from before
// the phase.
export type ProgressState = { atWork: number; phase?: ProgressPhase; quiet?: number };

// sign takes each line of the Worker, with the phase of the line when it has one.
export type OpenCall = { sign(phase?: ModelPhase): void; end(): void };

export type ModelProgress = {
  get(): ProgressState;
  subscribe(listener: () => void): () => void;
  begin(): OpenCall;
};

// The Worker tells a phase about every 5 s while parts come, and it sends a line every 15 s in each case.
export const SILENT_MS = 45_000;
// The wait before a change shows. A call that starts when another one ends then gives one change and not two.
export const SETTLE_MS = 100;

// The words of each phase, on each screen.
export const PHASE_TEXT = {
  waiting: "Waiting for the model to start.",
  thinking: "The model is thinking.",
  writing: "The model is writing its answer.",
  working: "The model is working.",
  silent: "The model gave no sign for some time.",
  "no-server": "Assist got no sign from its server for some time.",
} as const satisfies Partial<Record<ProgressPhase, string>>;

export const quietCallsText = (count: number): string => `${count === 1 ? "One call" : `${count} calls`} gave no sign for some time.`;

export function phaseText({ phase, quiet = 1 }: ProgressState): string | undefined {
  if (phase === undefined) return undefined;
  return phase === "partly-silent" ? quietCallsText(quiet) : PHASE_TEXT[phase];
}

// What the person can do in a silence. A place with no Stop button has only the first text. "keeps" is for a place where a stop
// keeps each part that is complete.
export type StopKind = "only" | "keeps";
export function waitText(stop?: StopKind): string {
  if (stop === undefined) return "You can wait.";
  return stop === "only" ? "You can wait, or press Stop." : "You can wait, or press Stop and keep the complete parts.";
}
export const isSilent = ({ phase }: ProgressState): boolean => phase === "silent" || phase === "partly-silent" || phase === "no-server";

// The count of the calls at work, for the end of a count of parts: "3 of 5 units done, 2 at work". One call gives no text.
export const atWorkText = (atWork: number): string => (atWork > 1 ? `, ${atWork} at work` : "");

// lineAt is the time of the last line, and phaseAt the time of the last line with a phase.
type Call = { phase?: ModelPhase; phaseAt?: number; lineAt?: number };

const NONE: ProgressState = { atWork: 0 };

// The times when a call gets silent. A call that waits for its first part has no limit for the model, because its text stays true.
function limitsOf({ phase, phaseAt, lineAt }: Call): { server: number; model: number } {
  return {
    server: lineAt === undefined ? Infinity : lineAt + SILENT_MS,
    model: phaseAt === undefined || phase === "waiting" ? Infinity : phaseAt + SILENT_MS,
  };
}

function phaseOf(call: Call, now: number): ModelPhase | "silent" | "no-server" | undefined {
  const { server, model } = limitsOf(call);
  return now >= server ? "no-server" : now >= model ? "silent" : call.phase;
}

function stateOf(calls: readonly Call[], now: number): ProgressState {
  const atWork = calls.length;
  const phases = calls.map((call) => phaseOf(call, now));
  if (atWork === 1) return { atWork, phase: phases[0] };
  const lost = phases.filter((phase) => phase === "no-server").length;
  const quiet = lost + phases.filter((phase) => phase === "silent").length;
  if (quiet === atWork) return { atWork, phase: lost === atWork ? "no-server" : "silent" };
  if (quiet > 0) return { atWork, phase: "partly-silent", quiet };
  const hasStarted = phases.some((phase) => phase === "thinking" || phase === "writing");
  return { atWork, phase: hasStarted ? "working" : phases.find((phase) => phase !== undefined) };
}

export function createModelProgress(): ModelProgress {
  const calls = new Set<Call>();
  const listeners = new Set<() => void>();
  let shown = NONE;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const tell = () => {
    for (const listener of [...listeners]) listener();
  };

  const settle = () => {
    const now = Date.now();
    const next = stateOf([...calls], now);
    if (next.atWork !== shown.atWork || next.phase !== shown.phase || next.quiet !== shown.quiet) {
      shown = next.phase === undefined ? { atWork: next.atWork } : next;
      tell();
    }
    // Look again when the next call gets silent.
    const limits = [...calls].flatMap((call) => Object.values(limitsOf(call))).filter((limit) => limit > now && limit !== Infinity);
    timer = limits.length === 0 ? undefined : setTimeout(settle, Math.min(...limits) - now);
  };

  const changed = () => {
    clearTimeout(timer);
    if (calls.size === 0) {
      // No phase stays after the last call, because the next call can be another step. The line learns it with its next text, and
      // it hears of it only after the wait. So it never shows the old step again with no phase.
      shown = NONE;
      timer = setTimeout(tell, SETTLE_MS);
    } else timer = setTimeout(settle, SETTLE_MS);
  };

  return {
    get: () => shown,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    begin() {
      const call: Call = {};
      calls.add(call);
      changed();
      return {
        sign(phase) {
          call.lineAt = Date.now();
          if (phase !== undefined) {
            call.phase = phase;
            call.phaseAt = call.lineAt;
          }
          changed();
        },
        end() {
          if (calls.delete(call)) changed();
        },
      };
    },
  };
}
