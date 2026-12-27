import { describe, expect, it } from "vitest";
import { callOf, done, reply, say } from "../../../test/chat-page";
import { fakeFetch, json } from "../../../test/fake-fetch";
import type { ChatPrivacy } from "../../domain/chat/hide-request";
import type { ChatRequestBody } from "../../domain/chat/request";
import type { ChatEvent } from "../../domain/chat/stream";
import { knownValues } from "../../domain/privacy/known-values";
import { createLabels } from "../../domain/privacy/labels";
import { sendChat, type SentEvent } from "./send-chat";

// The one function that sends a chat request, with "Hide personal data" (slice 13 Task 12). All people are made up.

const BODY: ChatRequestBody = { messages: [{ role: "user", content: "Is Priya Exampleton insured?" }], mode: "fast", tools: ["find_scheme"] };

function hiding(): ChatPrivacy & { data: "hide" } {
  const labels = createLabels();
  labels.know(knownValues({ client: { firstname: "Priya", surname: "Exampleton" } }));
  return { data: "hide", labels };
}

async function send(events: ChatEvent[] | Response, privacy: ChatPrivacy, body = BODY) {
  const api = fakeFetch(() => (events instanceof Response ? events : reply(...events)));
  const sent: SentEvent[] = [];
  for await (const event of sendChat(api.fetch, body, new AbortController().signal, privacy)) sent.push(event);
  const text = sent.map((event) => (event.type === "text" ? event.text : "")).join("");
  return { calls: api.calls, sent, text, last: sent.at(-1) };
}

describe("sendChat with Hide personal data", () => {
  it("sends labels, and gives the reply with the real values", async () => {
    const { calls, text } = await send([say("Yes, **[Client na"), say("me 1]** is"), say(" insured."), done()], hiding());
    expect(String(calls[0].init.body)).toContain("Is [Client name 1] insured?");
    expect(String(calls[0].init.body)).not.toContain("Priya");
    expect(text).toBe("Yes, **Priya Exampleton** is insured.");
  });

  it("gives the real values in the arguments of a call, for a search and for a proposal", async () => {
    const { last } = await send([done(callOf("c1", "find_scheme", { text: "[client name 1]" }), callOf("c2", "propose_change", { note: "For [Client name 1]" }))], hiding());
    expect(last).toMatchObject({ type: "end", end: "complete" });
    if (last?.type !== "end" || last.end !== "complete") throw new Error("no end");
    expect(last.calls.map((call) => JSON.parse(call.arguments))).toEqual([{ text: "Priya Exampleton" }, { note: "For Priya Exampleton" }]);
    expect(last.unknown.size).toBe(0);
  });

  // The chat has no tool that proposes or writes yet. This test does what such a tool will do with its arguments.
  it("gives no label to a proposal, a write body, or a search", async () => {
    const values = { firstname: "[Client first name 1]", surname: "client last name 1", note: "\u005bClient name 1\u005d, [CLIENT NAME 1]" };
    const { last } = await send([done(callOf("c1", "propose_client", values))], hiding(), { ...BODY, messages: [{ role: "user", content: "Is Priya Exampleton insured? Priya, of the Exampleton family." }] });
    if (last?.type !== "end" || last.end !== "complete") throw new Error("no end");
    const proposal = JSON.parse(last.calls[0].arguments) as typeof values;
    const body = JSON.stringify({ client: proposal });
    const search = `/clients/?${new URLSearchParams({ search: proposal.surname })}`;
    expect(proposal).toEqual({ firstname: "Priya", surname: "Exampleton", note: "Priya Exampleton, Priya Exampleton" });
    for (const text of [body, search]) expect(text).not.toMatch(/client (first |last )?name/i);
    expect(last.unknown.size).toBe(0);
  });

  it("names each call that holds a label with no value", async () => {
    const { last } = await send([done(callOf("c1", "find_scheme", { text: "[Client name 8]" }), callOf("c2", "find_scheme", { text: "x" }))], hiding());
    expect(last?.type === "end" && last.end === "complete" && [...last.unknown]).toEqual(["c1"]);
  });

  it("gives the text that waits before a cut and before an error", async () => {
    for (const end of [{ type: "end", end: "cut" }, { type: "error", error: "failed", message: "Synthetic." }] as ChatEvent[]) {
      const { sent, text } = await send([say("Ask [Client name 1]"), end], hiding());
      expect(text).toBe("Ask Priya Exampleton");
      expect(sent.at(-1)?.type).toBe(end.type);
    }
  });

  it("sends nothing when the hiding fails, and never falls back to real data", async () => {
    const broken = hiding();
    const labels = { ...broken.labels, hideData: () => { throw new Error("Priya Exampleton"); } } as typeof broken.labels;
    for (const privacy of [{ data: "hide", labels }, { data: "hide", labels: undefined }] as ChatPrivacy[]) {
      const { calls, sent } = await send([say("Never"), done()], privacy);
      expect(calls).toEqual([]);
      expect(sent).toEqual([{ type: "error", error: "not-hidden" }]);
    }
  });

  it("gives no text of the server for a request that is too large", async () => {
    const { sent } = await send(json(413, { error: "too_large", message: "Priya Exampleton" }), hiding());
    expect(sent).toEqual([{ type: "error", error: "too-large" }]);
  });
});

