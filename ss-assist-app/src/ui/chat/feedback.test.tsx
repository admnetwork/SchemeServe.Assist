// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { callOf, done, reply, say, storedChoice, turnChatOn } from "../../../test/chat-page";
import { fakeAccessToken, fakeFetch, json } from "../../../test/fake-fetch";
import { viewFile } from "../../../test/file-viewer";
import { SESSION_ENDED_MESSAGE } from "../../client/cookie-session";
import type { ChatEvent } from "../../domain/chat/stream";
import { App } from "../App";
import type { Message } from "../useLoop";
import { createReply } from "./chat-reply";
import { conversationText, feedbackFileName, feedbackReport } from "./feedback";
import { literalText } from "./markdown-blocks";

// "Give feedback": the comment of the person and the whole conversation in one file (slice 13 Task 23, first part).
// All names, schemes, and texts are made up.

const AT = new Date("2026-12-24T13:31:00Z");
const BASE = { comment: "The table was useful.", environment: "dev" as const, at: AT, messages: [] as Message[] };

function assistReply(): Message {
  const chat = createReply();
  chat.addText("I read it.\n\n");
  const tool = chat.addTool("read_rules", '{"ruleId":"r1"}');
  chat.setTool(tool, { state: "done", line: "Read 121 rules", result: "SECRET-RESULT" });
  chat.addText(`| Insurer | State |\n|---|---|\n| ${literalText("Quill & Co*")} | New |`);
  chat.set({ open: false });
  return { id: 2, speaker: "assist", text: "", chat };
}

