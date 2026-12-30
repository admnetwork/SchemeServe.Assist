import { describe, expect, it } from "vitest";
import type { TurnResult } from "../e7/run";
import casesJson from "./cases.json";
import { chatPathBody, chatPathLine, chatPathSummary, messagesOf, type ChatPathLine } from "./chat";
import partsJson from "./parts.json";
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

  it("gives a request in two messages as two messages, and expects both", async () => {
    const two = (partsJson as E1Case[]).find(({ before, answered, open }) => before !== undefined && answered === undefined && !open)!;
    const said = messagesOf(two).flatMap((message) => (message.role === "user" ? [message.content] : []));
    expect(said).toHaveLength(2);
    expect(said.join("\n")).toBe(two.request);
    const run = (words: string[]) => async ({ ports }: { ports: { views: { proposeScheme: (words: readonly string[]) => Promise<unknown> } } }) => {
      await ports.views.proposeScheme(words);
      return { text: "", tools: [], modelCalls: 1 };
    };
    expect(await chatPathLine(two, "http://localhost:1", "h", undefined, run(said) as never)).toMatchObject({ sameWords: true });
    expect(await chatPathLine(two, "http://localhost:1", "h", undefined, run(said.slice(1)) as never)).toMatchObject({ sameWords: false });
  });

  it("sends no record of the previous proposal, and the question that the person answered", () => {
    const body = { previous: { request: "a" } };
    expect(chatPathBody(line(followUp, [followUp.request]), body)).toEqual({ request: followUp.request, saved: true });
    expect(chatPathBody({ ...line(followUp, ["1"]), answered: "Which one?" }, body)).toEqual({ request: "1", answered: "Which one?", saved: true });
    expect(chatPathBody(line(followUp, ["a", "b"]), body)).toEqual({ request: "a\nb", saved: true });
  });

  it("names the cases that did not reach the scheme edit", () => {
    const summary = chatPathSummary([line(single, null), line(refused, null), line(followUp, ["a", "b"])], CASES);
    expect(summary).toEqual({ cases: 3, sameWords: 0, otherWords: [{ id: followUp.id, words: ["a", "b"] }], notCalled: [single.id], notCalledRight: [refused.id], goodReplies: [], errors: [] });
    const asks = CASES.find(({ id }) => id === "e1-no-insurer-01")!;
    const reply = (c: E1Case, text: string) => ({ ...line(c, null), text });
    // A question is right only when the case says so, and only when the reply asks it.
    expect(chatPathSummary([reply(asks, "Which insurer do you want?")], CASES)).toMatchObject({ notCalled: [], goodReplies: [{ id: asks.id }] });
    expect(chatPathSummary([reply(asks, "Done.")], CASES)).toMatchObject({ notCalled: [asks.id], goodReplies: [] });
    expect(chatPathSummary([reply(single, "On which page?")], CASES)).toMatchObject({ notCalled: [single.id], goodReplies: [] });
    const known = CASES.find(({ id }) => id === "e1-duplicate-03")!;
    expect(chatPathSummary([reply(known, "The scheme already has this question.")], CASES)).toMatchObject({ notCalled: [], goodReplies: [{ id: known.id }] });
    expect(chatPathSummary([line(single, null, "busy")], CASES).errors).toEqual([single.id]);
  });
});