describe("sendChat with real data", () => {
  it("changes nothing, also for a text that looks like a label", async () => {
    const { calls, text, last } = await send([say("[Client name 1] is a label"), done(callOf("c1", "find_scheme", { text: "[Client name 1]" }))], { data: "real" });
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ ...BODY, hasLabels: false });
    expect(text).toBe("[Client name 1] is a label");
    expect(last).toMatchObject({ calls: [{ arguments: '{"text":"[Client name 1]"}' }] });
  });
});

describe("a reply that ended early", () => {
  const body = (content: string): ChatRequestBody => ({ ...BODY, messages: [{ role: "user", content: "Go" }, { role: "assistant", content, endedEarly: true }, { role: "user", content: "Next" }] });
  const sentText = async (content: string, privacy: ChatPrivacy) => {
    const { calls } = await send([done()], privacy, body(content));
    const { messages } = JSON.parse(String(calls[0]?.init.body)) as ChatRequestBody;
    expect(Object.keys(messages[1])).toEqual(["role", "content"]);
    return messages[1].content;
  };

  it("goes out with its repetition one time, with labels and with real data, and the mark never goes out", async () => {
    const text = `The roof is flat.\n${"Priya Exampleton asks. ".repeat(150)}`;
    expect(await sentText(text, hiding())).toBe("The roof is flat.\n[Client name 1] asks.");
    expect(await sentText(text, { data: "real" })).toBe("The roof is flat.\nPriya Exampleton asks.");
    expect(await sentText("A part", { data: "real" })).toBe("A part");
  });

  it("sends no half of a known postcode", async () => {
    const privacy = hiding();
    privacy.labels?.know([{ kind: "Client postcode", text: "ZZ9 4QT", rule: "always" }]);
    expect(await sentText(`The code YY1 4QT is wrong. ${"The code ZZ9 4QT is wrong. ".repeat(150)}`, privacy)).toBe("The code YY1 4QT is wrong. The code [Client postcode 1]");
  });

  // The reply came with real data, it stopped inside a value, and then the person turned on "Hide personal data".
  const VALUES = [
    { kind: "Client phone", text: "01632 960123", rule: "always" },
    { kind: "Client postcode", text: "ZZ9 4QT", rule: "always" },
    { kind: "Client address", text: "12 St. Quillby Road, Zumton", rule: "always" },
    { kind: "Client name", text: "Priya Exampleton", rule: "always" },
  ] as const;
  const AROUND: [string, (value: string) => string][] = [["one sentence", (value) => `Look at ${value} now. `], ["one line", (value) => `Look at ${value}, `], ["lines", (value) => `Look\n${value}\n`]];
  it.each(VALUES.flatMap((value) => AROUND.map(([name, block]) => [value.kind, name, value, block] as const)))("sends no part of a %s at each place of the stop, in %s", async (_kind, _name, value, block) => {
    const whole = block(value.text);
    const pieces = Array.from({ length: value.text.length - 2 }, (_, at) => value.text.slice(at, at + 3));
    const bad: string[] = [];
    for (const times of [0, 1, 150])
      for (let at = 0; at <= whole.length; at += 1) {
        const privacy = hiding();
        privacy.labels?.know([value]);
        const { calls } = await send([done()], privacy, body(`The roof is flat. ${whole.repeat(times)}${whole.slice(0, at)}`));
        const { messages } = JSON.parse(String(calls[0]?.init.body)) as ChatRequestBody;
        const sent = messages[1].content;
        if (messages.length !== 3 || !sent.startsWith("The roof is flat.") || sent.length > 200 || pieces.some((piece) => sent.includes(piece))) bad.push(`${times} ${at} ${sent.slice(-60)}`);
      }
    expect(bad).toEqual([]);
  });

  it("does not send the unfinished end with labels, and sends it with real data", async () => {
    const text = "The roof is flat. The walls of the bui";
    expect(await sentText(text, hiding())).toBe("The roof is flat.");
    expect(await sentText(text, { data: "real" })).toBe(text);
  });

  it("goes out of the request when nothing of it is finished", async () => {
    const { calls } = await send([done()], hiding(), body("The walls of the bui"));
    expect((JSON.parse(String(calls[0].init.body)) as ChatRequestBody).messages).toEqual([{ role: "user", content: "Go" }, { role: "user", content: "Next" }]);
  });

  it("keeps the label of a note author whole, with each data choice", async () => {
    const privacy = hiding();
    privacy.labels?.know([{ kind: "Note author", text: "Mark", rule: "name" }, { kind: "Note author", text: "Rose", rule: "name" }]);
    privacy.labels?.hideData('{"author":"Mark"}\n{"author":"Rose"}');
    const text = `[Note author 2] asks. ${"[Note author 1] asks. ".repeat(150)}`;
    for (const choice of [privacy, { data: "real" } as const]) expect(await sentText(text, choice)).toBe("[Note author 2] asks. [Note author 1]");
  });
});

