import { ChatStreamReader } from "../../src/worker/chat-stream";
import type { AiBinding, MarkdownDocument } from "../../src/worker/model";
import { EndMark } from "./endMark";
import { errorText } from "./errorText";
import { callKey, conversionCall, partHashes, type ModelCall } from "./key";
import { STALE_PREFIX } from "./stale";

// The record binding and the replay binding of the e2e Worker (slice 5 Task 28). Each replaces env.AI. The model adapter
// and its reply checks run as in production, because each binding gives the raw reply, or a stream with the same bytes.
// The record binding gives each chunk of a stream at once. The replay binding gives the whole stream with no wait.
// A Worker module may export only handlers, so the bindings live here. Each binding sends only the model call and its
// reply to the recorder, never a header of the browser request. Each binding also has toMarkdown, the conversion of a Word
// file (slice 5 Task 31). Its recording holds a hash of the file (conversionCall in key.ts), and the converted text.

// The fetch that the bindings use. A test can give its own.
export type RecorderFetch = (url: string, init: { method: "POST"; headers: Record<string, string>; body: string }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

// Keeps the Worker alive until the work ends: the waitUntil of the Worker (e2e/worker.ts). A test can leave it out.
export type KeepAlive = (work: Promise<unknown>) => void;

// A streamed reply in a recording: the text of its server-sent events. JSON cannot hold a stream.
type StreamRecord = { sse: string };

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

// The end of one call at the recorder. The binding uses one of the two, one time. The one exception is a refused
// recording: the recorder did not count it, so failed follows record.
type CallEnd = { record: (reply: unknown) => Promise<void>; failed: (error: unknown) => Promise<void> };

// Why the adapter refuses a complete stream, or undefined when it can use the reply. It reads the stream with the reader
// of the adapter.
function refusedReply(sse: string): string | undefined {
  const reader = new ChatStreamReader();
  if (!reader.push(new TextEncoder().encode(sse)).ok) return "the stream has a part that the reader refuses";
  const end = reader.end();
  if (end === null) return "the stream has no usable answer";
  if (end.end === "complete") return undefined;
  return reader.atLimit ? "the reply stopped at the output limit" : "the stream has no finish reason";
}

// The stream that the adapter reads while the model writes. It gives each chunk at once, with the same bytes. It holds
// only the end mark back, until the recorder has the recording. The adapter stops at the end mark, and workerd can then
// drop the work of the request, so a later recording could be lost.
// Each other end is a failed call with no recording. Such an end is an error of the stream, a stream with no end mark, or
// a cancel by the adapter. The adapter cancels after a silence, a repeated text, an abort, or a bad part.
// A complete stream that the adapter refuses is a failed call too, with no recording. The adapter still gets each byte, so
// it gives its own error.
// The stream reads only when the adapter reads, so the adapter still sees each silence of the model.
function recordedStream(real: ReadableStream, { record, failed }: CallEnd): ReadableStream<Uint8Array> {
  const source: ReadableStreamDefaultReader<unknown> = real.getReader();
  const decoder = new TextDecoder("utf-8", { ignoreBOM: true });
  const mark = new EndMark();
  let sse = "";
  let recording = false;
  let cancelled = false;
  const closeSource = (reason?: unknown): Promise<void> => source.cancel(reason).catch(() => undefined);

  return new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        try {
          while (!mark.found) {
            const { done, value } = await source.read();
            if (cancelled) return;
            if (done) {
              if (!mark.atEnd()) throw new Error("The stream of the model ended before its end mark.");
              break;
            }
            if (!(value instanceof Uint8Array)) throw new Error("The stream of the model gave a chunk that is not bytes.");
            sse += decoder.decode(value, { stream: true });
            const passed = mark.push(value);
            if (passed.length > 0) return controller.enqueue(passed);
          }
          recording = true;
          sse += decoder.decode();
          const refused = refusedReply(sse);
          if (refused === undefined) await record({ sse } satisfies StreamRecord);
          else await failed(new Error(`The adapter refuses the reply: ${refused}.`));
          void closeSource();
          if (cancelled) return;
          controller.enqueue(mark.held);
          controller.close();
        } catch (error) {
          // After a cancel before the recording, cancel counts the call.
          if (!cancelled || recording) await failed(error);
          void closeSource(error);
          throw error;
        }
      },
      async cancel(reason) {
        cancelled = true;
        const closed = closeSource(reason);
        // During the recording, pull gives the call its end.
        if (!recording) await failed(new Error("The adapter cancelled the stream before its end mark."));
        await closed;
      },
    },
    { highWaterMark: 0 },
  );
}

