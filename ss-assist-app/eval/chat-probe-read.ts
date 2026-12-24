// The reader of one chat stream of the probe (slice 13 Task 5). It is pure: text and times go in, a record comes out.
// The adapter of slice 13 Task 6 does not import it. The probe shows which shape the adapter must read.
//
// The Cloudflare docs do not give the shape of a stream part. streaming-output.json of the model page says only
// { type: "string", contentType: "text/event-stream", format: "binary" }. So the reader accepts more than one shape,
// and it lists each shape that it saw:
// - The OpenAI-compatible chunk: choices[0].delta with content, reasoning_content or reasoning, and tool_calls, and
//   usage. The sync output of the model page has the same names in choices[0].message.
// - The older Workers AI part: response and tool_calls at the top level, with arguments as an object.
// Sources, read on 2026-12-24:
// - https://developers.cloudflare.com/workers-ai/models/glm-5.3/ (streaming-output.json and sync-output.json)
// - https://developers.cloudflare.com/workers-ai/features/function-calling/traditional/
// - https://developers.cloudflare.com/workers-ai/changelog/ (reasoning_content or reasoning, and finish_reason on the
//   usage chunk)

// The time of a part in milliseconds from the start of the call. worker is the clock of the eval Worker, from the call
// of env.AI.run. client is the clock of the runner, from the start of its request.
export type At = { worker: number; client: number };

export type ReadCall = { id: string | null; name: string; arguments: string; pieces: number; valid: boolean };

export type ReadTokens = { promptTokens?: number; cachedPromptTokens?: number; completionTokens?: number; reasoningTokens?: number };

export type ShapeCount = { shape: string; count: number; firstPart: number };

// parts counts the JSON parts. unparsed counts the parts that are not a JSON object. errorParts counts the JSON parts
// with an error key. first.text is the first part whose text is more than white space.
// lastText is the last such part, and textParts counts them.
// tokens holds the usage of the last part with a usage. GLM 5.3 gives each part the tokens of that part only, and the
// total in a last part { response: "", usage } (smoke run of 2026-12-24).
// unknown lists each shape that held content which the reader did not take, with its place, such as
// "delta.content:[{type:string,text:string}]". The raw parts hold that content.
export type ChatReadResult = {
  parts: number;
  text: string;
  textParts: number;
  reasoningChars: number;
  reasoningFields: string[];
  toolCalls: ReadCall[];
  finishReason: string | null;
  tokens: ReadTokens | null;
  usageParts: number;
  usageInLastPart: boolean;
  done: boolean;
  unparsed: number;
  errorParts: number;
  unknown: string[];
  shapes: ShapeCount[];
  first: { part: At | null; reasoning: At | null; text: At | null; toolCall: At | null };
  lastText: At | null;
  last: At | null;
};

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

// Split server-sent events into the data of each event. A blank line ends an event.
// Source: https://html.spec.whatwg.org/multipage/server-sent-events.html#parsing-an-event-stream
export class SseReader {
  // The count of lines that are not part of an event. A field name of the standard and a comment are known lines.
  unknownLines = 0;
  private rest = "";
  private data: string[] = [];

  push(text: string): string[] {
    this.rest += text;
    const events: string[] = [];
    // A CR at the end can be the first half of a CRLF, so it waits for the next text.
    for (let match = /\r\n|\n|\r(?!$)/.exec(this.rest); match !== null; match = /\r\n|\n|\r(?!$)/.exec(this.rest)) {
      const line = this.rest.slice(0, match.index);
      this.rest = this.rest.slice(match.index + match[0].length);
      this.line(line, events);
    }
    return events;
  }

  // The stream ended. An event with no blank line after it still counts, so that the record shows it.
  end(): string[] {
    const events: string[] = [];
    if (this.rest !== "") this.line(this.rest.replace(/\r$/, ""), events);
    this.rest = "";
    this.line("", events);
    return events;
  }

