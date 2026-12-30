// The reader of one stream of a chat model: GLM 5.3 (slice 13 Task 6), and the vision model. Bytes go in. Text, tool calls, and token counts come out. The calls of
// Model.chat and Model.run use it (slice 11 Task 36).
// model.ts makes the call and maps each failure to a ModelError. This file has no network and no clock.
//
// The Cloudflare docs do not give the shape of a stream part. The probe of slice 13 Task 5 measured it on 2026-12-24:
// - Server-sent events: "data: {...}", then "data: [DONE]". The first part has the delta { role, content: "" }.
// - choices[0].delta.content has text. delta.reasoning and delta.reasoning_content have the same reasoning text.
// - choices[0].delta.tool_calls[] has pieces of { index, function: { arguments } }. Only the first piece of a call has
//   the id and the name. One part can end call 0 and start call 1.
// - finish_reason is on the last content part, or on a part with an empty delta.
// - Each part has a usage with its own tokens only. After the finish reason comes a part with no choices, and then
//   { response: "", usage } with the total of the call.
//
// The reader is strict, so that it never loses or merges a tool call silently. It refuses each other shape that holds
// text or a tool call. It ignores each field that holds neither.
// It says that a chunk had reasoning, and it gives the reasoning of the last chunk to the adapter only.
//
// The vision model of read-page sends the same form, and each part has its text again in response. A digit comes there as a number.
// A real stream showed this on 2026-12-24 (docs/model-results.md, "Streaming removes the time limit"). The reader takes the text of
// choices only. It refuses a part with text in response and no text in choices, because that text would be lost.

import type { ToolCall } from "../domain/chat/tool";

// error is the error value of an error part of the platform. With no error, the part has a shape that the reader refuses.
export type ChatStreamStep = { ok: true; text: string } | { ok: false; error?: unknown };

export type ChatStreamEnd = { end: "complete"; calls: readonly ToolCall[] } | { end: "cut" };

type Fields = Record<string, unknown>;