// The record binding: it calls the real env.AI, posts the call and the raw reply to the recorder, and gives the same
// reply. A reply with no stream goes to the adapter after the recorder has it. For a stream, see recordedStream.
// A failed real call records nothing and gives the error of the real call. A refused recording gives an
// error, so a live run never passes with a missing recording.
// The adapter turns each model error into a fixed message, so the live tier cannot see a failed call in the review. So
// the binding counts each call at the recorder before the real call (POST /attempt), and each call that failed or was
// not recorded (POST /failed). The live tier compares the counts (slice 5 Task 29). A refused count stops the call
// before the real call. /attempt gives the generation of the run, and /record and /failed send it back. So a call that
// ends after the reset of the next run is a stray, and its recording never goes into the folder of the next run
// (review R1 of Task 29).
// keep gets one promise for each call, before the count. It resolves when the call has its end at the recorder. So
// workerd does not drop a post after the response of the request ended.
export function recordingAi(real: AiBinding | undefined, recorder: URL, fetcher: RecorderFetch = defaultFetch, keep?: KeepAlive): AiBinding {
  const recorded = async (request: ModelCall, send: () => Promise<unknown>): Promise<unknown> => {
    // The key and the parts come from the request as the adapter sent it, before the real call.
    const key = await callKey(request);
    const parts = await partHashes(request);
    let ended = (): void => undefined;
    keep?.(new Promise<void>((resolve) => (ended = resolve)));

    let generation: unknown;
    try {
      const attempt = await postJson(fetcher, recorder, "/attempt", { key });
      const counted: unknown = attempt.ok ? await attempt.json().catch(() => undefined) : undefined;
      generation = typeof counted === "object" && counted !== null ? (counted as Record<string, unknown>).generation : undefined;
      if (!attempt.ok || typeof generation !== "number") throw new Error(`The recorder refused the count of ${key.id} with HTTP ${attempt.status}. No model call was sent.`);
    } catch (error) {
      ended();
      throw error;
    }

    const end: CallEnd = {
      record: async (reply) => {
        const response = await postJson(fetcher, recorder, "/record", { key, parts, request, reply, generation });
        if (!response.ok) throw new Error(`The recorder refused the recording of ${key.id} with HTTP ${response.status}.`);
        ended();
      },
      // The count is the best that the binding can do. The error of the call stays the error that the adapter gets.
      // The short error text: name, status, and message only, cleaned of anything that looks like a credential.
      failed: async (error) => {
        await postJson(fetcher, recorder, "/failed", { key, generation, error: errorText(error) }).catch(() => undefined);
        ended();
      },
    };
    try {
      const given = await send();
      if (given instanceof ReadableStream) return recordedStream(given, end);
      await end.record(given);
      return given;
    } catch (error) {
      await end.failed(error);
      throw error;
    }
  };
  return {
    run: async (model: string, inputs: Record<string, unknown>, options?: Record<string, unknown>): Promise<unknown> => {
      if (real === undefined) throw new Error("record mode needs the AI binding of the Worker.");
      const run = real.run.bind(real) as RunWithOptions;
      return recorded({ model, inputs, ...(options === undefined ? {} : { options }) }, () => (options === undefined ? run(model, inputs) : run(model, inputs, options)));
    },
    toMarkdown: async (document: MarkdownDocument, options?: { conversionOptions?: Record<string, unknown> }): Promise<unknown> => {
      const convert = real?.toMarkdown?.bind(real);
      if (convert === undefined) throw new Error("record mode needs the AI binding of the Worker, with toMarkdown.");
      return recorded(await conversionCall(document, options), () => convert(document, options));
    },
  };
}

// The replay binding: it asks the recorder for the reply of the key, and returns the raw reply. A miss gives an error
// whose message starts with "stale recording: " and names the changed parts. It never calls the real env.AI.
export function replayingAi(recorder: URL, fetcher: RecorderFetch = defaultFetch): AiBinding {
  const replayed = async (request: ModelCall): Promise<unknown> => {
    const key = await callKey(request);
    const parts = await partHashes(request);
    const response = await postJson(fetcher, recorder, "/replay", { key, parts });
    const body: unknown = await response.json().catch(() => undefined);
    const record = typeof body === "object" && body !== null ? (body as Record<string, unknown>) : {};
    if (response.status === 200 && "reply" in record) return replyOf(record.reply);
    if (response.status === 409 && typeof record.stale === "string" && record.stale.startsWith(STALE_PREFIX)) throw new Error(record.stale);
    throw new Error(`The recorder gave HTTP ${response.status} for the replay of ${key.id}.`);
  };
  return {
    run: async (model: string, inputs: Record<string, unknown>, options?: Record<string, unknown>) => replayed({ model, inputs, ...(options === undefined ? {} : { options }) }),
    toMarkdown: async (document: MarkdownDocument, options?: { conversionOptions?: Record<string, unknown> }) => replayed(await conversionCall(document, options)),
  };
}
