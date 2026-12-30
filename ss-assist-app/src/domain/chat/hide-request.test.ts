import { describe, expect, it } from "vitest";
import { knownValues } from "../privacy/known-values";
import { createLabels } from "../privacy/labels";
import { outgoingText } from "./hide-request";
import { readChatRequest, type ChatRequestBody } from "./request";
import { sourceText } from "./source-text";

// Each text of a chat request with labels in place of personal data (slice 13 Task 12). All people are made up.

const person = { firstname: "Priya", surname: "Exampleton", phoneNo: "020 7946 0958" };

function labels() {
  const made = createLabels();
  made.know(knownValues({ client: person }));
  return made;
}

const BODY: ChatRequestBody = {
  mode: "fast",
  tools: ["find_scheme"],
  messages: [
    { role: "user", content: "Find PRIYA EXAMPLETON's scheme" },
    { role: "assistant", content: "I look for Priya.", calls: [{ id: "c1", name: "find_scheme", arguments: '{"text":"Priya \\"P\\" Exampleton"}' }, { id: "c2", name: "find_Exampleton", arguments: "{}" }] },
    { role: "tool", callId: "c1", content: sourceText({ source: "the scheme search", environment: "dev", note: "For Priya.", data: { name: "Exampleton's cargo", tel: "020 7946\n0958" } }) },
    { role: "tool", callId: "c2", content: "The call was refused. priya.exampleton@example.com" },
  ],
};

describe("outgoingText", () => {
  it("hides each known value in each kind of message, and the Worker takes the body", () => {
    const text = outgoingText(BODY, { data: "hide", labels: labels() });
    expect(text).not.toMatch(/priya|exampleton|7946/i);
    const body = JSON.parse(text) as { messages: { content: string; calls?: { arguments: string }[] }[] };
    expect(readChatRequest(body)).toMatchObject({ ok: true, request: { hasLabels: true } });
    expect(body.messages[0].content).toBe("Find [Client name 1]'s scheme");
    expect(JSON.parse(body.messages[1].calls?.[0].arguments ?? "")).toEqual({ text: '[Client first name 1] "P" [Client last name 1]' });
    expect(JSON.parse(body.messages[2].content.split("\n")[4])).toEqual({ name: "[Client last name 1]'s cargo", tel: "[Client phone 1]" });
  });

  it("sends the text as it is with real data", () => {
    expect(JSON.parse(outgoingText(BODY, { data: "real" }))).toEqual({ ...BODY, hasLabels: false });
  });

  it("gives the same text again, and hides the old messages again after code knows a new value", () => {
    const made = labels();
    const body: ChatRequestBody = { ...BODY, messages: [{ role: "user", content: "Ask Tobias Mockley" }] };
    const first = outgoingText(body, { data: "hide", labels: made });
    expect(outgoingText(body, { data: "hide", labels: made })).toBe(first);
    expect(first).toContain("Mockley");
    made.know(knownValues({ client: { firstname: "Tobias", surname: "Mockley" } }));
    expect(outgoingText(body, { data: "hide", labels: made })).not.toContain("Mockley");
  });

  // A new field of the body does not compile until it has a rule. This is the same check for a value with no type.
  it.each<[string, unknown]>([
    ["the body", { ...BODY, scheme: "Priya" }],
    ["a message", { ...BODY, messages: [{ role: "user", content: "x", note: "Priya" }] }],
    ["a call", { ...BODY, messages: [{ role: "assistant", content: "", calls: [{ id: "1", name: "find_scheme", arguments: "{}", note: "Priya" }] }] }],
    ["a role", { ...BODY, messages: [{ role: "system", content: "Priya" }] }],
  ])("throws for a field that has no rule in %s", (_name, body) => {
    expect(() => outgoingText(body as ChatRequestBody, { data: "hide", labels: labels() })).toThrow();
  });

  it("throws with no labels, and with a choice that it does not know", () => {
    expect(() => outgoingText(BODY, { data: "hide", labels: undefined })).toThrow();
    expect(() => outgoingText(BODY, { data: "other" } as never)).toThrow();
  });
});
