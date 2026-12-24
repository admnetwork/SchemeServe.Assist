import { describe, expect, it } from "vitest";
import type { TurnResult } from "../e7/run";
import casesJson from "./cases.json";
import { chatPathBody, chatPathLine, chatPathSummary, messagesOf, type ChatPathLine } from "./chat";
import type { E1Case } from "./score";

const CASES = casesJson as E1Case[];
const single = CASES.find(({ previous }) => previous === undefined)!;
const followUp = CASES.find(({ previous }) => previous !== undefined)!;
const refused = CASES.find(({ expected }) => (expected as { op?: string }).op === "not-scheme-edit")!;
const line = (c: E1Case, words: string[] | null, error?: string): ChatPathLine => ({ caseId: c.id, chatHash: "h", words, sameWords: words?.length === 1 && words[0] === c.request, tools: [], text: "", modelCalls: 1, ...(error ? { error } : {}) });

// Slice 13 Task 16.
describe("E1 through the chat", () => {
  it("gives the words that the tool sends", async () => {
    const run = async ({ ports, until }: { ports: { views: { proposeScheme: (words: readonly string[]) => Promise<unknown> } }; until?: () => boolean }): Promise<TurnResult> => {
      expect(until?.()).toBe(false);
      await ports.views.proposeScheme([single.request]);
      expect(until?.()).toBe(true);
      return { text: "", tools: [], modelCalls: 1 };
    };
    expect(await chatPathLine(single, "http://localhost:1", "h", undefined, run as never)).toMatchObject({ caseId: single.id, words: [single.request], sameWords: true });
  });

  it("puts the previous request of a follow-up case in the conversation", () => {
    const said = messagesOf(followUp).flatMap((message) => (message.role === "user" ? [message.content] : []));
    expect(said).toEqual([followUp.previous?.request, followUp.request]);
  });

  it("sends no record of the previous proposal with words of two messages", () => {
    const body = { previous: { request: "a" } };
    expect(chatPathBody(line(followUp, [followUp.request]), body)).toEqual({ ...body, request: followUp.request });
    expect(chatPathBody(line(followUp, ["a", "b"]), body)).toEqual({ request: "a\nb" });
  });

  it("names the cases that did not reach the scheme edit", () => {
    const summary = chatPathSummary([line(single, null), line(refused, null), line(followUp, ["a", "b"])], CASES);
    expect(summary).toEqual({ cases: 3, sameWords: 0, otherWords: [{ id: followUp.id, words: ["a", "b"] }], notCalled: [single.id], notCalledRight: [refused.id], errors: [] });
    expect(chatPathSummary([line(single, null, "busy")], CASES).errors).toEqual([single.id]);
  });
});
