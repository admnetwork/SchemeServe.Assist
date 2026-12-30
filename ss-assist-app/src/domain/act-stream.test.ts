import { describe, expect, it, vi } from "vitest";
import { ACT_ACCEPT, ACT_STREAM_TYPE, ACT_WORKING_LINE, actPhaseLine, actResultLine, wantsActStream, wholeActReply } from "./act-stream";
import { USAGE_EVENT_HEADER } from "./usage/job-context";

// Slice 11 Task 36: the streamed form of an act reply. All values are made up.

const BODY = { items: [{ kind: "Person", quote: "Zoë\nTestley" }], issues: [] };

function streamed(text: string, cut = 0): Response {
  const bytes = new TextEncoder().encode(text);
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of [bytes.slice(0, cut), bytes.slice(cut)]) controller.enqueue(chunk);
      controller.close();
    },
  });
  return new Response(body, { headers: { "Content-Type": ACT_STREAM_TYPE, "X-Other": "kept" } });
}

describe("the streamed act reply", () => {
  it("gives the status, the body, and the usage event of the envelope, for a cut at each byte", async () => {
    const text = `${ACT_WORKING_LINE}${ACT_WORKING_LINE}${actResultLine({ status: 429, body: BODY, usageEvent: "event-1" })}`;
    for (let cut = 0; cut <= new TextEncoder().encode(text).length; cut += 1) {
      const reply = await wholeActReply(streamed(text, cut));
      expect([reply.status, reply.headers.get(USAGE_EVENT_HEADER), reply.headers.get("X-Other"), reply.headers.get("Content-Type")]).toEqual([429, "event-1", "kept", "application/json"]);
      expect(await reply.json()).toEqual(BODY);
    }
  });

  it("tells each working line and its phase, and accepts a line with no phase or with another one", async () => {
    const other = '{"type":"working","phase":"other"}\n';
    const text = `${ACT_WORKING_LINE}${actPhaseLine("waiting")}${actPhaseLine("thinking")}${ACT_WORKING_LINE}${other}${actPhaseLine("writing")}${actResultLine({ status: 200, body: BODY })}`;
    const onLine = vi.fn();
    const reply = await wholeActReply(streamed(text, 30), onLine);
    expect(await reply.json()).toEqual(BODY);
    expect(onLine.mock.calls).toEqual([[undefined], ["waiting"], ["thinking"], [undefined], [undefined], ["writing"]]);
  });

  // An old page reads only the type of a working line.
  it("keeps the type of a working line in a line with a phase", () => {
    expect(JSON.parse(actPhaseLine("writing"))).toEqual({ type: "working", phase: "writing" });
  });

  it("gives no usage event when the envelope has none", async () => {
    expect((await wholeActReply(streamed(actResultLine({ status: 200, body: BODY })))).headers.has(USAGE_EVENT_HEADER)).toBe(false);
  });

  it.each([
    ["nothing", ""],
    ["working lines only", ACT_WORKING_LINE],
    ["a part of the envelope", `${ACT_WORKING_LINE}${actResultLine({ status: 200, body: BODY }).slice(0, -8)}`],
    ["an envelope with no line end", actResultLine({ status: 200, body: BODY }).trimEnd()],
    ["a line of an unknown type", `{"type":"other"}\n${actResultLine({ status: 200, body: BODY })}`],
    ["a line that is not JSON", `<html>\n${actResultLine({ status: 200, body: BODY })}`],
    ["a status that is not a number", '{"type":"result","status":"200","body":{}}\n'],
    ["an envelope with no body", '{"type":"result","status":200}\n'],
  ])("fails, and gives no reply, for a stream with %s", async (_name, text) => {
    await expect(wholeActReply(streamed(text))).rejects.toThrow("The connection to Assist ended before the result.");
  });

  it("gives the error of a read that fails, such as the abort of the person", async () => {
    const abort = new DOMException("synthetic", "AbortError");
    const body = new ReadableStream({ start: (controller) => controller.error(abort) });
    await expect(wholeActReply(new Response(body, { headers: { "Content-Type": ACT_STREAM_TYPE } }))).rejects.toBe(abort);
  });

  it("gives a reply of the old form unchanged", async () => {
    const old = new Response("{}", { status: 400, headers: { "Content-Type": "application/json" } });
    expect(await wholeActReply(old)).toBe(old);
  });

  it("wants the streamed form only when the Accept header names it", () => {
    expect(wantsActStream(ACT_ACCEPT)).toBe(true);
    for (const accept of [null, "", "application/json", "*/*"]) expect(wantsActStream(accept)).toBe(false);
  });
});
