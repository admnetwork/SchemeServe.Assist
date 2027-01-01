import type { AiBinding } from "../../src/worker/model";
import { replyOf, type KeepAlive, type RecorderFetch } from "./bindings";
import { errorText } from "./errorText";

// The binding of the watch mode, for the start-to-end run on the real model (e2e/spec-live). It gives the stream of the model to the
// adapter at once, part by part, as in production. The record binding does that too, but it gives no sign of a call that runs, no time,
// usage, or effort, and it keeps no reply that broke. It also cannot mix saved replies with the model. This one posts the start, a sign,
// and the end of each call to the collector on 127.0.0.1, with counts only. Before the end it posts the request and the reply, so that the
// results folder has them for a replay. It never has a header or a token. When the collector does not answer the start, no model call goes
// out. A collector that has the replies of an earlier run says so in its answer. The binding then asks it for the reply of the same
// request, and the model gets only a request that has none.
//
// The adapter cancels the stream at [DONE], and the page then closes its request. The platform stops each open fetch of a request that ended,
// so an end that goes out after [DONE] is lost. So the end goes out before the part with [DONE], and hold keeps the request open for each other end.

const SIGN_MS = 10_000;

type Post = (path: string, body: Record<string, unknown>) => Promise<boolean>;
type Ask = (path: string, body: Record<string, unknown>) => Promise<Record<string, unknown> | undefined>;
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

function usageIn(reply: unknown): Record<string, unknown> | undefined {
  const usage = isObject(reply) ? reply.usage : undefined;
  if (!isObject(usage)) return undefined;
  const details = isObject(usage.prompt_tokens_details) ? usage.prompt_tokens_details : {};
  return { promptTokens: usage.prompt_tokens, cachedPromptTokens: details.cached_tokens, completionTokens: usage.completion_tokens };
}

// The name of the output schema, which names the task, and the effort. It has no text of the request.
function settingsOf(inputs: Record<string, unknown>): Record<string, unknown> {
  const format = isObject(inputs.response_format) ? inputs.response_format.json_schema : undefined;
  return { task: isObject(format) ? format.name : undefined, effort: inputs.reasoning_effort };
}

// Reads the usage from the events of a stream. An event can be in two parts of the bytes.
function usageReader() {
  const decoder = new TextDecoder();
  const parts: string[] = [];
  let [rest, usage, isDone] = ["", undefined as Record<string, unknown> | undefined, false];
  return {
    add: (bytes: Uint8Array) => {
      const text = decoder.decode(bytes, { stream: true });
      parts.push(text);
      const lines = (rest + text).split("\n");
      rest = lines.pop() ?? "";
      for (const line of lines) {
        if (/^data:\s*\[DONE\]/.test(line)) isDone = true;
        if (!line.startsWith("data:") || !line.includes('"usage"')) continue;
        try {
          usage = usageIn(JSON.parse(line.slice(5))) ?? usage;
        } catch {
          // The adapter reports a bad event. The count then has no usage.
        }
      }
    },
    text: () => parts.join(""),
    usage: () => usage,
    isDone: () => isDone,
  };
}

type Keep = (reply: unknown, isComplete: boolean) => Promise<unknown>;

function watched(stream: ReadableStream<Uint8Array>, id: string, post: Post, keep: Keep, hold: KeepAlive, now: () => number): ReadableStream<Uint8Array> {
  const reader = stream.getReader();
  const counts = usageReader();
  let signedAt = now();
  let ended: Promise<boolean> | undefined;
  const end = (more: Record<string, unknown> = {}) => {
    if (ended === undefined) hold((ended = keep({ sse: counts.text() }, counts.isDone()).then(() => post("/end", { id, usage: counts.usage(), ...more }))));
    return ended;
  };
  return new ReadableStream<Uint8Array>({
    pull: async (controller) => {
      try {
        const { done, value } = await reader.read();
        if (done) {
          await end();
          controller.close();
          return;
        }
        counts.add(value);
        if (counts.isDone()) await end();
        controller.enqueue(value);
        if (now() - signedAt >= SIGN_MS) {
          signedAt = now();
          void post("/sign", { id });
        }
      } catch (error) {
        await end({ error: errorText(error) });
        controller.error(error);
      }
    },
    cancel: async (reason) => {
      await Promise.all([end({ error: "The page or the Worker stopped the call." }), reader.cancel(reason)]);
    },
  });
}

export function watchingAi(real: AiBinding | undefined, collector: URL, fetcher: RecorderFetch = (url, init) => fetch(url, init), now: () => number = Date.now, hold: KeepAlive = () => {}): AiBinding {
  const send = (path: string, body: Record<string, unknown>) => fetcher(new URL(path, collector).href, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const post: Post = (path, body) =>
    send(path, body).then(
      ({ ok }) => ok,
      () => false,
    );
  // Undefined: the collector did not answer.
  const ask: Ask = async (path, body) => {
    try {
      const response = await send(path, body);
      const answer = response.ok ? await response.json() : undefined;
      return isObject(answer) ? answer : undefined;
    } catch {
      return undefined;
    }
  };
  return {
    ...(real?.toMarkdown === undefined ? {} : { toMarkdown: real.toMarkdown.bind(real) }),
    run: async (model, inputs) => {
      if (real === undefined) throw new Error("watch mode needs the AI binding of the Worker.");
      const id = crypto.randomUUID();
      const started = await ask("/start", { id, model, ...settingsOf(inputs) });
      if (started === undefined) throw new Error("The collector did not count the call. No model call was sent.");
      // A reply that the collector did not save has no file in run.json. The call goes on.
      const keep: Keep = (reply, isComplete) => post("/reply", { id, request: { model, inputs }, reply, isComplete });
      try {
        const saved = started.hasReplies === true ? await ask("/saved", { id, request: { model, inputs } }) : {};
        if (saved === undefined) throw new Error("The collector did not say if it has a saved reply. No model call was sent.");
        const reply = "reply" in saved ? replyOf(saved.reply) : await real.run(model, inputs);
        if (reply instanceof ReadableStream) return watched(reply as ReadableStream<Uint8Array>, id, post, keep, hold, now);
        await keep(reply, true);
        await post("/end", { id, usage: usageIn(reply) });
        return reply;
      } catch (error) {
        await post("/end", { id, error: errorText(error) });
        throw error;
      }
    },
  };
}