describe("the path to the chat route", () => {
  const sources = import.meta.glob<string>(["../../**/*.{ts,tsx}", "!../../**/*.test.{ts,tsx}", "!../../worker/**"], { query: "?raw", import: "default", eager: true });
  const code = (text: string) => text.replace(/^\s*\/\/.*$/gm, "");

  it("is in send-chat.ts only, and only useChat.ts sends", () => {
    const using = (part: RegExp) =>
      Object.entries(sources)
        .filter(([, text]) => part.test(code(text)))
        .map(([path]) => path.split("/").at(-1));
    // The route list of the session log names the route. It sends nothing, and its export is not a URL to send to.
    const [names] = Object.entries(sources).filter(([path]) => path.endsWith("/domain/session-log/routes.ts")).map(([, source]) => code(source));
    expect(names).not.toMatch(/\b(?:fetch|send)\b|XMLHttpRequest|sendBeacon|export const ROUTES\b/);
    expect(using(/api\/chat|CHAT_ROUTE/).sort()).toEqual(["routes.ts", "send-chat.ts"]);
    // Only the log reads that list, so no other code can take the route from it.
    expect(using(/session-log\/routes["']|ROUTE_NAMES|from "\.\/routes"/).sort()).toEqual(["log.ts", "routes.ts"]);
    expect(using(/\bsendChat\(/).sort()).toEqual(["send-chat.ts", "useChat.ts"]);
    // One fetch, and its body comes from outgoingText.
    const [text] = Object.entries(sources).filter(([path]) => path.endsWith("/send-chat.ts")).map(([, source]) => code(source));
    expect(text.match(/\bsend\(/g)).toHaveLength(1);
    expect(text).toMatch(/let body: OutgoingText;/);
    expect(text.match(/JSON\.stringify/g)).toBeNull();
  });
});