function isObject(value: unknown): value is Fields {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

// A field that is absent, null, or an empty text.
function isBlank(value: unknown): boolean {
  return value === undefined || value === null || value === "";
}

function add(sum: number | undefined, value: unknown): number | undefined {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? (sum ?? 0) + value : sum;
}

export class ChatStreamReader {
  // The text of the reply so far.
  text = "";
  // True after [DONE].
  done = false;
  // True when the last chunk had reasoning of the model.
  thinking = false;
  // The reasoning of the last chunk only, for the watch of model.ts. It is private, so that no log of the reader can have it.
  #thought = "";
  // The names and the arguments of tool calls in the last chunk only, for the same watch. It is private for the same reason.
  #asked = "";
  // True when the last chunk had text of the model stream. An empty line or a comment (a line that starts with ":") is not a sign of the
  // model, because a server or a proxy can send it to keep the connection open.
  fromModel = false;
  private readonly decoder = new TextDecoder();
  // The text after the last line end, and the data lines of the open event.
  private rest = "";
  private data: string[] = [];
  private readonly calls: { id: string; name: string; arguments: string }[] = [];
  // The id that the model gave to each call. It is text of the model, so it never leaves the reader (slice 13 Task 20).
  private readonly modelIds: string[] = [];
  private finish: string | undefined;
  private total: Fields | undefined;
  private readonly sum: { prompt?: number; cached?: number; completion?: number; reasoning?: number } = {};

  get thought(): string {
    return this.#thought;
  }

  get asked(): string {
    return this.#asked;
  }

  // Read one chunk. text is the reply text that the chunk completed. After a refusal, the caller must stop.
  push(chunk: unknown): ChatStreamStep {
    if (!(chunk instanceof Uint8Array)) return { ok: false };
    const before = this.text.length;
    this.thinking = false;
    this.#thought = "";
    this.#asked = "";
    const lines = (this.rest + this.decoder.decode(chunk, { stream: true })).split("\n");
    this.rest = lines.pop() ?? "";
    this.fromModel = [...lines, this.rest].some((line) => line.trim() !== "" && !line.startsWith(":"));
    for (const ended of lines) {
      const line = ended.endsWith("\r") ? ended.slice(0, -1) : ended;
      if (line.startsWith("data:")) this.data.push(line.slice(5));
      if (line !== "" || this.data.length === 0) continue;
      const data = this.data.join("\n");
      this.data = [];
      if (data.trim() === "[DONE]") {
        this.done = true;
        break;
      }
      const part = parseJson(data);
      if (!isObject(part)) return { ok: false };
      if (!isBlank(part.error)) return { ok: false, error: part.error };
      if (!this.part(part)) return { ok: false };
    }
    return { ok: true, text: this.text.slice(before) };
  }

  // The result after the last chunk. null when the reply is complete and Assist cannot use it.
  // With no finish reason, a part of the reply can be missing, also after [DONE]. length means that the platform stopped
  // the reply at its limit. Both give cut, because the person already saw the text. Each other reason is not usable.
  end(): ChatStreamEnd | null {
    if (this.finish === undefined || this.finish === "length") return { end: "cut" };
    if (this.finish !== "stop" && this.finish !== "tool_calls") return null;
    // A call of a tool with no argument can have no arguments text. Nobody has measured what GLM 5.3 sends for it.
    for (const call of this.calls) if (call.arguments.trim() === "") call.arguments = "{}";
    if (!this.calls.every((call) => isObject(parseJson(call.arguments)))) return null;
    if (this.calls.length === 0 && (this.finish === "tool_calls" || this.text.trim() === "")) return null;
    return { end: "complete", calls: this.calls };
  }

  // True when the stream ended with the reason length. A cut with no such reason is a stream that broke.
  get atLimit(): boolean {
    return this.finish === "length";
  }

  // The usage in the platform form: the total of the call, or else the sum of the parts, or undefined.
  // The first part gives 0 cached tokens, and the true count comes at the end. So a sum of 0 is not known, and it is absent.
  usage(): Fields | undefined {
    if (this.total !== undefined) return this.total;
    const { prompt, cached, completion, reasoning } = this.sum;
    if (prompt === undefined && completion === undefined) return undefined;
    return {
      ...(prompt === undefined ? {} : { prompt_tokens: prompt }),
      ...(completion === undefined ? {} : { completion_tokens: completion }),
      ...(cached ? { prompt_tokens_details: { cached_tokens: cached } } : {}),
      ...(reasoning ? { completion_tokens_details: { reasoning_tokens: reasoning } } : {}),
    };
  }

  // Read one JSON part. false for a shape that the reader refuses.
  private part(part: Fields): boolean {
    if (isObject(part.usage)) this.count(part.usage, part.choices === undefined);
    if (!isBlank(part.tool_calls) && !(Array.isArray(part.tool_calls) && part.tool_calls.length === 0)) return false;
    const hasResponse = !isBlank(part.response);
    if (part.choices === undefined) return !hasResponse && isObject(part.usage);
    if (!Array.isArray(part.choices) || part.choices.length > 1) return false;
    if (part.choices.length === 0) return !hasResponse;
    const choice: unknown = part.choices[0];
    if (!isObject(choice) || !isObject(choice.delta)) return false;
    const { content, tool_calls: pieces, function_call: older, reasoning, reasoning_content: reasoningContent } = choice.delta;
    if (!isBlank(reasoning) || !isBlank(reasoningContent)) this.thinking = true;
    // The two fields have the same text.
    this.#thought += [reasoning, reasoningContent].find((text) => typeof text === "string" && text !== "") ?? "";
    if (!isBlank(older) || (hasResponse && isBlank(content))) return false;
    if (typeof content === "string") this.text += content;
    else if (!isBlank(content)) return false;
    if (!isBlank(pieces) && !(Array.isArray(pieces) && pieces.every((piece) => this.piece(piece)))) return false;
    if (typeof choice.finish_reason === "string") this.finish = choice.finish_reason;
    return isBlank(choice.finish_reason) || typeof choice.finish_reason === "string";
  }

  // Read one piece of a tool call. false when the call that it belongs to is not certain.
  private piece(piece: unknown): boolean {
    if (!isObject(piece) || !isObject(piece.function)) return false;
    if (!isBlank(piece.type) && piece.type !== "function") return false;
    const { index, id } = piece;
    const { name, arguments: args } = piece.function;
    if (!isBlank(args) && typeof args !== "string") return false;
    const text = typeof args === "string" ? args : "";
    if (typeof index !== "number") return false;
    this.#asked += `${typeof name === "string" ? name : ""}${text}`;
    const open = this.calls[index];
    if (open !== undefined) {
      if ((!isBlank(id) && id !== this.modelIds[index]) || (!isBlank(name) && name !== open.name)) return false;
      open.arguments += text;
      return true;
    }
    if (index !== this.calls.length || typeof id !== "string" || id === "" || typeof name !== "string" || name === "") return false;
    this.modelIds.push(id);
    // The conversation goes back to the model with each id, and the ids of all turns must differ.
    this.calls.push({ id: `call-${crypto.randomUUID().replaceAll("-", "")}`, name, arguments: text });
    return true;
  }

  private count(usage: Fields, isTotal: boolean): void {
    if (isTotal) {
      this.total = usage;
      return;
    }
    const { sum } = this;
    sum.prompt = add(sum.prompt, usage.prompt_tokens);
    sum.completion = add(sum.completion, usage.completion_tokens);
    if (isObject(usage.prompt_tokens_details)) sum.cached = add(sum.cached, usage.prompt_tokens_details.cached_tokens);
    if (isObject(usage.completion_tokens_details)) sum.reasoning = add(sum.reasoning, usage.completion_tokens_details.reasoning_tokens);
  }
}
