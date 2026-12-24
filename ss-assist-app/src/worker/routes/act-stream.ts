// The act route with a connection that stays open (slice 11 Task 36). The form is in src/domain/act-stream.ts.
//
// act (act.ts) does the work. The access check, and each refusal before the model call, come before the first byte, so they are
// normal replies. The stream starts when act makes its model call. The status is not known then, so the envelope has it.
//
// When the browser leaves, the model call stops, in both forms. The signs are those of the chat (chat.ts): request.signal, and a
// cancel of the reply stream. A call of Clef has no stream, so it ends at its own end.

import { ACT_WORKING_LINE, actPhaseLine, actResultLine, MODEL_PHASES, wantsActStream, type ActEnvelope, type ModelPhase } from "../../domain/act-stream";
import type { AccessAllowed, AccessEnv } from "../access";
import { ModelError, type Decider, type Model } from "../model";
import type { RouteObserver } from "../usage/collector";
import { act, type ActResult } from "./act";
import { SILENCE_MS, THINKING_MS } from "./chat";

// done ends when the call ended and its usage went out, also when the browser left. It fails when act threw.
export type HeldReply = { held: ReadableStream<Uint8Array>; done: Promise<unknown> };

// A stream with a working line now and after each SILENCE_MS, and then the envelope. A result that fails breaks the stream, so
// the reader gets an error.
// follow gets the function that takes each phase of the model. A line goes out when the next phase starts. Each other line waits
// THINKING_MS after the one before it, so many parts, or parts that change the phase each time, give few lines.
export function heldStream(result: Promise<ActEnvelope>, onCancel?: () => void, follow?: (tell: (phase: ModelPhase) => void) => void): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  let silence: ReturnType<typeof setInterval> | undefined;
  // The browser left, or the envelope went out.
  let ended = false;
  let told: ModelPhase | undefined;
  let toldAt = -Infinity;
  return new ReadableStream<Uint8Array>({
    start(controller) {
      const work = () => controller.enqueue(encoder.encode(ACT_WORKING_LINE));
      const tell = (phase: ModelPhase) => {
        const now = Date.now();
        const isNext = told === undefined || MODEL_PHASES.indexOf(phase) > MODEL_PHASES.indexOf(told);
        if (ended || (!isNext && now - toldAt < THINKING_MS)) return;
        told = phase;
        toldAt = now;
        controller.enqueue(encoder.encode(actPhaseLine(phase)));
      };
      work();
      silence = setInterval(work, SILENCE_MS);
      follow?.(tell);
      result
        .then(
          (envelope) => {
            if (ended) return;
            ended = true;
            controller.enqueue(encoder.encode(actResultLine(envelope)));
            controller.close();
          },
          (error: unknown) => {
            ended = true;
            controller.error(error);
          },
        )
        .finally(() => clearInterval(silence));
    },
    cancel() {
      ended = true;
      clearInterval(silence);
      onCancel?.();
    },
  });
}

// report sends the usage event of a result, and gives its id. The caller reports a normal reply itself.
export async function actReply(
  request: Request,
  env: AccessEnv,
  access: AccessAllowed | "local",
  model: Model,
  decider: Decider,
  observer?: RouteObserver,
  report: (result: ActResult) => string | undefined = () => undefined,
): Promise<ActResult | HeldReply> {
  const left = new AbortController();
  const signal = AbortSignal.any([request.signal, left.signal]);
  let open!: (value: "open") => void;
  // A phase that came before the stream of the reply goes out as soon as the stream starts.
  let last: ModelPhase | undefined;
  let tell = (phase: ModelPhase): void => void (last = phase);
  const follow = (given: typeof tell) => {
    tell = given;
    if (last !== undefined) given(last);
  };
  const opened = new Promise<"open">((resolve) => (open = resolve));
  const result = act(
    request,
    env,
    access,
    {
      run: (call) => {
        open("open");
        tell("waiting");
        return model.run(call, signal, (phase) => tell(phase));
      },
      chat: model.chat,
    },
    {
      decide: (call) => {
        open("open");
        return decider.decide(call);
      },
    },
    observer,
  );
  if (!wantsActStream(request.headers.get("Accept")) || (await Promise.race([opened, result])) !== "open") return result;

  const done = result.then(
    (last): ActEnvelope => ({ ...last, usageEvent: report(last) }),
    // The error of a route that threw goes to the platform log through done, as for a normal reply.
    (error: unknown) => {
      report({ status: 500, body: null });
      throw error;
    },
  );
  const envelope = done.catch((): ActEnvelope => {
    const { kind, message } = new ModelError("failed");
    return { status: 500, body: { error: kind, message } };
  });
  return { held: heldStream(envelope, () => left.abort(), follow), done };
}
