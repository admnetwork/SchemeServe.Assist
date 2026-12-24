import { describe, expect, it } from "vitest";
import { CHAT_ERROR_KINDS, CHAT_STREAM_TYPE, chatEvents, chatLine, type ChatEvent } from "./stream";

// Synthetic values only.
const CALL = { id: "call-1", name: "find_scheme", arguments: '{"text":"Shop\\n"}' };
const REPLY: ChatEvent[] = [
  { type: "thinking" },
  { type: "text", text: "Roof\nand 😀 " },
  { type: "text", text: "wall" },
  { type: "end", end: "complete", calls: [CALL] },
];
const TEXT = REPLY[1]!;
const LOST = { type: "error", error: "lost", message: expect.any(String) };

function bodyOf(chunks: Uint8Array[], after?: Error): { body: ReadableStream<Uint8Array>; cancelled(): boolean } {
  const left = [...chunks];
  let cancelled = false;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      const next = left.shift();
      if (next !== undefined) controller.enqueue(next);
      else if (after !== undefined) controller.error(after);
      else controller.close();
    },
    cancel: () => void (cancelled = true),
  });
  return { body, cancelled: () => cancelled };
}

const bytes = (text: string) => new TextEncoder().encode(text);

async function read(body: ReadableStream<Uint8Array> | null): Promise<ChatEvent[]> {
  const events: ChatEvent[] = [];
  for await (const event of chatEvents(body)) events.push(event);
  return events;
}

describe("chatLine", () => {
  it("gives one line of JSON for each event", () => {
    for (const event of REPLY) {
      const line = chatLine(event);
      expect(line.indexOf("\n")).toBe(line.length - 1);
      expect(JSON.parse(line)).toEqual(event);
    }
  });

  // Cloudflare compresses application/json, and it does not list this type.
  it("has a media type of its own", () => expect(CHAT_STREAM_TYPE).toBe("application/x-ndjson"));
});

describe("chatEvents", () => {
  const all = bytes(REPLY.map(chatLine).join(""));

  it.each([1, 2, 3, 7, all.length])("reads the same events from chunks of %i bytes", async (size) => {
    const chunks = Array.from({ length: Math.ceil(all.length / size) }, (_, index) => all.slice(index * size, (index + 1) * size));
    expect(await read(bodyOf(chunks).body)).toEqual(REPLY);
  });

  it.each(CHAT_ERROR_KINDS)("reads the error kind %s", async (error) => {
    const event: ChatEvent = { type: "error", error, message: "Synthetic message." };
    expect(await read(bodyOf([bytes(chatLine(event))]).body)).toEqual([event]);
  });

  it("reads a cut reply", async () => {
    const cut: ChatEvent = { type: "end", end: "cut" };
    expect(await read(bodyOf([bytes(chatLine(TEXT) + chatLine(cut))]).body)).toEqual([TEXT, cut]);
  });

  it("gives lost when the stream ends, or fails, before the last event", async () => {
    const start = bytes(chatLine(TEXT) + '{"type":"end","end":"comp');
    expect(await read(bodyOf([start]).body)).toEqual([TEXT, LOST]);
    expect(await read(bodyOf([start], new Error("Synthetic network text")).body)).toEqual([TEXT, LOST]);
    expect(await read(bodyOf([]).body)).toEqual([LOST]);
    expect(await read(null)).toEqual([LOST]);
  });

  it.each([
    "not json",
    "[]",
    '{"type":"other"}',
    '{"type":"text","text":5}',
    '{"type":"end","end":"complete"}',
    '{"type":"end","end":"complete","calls":[{"id":"a","name":"b","arguments":{}}]}',
    '{"type":"error","error":"other","message":"x"}',
    '{"type":"error","error":"failed"}',
  ])("gives lost and stops at a line with another form: %s", async (line) => {
    const fake = bodyOf([bytes(`${line}\n${chatLine(TEXT)}`), bytes(chatLine(TEXT))]);
    expect(await read(fake.body)).toEqual([LOST]);
  });

  it("gives nothing after the last event", async () => {
    expect(await read(bodyOf([bytes(chatLine({ type: "end", end: "cut" }) + chatLine(TEXT))]).body)).toEqual([{ type: "end", end: "cut" }]);
  });

  it("cancels the body when the caller stops", async () => {
    const fake = bodyOf([bytes(chatLine(TEXT)), bytes(chatLine(TEXT)), bytes(chatLine(TEXT))]);
    for await (const event of chatEvents(fake.body)) {
      expect(event).toEqual(TEXT);
      break;
    }
    expect(fake.cancelled()).toBe(true);
  });
});
