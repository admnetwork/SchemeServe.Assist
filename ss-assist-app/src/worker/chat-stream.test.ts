import { describe, expect, it } from "vitest";
import { callPart, deltaPart, firstPart, reasoningPart, SSE_DONE, sse, textPart, totalParts } from "../../test/fake-ai";
import { ChatStreamReader, type ChatStreamEnd } from "./chat-stream";

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

const read = (...parts: unknown[]): string => parts.map(sse).join("");

// Read a whole stream that comes in these chunks. A refused chunk ends the read.
function readAll(chunks: Uint8Array[]): { texts: string[]; end: ChatStreamEnd | null | "refused"; reader: ChatStreamReader } {
  const reader = new ChatStreamReader();
  const texts: string[] = [];
  for (const chunk of chunks) {
    const step = reader.push(chunk);
    if (!step.ok) return { texts, end: "refused", reader };
    texts.push(step.text);
  }
  return { texts, end: reader.end(), reader };
}

const endOf = (text: string) => readAll([bytes(text)]).end;

// The reader gives each call its own id (slice 13 Task 20).
const OWN_ID: unknown = expect.stringMatching(/^call-[0-9a-f]{32}$/);

const TWO_CALLS = read(
  firstPart(),
  textPart("I will look at £ and 日本."),
  callPart([{ index: 0, id: "call-a", name: "find_scheme", arguments: '{"text": "' }]),
  callPart([{ index: 0, arguments: 'Shops"}' }, { index: 1, id: "call-b", name: "open_scheme" }]),
  callPart([{ index: 1, arguments: '{"schemeId": 7}' }], "tool_calls"),
  ...totalParts(600, 40, 512),
) + SSE_DONE;

const TWO_CALLS_END = {
  end: "complete",
  calls: [
    { id: OWN_ID, name: "find_scheme", arguments: '{"text": "Shops"}' },
    { id: OWN_ID, name: "open_scheme", arguments: '{"schemeId": 7}' },
  ],
};

