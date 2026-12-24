// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { callOf, done, reply, say } from "../../../test/chat-page";
import { NO_VIEWS } from "../../../test/chat-reads";
import { fakeAccessToken, fakeFetch, json } from "../../../test/fake-fetch";
import { openCookieSession } from "../../client/cookie-session";
import type { ChatEvent } from "../../domain/chat/stream";
import { useLoop } from "../useLoop";
import type { DataChoice } from "./chat-settings";
import { useChat } from "./useChat";

// The offer of Fast after a Deep reply that stops early (slice 13, "Fast and Deep"). These tests give the
// settings to the hook. All texts are made up.

afterEach(cleanup);

function show(first: ChatEvent[], { data }: { data?: DataChoice } = { data: "real" }) {
  const opened = openCookieSession({ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" });
  if (!opened.ok) throw new Error("no session");
  const { session } = opened;
  const bodies: { mode: string; messages: unknown[] }[] = [];
  const api = fakeFetch((url, init) => {
    if (url.includes("/schemes/")) return json(401, {});
    if (!url.endsWith("/chat")) return new Response(null, { status: 204 });
    bodies.push(JSON.parse(String(init.body)) as (typeof bodies)[number]);
    return bodies.length === 1 ? reply(...first) : reply(say("Done."), done());
  });
  const onSessionEnded = () => {};
  const { result } = renderHook(() => {
    const loop = useLoop({ session, fetch: api.fetch, onSessionEnded });
    return useChat({ session, fetch: api.fetch, onSessionEnded, loop, mode: "deep", dataNow: () => data, state: () => ({ environment: "dev" }), openScheme: async () => false, viewsFor: () => NO_VIEWS });
  });
  return { result, bodies };
}

describe("a Deep reply that stops early", () => {
  it.each<[string, ChatEvent]>([
    ["a cut reply", { type: "end", end: "cut" }],
    ["the time limit", { type: "error", error: "time-limit", message: "Synthetic." }],
  ])("offers Fast after %s, and changes the mode only when the person takes it", async (_label, last) => {
    const { result, bodies } = show([say("A part"), last]);
    await act(() => result.current.send("Hard question"));
    expect(result.current.offer).toMatchObject({ label: "Try in Fast" });
    expect(bodies.map((body) => body.mode)).toEqual(["deep"]);
    act(() => result.current.offer?.take());
    await waitFor(() => expect(result.current.busy).toBe(false));
    // The cut text goes out of the history, so the model answers the question again.
    expect(bodies[1]).toMatchObject({ mode: "fast", messages: [{ role: "user", content: "Hard question" }] });
    await act(() => result.current.send("Next"));
    expect(bodies[2].mode).toBe("deep");
  });

  it("stays in Deep when the person sends a message in place of the offer", async () => {
    const { result, bodies } = show([say("A part"), { type: "end", end: "cut" }]);
    await act(() => result.current.send("Hard question"));
    await act(() => result.current.send("Go on"));
    expect(bodies[1]).toMatchObject({ mode: "deep", messages: [{ role: "user" }, { role: "assistant", content: "A part" }, { role: "user", content: "Go on" }] });
    expect(result.current.offer).toBeUndefined();
  });
});

describe("a session that ended", () => {
  it("ends the turn, so that the composer does not stay busy", async () => {
    const { result, bodies } = show([done(callOf("c1", "find_scheme", { text: "Synthetic" }))]);
    await act(() => result.current.send("Find it"));
    expect(result.current.busy).toBe(false);
    expect(result.current.stop).toBeUndefined();
    expect(bodies).toHaveLength(1);
  });
});

describe("a message with no data choice", () => {
  it("does not go out, also when the composer lets it through", async () => {
    const { result, bodies } = show([say("Never."), done()], {});
    await act(() => result.current.send("Hello"));
    expect(bodies).toEqual([]);
    expect(result.current.busy).toBe(false);
  });
});
