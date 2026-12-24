// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { callOf, done, reply, say } from "../../../test/chat-page";
import { NO_VIEWS } from "../../../test/chat-reads";
import { fakeAccessToken, fakeFetch, json } from "../../../test/fake-fetch";
import { openCookieSession } from "../../client/cookie-session";
import { countWrite } from "../../client/write-count";
import type { ChatTurnMessage } from "../../domain/chat/request";
import type { ChatEvent } from "../../domain/chat/stream";
import type { ChatState, OpenScheme } from "../../domain/chat/tool";
import { useLoop } from "../useLoop";
import { useChat } from "./useChat";

// What the model hears when the open scheme or the data of SchemeServe changed (slice 13 Task 13). The tests set the state of
// the page. All names are made up.

afterEach(cleanup);

const A: OpenScheme = { schemeId: 55, name: "Synthetic cargo", version: "saved" };
const B: OpenScheme = { ...A, schemeId: 66, name: "Synthetic marine" };
const OUT_OF_DATE = "They can be out of date, so read again";
type Step = { events: ChatEvent[]; before?: (page: Page) => void };
type Page = { state: ChatState; write: () => void };

function show(steps: Step[], scheme: OpenScheme | null = A) {
  const opened = openCookieSession({ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" });
  if (!opened.ok) throw new Error("no session");
  const { session } = opened;
  const page: Page = { state: { environment: "dev", scheme: scheme ?? undefined, openId: 1 }, write: () => countWrite(session) };
  const sent: ChatTurnMessage[][] = [];
  const api = fakeFetch((url, init) => {
    if (!url.endsWith("/chat")) return url.includes("/rules") ? json(200, []) : json(404, {});
    const step = steps[sent.length];
    sent.push((JSON.parse(String(init.body)) as { messages: ChatTurnMessage[] }).messages);
    // The person does something while the reply comes.
    step?.before?.(page);
    return reply(...(step?.events ?? [say("Done."), done()]));
  });
  const onSessionEnded = () => {};
  const { result } = renderHook(() => {
    const loop = useLoop({ session, fetch: api.fetch, onSessionEnded });
    return useChat({ session, fetch: api.fetch, onSessionEnded, loop, mode: "fast", dataNow: () => "real", state: () => page.state, openScheme: async () => false, viewsFor: () => NO_VIEWS });
  });
  return { result, sent, page };
}
const rules = (id: string): ChatEvent[] => [done(callOf(id, "read_rules"))];
const toB = (page: Page) => void (page.state = { ...page.state, scheme: B, openId: 2 });

describe("the same read in one turn", () => {
  it("runs again for another scheme, and pauses for the same scheme", async () => {
    const { result, sent } = show([{ events: rules("c1") }, { events: rules("c2"), before: toB }, { events: rules("c3") }]);
    await act(() => result.current.send("Compare the rules"));
    expect(sent).toHaveLength(3);
    expect(sent[2].filter((message) => message.role === "tool" && ["c1", "c2"].includes(message.callId))).toHaveLength(2);
    expect(result.current.offer).toMatchObject({ label: "Continue" });
  });

  it("runs again after a write, and tells the model that the earlier results can be out of date", async () => {
    const { result, sent } = show([{ events: rules("c1") }, { events: rules("c2"), before: (page) => page.write() }]);
    await act(() => result.current.send("Read the rules"));
    expect(result.current.offer).toBeUndefined();
    expect(sent).toHaveLength(3);
    expect(JSON.stringify(sent[1])).not.toContain(OUT_OF_DATE);
    expect(sent[2].at(-1)?.content).toContain(OUT_OF_DATE);
  });
});

describe("a write between two turns", () => {
  it("is in the next statement of the open scheme only", async () => {
    const { result, sent, page } = show([{ events: rules("c1") }]);
    page.write();
    await act(() => result.current.send("One"));
    // A write before the first message makes no earlier result old.
    expect(JSON.stringify(sent[1])).not.toContain(OUT_OF_DATE);
    page.write();
    await act(() => result.current.send("Two"));
    expect(sent[2].at(-1)?.content).toContain(OUT_OF_DATE);
    await act(() => result.current.send("Three"));
    expect(sent[3].at(-1)?.content).not.toContain(OUT_OF_DATE);
    expect(sent[3].at(-1)?.content).toContain("Synthetic cargo");
  });

  it("is told also when no scheme is open now", async () => {
    const { result, sent, page } = show([], null);
    await act(() => result.current.send("One"));
    expect(sent[0]).toHaveLength(1);
    page.write();
    await act(() => result.current.send("Two"));
    expect(sent[1].at(-1)?.content).toContain(OUT_OF_DATE);
  });
});

// Slice 13 Task 15. An import makes many writes, and the model hears of them once.
describe("while the page writes", () => {
  const NOW = "The page writes to SchemeServe now.";
  const set = (page: Page, writing?: string) => void (page.state = { ...page.state, writing });
  const count = (messages: ChatTurnMessage[], text: string) => messages.filter(({ content }) => content.includes(text)).length;

  it("says so once, refuses each tool, and says once that the write ended", async () => {
    const { result, sent, page } = show([
      { events: rules("c1"), before: (now) => (set(now, "Made-up reason: a write runs."), now.write()) },
      { events: [done(callOf("c2", "read_open_scheme"))], before: (now) => now.write() },
      { events: [say("I wait."), done()] },
    ]);
    await act(() => result.current.send("Read the rules"));
    expect(sent).toHaveLength(3);
    expect(sent[1].find((message) => message.role === "tool" && message.callId === "c1")?.content).toContain("Made-up reason: a write runs.");
    expect(count(sent[1], NOW)).toBe(1);
    expect(count(sent[2], NOW)).toBe(1);
    page.write();
    await act(() => result.current.send("Is it ready?"));
    expect(count(sent[3], NOW)).toBe(1);
    expect(count(sent[3], OUT_OF_DATE)).toBe(0);
    set(page);
    await act(() => result.current.send("And now?"));
    expect(count(sent[4], OUT_OF_DATE)).toBe(1);
    await act(() => result.current.send("Go on"));
    expect(count(sent[5], OUT_OF_DATE)).toBe(1);
    expect(count(sent[5], NOW)).toBe(1);
  });

  it("says after the end that the results can be out of date, also when the first message came during the write", async () => {
    const { result, sent, page } = show([]);
    set(page, "Made-up reason: a write runs.");
    await act(() => result.current.send("Hello"));
    expect(count(sent[0], NOW)).toBe(1);
    set(page);
    await act(() => result.current.send("And now?"));
    expect(count(sent[1], OUT_OF_DATE)).toBe(1);
  });
});