  private line(line: string, events: string[]): void {
    if (line === "") {
      if (this.data.length > 0) events.push(this.data.join("\n"));
      this.data = [];
    } else if (line.startsWith("data:")) {
      this.data.push(line.slice(5).replace(/^ /, ""));
    } else if (!/^(?::|(?:data|event|id|retry)(?::|$))/.test(line)) {
      this.unknownLines += 1;
    }
  }
}

// The names and the types of a value, with no content. A list gives each different shape of its items once.
export function shapeOf(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return `[${[...new Set(value.map(shapeOf))].join("|")}]`;
  if (typeof value === "object") return `{${Object.entries(value).map(([key, item]) => `${key}:${shapeOf(item)}`).join(",")}}`;
  return typeof value;
}

function count(value: unknown): number | undefined {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : undefined;
}

function tokensOf(usage: Record<string, unknown>): ReadTokens {
  const prompt = isObject(usage.prompt_tokens_details) ? usage.prompt_tokens_details : {};
  const completion = isObject(usage.completion_tokens_details) ? usage.completion_tokens_details : {};
  const all = {
    promptTokens: count(usage.prompt_tokens),
    cachedPromptTokens: count(prompt.cached_tokens),
    completionTokens: count(usage.completion_tokens),
    reasoningTokens: count(completion.reasoning_tokens),
  };
  return Object.fromEntries(Object.entries(all).filter(([, value]) => value !== undefined));
}

const REASONING_FIELDS = ["reasoning_content", "reasoning"];

type OpenCall = { index: number; id: string | null; name: string; arguments: string; pieces: number };

// null, an empty text, an empty list, and an empty object hold no content.
function isEmpty(value: unknown): boolean {
  return value === undefined || value === null || value === "" || (typeof value === "object" && Object.keys(value).length === 0);
}

// The places in a part that hold content in a shape that the reader does not take.
function unknownIn(part: Record<string, unknown>, choice: unknown, delta: Record<string, unknown>): string[] {
  const found: string[] = [];
  const add = (place: string, value: unknown) => void found.push(`${place}:${shapeOf(value)}`);
  const text = (place: string, value: unknown) => {
    if (!isEmpty(value) && typeof value !== "string") add(place, value);
  };
  const calls = (place: string, value: unknown) => {
    if (isEmpty(value)) return;
    const known = (call: unknown) => {
      if (!isObject(call)) return false;
      const target = isObject(call.function) ? call.function : call;
      return "name" in target || "arguments" in target ? isEmpty(target.arguments) || typeof target.arguments === "string" || isObject(target.arguments) : false;
    };
    if (!Array.isArray(value) || !value.every(known)) add(place, value);
  };
  if (Array.isArray(part.choices) && part.choices.length > 1) add("choices", part.choices);
  if (!isEmpty(part.choices) && !isObject(choice)) add("choices", part.choices);
  for (const [key, value] of Object.entries(delta)) {
    if (key === "role") continue;
    if (key === "content" || REASONING_FIELDS.includes(key)) text(`delta.${key}`, value);
    else if (key === "tool_calls") calls("delta.tool_calls", value);
    else if (!isEmpty(value)) add(`delta.${key}`, value);
  }
  text("response", part.response);
  calls("tool_calls", part.tool_calls);
  if (!["choices", "response", "tool_calls", "usage", "error"].some((key) => key in part)) add("part", part);
  return found;
}

export class ChatRead {
  private readonly sse = new SseReader();
  private readonly calls: OpenCall[] = [];
  private readonly unknown = new Set<string>();
  private readonly shapes = new Map<string, ShapeCount>();
  private readonly out: Omit<ChatReadResult, "toolCalls" | "shapes" | "unknown"> = {
    parts: 0,
    text: "",
    textParts: 0,
    reasoningChars: 0,
    reasoningFields: [],
    finishReason: null,
    tokens: null,
    usageParts: 0,
    usageInLastPart: false,
    done: false,
    unparsed: 0,
    errorParts: 0,
    first: { part: null, reasoning: null, text: null, toolCall: null },
    lastText: null,
    last: null,
  };

  push(text: string, at: At): void {
    for (const event of this.sse.push(text)) this.event(event, at);
  }

  end(at: At): void {
    for (const event of this.sse.end()) this.event(event, at);
  }

