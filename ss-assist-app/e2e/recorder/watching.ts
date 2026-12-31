import type { AiBinding } from "../../src/worker/model";
import type { RecorderFetch } from "./bindings";
import { errorText } from "./errorText";

// The binding of the watch mode, for the start-to-end run on the real model (e2e/spec-live). It gives the stream of the model to the
// adapter at once, part by part, as in production. The record binding cannot do that: it reads a full reply first, and the adapter stops
// a call with no sign for 2 minutes. It posts the start, a sign, and the end of each call to the collector on 127.0.0.1, with counts only.
// When the collector does not answer the start, no model call goes out.

const SIGN_MS = 10_000;

type Post = (path: string, body: Record<string, unknown>) => Promise<boolean>;
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

function usageIn(reply: unknown): Record<string, unknown> | undefined {
  const usage = isObject(reply) ? reply.usage : undefined;
  if (!isObject(usage)) return undefined;
  const details = isObject(usage.prompt_tokens_details) ? usage.prompt_tokens_details : {};
  return { promptTokens: usage.prompt_tokens, cachedPromptTokens: details.cached_tokens, completionTokens: usage.completion_tokens };
}

// Reads the usage from the events of a stream. An event can be in two parts of the bytes.
function usageReader() {
  const decoder = new TextDecoder();
  let [rest, usage] = ["", undefined as Record<string, unknown> | undefined];
  return {
    add: (bytes: Uint8Array) => {
      const lines = (rest + decoder.decode(bytes, { stream: true })).split("\n");
      rest = lines.pop() ?? "";
      for (const line of lines) {
        if (!line.startsWith("data:") || !line.includes('"usage"')) continue;
        try {
          usage = usageIn(JSON.parse(line.slice(5))) ?? usage;
        } catch {
          // The adapter reports a bad event. The count then has no usage.
        }
      }
    },
    usage: () => usage,
  };
}

function watched(stream: ReadableStream<Uint8Array>, id: string, post: Post, now: () => number): ReadableStream<Uint8Array> {
  const reader = stream.getReader();
  const counts = usageReader();
  let signedAt = now();
  const end = (more: Record<string, unknown> = {}) => post("/end", { id, usage: counts.usage(), ...more });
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
      await reader.cancel(reason);
      await end({ error: "The page or the Worker stopped the call." });
    },
  });
}

export function watchingAi(real: AiBinding | undefined, collector: URL, fetcher: RecorderFetch = (url, init) => fetch(url, init), now: () => number = Date.now): AiBinding {
  const post: Post = (path, body) =>
    fetcher(new URL(path, collector).href, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then(
      ({ ok }) => ok,
      () => false,
    );
  return {
    ...(real?.toMarkdown === undefined ? {} : { toMarkdown: real.toMarkdown.bind(real) }),
    run: async (model, inputs) => {
      if (real === undefined) throw new Error("watch mode needs the AI binding of the Worker.");
      const id = crypto.randomUUID();
      if (!(await post("/start", { id, model }))) throw new Error("The collector did not count the call. No model call was sent.");
      try {
        const reply = await real.run(model, inputs);
        if (reply instanceof ReadableStream) return watched(reply as ReadableStream<Uint8Array>, id, post, now);
        await post("/end", { id, usage: usageIn(reply) });
        return reply;
      } catch (error) {
        await post("/end", { id, error: errorText(error) });
        throw error;
      }
    },
  };
}