describe("ChatStreamReader", () => {
  it("reads text and two calls, also when one part ends a call and starts the next", () => {
    const { end, reader } = readAll([bytes(TWO_CALLS)]);
    expect(end).toEqual(TWO_CALLS_END);
    expect(reader.text).toBe("I will look at £ and 日本.");
    expect(reader.done).toBe(true);
  });

  it("gives the same result when each byte comes in its own chunk", () => {
    const { texts, end, reader } = readAll([...bytes(TWO_CALLS)].map((byte) => Uint8Array.of(byte)));
    expect(end).toEqual(TWO_CALLS_END);
    expect(texts.join("")).toBe("I will look at £ and 日本.");
    expect(reader.usage()).toMatchObject({ prompt_tokens: 600, completion_tokens: 40 });
  });

  it("reads CRLF line ends, a comment, another field, and an event with two data lines", () => {
    const [head, tail] = JSON.stringify(textPart("Hello", "stop")).split('"choices":');
    const text = `: wait\r\nevent: message\r\ndata: ${head}\r\ndata: "choices":${tail}\r\n\r\ndata:[DONE]\r\n\r\n`;
    const { end, reader } = readAll([bytes(text)]);
    expect(end).toEqual({ end: "complete", calls: [] });
    expect(reader.text).toBe("Hello");
  });

  it("gives the text of a part that also has reasoning, and never the reasoning", () => {
    const { texts, reader } = readAll([bytes(read(firstPart(), reasoningPart("Secret thought"), reasoningPart(" end", "Hello")))]);
    expect(texts).toEqual(["Hello"]);
    expect(JSON.stringify(reader)).not.toContain("thought");
  });

  it("reads a finish reason on a part with an empty delta", () => {
    expect(endOf(read(textPart("Hello"), deltaPart({}, "stop")) + SSE_DONE)).toEqual({ end: "complete", calls: [] });
  });

  it("gives cut when no finish reason and no [DONE] came", () => {
    expect(endOf(read(firstPart(), textPart("Hel")))).toEqual({ end: "cut" });
    expect(endOf(read(callPart([{ index: 0, id: "a", name: "find_scheme", arguments: '{"te' }])))).toEqual({ end: "cut" });
    expect(endOf(read(textPart("Hel")) + 'data: {"choi')).toEqual({ end: "cut" });
    expect(endOf("")).toEqual({ end: "cut" });
  });

  it("accepts a finish reason with no [DONE]", () => {
    expect(endOf(read(textPart("Hello", "stop")))).toEqual({ end: "complete", calls: [] });
  });

  // A second call that never came would be lost silently.
  it("gives cut for a [DONE] with no finish reason", () => {
    expect(endOf(read(textPart("Hello")) + SSE_DONE)).toEqual({ end: "cut" });
    expect(endOf(read(callPart([{ index: 0, id: "a", name: "find_scheme", arguments: "{}" }])) + SSE_DONE)).toEqual({ end: "cut" });
  });

  it("gives cut for the finish reason length, with the text so far and no calls", () => {
    const { end, reader } = readAll([bytes(read(textPart("Hel"), callPart([{ index: 0, id: "a", name: "find_scheme", arguments: '{"te' }], "length")) + SSE_DONE)]);
    expect(end).toEqual({ end: "cut" });
    expect(reader.text).toBe("Hel");
  });

  const first = { index: 0, id: "a", name: "find_scheme", arguments: "{}" };

  it.each<[string, unknown[]]>([
    ["no text and no call", [firstPart(), deltaPart({}, "stop")]],
    ["the finish reason tool_calls with no call", [textPart("Hello", "tool_calls")]],
    ["the finish reason content_filter", [textPart("Hello", "content_filter")]],
    ["an unknown finish reason", [textPart("Hello", "made_up")]],
    ["arguments that are not JSON", [callPart([{ ...first, arguments: '{"text": ' }], "tool_calls")]],
    ["arguments that are not an object", [callPart([{ ...first, arguments: "[1]" }], "tool_calls")]],
  ])("gives no result at the end for %s", (_, parts) => {
    expect(endOf(read(...parts) + SSE_DONE)).toBeNull();
  });

  // read_question_set has no argument, and nobody has measured what GLM 5.3 sends for such a call.
  it.each<[string, object]>([
    ["no arguments", {}],
    ["empty arguments", { arguments: "" }],
    ["blank arguments", { arguments: " " }],
  ])("reads a call with %s as a call with an empty object", (_, args) => {
    const call = { index: 0, id: "a", name: "read_question_set", ...args };
    expect(endOf(read(callPart([call], "tool_calls")) + SSE_DONE)).toEqual({ end: "complete", calls: [{ id: OWN_ID, name: "read_question_set", arguments: "{}" }] });
  });

  // An id is text of the model, and it goes back in each later request, where no code hides it.
  it("gives each call its own id, and none of the text that the model gave as an id", () => {
    const hostile = { ...first, id: "Quillet Exampleton" };
    const calls = [read(callPart([hostile, { ...hostile, index: 1 }], "tool_calls")) + SSE_DONE, read(callPart([hostile], "tool_calls")) + SSE_DONE].flatMap((text) => {
      const end = endOf(text);
      return end !== null && typeof end === "object" && end.end === "complete" ? end.calls : [];
    });
    expect(calls).toHaveLength(3);
    expect(calls).toEqual(calls.map(() => ({ id: OWN_ID, name: "find_scheme", arguments: "{}" })));
    expect(new Set(calls.map(({ id }) => id)).size).toBe(3);
  });

  const toolPart = (...calls: unknown[]) => deltaPart({ tool_calls: calls });

  it.each<[string, unknown]>([
    ["a call with no name", callPart([{ index: 0, id: "a", arguments: "{}" }])],
    ["a call with an empty name", callPart([{ ...first, name: "" }])],
    ["a call with no id", callPart([{ index: 0, name: "find_scheme", arguments: "{}" }])],
    ["a call with no index", toolPart({ id: "a", type: "function", function: { name: "find_scheme", arguments: "{}" } })],
    ["a call with no function", toolPart({ id: "a", type: "function", index: 0 })],
    ["a call of another type", toolPart({ id: "a", type: "custom", index: 0, function: { name: "find_scheme", arguments: "{}" } })],
    ["arguments as an object", toolPart({ id: "a", type: "function", index: 0, function: { name: "find_scheme", arguments: {} } })],
    ["a gap in the index", callPart([{ ...first, index: 1 }])],
    ["a second call with the same index", callPart([first, { ...first, id: "b" }])],
    ["a second name for one call", callPart([first, { index: 0, name: "open_scheme" }])],
    ["tool calls that are not a list", deltaPart({ tool_calls: { index: 0 } })],
    ["the older function_call", deltaPart({ function_call: { name: "find_scheme", arguments: "{}" } })],
    ["tool calls at the top level", { response: "", tool_calls: [{ name: "find_scheme", arguments: {} }] }],
    ["text at the top level", { response: "Hello" }],
    ["text as a list", deltaPart({ content: [{ type: "text", text: "Hello" }] })],
    ["two choices", { choices: [{ index: 0, delta: {} }, { index: 1, delta: { content: "B" } }] }],
    ["a choice with a message and no delta", { choices: [{ index: 0, message: { content: "Hello" } }] }],
    ["a part with no known field", { hello: "there" }],
    ["a part that is not an object", ["Hello"]],
  ])("refuses %s", (_, part) => {
    expect(endOf(read(part))).toBe("refused");
  });

  it("refuses a part that is not JSON", () => {
    expect(endOf("data: {broken}\n\n")).toBe("refused");
  });

  it("gives the error of an error part", () => {
    const error = { message: "made-up platform text", code: 3040 };
    expect(new ChatStreamReader().push(bytes(sse({ error })))).toEqual({ ok: false, error });
  });

  it("gives the usage of the total part, not the sum", () => {
    const { reader } = readAll([bytes(TWO_CALLS)]);
    expect(reader.usage()).toMatchObject({ prompt_tokens: 600, completion_tokens: 40, prompt_tokens_details: { cached_tokens: 512 } });
  });

  // The first part says 0 cached tokens, and the true count comes at the end. So a 0 in a cut stream is not known.
  it("gives the sum of the parts of a cut stream, with no cached count", () => {
    const { reader } = readAll([bytes(read(firstPart(600), textPart("a"), textPart("b")))]);
    expect(reader.usage()).toEqual({ prompt_tokens: 600, completion_tokens: 4 });
  });

  it("gives no usage when no part had one", () => {
    expect(readAll([]).reader.usage()).toBeUndefined();
  });
});