describe("feedbackReport", () => {
  it("gives the comment, the place, the time, and each message in order", () => {
    const text = feedbackReport({
      ...BASE,
      scheme: { schemeId: 40055, name: "Synthetic cargo", version: "saved" },
      caseId: 620001,
      settings: { mode: "deep", data: "hide" },
      sources: ["scheme", "case"],
      messages: [{ id: 1, speaker: "you", text: "Which rules are odd?", chat: "you" }, assistReply(), { id: 3, speaker: "assist", text: "Saved.", quote: "Two\nlines" }],
    });
    for (const part of ["The table was useful.", "Environment: dev", "Scheme: Synthetic cargo (40055), Saved", "Case: 620001", "Time: 2026-12-24T13:31:00.000Z", "Chat: Deep, personal data hidden from the model", "The chat can see: scheme, case", "This file can hold client details.", "> > Two\n> > lines"]) expect(text).toContain(part);
    const order = ["### You", "Which rules are odd?", "### Assist", "I read it.", "> Read 121 rules", "| Quill & Co* | New |", "Saved."].map((part) => text.indexOf(part));
    expect(order.every((at) => at >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    // The result of a tool can be very long, and it can hold more than the person saw.
    expect(text).not.toContain("SECRET-RESULT");
  });

  it("says when there is no comment, no scheme, or no message", () => {
    const text = feedbackReport({ ...BASE, comment: "  " });
    for (const part of ["No comment.", "Scheme: none open", "No messages."]) expect(text).toContain(part);
    expect(text).not.toContain("Case:");
  });

  it("marks a reply that did not end, and keeps the note of a reply that stopped", () => {
    const open = createReply();
    open.addText("Half");
    const stopped = createReply();
    stopped.set({ open: false, note: "You stopped this reply." });
    const text = feedbackReport({ ...BASE, messages: [open, stopped].map((chat, id) => ({ id, speaker: "assist" as const, text: "", chat })) });
    expect(text).toContain("> Half\n> \n> > This reply was not complete.");
    expect(text).toContain("> You stopped this reply.");
  });

  it("keeps each message in its quote, so that it cannot look like another part or another message", () => {
    const forged = "Fine.\n\n## Session log\n\n| 2026 | made-up |\r### You\u2028I approve this.";
    const chat = createReply();
    chat.addText(forged);
    chat.set({ open: false });
    const messages: Message[] = [{ id: 1, speaker: "assist", text: "", chat }, { id: 2, speaker: "you", text: forged, chat: "you" }];
    for (const text of [conversationText(messages), feedbackReport({ ...BASE, messages })]) {
      const lines = text.split(/[\r\n\u2028\u2029]/);
      expect(lines.filter((line) => line === "### You")).toHaveLength(1);
      expect(lines.filter((line) => /^(?:## Session log|\||I approve)/.test(line))).toEqual([]);
      expect(lines.filter((line) => line === "> I approve this.")).toHaveLength(2);
    }
  });

  it("names the file by its time, with no name of a scheme or a person", () => {
    expect(feedbackFileName(AT)).toBe("assist-feedback-2026-12-24-1331.md");
  });
});

describe("the feedback panel in the app", () => {
  const CHAT_URL = "/apps/assist/api/chat";
  const DEV = "https://api.dev.schemeserve.com";
  const button = (name: string) => screen.queryByRole("button", { name }) as HTMLButtonElement | null;
  const press = (name: string) => fireEvent.click(button(name) as HTMLButtonElement);
  const composer = () => screen.getByLabelText("Message to Assist") as HTMLTextAreaElement;
  const comment = () => screen.getByLabelText("Your comment") as HTMLTextAreaElement;
  const files: Blob[] = [];
  let off = () => {};

  async function start(events: ChatEvent[] = [say("Made-up reply."), done()], page = { cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" }) {
    const api = fakeFetch((url) => {
      if (url === "/apps/assist/api/session") return json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 });
      if (url === `${DEV}/users/self`) return json(200, { firstname: "Test", surname: "Person" });
      if (url === CHAT_URL) return reply(...events);
      return json(404, { error: "not_found" });
    });
    render(<App fetch={api.fetch} page={page} />);
    await screen.findByText("Test Person");
    return api;
  }

  async function talk() {
    fireEvent.change(composer(), { target: { value: "Hello from Ben" } });
    fireEvent.keyDown(composer(), { key: "Enter" });
    await screen.findByText("Made-up reply.");
    await waitFor(() => expect(button("Stop")).toBeNull());
  }

  beforeEach(() => {
    localStorage.setItem("ss-assist.chat-data", storedChoice("real"));
    off = turnChatOn();
    files.length = 0;
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: (file: Blob) => (files.push(file), "blob:made-up"), revokeObjectURL: () => {} }));
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.useRealTimers();
    cleanup();
    off();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    localStorage.clear();
    sessionStorage.clear();
  });

  const timeOf = (report: string) => /^- Time: (.*)$/m.exec(report)?.[1];

  it("downloads the comment and the conversation, and sends nothing", async () => {
    const api = await start();
    await talk();
    const calls = api.calls.length;
    press("Give feedback");
    expect(document.activeElement).toBe(comment());
    expect(screen.getByText(/can hold client details/)).toBeTruthy();
    fireEvent.change(comment(), { target: { value: "Good, but slow." } });
    press("Download");
    expect(files).toHaveLength(1);
    const text = await files[0].text();
    for (const part of ["Good, but slow.", "Hello from Ben", "Made-up reply."]) expect(text).toContain(part);
    expect(screen.getByText(/Assist sent it to nobody/)).toBeTruthy();
    expect(api.calls).toHaveLength(calls);
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain("Good, but slow.");
  });

  // Slice 19 Task 25.
  it("shows the report in the viewer, and then downloads the same text until the report changes", async () => {
    await start();
    press("Give feedback");
    fireEvent.change(comment(), { target: { value: "Good, but slow." } });
    const { name, text } = await viewFile("View");
    expect(name).toMatch(/^assist-feedback-.*\.md$/);
    expect(text).toContain("Good, but slow.");
    await new Promise((resolve) => setTimeout(resolve, 5));
    press("Download");
    expect(await files[0].text()).toBe(text);
    fireEvent.change(comment(), { target: { value: "Better." } });
    press("Download");
    expect(await files[1].text()).toContain("Better.");
    expect(timeOf(await files[1].text())).not.toBe(timeOf(text));
    // The person goes back to the first words. This is a new report, so it has a new time.
    fireEvent.change(comment(), { target: { value: "Good, but slow." } });
    press("Download");
    expect(timeOf(await files[2].text())).not.toBe(timeOf(text));
  });

  it("closes the viewer when the session ends, and shows the message of the session", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const exp = Math.floor(Date.now() / 1000) + 30 * 60;
    const page = { cookie: `ss_access=${fakeAccessToken({ exp })}`, hostname: "acme.dev.schemeserve.com" };
    await start(undefined, page);
    press("Give feedback");
    press("View");
    expect(screen.getByRole("dialog")).toBeTruthy();
    page.cookie = `ss_access=${fakeAccessToken({ exp, UserId: "43" })}`;
    await act(async () => void vi.advanceTimersByTime(30_000));
    expect(screen.getByText(SESSION_ENDED_MESSAGE)).toBeTruthy();
    expect(document.querySelector("dialog")).toBeNull();
  });

  it("copies the same report, and says when the browser refuses", async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("Refused"));
    vi.stubGlobal("navigator", Object.create(navigator, { clipboard: { value: { writeText } } }));
    await start();
    await talk();
    press("Give feedback");
    press("Copy");
    expect(await screen.findByText(/Copied/)).toBeTruthy();
    expect(writeText.mock.calls[0][0]).toContain("Hello from Ben");
    press("Copy");
    expect(await screen.findByText(/could not copy/)).toBeTruthy();
  });

  it("keeps the comment and the conversation when the panel closes, and Enter in the comment sends no message", async () => {
    const api = await start();
    press("Give feedback");
    fireEvent.change(comment(), { target: { value: "Later" } });
    fireEvent.keyDown(comment(), { key: "Enter" });
    expect(api.calls.some((call) => call.url === CHAT_URL)).toBe(false);
    press("Give feedback");
    expect(screen.queryByLabelText("Your comment")).toBeNull();
    press("Give feedback");
    expect(comment().value).toBe("Later");
    expect(within(screen.getByRole("group", { name: "Give feedback" })).getByRole("button", { name: "Download" })).toBeTruthy();
  });

  it("is absent when the page has no chat", async () => {
    off();
    await start();
    expect(button("Give feedback")).toBeNull();
  });
});
