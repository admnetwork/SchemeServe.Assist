// The reader of one stream of GLM 5.3 (slice 13 Task 6). Bytes go in. Text, tool calls, and token counts come out. The calls of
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
// It says that a chunk had reasoning, and it never gives the reasoning text.
//
// The older form of Workers AI has parts { response: "text" }, a last part with the usage, and [DONE]. It has no finish reason. The
// reader takes it only with older: true, for the vision model of read-page. The docs give its reply the form { response }.
// Nobody has measured its stream. https://developers.cloudflare.com/workers-ai/models/llama-4-scout-17b-16e-instruct/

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
  // True when the last chunk had reasoning of the model. The reader keeps no text of it.
  thinking = false;
  private readonly decoder = new TextDecoder();
  // The text after the last line end, and the data lines of the open event.
  private rest = "";
  private data: string[] = [];
  private readonly calls: { id: string; name: string; arguments: string }[] = [];
  private finish: string | undefined;
  // The form of the parts with text or a finish reason.
  private form: "choices" | "response" | undefined;
  private total: Fields | undefined;
  private readonly sum: { prompt?: number; cached?: number; completion?: number; reasoning?: number } = {};

  constructor(private readonly older = false) {}

  // Read one chunk. text is the reply text that the chunk completed. After a refusal, the caller must stop.
  push(chunk: unknown): ChatStreamStep {
    if (!(chunk instanceof Uint8Array)) return { ok: false };
    const before = this.text.length;
    this.thinking = false;
    const lines = (this.rest + this.decoder.decode(chunk, { stream: true })).split("\n");
    this.rest = lines.pop() ?? "";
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
    // The older form has no finish reason, so [DONE] ends it. The caller must then check that the JSON is whole.
    if (this.form === "response" && this.done && this.text.trim() !== "") return { end: "complete", calls: [] };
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
    if (this.older && typeof part.response === "string" && part.response !== "") return this.response(part.response, part.tool_calls);
    if (!isBlank(part.response) || !isBlank(part.tool_calls)) return false;
    if (part.choices === undefined) return isObject(part.usage);
    if (!Array.isArray(part.choices) || part.choices.length > 1) return false;
    if (part.choices.length === 0) return true;
    if (this.form === "response") return false;
    this.form = "choices";
    const choice: unknown = part.choices[0];
    if (!isObject(choice) || !isObject(choice.delta)) return false;
    const { content, tool_calls: pieces, function_call: older, reasoning, reasoning_content: reasoningContent } = choice.delta;
    if (!isBlank(reasoning) || !isBlank(reasoningContent)) this.thinking = true;
    if (!isBlank(older)) return false;
    if (typeof content === "string") this.text += content;
    else if (!isBlank(content)) return false;
    if (!isBlank(pieces) && !(Array.isArray(pieces) && pieces.every((piece) => this.piece(piece)))) return false;
    if (typeof choice.finish_reason === "string") this.finish = choice.finish_reason;
    return isBlank(choice.finish_reason) || typeof choice.finish_reason === "string";
  }

  // Read one text of the older form. false when the stream also has parts of the form of GLM.
  private response(text: string, calls: unknown): boolean {
    if (this.form === "choices" || !(isBlank(calls) || (Array.isArray(calls) && calls.length === 0))) return false;
    this.form = "response";
    this.text += text;
    return true;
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
    const open = this.calls[index];
    if (open !== undefined) {
      if ((!isBlank(id) && id !== open.id) || (!isBlank(name) && name !== open.name)) return false;
      open.arguments += text;
      return true;
    }
    if (index !== this.calls.length || typeof id !== "string" || id === "" || typeof name !== "string" || name === "") return false;
    if (this.calls.some((call) => call.id === id)) return false;
    this.calls.push({ id, name, arguments: text });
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
