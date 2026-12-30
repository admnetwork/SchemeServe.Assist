// @vitest-environment jsdom
import { cleanup, fireEvent, render, renderHook, screen, waitFor, act } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { callOf, done, openReply, reply, say, storedChoice, turnChatOn } from "../../test/chat-page";
import { fakeAccessToken, fakeFetch, json } from "../../test/fake-fetch";
import { makeProposal, makeStep } from "../../test/make-proposal";
import { openCookieSession } from "../client/cookie-session";
import type { Session } from "../client/session";
import { sessionLog } from "../client/session-log";
import type { ChatEvent } from "../domain/chat/stream";
import { LoopWorkspace } from "./LoopWorkspace";
import { useConfirm, type StepFn } from "../jobs/useConfirm";
import { createJobs } from "../jobs/usage/job";
import { sendAudio } from "./voice/send-audio";

// The session log of the steps, the chat, and the microphone (slice 13 Task 21). All names and values are made up.

const CHAT_URL = "/apps/assist/api/chat";
const CLIENT = "Zebedee Quill";
const CLIENT_TEXT = /zebedee|quill/i;

function devSession(): Session {
  const opened = openCookieSession({ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" });
  if (!opened.ok) throw new Error("no session");
  return opened.session;
}

const linesOf = (session: Session) => sessionLog(session).lines.map(({ at: _at, ms: _ms, call: _call, ...rest }) => rest);
const toolLines = (session: Session) => linesOf(session).filter(({ action }) => action === "tool");

// Make each new line of the log throw. The result mends the log and gives the count of the lines that threw.
function breakLog(): () => number {
  const freeze = Object.freeze;
  let thrown = 0;
  const spy = vi.spyOn(Object, "freeze").mockImplementation(((value: unknown) => {
    if (typeof value !== "object" || value === null || !("action" in value && "stage" in value)) return freeze(value);
    thrown += 1;
    throw new Error("synthetic");
  }) as typeof Object.freeze);
  return () => {
    spy.mockRestore();
    return thrown;
  };
}

let chatOff: () => void;
beforeEach(() => {
  chatOff = turnChatOn();
  localStorage.setItem("ss-assist.chat-data", storedChoice("real"));
});
afterEach(() => {
  cleanup();
  chatOff();
  localStorage.clear();
  sessionStorage.clear();
  vi.restoreAllMocks();
});

describe("the steps of a write", () => {
  const steps = () =>
    makeProposal({
      title: CLIENT,
      change: { steps: [makeStep({ n: 1, target: CLIENT }), makeStep({ n: 2, target: CLIENT, dependsOn: [1] }), makeStep({ n: 3, target: CLIENT })] },
    });
  const runs: StepFn[] = [
    { operation: "update", run: async () => ({ state: "failed", message: `SchemeServe refused ${CLIENT}` }) },
    { operation: "update", run: async () => ({ state: "done", message: CLIENT }) },
    { operation: "update", run: async () => Promise.reject(new Error(CLIENT)) },
  ];

  it("adds one line for each step, with its state and no text of it", async () => {
    const session = devSession();
    const { result } = renderHook(() => useConfirm(session.identity, session));
    await act(async () => void (await result.current.confirm(steps(), runs, () => true)));
    expect(linesOf(session)).toEqual([
      { action: "step", stage: "update", code: "step-failed" },
      { action: "step", stage: "update", code: "step-not-run" },
      { action: "step", stage: "update", code: "step-outcome-unknown" },
    ]);
    expect(JSON.stringify(sessionLog(session))).not.toMatch(CLIENT_TEXT);
  });

  it("does the write also when the log fails", async () => {
    const session = devSession();
    const { result } = renderHook(() => useConfirm(session.identity, session));
    const mend = breakLog();
    let run: Awaited<ReturnType<typeof result.current.confirm>>;
    await act(async () => void (run = await result.current.confirm(steps(), [runs[1], runs[1], runs[1]], () => true)));
    expect(run!.result.steps.map(({ state }) => state)).toEqual(["done", "done", "done"]);
    expect(mend()).toBe(3);
    expect(linesOf(session)).toEqual([]);
  });
});

describe("the chat", () => {
  async function talk(replies: (ChatEvent[] | Response)[], text = "Hello") {
    const session = devSession();
    let n = 0;
    const api = fakeFetch((url) => {
      if (url !== CHAT_URL) return url.startsWith("/") ? new Response(null, { status: 204 }) : json(500, { message: CLIENT });
      const next = replies[n++];
      return next instanceof Response ? next : reply(...(next ?? [say(CLIENT), done()]));
    });
    render(<LoopWorkspace session={session} fetch={api.fetch} onSessionEnded={() => undefined} chat />);
    const composer = await screen.findByLabelText("Message to Assist");
    fireEvent.change(composer, { target: { value: text } });
    fireEvent.keyDown(composer, { key: "Enter" });
    await waitFor(() => expect(screen.getByTestId("chat-status").textContent).toMatch(/complete|failed|paused/));
    return { session, api };
  }

  it("adds one line for each tool call, with no argument, no result, and no name of the model", async () => {
    const { session, api } = await talk(
      [[done(callOf("c1", "find_scheme", { text: CLIENT }), callOf("c2", "Zebedee_Quill", { name: CLIENT }), callOf("c3", "read_question_set", { [CLIENT]: CLIENT }))]],
      `Tell me about ${CLIENT}`,
    );
    expect(toolLines(session)).toEqual([
      { action: "tool", stage: "find_scheme", status: 500, code: "http" },
      { action: "tool", stage: "unknown-tool", code: "refused" },
      { action: "tool", stage: "read_question_set", code: "refused" },
    ]);
    expect(linesOf(session)).toContainEqual(expect.objectContaining({ route: "GET /schemes", status: 500, code: "http" }));
    expect(JSON.stringify(sessionLog(session))).not.toMatch(CLIENT_TEXT);
    // The log goes nowhere: no request and no usage event has a line of it, and no storage has it.
    const sent = JSON.stringify(api.calls.map(({ init }) => init.body ?? ""));
    const stored = JSON.stringify([{ ...localStorage }, { ...sessionStorage }]);
    for (const part of ["unknown-tool", "GET /schemes", '"at":', '\\"at\\":']) for (const text of [sent, stored]) expect(text).not.toContain(part);
  });

  it("gives the code of a reply that failed inside the stream", async () => {
    const { session } = await talk([[say(CLIENT), { type: "error", error: "time-limit", message: CLIENT }]]);
    expect(linesOf(session)).toContainEqual({ action: "chat", stage: "reply", code: "time-limit", correlationId: expect.any(String) });
    expect(JSON.stringify(sessionLog(session))).not.toMatch(CLIENT_TEXT);
  });

  // The clock of the test moves only when the test moves it, so the time of a line is exact.
  async function timed(end: (open: ReturnType<typeof openReply>) => void | Promise<void>) {
    let clock = 5000;
    vi.spyOn(performance, "now").mockImplementation(() => clock);
    const session = devSession();
    const replies: ReturnType<typeof openReply>[] = [];
    const api = fakeFetch((url, init) => {
      if (url !== CHAT_URL) return new Response(null, { status: 204 });
      clock += 300;
      const open = openReply(init.signal);
      replies.push(open);
      return open.response;
    });
    render(<LoopWorkspace session={session} fetch={api.fetch} onSessionEnded={() => undefined} chat />);
    const composer = await screen.findByLabelText("Message to Assist");
    fireEvent.change(composer, { target: { value: "Hello" } });
    fireEvent.keyDown(composer, { key: "Enter" });
    await waitFor(() => expect(replies).toHaveLength(1));
    replies[0].send(say("Made-up text."));
    await screen.findByText("Made-up text.");
    clock += 4000;
    await end(replies[0]);
    await waitFor(() => expect(sessionLog(session).lines.some(({ action }) => action === "chat")).toBe(true));
    return sessionLog(session).lines.filter(({ action, route }) => action === "chat" || route === "POST /apps/assist/api/chat").map(({ action, ms, code }) => ({ action, ms, code }));
  }

  it.each<[string, (open: ReturnType<typeof openReply>) => void, string | undefined]>([
    ["a good reply", (open) => open.send(done()), undefined],
    ["a reply that failed", (open) => open.send({ type: "error", error: "time-limit", message: "x" }), "time-limit"],
    ["a reply that the platform cut", (open) => open.send({ type: "end", end: "cut" }), "cut"],
    ["a reply that the person stopped", () => void fireEvent.click(screen.getByRole("button", { name: "Stop" })), "stopped"],
  ])("gives the time of %s from the start of the model call to its end", async (_name, end, code) => {
    expect(await timed(end)).toEqual([
      { action: "model", ms: 300, code: undefined },
      { action: "chat", ms: 4300, code },
    ]);
  });

  it("gives a pause its own line with no time, after the line of its reply", async () => {
    const { session } = await talk([[done(callOf("c1", "read_checks"))], [done(callOf("c2", "read_checks"))]]);
    const chat = sessionLog(session).lines.filter(({ action }) => action === "chat");
    expect(chat.map(({ code }) => code)).toEqual([undefined, undefined, "repeated-call"]);
    expect(chat.map(({ ms }) => typeof ms)).toEqual(["number", "number", "undefined"]);
  });

  it("answers also when the log fails", async () => {
    const mend = breakLog();
    const { session } = await talk([[done(callOf("c1", "find_scheme", { text: "a" }))]]);
    expect(screen.getByTestId("chat-status").textContent).toBe("The reply is complete.");
    expect(mend()).toBeGreaterThan(2);
    expect(linesOf(session)).toEqual([]);
  });
});

describe("the microphone", () => {
  it("keeps no audio, no name, and no transcript", async () => {
    const session = devSession();
    let status = 200;
    const api = fakeFetch(() => json(status, status === 200 ? { text: CLIENT, audioMs: 1, speechMs: 1 } : { error: "unreadable-audio", message: CLIENT }));
    const jobs = createJobs("voice", session, api.fetch);
    const job = jobs.open();
    const part = { blob: new Blob([CLIENT]), type: "audio/webm" };
    const { signal } = new AbortController();
    expect(await sendAudio(jobs.send(job), part, [CLIENT], signal)).toMatchObject({ ok: true, answer: { text: CLIENT } });
    status = 422;
    expect(await sendAudio(jobs.send(job), part, [CLIENT], signal)).toEqual({ ok: false, problem: "unreadable-audio" });
    await waitFor(() => expect(linesOf(session)).toHaveLength(3));
    const line = { action: "model", stage: "voice", route: "POST /apps/assist/api/transcribe", correlationId: job.jobId };
    expect(linesOf(session)).toEqual([{ ...line, status: 200 }, { ...line, status: 422, code: "http" }, { ...line, status: 422, code: "unreadable-audio" }]);
    expect(JSON.stringify(sessionLog(session))).not.toMatch(CLIENT_TEXT);
  });
});