  private event(data: string, at: At): void {
    if (data.trim() === "[DONE]") this.out.done = true;
    else this.value(parseJson(data), at);
  }

  // One JSON part, or one complete reply that is not a stream.
  value(part: unknown, at: At): void {
    const { out } = this;
    if (!isObject(part)) {
      out.unparsed += 1;
      return;
    }
    out.parts += 1;
    out.last = at;
    out.first.part ??= at;
    const shape = shapeOf(part);
    const seen = this.shapes.get(shape);
    if (seen === undefined) this.shapes.set(shape, { shape, count: 1, firstPart: out.parts });
    else seen.count += 1;
    if (part.error !== undefined && part.error !== null) out.errorParts += 1;

    out.usageInLastPart = isObject(part.usage);
    if (isObject(part.usage)) {
      out.usageParts += 1;
      out.tokens = tokensOf(part.usage);
    }

    const choice: unknown = Array.isArray(part.choices) ? part.choices[0] : undefined;
    if (isObject(choice) && typeof choice.finish_reason === "string" && choice.finish_reason !== "") out.finishReason = choice.finish_reason;
    const inner = isObject(choice) ? (choice.delta ?? choice.message) : undefined;
    const delta = isObject(inner) ? inner : {};
    for (const place of unknownIn(part, choice, delta)) this.unknown.add(place);

    // GLM 5.3 gives the same text in both reasoning fields of a part, so equal texts count once.
    const reasoning = new Set<string>();
    for (const field of REASONING_FIELDS) {
      const text = delta[field];
      if (typeof text !== "string" || text === "") continue;
      out.first.reasoning ??= at;
      reasoning.add(text);
      if (!out.reasoningFields.includes(field)) out.reasoningFields.push(field);
    }
    for (const text of reasoning) out.reasoningChars += text.length;
    const text = delta.content ?? part.response;
    if (typeof text === "string") {
      out.text += text;
      if (text.trim() !== "") {
        out.first.text ??= at;
        out.lastText = at;
        out.textParts += 1;
      }
    }
    const calls = delta.tool_calls ?? part.tool_calls;
    if (Array.isArray(calls)) calls.forEach((call, position) => this.call(call, position, at));
  }

  private call(piece: unknown, position: number, at: At): void {
    if (!isObject(piece)) return;
    this.out.first.toolCall ??= at;
    const index = count(piece.index) ?? position;
    const target = isObject(piece.function) ? piece.function : piece;
    const id = typeof piece.id === "string" && piece.id !== "" ? piece.id : null;
    const open = this.openCall(index, id, typeof target.name === "string" && target.name !== "");
    open.pieces += 1;
    open.id ??= id;
    if (open.name === "" && typeof target.name === "string") open.name = target.name;
    if (typeof target.arguments === "string") open.arguments += target.arguments;
    else if (isObject(target.arguments)) open.arguments += JSON.stringify(target.arguments);
  }

  // The call that a piece belongs to. A stream can give each whole call in its own part, with no index or with the index
  // 0 on each. So a new id starts a new call. With no id, a name after a call that is already whole starts a new call.
  private openCall(index: number, id: string | null, named: boolean): OpenCall {
    const same = this.calls.filter((call) => call.index === index);
    const known = id === null ? undefined : same.find((call) => call.id === id);
    if (known !== undefined) return known;
    const last = same.at(-1);
    const next = last !== undefined && (id !== null && last.id !== null ? true : id === null && named && isObject(parseJson(last.arguments)));
    if (last !== undefined && !next) return last;
    const open: OpenCall = { index, id: null, name: "", arguments: "", pieces: 0 };
    this.calls.push(open);
    return open;
  }

  result(): ChatReadResult {
    const toolCalls = [...this.calls].sort((a, b) => a.index - b.index).map(({ index: _index, ...call }) => ({ ...call, valid: isObject(parseJson(call.arguments)) }));
    const unknown = [...this.unknown, ...(this.sse.unknownLines > 0 ? ["line outside an event"] : [])];
    return { ...this.out, toolCalls, unknown, shapes: [...this.shapes.values()] };
  }
}
