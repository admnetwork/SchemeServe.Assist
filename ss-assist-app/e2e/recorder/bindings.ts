import type { AiBinding } from "../../src/worker/model";
import { errorText } from "./errorText";
import { callKey, partHashes, type ModelCall } from "./key";
import { STALE_PREFIX } from "./stale";

// The record binding and the replay binding of the e2e Worker (slice 5 Task 28). Each replaces env.AI. The model adapter
// and its reply checks run as in production, because each binding returns the raw reply, or a new stream with the same bytes. A Worker module may export only
// handlers, so the bindings live here. Each binding sends only the model call and its reply to the recorder, never a
// header of the browser request. Neither binding has toMarkdown, so a DOCX conversion gets 503, as with refusingAi.

// The fetch that the bindings use. A test can give its own.
export type RecorderFetch = (url: string, init: { method: "POST"; headers: Record<string, string>; body: string }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

// A streamed reply in a recording: the text of its server-sent events. JSON cannot hold a stream.
type StreamRecord = { sse: string };

const DONE = /^data: *\[DONE\]\s*$/m;

// Read a streamed reply to its end, for the recording. A stream with no [DONE] broke, so it is a failed call and gives no
// recording. The Worker gets the reply after the model ended, so a recorded run does not show the time of each part.
async function streamText(stream: ReadableStream): Promise<string> {
  const text = await new Response(stream).text();
  if (!DONE.test(text)) throw new Error("The stream of the model ended before its end mark.");
  return text;
}

const isStreamRecord = (reply: unknown): reply is StreamRecord => typeof reply === "object" && reply !== null && typeof (reply as Partial<StreamRecord>).sse === "string";

// The reply that the adapter gets: the stream of a stream record, or the raw reply.
export const replyOf = (recorded: unknown): unknown => (isStreamRecord(recorded) ? new Response(recorded.sse).body : recorded);

const defaultFetch: RecorderFetch = (url, init) => fetch(url, init);

// The run method of the real Workers AI binding takes options as a third argument. AiBinding leaves it out, because the
// adapter never sends options.
type RunWithOptions = (model: string, inputs: Record<string, unknown>, options?: Record<string, unknown>) => Promise<unknown>;

function postJson(fetcher: RecorderFetch, recorder: URL, path: string, body: unknown): ReturnType<RecorderFetch> {
  return fetcher(new URL(path, recorder).href, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
}

// The record binding: it calls the real env.AI, posts the call and the raw reply to the recorder, and returns the raw
// reply unchanged. A failed real call records nothing and gives the error of the real call. A refused recording gives an
// error, so a live run never passes with a missing recording.
// The adapter turns each model error into a fixed message, so the live tier cannot see a failed call in the review. So
// the binding counts each call at the recorder before the real call (POST /attempt), and each call that failed or was
// not recorded (POST /failed). The live tier compares the counts (slice 5 Task 29). A refused count stops the call
// before the real call. /attempt gives the generation of the run, and /record and /failed send it back. So a call that
// ends after the reset of the next run is a stray, and its recording never goes into the folder of the next run
// (review R1 of Task 29).
export function recordingAi(real: AiBinding | undefined, recorder: URL, fetcher: RecorderFetch = defaultFetch): AiBinding {
  return {
    run: async (model: string, inputs: Record<string, unknown>, options?: Record<string, unknown>): Promise<unknown> => {
      if (real === undefined) throw new Error("record mode needs the AI binding of the Worker.");
      const request: ModelCall = { model, inputs, ...(options === undefined ? {} : { options }) };
      // The key and the parts come from the request as the adapter sent it, before the real call.
      const key = await callKey(request);
      const parts = await partHashes(request);
      const attempt = await postJson(fetcher, recorder, "/attempt", { key });
      const counted: unknown = attempt.ok ? await attempt.json().catch(() => undefined) : undefined;
      const generation = typeof counted === "object" && counted !== null ? (counted as Record<string, unknown>).generation : undefined;
      if (!attempt.ok || typeof generation !== "number") throw new Error(`The recorder refused the count of ${key.id} with HTTP ${attempt.status}. No model call was sent.`);
      try {
        const run = real.run.bind(real) as RunWithOptions;
        const given = options === undefined ? await run(model, inputs) : await run(model, inputs, options);
        const reply = given instanceof ReadableStream ? { sse: await streamText(given) } : given;
        const response = await postJson(fetcher, recorder, "/record", { key, parts, request, reply, generation });
        if (!response.ok) throw new Error(`The recorder refused the recording of ${key.id} with HTTP ${response.status}.`);
        return replyOf(reply);
      } catch (error) {
        // The count is the best that the binding can do. The error of the call stays the error that the adapter gets.
        // The short error text: name, status, and message only, cleaned of anything that looks like a credential.
        await postJson(fetcher, recorder, "/failed", { key, generation, error: errorText(error) }).catch(() => undefined);
        throw error;
      }
    },
  };
}

// The replay binding: it asks the recorder for the reply of the key, and returns the raw reply. A miss gives an error
// whose message starts with "stale recording: " and names the changed parts. It never calls the real env.AI.
export function replayingAi(recorder: URL, fetcher: RecorderFetch = defaultFetch): AiBinding {
  return {
    run: async (model: string, inputs: Record<string, unknown>, options?: Record<string, unknown>): Promise<unknown> => {
      const request: ModelCall = { model, inputs, ...(options === undefined ? {} : { options }) };
      const key = await callKey(request);
      const parts = await partHashes(request);
      const response = await postJson(fetcher, recorder, "/replay", { key, parts });
      const body: unknown = await response.json().catch(() => undefined);
      const record = typeof body === "object" && body !== null ? (body as Record<string, unknown>) : {};
      if (response.status === 200 && "reply" in record) return replyOf(record.reply);
      if (response.status === 409 && typeof record.stale === "string" && record.stale.startsWith(STALE_PREFIX)) throw new Error(record.stale);
      throw new Error(`The recorder gave HTTP ${response.status} for the replay of ${key.id}.`);
    },
  };
}
